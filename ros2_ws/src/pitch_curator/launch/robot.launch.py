from pathlib import Path

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    share = Path(get_package_share_directory("pitch_curator"))
    return LaunchDescription([
        Node(package="robot_state_publisher", executable="robot_state_publisher",
             parameters=[{"robot_description": (share / "urdf/pitch_curator.urdf").read_text()}]),
        Node(package="pitch_curator", executable="robot", name="pitch_curator", output="screen",
             parameters=[str(share / "config/robot.yaml")]),
    ])
