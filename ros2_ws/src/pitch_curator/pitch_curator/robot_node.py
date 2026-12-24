"""ROS 2 node that runs the mission on the real robot.

Subscribes  /odometry/filtered  nav_msgs/Odometry   robot pose in the pitch frame
            /hood/image         sensor_msgs/Image   mono8, pixels already scaled to 1 cm cells
Publishes   /curator/status     std_msgs/String
            /curator/marks      visualization_msgs/MarkerArray
Services    /curator/start, /curator/stop           std_srvs/Trigger

Pitch frame: x along the pitch from one end (0 to 20.12 m), y across it (0 to 3.05 m).
"""
import math
import queue
import threading
import time

import numpy as np
import rclpy
import serial
from nav_msgs.msg import Odometry
from rclpy.callback_groups import ReentrantCallbackGroup
from rclpy.executors import MultiThreadedExecutor
from rclpy.node import Node
from sensor_msgs.msg import Image
from std_msgs.msg import String
from std_srvs.srv import Trigger
from visualization_msgs.msg import Marker, MarkerArray

from .link import pack, unpack
from .mission import HOOD_X, Settings, mission
from .planning import LENGTH, WIDTH
from .shadow import CELL


class Stopped(Exception):
    """The mission was stopped by a person, a fault or a lost sensor."""


class RobotNode(Node):
    def __init__(self):
        super().__init__("pitch_curator")
        defaults = Settings()
        for k, v in vars(defaults).items():
            self.declare_parameter(k, v)
        self.declare_parameter("port", "/dev/ttyUSB0")
        self.declare_parameter("lights", 2)
        self.declare_parameter("fence_margin", 1.6)      # metres the robot may leave the pitch
        self.declare_parameter("blows", 6)
        g = ReentrantCallbackGroup()
        self.pose, self.pose_time = None, 0.0
        self.images = queue.Queue(maxsize=4)
        self.replies = queue.Queue()
        self.halt = threading.Event()
        self.worker = None
        self.wire = threading.Lock()
        self.serial = serial.Serial(self.get_parameter("port").value, 460800, timeout=0.2)
        self.create_subscription(Odometry, "/odometry/filtered", self.on_odom, 20, callback_group=g)
        self.create_subscription(Image, "/hood/image", self.on_image, 5, callback_group=g)
        self.status = self.create_publisher(String, "/curator/status", 10)
        self.marks = self.create_publisher(MarkerArray, "/curator/marks", 1)
        self.create_service(Trigger, "/curator/start", self.on_start, callback_group=g)
        self.create_service(Trigger, "/curator/stop", self.on_stop, callback_group=g)
        threading.Thread(target=self.read_serial, daemon=True).start()

    # ---------------------------------------------------------------- inputs
    def on_odom(self, m):
        q = m.pose.pose.orientation
        yaw = math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))
        self.pose = (m.pose.pose.position.x, m.pose.pose.position.y, yaw)
        self.pose_time = time.monotonic()

    def on_image(self, m):
        a = np.frombuffer(m.data, np.uint8).reshape(m.height, m.step)[:, :m.width]
        try:
            self.images.put_nowait(a.astype(np.float32) / 255.0)
        except queue.Full:
            pass

    def read_serial(self):
        while rclpy.ok():
            msg = unpack(self.serial.readline())
            if msg is None:
                continue
            if msg[0] == "FAULT":
                self.get_logger().error(f"controller fault {msg[1]}")
                self.halt.set()
            else:
                self.replies.put(msg)

    def on_start(self, _req, res):
        if self.worker and self.worker.is_alive():
            res.success, res.message = False, "already running"
        elif self.pose is None:
            res.success, res.message = False, "no position yet"
        else:
            self.halt.clear()
            self.worker = threading.Thread(target=self.run, daemon=True)
            self.worker.start()
            res.success, res.message = True, "started"
        return res

    def on_stop(self, _req, res):
        self.halt.set()
        self.send("STOP")
        res.success, res.message = True, "stopping"
        return res

    # --------------------------------------------------------------- actions
    def send(self, name, *values):
        with self.wire:
            self.serial.write(pack(name, *values))

    def check(self):
        if self.halt.is_set():
            raise Stopped("stopped")
        if time.monotonic() - self.pose_time > 0.5:
            raise Stopped("position lost")
        m = self.get_parameter("fence_margin").value
        x, y, _ = self.pose
        if not (-m < x < LENGTH + m and -m < y < WIDTH + m):
            raise Stopped("left the work area")

    def ask(self, reply, timeout, name, *values):
        """Send a command and wait for the controller to say it is finished."""
        while not self.replies.empty():
            self.replies.get_nowait()
        self.send(name, *values)
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            self.check()
            try:
                msg = self.replies.get(timeout=0.05)
            except queue.Empty:
                continue
            if msg[0] == reply:
                return msg[1]
        raise Stopped(f"no answer to {name}")

    def drive(self, tx, ty, speed):
        """Straight line to a point while holding heading 0. The base can move sideways."""
        while True:
            self.check()
            x, y, yaw = self.pose
            ex, ey = tx - x, ty - y
            d = math.hypot(ex, ey)
            if d < 0.008 and abs(yaw) < 0.02:
                break
            v = min(speed, max(0.03, 1.2 * d)) if d > 1e-6 else 0.0
            wx, wy = (v * ex / d, v * ey / d) if d > 1e-6 else (0.0, 0.0)
            c, s = math.cos(yaw), math.sin(yaw)
            self.send("V", c * wx + s * wy, -s * wx + c * wy, max(-0.3, min(0.3, -1.5 * yaw)))
            time.sleep(0.02)
        self.send("V", 0.0, 0.0, 0.0)
        time.sleep(0.25)      # the controller refuses tools until the wheels have stopped

    def capture(self):
        n = self.get_parameter("lights").value
        out = []
        for k in range(n):
            while not self.images.empty():
                self.images.get_nowait()
            self.send("FLASH", k)                        # fires the strip and the camera together
            try:
                out.append(self.images.get(timeout=0.5))
            except queue.Empty as e:
                raise Stopped("camera gave no picture") from e
        h, w = out[0].shape
        x, y, _ = self.pose
        return round((x + HOOD_X) / CELL) - w // 2, round(y / CELL) - h // 2, out

    def scan(self, _x, _y, nx=31, ny=57):
        """The laser line spans the carriage. Each reply is one row of heights in mm."""
        rows = []
        for i in range(nx):
            r = self.ask("ROW", 3.0, "SCAN", i)
            if len(r) != ny:
                raise Stopped("laser row has the wrong length")
            rows.append(r)
        return np.array(rows, dtype=np.float32).T

    def tool(self, name, d):
        h, w = d.depth.shape
        at = lambda j, i: ((i - w // 2) * CELL, (j - h // 2) * CELL)
        if name == "tamper":
            blows = self.get_parameter("blows").value
            for j, i in d.plates:
                x, y = at(min(j, h - 1), min(i, w - 1))
                self.ask("OK", 10.0, "TAMP", x, y, blows)
            return
        for j, i in np.argwhere(d.depth > 0):
            x, y = at(j, i)
            ml = float(d.depth[j, i]) * 0.1 if name == "nozzle" else 0.0
            self.ask("OK", 5.0, {"brush": "BRUSH", "mist": "MIST", "nozzle": "FILL"}[name], x, y, ml)

    def run(self):
        s = Settings(**{k: self.get_parameter(k).value for k in vars(Settings())})
        job, result = mission(s), None
        try:
            while True:
                cmd = job.send(result)
                result = None
                self.check()
                if cmd[0] == "drive":
                    self.drive(*cmd[1:])
                elif cmd[0] == "capture":
                    result = self.capture()
                elif cmd[0] == "scan":
                    result = self.scan(*cmd[1:])
                elif cmd[0] == "tool":
                    self.tool(*cmd[1:])
                elif cmd[0] == "roller":
                    self.ask("OK", 6.0, "ROLLER", cmd[1])
                elif cmd[0] == "say":
                    self.say(cmd[1])
        except StopIteration as e:
            self.show(e.value["marks"])
            self.say(f"finished: {e.value['filled']} filled, {e.value['skipped']} false alarms")
        except Stopped as e:
            self.say(f"halted: {e}")
        finally:
            self.send("STOP")

    def say(self, text):
        self.get_logger().info(text)
        self.status.publish(String(data=text))

    def show(self, marks):
        out = MarkerArray()
        for n, m in enumerate(marks):
            x0, x1, y0, y1 = m.box
            k = Marker()
            k.header.frame_id, k.ns, k.id, k.type = "pitch", m.kind, n, Marker.CUBE
            k.pose.position.x, k.pose.position.y = m.x, m.y
            k.pose.orientation.w = 1.0
            k.scale.x, k.scale.y, k.scale.z = (x1 - x0 + 1) * CELL, (y1 - y0 + 1) * CELL, 0.005
            k.color.r, k.color.a = 1.0, 0.6
            out.markers.append(k)
        self.marks.publish(out)


def main():
    rclpy.init()
    node = RobotNode()
    ex = MultiThreadedExecutor()
    ex.add_node(node)
    try:
        ex.spin()
    except KeyboardInterrupt:
        pass
    finally:
        node.halt.set()
        node.send("STOP")
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == "__main__":
    main()
