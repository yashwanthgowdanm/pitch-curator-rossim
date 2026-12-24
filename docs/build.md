# Build guide

The parts list with estimated prices is on the simulator page. Sizes are in `src/core.js` (`ROBOT`) and in the URDF.

## Safety first

The robot weighs about 95 kg and has a tamper and a roller.

- Fit a hard-wired stop button and bumper that open the main contactor. Software is the second layer, never the only one.
- Keep people off the strip while it runs. Take out the stumps.
- Test with the wheels off the ground first.
- Fuse the battery at its terminal.

The controller also stops the robot if it hears nothing for 300 ms, locks the tools while the wheels move, and rejects any dose, blow count or position outside its limits. After a fault it stays locked until power is cycled.

## Computer

Ubuntu 24.04 with ROS 2 Jazzy (supported until May 2029).

```
cd ros2_ws
rosdep install --from-paths src -y --ignore-src
colcon build
source install/setup.bash
ros2 launch pitch_curator robot.launch.py
ros2 service call /curator/start std_srvs/srv/Trigger
```

You need to provide two inputs:

- `/odometry/filtered`: the robot's position in the pitch frame, good to about 1 cm. One route is corner AprilTags and an IMU, combined with `robot_localization`.
- `/hood/image`: mono8 pictures, flattened and scaled so one pixel is 1 cm, 40 along the pitch by 60 across, with the exposure locked. In the picture, columns run along the pitch and rows run across it.

Set `moisture` in `config/robot.yaml` from a meter reading before every job.

## Controller

`firmware/` is a PlatformIO project for an ESP32-S3. Before you flash it:

1. Set the pins at the top of `src/main.cpp`.
2. Fill in the four hardware functions: `setWheel`, `readLaserRow`, `homeCarriage`, `allMotorsOff`. Until `homeCarriage` works, the controller stays locked on purpose.
3. Weigh ten seconds of loam from the auger and set `kAugerMlPerS`.
