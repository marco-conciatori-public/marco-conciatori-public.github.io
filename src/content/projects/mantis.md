---
title: Mantis
tagline: A small robot I rebuilt and programmed. It looks for targets on its own, stops before obstacles and takes spoken commands.
summary: My first robotics project, a small mobile robot I built and programmed to explore AI and robotics. It looks for targets on its own, stops before obstacles all around it, and takes spoken commands, answering out loud or acting on them. It can also be driven from a smartphone or a VR headset.
stack: [ROS 2, Python, C++, YOLO]
demo: robot-arm
order: 1
featured: true
links:
  site: https://marco-conciatori-public.github.io/mantis/
  code: https://github.com/marco-conciatori-public/yahboom_rdk_x3_robot
image: ./mantis.jpg
imageAlt: The Mantis robot, a four-wheeled platform with a green aluminium frame, a robotic arm with a gripper, a camera on top and a round speaker at the front.
---

It started as a Yahboom RDK X3 kit; I rebuilt both the hardware and the software. The robot now has a larger mecanum-wheel chassis, a 6-DoF arm, lidar, a camera and a microphone array that tells which direction a sound comes from. The YOLO object detector runs on the RDK X3's own neural accelerator in about 0.2 seconds per image (it took over 20 seconds on the processor), fast enough for the robot to follow a target while moving. A Jetson Nano drives the arm and handles spoken commands through Google's Gemini API, and a small touch screen shows the state of the robot.

The project site has videos of each capability, the full list of changes, and a step-by-step guide to building the robot from scratch.
