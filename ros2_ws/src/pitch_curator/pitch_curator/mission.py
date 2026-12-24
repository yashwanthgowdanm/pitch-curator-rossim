"""The whole job, step by step, with no ROS in it.

`mission()` is a generator. It yields one command at a time and is sent back
the result, so the same code drives the real robot (robot_node.py) and the
fake robot in the tests.

Commands
  ("drive", x, y, speed)          move the robot centre; result ignored
  ("capture",)                    result: (i0, j0, [image per light])
  ("scan", x, y)                  laser scan; result: height map in mm, 1 cm cells
  ("tool", name, plan)            name is brush, mist, nozzle or tamper
  ("roller", down)                lower or lift the roller
  ("say", text)
"""
from dataclasses import dataclass

import numpy as np

from . import planning as plan
from .shadow import CELL, find_marks, shadow_score

HOOD_X, HOOD_W = 0.36, 0.60
TOOL_X = -0.04
ROLLER_W = 0.60


@dataclass
class Settings:
    job: str = "full"              # full, daily or survey
    threshold: float = 0.30
    overlap: float = 0.12
    survey_speed: float = 0.40
    roll_speed: float = 0.19       # 0.7 km/h
    roll_passes: int = 2
    moisture: float = 22.0


def mission(s: Settings):
    nx, ny = round(plan.LENGTH / CELL), round(plan.WIDTH / CELL)
    score = np.zeros((ny, nx), dtype=np.float32)

    # 1. Survey
    yield ("say", "survey")
    forward = True
    for y in plan.lanes(HOOD_W, s.overlap):
        xs = np.arange(0.15, plan.LENGTH + 0.1, 0.18)
        for x in xs if forward else xs[::-1]:
            yield ("drive", float(x) - HOOD_X, y, s.survey_speed)
            i0, j0, images = yield ("capture",)
            sc = shadow_score(images)
            h, w = sc.shape
            a, b = max(0, i0), max(0, j0)
            c, d = min(nx, i0 + w), min(ny, j0 + h)
            if c > a and d > b:
                score[b:d, a:c] = sc[b - j0:d - j0, a - i0:c - i0]
        forward = not forward
    marks = find_marks(score, s.threshold)
    yield ("say", f"found {len(marks)} marks")
    report = {"marks": marks, "stops": 0, "filled": 0, "skipped": 0, "loam_ml": 0.0, "refused": False}
    if s.job == "survey":
        return report

    # 2. Do not touch clay that is too dry or too wet to pack
    lo, hi = plan.MOISTURE_LIMITS
    if not lo <= s.moisture <= hi:
        yield ("say", f"repair refused: soil moisture {s.moisture:.0f}%")
        report["refused"] = True
        return report

    # 3. Repair: measure, fill, tamp, check, and top up once if it is still low
    stops = [w for m in plan.allowed(marks, s.job) for w in plan.windows(m)]
    for x, y in plan.order(stops, (plan.LENGTH, plan.WIDTH / 2)):
        report["stops"] += 1
        yield ("drive", x - TOOL_X, y, 0.4)
        for attempt in range(2):
            d = plan.dose((yield ("scan", x, y)), 1.0 if attempt == 0 else 1.5)
            if d is None:
                report["skipped"] += attempt == 0
                break
            if attempt == 0:
                yield ("tool", "brush", d)
                report["filled"] += 1
            yield ("tool", "mist", d)
            yield ("tool", "nozzle", d)
            yield ("tool", "tamper", d)
            report["loam_ml"] += d.volume_ml

    # 4. Finishing roll, never on a match day
    if s.job == "full" and s.roll_passes:
        yield ("say", "roll")
        for _ in range(s.roll_passes):
            for y in plan.lanes(ROLLER_W, 0.08):
                a, b = (-0.15, plan.LENGTH + 0.55)
                yield ("roller", False)
                yield ("drive", a, y, 0.4)
                yield ("roller", True)
                yield ("drive", b, y, s.roll_speed)
        yield ("roller", False)
    yield ("say", "done")
    return report
