---
title: Rice Right
status: finished
started: 2026-09
finished: 2026-11
role: Ideation, storyboards, user survey, LCD and main firmware
tags: [dtep, arduino, load-cell, 3d-printing]
summary: A small scale that weighs your rice and pumps in exactly the right amount of water.
built: Wrote the main firmware, a state machine with four rice modes, and the LCD that shows when it's filling and when it's done.
parts: [Arduino Uno, Load cell + HX711, Water pump, Grove RGB LCD, 3D-printed case]
cover: /assets/img/riceright/load-cell.jpg
---

A project for Aalto's DTEP course (Design Thinking and Electronic Prototyping),
built by Team 08, a team of three: me, Violet Nevalainen and George Tsonev.

## Why

Getting the water right is annoying, and different rice and tastes need
different ratios. Expensive rice cookers already do this; Rice Right is a
small, cheap add-on that works with any pot or cooker you already own.

## How it works

Put the rice in the bowl, pick a mode, press start. The pump adds water until
the scale hits the target weight. The LCD backlight shows the state: blue while
filling, green when done.

Arduino Uno, load cell + HX711, water pump, Grove RGB LCD, 3D-printed case.

## My part

Ideation, storyboards, the user survey, the LCD and the main firmware, and the
video shoot.
