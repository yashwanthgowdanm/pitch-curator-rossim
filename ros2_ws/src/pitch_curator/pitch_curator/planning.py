"""Where to drive and how much to fill. No ROS in this file."""
import math
from dataclasses import dataclass

import numpy as np

from .shadow import CELL

LENGTH, WIDTH = 20.12, 3.05
MOISTURE_LIMITS = (12.0, 30.0)     # refuse to repair outside this range, % gravimetric
BULK = 1.45                        # loose loam takes this much more room than packed loam


def lanes(tool_width, overlap, pitch_width=WIDTH):
    """Centre lines of side-by-side lanes that cover the whole width."""
    n = math.ceil((pitch_width - tool_width) / (tool_width * (1 - overlap)) + 1 - 1e-9)
    if n == 1:
        return [pitch_width / 2]
    return [tool_width / 2 + (pitch_width - tool_width) * i / (n - 1) for i in range(n)]


def order(stops, start):
    """Visit the nearest stop first, then uncross the route (2-opt)."""
    left, out, at = list(stops), [], start
    while left:
        k = min(range(len(left)), key=lambda i: math.dist(left[i][:2], at))
        at = left.pop(k)
        out.append(at)
        at = at[:2]
    d = lambda a, b: math.dist(a[:2], b[:2]) if a and b else 0.0
    improved, rounds = True, 0
    while improved and rounds < 30:
        improved, rounds = False, rounds + 1
        for i in range(len(out) - 1):
            for j in range(i + 1, len(out)):
                a = out[i - 1] if i else start
                b = out[j + 1] if j + 1 < len(out) else None
                if d(a, out[j]) + d(out[i], b) < d(a, out[i]) + d(out[j], b) - 1e-6:
                    out[i:j + 1] = out[i:j + 1][::-1]
                    improved = True
    return out


def allowed(marks, job):
    """Which marks this job may touch.

    'full'   between matches: everything
    'daily'  end of a day's play: footholes near the creases only
    'survey' nothing
    """
    if job == "full":
        return list(marks)
    if job == "daily":
        return [m for m in marks if m.kind != "ball mark" and (m.x < 2.6 or m.x > LENGTH - 2.6)]
    if job == "survey":
        return []
    raise ValueError(f"unknown job {job!r}")


def windows(mark, reach_x=28, reach_y=54):
    """Cut a mark into patches the tool carriage reaches from one parking spot."""
    x0, x1, y0, y1 = mark.box
    nx, ny = math.ceil((x1 - x0 + 5) / reach_x), math.ceil((y1 - y0 + 5) / reach_y)
    cx, cy, out = (x0 + x1) / 2, (y0 + y1) / 2, []
    for b in range(ny):
        for a in range(nx):
            x, y = cx + (a - (nx - 1) / 2) * reach_x, cy + (b - (ny - 1) / 2) * reach_y
            c = mark.cells
            if ((abs(c[:, 1] - x) <= reach_x / 2) & (abs(c[:, 0] - y) <= reach_y / 2)).any():
                out.append((x * CELL, y * CELL))
    return out


@dataclass
class Dose:
    depth: np.ndarray      # mm of loose loam to place per cell, 0 where none is needed
    volume_ml: float
    plates: list           # (j, i) centre cells for the tamper


def dose(height_mm, min_depth=1.0):
    """Turn a laser height map into a fill plan. Returns None if there is no hole."""
    level = float(np.clip(np.percentile(height_mm, 60), -1.2, 1.2))
    d = level - height_mm
    need = d > min_depth
    # Ignore lone low cells: laser noise, not damage.
    if need.sum() < 4:
        return None
    loose = np.where(need, d * BULK, 0.0)
    plates = sorted({(j // 7 * 7 + 3, i // 7 * 7 + 3) for j, i in np.argwhere(need)})
    return Dose(loose, float(loose.sum()) * 0.1, plates)     # 1 cm2 x 1 mm = 0.1 ml
