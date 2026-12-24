---
layout: page
title: About
permalink: /about/
---

I'm **Duc Manh Nguyen**, also known as **Mike The Machine**, a BSc student in Digital Systems and Design at
Aalto University in Finland. I like working close to the hardware: getting
boards talking, figuring out how a circuit works, and making machines move.

## Studies

- BSc, Digital Systems and Design — Aalto University, Finland
- Member of the AS guild
- Robot policy maker at the Aalto Robotics Club (AROC): I train the control
  policies that make robots move, using reinforcement learning

## Interests

- Embedded systems and ESP32
- Hardware and circuit reverse-engineering
- Robotics
- Linux
- Lab instrumentation

## The six Mikes

The characters on the home page are all me:
{% for m in site.data.mikes %}
- **{{ m.name }}**: {{ m.origin }}
{%- endfor %}

## What I'm looking for

I'm heading toward **automation and embedded control**, with
**communications and DSP** as a second interest. I'm interested in
internships, research assistant roles and projects in those areas —
feel free to get in touch.

{% include links.html %}
