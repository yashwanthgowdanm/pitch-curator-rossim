"""Find cracks, footmarks and ball marks from pictures taken under low light.

No ROS in this file, so it can be tested on any computer. Arrays are indexed
[y, x]: y across the pitch, x along it. One cell is 1 cm.
"""
from dataclasses import dataclass, field

import numpy as np

CELL = 0.01


def shadow_score(images):
    """Darkness of each cell, 0 (flat) to 1 (deep shadow).

    `images` is a list of float arrays, one per light strip. Dividing the
    darkest by the brightest cancels soil colour, so stains score near 0.
    Needs at least two strips.
    """
    if len(images) < 2:
        raise ValueError("need pictures from at least two light strips")
    s = np.stack([np.asarray(i, dtype=np.float32) for i in images])
    return 1.0 - s.min(axis=0) / (s.max(axis=0) + 0.02)


def clean(score, threshold):
    """Keep a dark cell only if 6 or more of the 25 around it are dark."""
    on = (score >= threshold).astype(np.int32)
    p = np.pad(on, 3)[:, :]
    sat = p.cumsum(0).cumsum(1)
    n = sat[5:, 5:] - sat[:-5, 5:] - sat[5:, :-5] + sat[:-5, :-5]
    h, w = on.shape
    return (on == 1) & (n[:h, :w] >= 6)


@dataclass
class Mark:
    kind: str
    x: float                     # centre, metres
    y: float
    cells: np.ndarray = field(repr=False)   # (n, 2) array of [j, i]
    box: tuple = ()              # x0, x1, y0, y1 in cells


def _box(c):
    return int(c[:, 1].min()), int(c[:, 1].max()), int(c[:, 0].min()), int(c[:, 0].max())


def _join_halves(gs):
    """Front and back strips light the two ends of a hollow as separate crescents.

    Two short groups facing each other along the pitch are one hollow. Join them
    and include the floor between, which has no shadow of its own.
    """
    def small(g):
        return max(g[2] - g[1], g[4] - g[3]) < 30

    a = 0
    while a < len(gs):
        b = a + 1
        while b < len(gs):
            p, q = gs[a], gs[b]
            share = min(p[4], q[4]) - max(p[3], q[3]) + 1
            gap = max(p[1], q[1]) - min(p[2], q[2])
            if small(p) and small(q) and gap <= 18 and share * 2 >= min(p[4] - p[3], q[4] - q[3]) + 1:
                x0, x1 = min(p[1], q[1]), max(p[2], q[2])
                y0, y1 = min(p[3], q[3]), max(p[4], q[4])
                jj, ii = np.mgrid[y0:y1 + 1, x0:x1 + 1]
                gs[a] = (np.column_stack([jj.ravel(), ii.ravel()]), x0, x1, y0, y1)
                del gs[b]
                b = a + 1
            else:
                b += 1
        a += 1
    return gs


def find_marks(score, threshold, min_cells=7):
    """Group dark cells into marks and name each one from its shape."""
    on = clean(score, threshold)
    seen = np.zeros_like(on)
    h, w = on.shape
    groups = []
    for j0, i0 in np.argwhere(on):
        if seen[j0, i0]:
            continue
        seen[j0, i0] = True
        stack, cells = [(j0, i0)], []
        while stack:
            j, i = stack.pop()
            cells.append((j, i))
            a, b = max(0, j - 2), max(0, i - 2)
            win = on[a:j + 3, b:i + 3] & ~seen[a:j + 3, b:i + 3]
            for dj, di in np.argwhere(win):
                seen[a + dj, b + di] = True
                stack.append((a + dj, b + di))
        if len(cells) < min_cells:
            continue
        c = np.array(cells)
        groups.append((c, *_box(c)))
    marks = []
    for c, x0, x1, y0, y1 in _join_halves(groups):
        my, mx = c.mean(axis=0)
        v, u = (c - [my, mx]).T
        sxx, syy, sxy = (u * u).sum(), (v * v).sum(), (u * v).sum()
        t, d = (sxx + syy) / 2, np.hypot((sxx - syy) / 2, sxy)
        elong = np.sqrt((t + d) / max(t - d, len(c) * 0.08))
        size = max(x1 - x0, y1 - y0) + 1
        kind = "crack" if elong > 3.4 and size > 18 else "footmark" if size > 13 else "ball mark"
        marks.append(Mark(kind, mx * CELL, my * CELL, c, (int(x0), int(x1), int(y0), int(y1))))
    return marks
