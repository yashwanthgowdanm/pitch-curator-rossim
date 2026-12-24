from glob import glob

from setuptools import setup

name = "pitch_curator"
setup(
    name=name, version="0.1.0", packages=[name],
    data_files=[
        ("share/ament_index/resource_index/packages", [f"resource/{name}"]),
        (f"share/{name}", ["package.xml"]),
        (f"share/{name}/launch", glob("launch/*.py")),
        (f"share/{name}/config", glob("config/*.yaml")),
        (f"share/{name}/urdf", glob("urdf/*.urdf")),
    ],
    install_requires=["setuptools"], zip_safe=True, license="MIT",
    entry_points={"console_scripts": ["robot = pitch_curator.robot_node:main"]},
)
