# Mike — base sprite

**Approved base:** `mike.png` (= `mike-v3.png`), 64×64, transparent, side view facing right.

To use it with a new Sprite Fusion account, send this file as the input image
(`data_url` or `create_upload`) — old-account asset ids won't work there.

## Versions

| File | Old-account asset id | Notes |
|---|---|---|
| mike-v1.png | d3c767b5-138c-49f4-b154-a14e72b27924 | 3/4 view, glasses, tan hoodie — rejected |
| mike-v2.png | 3c6a05ce-aba7-481a-b569-cd856e37e5c3 | mullet, black hoodie, slightly angled |
| **mike-v3.png** | 41f6f3c3-e8da-46dc-9381-cdfe0b9da444 | **approved** — shaggy mop, bangs to eye, mullet |
| mike-v4.png | a9dd58c8-7a33-4456-9aed-278c4b1e7b84 | stronger East Asian features — not chosen |

All tagged `mike-game` in the old account.

## Prompt that made v3 (generate_sprites, size 64, count 1, no palette)

> Young slim guy seen exactly from the side in profile, facing right, nose pointing right,
> only one eye visible, full body standing with feet at the bottom. Thick messy black mop
> haircut: heavy shaggy bangs falling over his forehead down to his eye, hair covering his
> ear, longer mullet at the back reaching the nape of his neck. Light-tan skin. Plain black
> hoodie, dark gray pants, white sneakers. Relaxed, friendly. Simple readable game character
> with a dark outline.

## Generator

`py tools/make_sprites.py` rebuilds everything from `mike.png` (Python 3 + Pillow).
Step 1 output: `mike-right.png` (copy; the base already faces right), `palette.txt`,
`hoodie-mask-preview.png` (hoodie = near-black pixels on rows 23–41; hair is rows 0–22).
Step 2 output: `assets/sprites/<form>/base.png` for the six forms + `assets/sprites/forms-contact-sheet.png`.
Props are ASCII stamps in the script (`draw_*` functions); sleepless redraws the near
forearm (`PHONE_ARM`) on top of `NO_NEAR_ARM`. `build_form(..., opts)` poses the props for
ability frames (jab, arms, flare, blade, mug, reach, strum).

Step 3 (animations): each frame = the still cut into layers (`Rig`: legs from the base
sprite, body, head, free near arm) moved by whole pixels via `Pose` (body/head dy, foot
dx + lift, squash/tuck = delete straight shin rows, arm row-shear, hips). Legs start at
row 42, right under the hoodie hem (incl. the pants behind the near hand), so the whole leg
moves. The head and hair stay locked to the body (no hair lag; the user didn't like it).
Jump legs move rigidly (no row shear). Hardware ability lifts the iron to chest height on a
bent arm (`raise_fist`) with solder sparks falling from the tip (a hip-level forward jab read
wrong). MIRROR LINK: Mike and the mirror-bot play the same arms-up pose frame for frame
(`MIRROR_LINK` table, no FX arcs or projectiles; the user rejected a bot punch). Walk/jump/ability poses are the tables `WALK_A`, `MIKE_JUMP`,
`BOT_JUMP`, `mike_ability`, `ARM_ATTACK`. The mirror-bot's legs are redrawn per pose
(`bot_leg`). `check_baseline` fails the run if a non-jump frame leaves the ground (the far
shoe rests on row 61 in the still, the near one on 62). Review sheet:
`assets/sprites/animations-contact-sheet.png`.
Step 4: `assets/sprites/<form>/<anim>.png` (+ `<form>/companion/<anim>.png`),
`assets/sprites/sprites.json` (companions as `robotic-companion`, `automation-companion`),
`assets/sprites/preview.html` (manifest embedded so it also opens from disk; images need a
server: launch config `sprites` → http://localhost:8765/preview.html).

Tweaks (2026-11-28): 1 px `#4a4560` rim inside the back/crown edge of the hair (hood on
sleepless) via `add_back_rim`; contact sheets render on the game background `#0d0b12`;
shoegaze head down 2 px + fringe block 1 px more; guitar = the user's own 12×30 pixel
guitar (`GUITAR_ART`), turned 60° with a hard-edged rotation (8× nearest, majority per
block, outline redrawn) so body and neck share one ~30° axis, body recolored cream
for contrast on the blue hoodie (original blue noted in `GUITAR_COLORS`);
iron +3 px with a 2 px `#fdf4ff` tip; visors `#93c5fd`; arm base stripes `#9b93b0`.
Diagonal parts use exact pixel slopes (1:2, 1:3, level) so they don't look bent.

Companions (drawn from shapes in code, `draw_mirror_bot` / `draw_robot_arm`):
- robotic → **mirror-bot**: light gray, violet joints, glowing visor, ~2/3 Mike's height,
  same animation set as Mike so the game can replay his moves with a delay.
  Ability MIRROR LINK = both arms up in a commanding pose.
- automation → **robot-arm**: 6-axis industrial arm on a round base, dark blue + gray.
  Ability SET & FORGET = Mike sips coffee while the arm attacks.
Output: `assets/sprites/<form>/companion/base.png`, `assets/sprites/companions-contact-sheet.png`.

## Plan (from the brief)

- Six forms built from this base, only hoodie/accessories/props change:
  hardware #a78bfa · robotic #8b5cf6 · print #6d5ff0 · automation #4f6bed ·
  sleepless black hood-up · shoegaze #2547a8
- Approach: Sprite Fusion for base + portraits; animation frames, sheets,
  `sprites.json` and `preview.html` hand-built (no credits).
- Next step: hardware form fully (idle 4, walk 6, jump 4, SOLDER STRIKE 6–8, portrait),
  then get approval before the other five.
