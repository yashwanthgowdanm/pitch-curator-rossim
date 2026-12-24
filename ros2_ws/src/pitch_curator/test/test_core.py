"""Runs without ROS: `python -m pytest ros2_ws/src/pitch_curator/test`"""
import json
import pathlib
import sys

import numpy as np
import pytest

sys.path.insert(0, str(pathlib.Path(__file__).parents[1]))
from pitch_curator import planning as plan  # noqa: E402
from pitch_curator.link import pack, unpack  # noqa: E402
from pitch_curator.mission import HOOD_X, Settings, mission  # noqa: E402
from pitch_curator.shadow import find_marks, shadow_score  # noqa: E402

FIX = json.loads((pathlib.Path(__file__).parent / "fixture.json").read_text())
NX, NY = 2012, 305


def light(h, albedo, d, angle=14, stray=0.08):
    """Render the ground under one low strip shining from direction d = (dx, dy)."""
    e = np.radians(angle)
    gy, gx = np.gradient(h, 10.0)
    lit = np.clip((np.sin(e) - (gx * d[0] + gy * d[1]) * np.cos(e)) / np.sqrt(1 + gx**2 + gy**2) / np.sin(e), 0, None)
    for s in range(1, 15):
        lit[np.roll(h, (-d[1] * s, -d[0] * s), (0, 1)) - h > s * 10 * np.tan(e)] = 0
    return albedo * (stray + (1 - stray) * lit) * 0.5


class FakeRobot:
    """A height map that the mission can photograph, fill, tamp and roll."""

    def __init__(self):
        r = np.random.default_rng(1)
        self.h = r.normal(0, 0.07, (NY, NX))
        self.albedo = 1 + r.normal(0, 0.03, (NY, NX))
        jj, ii = np.mgrid[0:NY, 0:NX]
        for x, y, a, b, depth in [(150, 90, 13, 6, 9), (1850, 220, 12, 7, 8), (700, 150, 4, 4, 5)]:
            r2 = ((ii - x) / a) ** 2 + ((jj - y) / b) ** 2
            self.h -= np.where(r2 < 1, depth * np.sqrt(np.clip(1 - r2, 0, 1)), 0)
        self.h[60:150, 1000:1002] -= 12                                   # crack across the pitch
        self.albedo[(ii - 1300) ** 2 + (jj - 100) ** 2 < 100] *= 0.5      # stain, not damage
        self.pos, self.rolled, self.tools, self.max_y = (0, 0), False, [], 0

    def run(self, s):
        job, res = mission(s), None
        try:
            while True:
                c = job.send(res)
                res = None
                if c[0] == "drive":
                    self.pos = c[1:3]
                elif c[0] == "capture":
                    i0, j0 = round((self.pos[0] + HOOD_X) * 100) - 20, round(self.pos[1] * 100) - 30
                    pad = 20
                    J = np.clip(np.arange(j0 - pad, j0 + 60 + pad), 0, NY - 1)
                    I = np.clip(np.arange(i0 - pad, i0 + 40 + pad), 0, NX - 1)
                    h, a = self.h[np.ix_(J, I)], self.albedo[np.ix_(J, I)]
                    res = (i0, j0, [light(h, a, d)[pad:-pad, pad:-pad] for d in [(1, 0), (-1, 0)]])
                elif c[0] == "scan":
                    self.at = [np.clip(round(c[2] * 100) + np.arange(-28, 29), 0, NY - 1), np.clip(round(c[1] * 100) + np.arange(-15, 16), 0, NX - 1)]
                    res = self.h[np.ix_(*self.at)]
                elif c[0] == "tool":
                    self.tools.append(c[1])
                    if c[1] == "tamper":
                        for (j, i), d in np.ndenumerate(c[2].depth):
                            if d:
                                self.h[self.at[0][j], self.at[1][i]] += d / plan.BULK
                elif c[0] == "roller":
                    self.rolled |= c[1]
        except StopIteration as e:
            return e.value


def test_matches_the_web_simulator():
    imgs = [np.array(i, dtype=np.float32).reshape(FIX["l"], FIX["w"]) for i in FIX["images"]]
    assert np.allclose(shadow_score(imgs), np.array(FIX["score"]).reshape(FIX["l"], FIX["w"]), atol=2e-3)
    assert plan.lanes(0.6, 0.12) == pytest.approx(FIX["lanes"])
    m = np.zeros((NY, NX), dtype=np.float32)
    m.ravel()[FIX["flagged"]] = 1
    got = sorted((k.kind, len(k.cells), *k.box) for k in find_marks(m, 0.5))
    assert got == sorted(tuple(x) for x in FIX["marks"])


def test_full_job_repairs_everything_but_the_stain():
    r = FakeRobot()
    before = (r.h < -1.5).sum()
    rep = r.run(Settings())
    assert before > 400 and (r.h < -1.5).sum() == 0
    assert r.h.max() < 1.0                       # nothing left standing proud
    assert not [m for m in rep["marks"] if abs(m.x - 13) < 0.2 and abs(m.y - 1) < 0.2]
    assert {m.kind for m in rep["marks"]} == {"crack", "footmark", "ball mark"}
    assert r.rolled


def test_match_day_job_fills_footholes_only_and_never_rolls():
    r = FakeRobot()
    rep = r.run(Settings(job="daily"))
    assert len(plan.allowed(rep["marks"], "daily")) == 2 and not r.rolled
    ends = np.r_[0:300, 1700:NX]
    assert (r.h[:, ends] > -1.5).all()           # both footholes are level
    assert (r.h[:, 690:710] < -3).any()          # the ball mark is left alone
    assert (r.h[60:150, 1000:1002] < -8).all()   # the crack is left alone


def test_survey_touches_nothing():
    r = FakeRobot()
    h = r.h.copy()
    r.run(Settings(job="survey"))
    assert (h == r.h).all() and not r.tools


@pytest.mark.parametrize("wet", [8.0, 33.0])
def test_refuses_soil_that_will_not_pack(wet):
    r = FakeRobot()
    assert r.run(Settings(moisture=wet))["refused"] and not r.tools


def test_lanes_cover_the_width():
    for w, o in [(0.6, 0.0), (0.6, 0.12), (0.6, 0.5)]:
        y = plan.lanes(w, o)
        assert y[0] == pytest.approx(w / 2) and y[-1] == pytest.approx(plan.WIDTH - w / 2)
        assert max(np.diff(y)) <= w * (1 - o) + 1e-9


def test_link_rejects_damaged_lines():
    assert unpack(pack("V", 0.4, -0.1, 0.0)) == ("V", [0.4, -0.1, 0.0])
    assert unpack(b"V,0.4000,-0.1000*00\n") is None
    assert unpack(b"\xff\xfe junk\n") is None
