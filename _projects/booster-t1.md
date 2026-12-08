---
title: Booster T1 Humanoid
status: in-progress
started: 2026-09
finished:
role: Hardware repair, hand integration, control code
tags: [robotics, humanoid, embedded]
summary: Keeping AROC's donated Booster T1 humanoid running and training it to copy a human in real time, like Real Steel.
built: Designed a custom wrist, mounted the first donated hand and wrote its control code. Trained a whole-body policy in MuJoCo that ran on the real robot.
parts: [Booster T1 humanoid, Donated robotic hand, Custom wrist (my design), Rokoko Smartsuit, MuJoCo, Isaac Lab, RTX 5090]
cover: /assets/img/booster-t1/fight1.jpg
---

## Goal

Live teleoperation of a Booster T1 humanoid robot donated to the Aalto
Robotics Club (AROC).

## What I've done

- **Repairs:** fixed many broken joints to keep the robot running.
- **Robotic hand:** integrating a donated robotic hand — designed and built a
  custom wrist, mounted the first hand, and wrote the hand control code.
- **Simulation:** built an Isaac Lab training setup for the T1, then moved
  training to MuJoCo so it could run without an RTX GPU.
- **"Follow me" policy:** trained one whole-body policy that makes the
  simulated T1 (we call her Lindy) copy human motion while keeping her
  balance. It started on a CPU and moved to an RTX 5090 workstation.

## Training Lindy

The policy learns from motion-capture clips of people fighting, dancing and
running. Every few hundred training rounds it takes an exam on clips it has
never seen: did the robot stay on its feet, and how closely did its joints
match the human?

<video controls muted loop playsinline preload="none" poster="/assets/img/booster-t1/fight1.jpg" src="/assets/video/booster-t1/fight1.mp4"></video>

![Held-out exam score over training](/assets/img/booster-t1/training_progress.svg)

The best version so far (round 133,750) stayed up on 23 of 23 unseen clips
and matched the motion accurately on 20 of them. I cross-checked it in a
second physics engine, Isaac Lab, and it was the best there too. That matters
because a policy that only works in one simulator usually fails on the real
robot.

<video controls muted loop playsinline preload="none" poster="/assets/img/booster-t1/dance2.jpg" src="/assets/video/booster-t1/dance2.mp4"></video>

<video controls muted loop playsinline preload="none" poster="/assets/img/booster-t1/run2.jpg" src="/assets/video/booster-t1/run2.mp4"></video>

Motion clips: LAFAN1 dataset by Ubisoft La Forge.

## Current status

One hand is mounted and controllable. A boxing policy trained in MuJoCo ran
on the real T1 for 26 seconds without falling, the first proof that our
simulation training transfers to hardware. Next: the second hand, recording
my own moves in the Rokoko suit, and live teleoperation.

## Team

Me and Justus as the active members.
