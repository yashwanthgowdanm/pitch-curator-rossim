# Pitch Curator

A small robot that finds and repairs cracks, bowlers' footmarks and ball dents on a cricket pitch. This repository has a 3D simulator that runs in a web browser, the robot's ROS 2 code, and its controller firmware.

![The robot surveying a pitch](media/poster.jpg)

**Try it:** open `index.html`, or publish it free with GitHub Pages ([how to](docs/deploy.md)). Film: [media/pitch-curator-demo.mp4](media/pitch-curator-demo.mp4).

> This is a simulated design. No robot has been built, and nothing here has been tested on real clay.

## How it works

1. **Survey.** The robot drives lanes and photographs every patch under two low lights, one at a time. Dents and cracks throw long shadows. Dividing the darkest picture by the brightest cancels soil colour, so stains disappear.
2. **Measure.** A laser line reads the depth of each mark. If there is no hole, the robot drives on.
3. **Fill and tamp.** It sweeps, dampens, doses loam to the measured volume and packs it. The laser checks again and tops up if needed.
4. **Roll.** A light finishing roll, skipped on match days.

## What the simulator found

Averages over 24 random pitches, with each light layout at its own best setting. `node tools/bench.js` repeats the test in about six minutes.

| Lights | Damage found | False alarms per pitch | Found with 40% daylight leaking in |
|---|---|---|---|
| Overhead lamp | 22% | 6.7 | 10% |
| One low strip | 100% | 7.0 | 97% |
| **Two low strips** | 100% | 0.0 | 93% |
| Four low strips | 99% | 7.8 | 74% |

- A full mission cut the damaged area from 3,236 to 12 cm² in 46 minutes.
- Filling without the laser depth check left 1,729 cm².
- The roller added 22 minutes and made no difference to the damaged area.

Read [docs/design-review.md](docs/design-review.md) for what changed from the first idea, and what is still unproven.

## What is here

| Folder | Contents |
|---|---|
| `index.html`, `style.css`, `src/` | The simulator. `src/core.js` is the engine, with no drawing in it. |
| `ros2_ws/src/pitch_curator/` | ROS 2 package: detection, planning, mission, robot node, URDF |
| `firmware/` | ESP32-S3 controller: wheels, tools, limits, stop button |
| `tools/` | Benchmark, tuning and film scripts |
| `tests/` | Engine tests |
| `docs/` | Design review, build guide, publishing guide |

## MATLAB version

[`matlab/`](matlab/) holds the original MATLAB simulation of the pitch curator, with its report and result plots. It is separate from the simulator above and has [its own README](matlab/README.md).

## Run the tests

```
node --test tests/engine.test.js
pip install numpy pytest
python -m pytest ros2_ws/src/pitch_curator/test
g++ -std=c++17 -Ifirmware/include firmware/test/test_logic.cpp -o logic_test && ./logic_test
```

## Status

| Part | State |
|---|---|
| Web simulator and engine | Working, tested |
| Detection, planning and mission (Python) | Tested against a simulated pitch, and checked against the web engine |
| ROS 2 node, launch file, URDF | Written, not yet run on a ROS 2 machine |
| Firmware logic | Tested on a PC |
| Firmware hardware code | Written, needs your pins and four hardware functions filled in |

MIT licence. The simulator includes [three.js](https://threejs.org) (MIT, see `vendor/three-LICENSE.txt`).
