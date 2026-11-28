# Editing the site

Notes for keeping the site up to date: adding log entries and projects, the
home page, play mode internals and the file map. The short version for visitors
is the README.

A static Jekyll site for GitHub Pages. No plugins. The inner pages are plain HTML
with one stylesheet (`assets/css/site.css`). The home page adds six playable
Mikes, a full-screen "Choose your Mike" select and a gig board of projects
(vanilla JS + `<canvas>`, see "Home page" below).

The look borrows the *style* of the Cyberpunk: Edgerunners site (heavy condensed
uppercase, chamfered outlined boxes, hazard-stripe seams, solid colour slabs, a
diagonal wipe) but none of its assets or colours: the colours are your own purple
to dark blue range from `_data/mikes.yml`. Dark by default; the square button at
the right of the header switches to a light theme (saved in `localStorage`,
`site.theme`).

> Don't rename the stylesheet to `style.css`: GitHub Pages' default theme
> generates its own `assets/css/style.css` and would overwrite it.

## Publish it

1. Create a GitHub repo named exactly `<username>.github.io`.
2. Push the contents of this folder to its `main` branch.
3. In the repo: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   branch `main`, folder `/ (root)`.
4. The site appears at `https://<username>.github.io` after a minute or two.

Before publishing, fill in your links in `_config.yml` (`links:` — GitHub,
LinkedIn, email, CV). They appear in the header on every page and as buttons in
the footer. Any link left empty is hidden on the live site; while you preview with
`jekyll serve` it shows as a grey crossed-out placeholder so you can see where it
goes. For the resume, put the PDF at `assets/cv.pdf` and set `cv: /assets/cv.pdf`.

## Add a log entry

Create one file in `_logs/`, named `YYYY-MM-DD-short-name.md`:

```markdown
---
title: Custom wrist mounted
date: 2026-11-26
project: booster-t1
---

A few sentences about what happened.

![Optional photo](/assets/img/booster-t1/wrist.jpg)

[Optional video](https://youtube.com/...)
```

`project` must be the **file name** of a project in `_projects/` without `.md`
(e.g. `booster-t1` for `_projects/booster-t1.md`).

Add `milestone: true` to the front matter for a big step; it gets a larger
solder pad on the timeline.

Commit and push. The entry appears on the project's page, on `/log/`, and (if
it's among the 5 newest) on the home page.

## Add a project

Create one file in `_projects/`, e.g. `_projects/my-project.md`. Its page will be
at `/projects/my-project/`.

```markdown
---
title: My Project
status: in-progress        # in-progress or finished
started: 2026-12           # YYYY-MM
finished:                  # YYYY-MM, leave empty while in progress
role: What I did
tags: [embedded, esp32]
summary: One sentence shown on the home page card.
built: One concrete line - what you actually built or fixed.   # optional, shown on the card
parts: [Arduino Uno, Load cell + HX711]   # optional: "Parts & tools" on the page and the back of the card
cover: /assets/img/my-project/cover.jpg   # optional
---

Longer description: goal, what I did, current status. Markdown.
```

`built:` is the line a recruiter looks for: start with a verb and name the
real thing ("Designed a custom wrist and wrote its control code"). Leave it out
until there is something concrete to say; the card simply skips it.

To mark a project done, change `status: finished` and fill in `finished:`.
It moves to the Completed section automatically.

Part numbers (PRJ-001, PRJ-002…) are generated from the `started` dates, oldest
first. Adding a project with an earlier start date renumbers the later ones.

## Home page

The home page (`index.html`, `game: true` in its front matter) has four parts:

1. **Hero** (full width, one screen): the big name with all six Mikes standing
   on its letters, each looping idle → ability, out of step with each other. The
   robot and the arm stand next to their Mikes. Click a Mike (or "Choose your
   Mike") to pick him: a purple wedge wipes across, Mike jumps out of the hero
   and lands in the card, and the card's shutters open (about 1 s). Between the
   hero and the select, a second wedge slides across as you scroll.
2. **Choose your Mike** (full screen, snaps into place): the notched card fills
   the viewport. Count and keys top left, stats top right, the big Mike in the
   middle (scaled to the screen height, whole pixels, looping his ability), the
   ability and name bottom left, and one "Story & skill" panel bottom right
   (origin, album covers for shoegaze, then the ability, what it does and the
   style). The faces run along the bottom edge; "Walk as …" sits in the bottom
   notch. Below 1000px (phones, tablets) there's no snapping, and the card
   is at least one screen tall and grows with its content (no scroll box inside the
   page, which play mode needs). On phones (760px and narrower) the order is
   Mike, name, faces, story & skill, stats. On the gig board, each card shows a
   slice of the next one so it's clear you can swipe.
3. **Gig board** (a purple slab): every project is a gig card, in progress
   first, then finished, on a carousel with a "1 of N" pager, chamfered arrows
   and buttons that jump to a group. Each card shows the part number, status,
   summary, how many log entries it has and the latest one. Everything comes
   from `_projects/` and `_logs/`, so it works with 3 projects or 30.
   Every card is a normal link.
4. **Latest from the log**: the five newest entries.

On every screen, the whole page is also a small platformer level (see Play mode
below).

- Mike texts (name, colour, ability, style, stats 0-10, origin story, and for
  shoegaze the albums with their colour and cover): `_data/mikes.yml`. Edit them
  there; no code changes needed. The order in the file is the order on the card
  and on the hero. `speed` also sets how fast that Mike walks. Album titles that
  appear in the origin text are shown in the album's colour, with the covers (in
  `assets/img/shoegaze/`) underneath. The About page lists all six origins too.
- Sprites: `assets/sprites/sprites.json` plus PNG strips, generated by
  `tools/make_sprites.py`.
- Card keys: ←/→ or A/D switch Mike, Enter walks. Swipe on phones. A live
  region reads out the new Mike.
- The choice of Mike is remembered in `localStorage` (`mike.form`).
- With reduced motion turned on, nothing moves on its own: no wipe (the button
  just jumps to the select), no idle or ability loops, no shutters. Play mode
  still works when you start it.

## Play mode

"Walk as …" on the select (or tapping the big Mike) starts it; Esc or the
Exit button ends it and the page scrolls normally again. One canvas lies over
the page with `pointer-events: none`, so every link and button stays clickable,
and the page scrolls to keep Mike in view. Only the existing sprite sheets are
used; platforms, bridges, stairs, glow lines, bubbles and the HUD are code and
CSS. The HUD is one small dark bar in the bottom-left corner (stories heard,
Exit); on touch screens it sits top right, under the header.

**Keys** (only taken while playing): ←/→ or A/D walk, Space jump, S or ↓ drop
down through a one-way platform, X skill, E talk / switch / open, Esc exit.

**Touch** (phones, tablets, and any window under 1000px): buttons along the
bottom, ◀ ▼ ▶ on the left thumb and X E ▲ on the right. Hold ◀ ▶ to walk; the
others act on each tap, and several fingers work at once (hold ▶, tap ▲).

**Phones and tablets (under 1000px).** The world is scaled down: `SMALL_JUMP`
(132px, in `level.js`) instead of 176, Mike drawn at 64px instead of 128, and
every other distance and speed in `level.js` scales with it (`U`), so the feel
is the same. Everything that's solid on desktop is one-way here (the one-column
layout stacks things too close for head room). There are no side margins, so
the ladders run up the right edge of the content: the hero, the select (over
the card's edge), the gig board and the log (`.lv-small-ladder`, phones only),
plus two steps up the wedge band. The hidden (Sleepless) shortcuts run up the
left edge. There's no bridge gap below 1000px (no room), so Hardware Mike's X is
always the text effect there. To check a layout, in development run
`MikeLevel.dev.fromHomes()` in the console while playing: it lists, for each
home, the homes, gig cards and log entries a plain-jumping Mike can't reach
(all empty = fine).

**Mikes at home.** Every Mike you're not playing stands idle at his home spot
(`home:` in `_data/mikes.yml`, a `data-spot` id on the page). Walk up to one:
"E: Talk" shows his story (`short_origin:`, max ~160 characters), E again
switches to him there. The previous Mike flashes and goes back to his own home.
Opening a bubble counts the story as heard: "Stories 3/6" in the HUD, a check
on the select's faces.

**Skills (X)**: next to a gap or a ledge out of plain reach in front of him,
his movement skill; otherwise a text effect on the nearest line of text (up to
~200px away, measured line by line), on a copy laid over the text (the real
text never changes).

| Mike | Movement | Text |
|---|---|---|
| Hardware | bridges a marked gap (up to 400px) | short circuit, then lights up |
| Robotic | robot crouches; jump next to it for 2.5× height | mirrors |
| 3D Print | prints 4 steps for 10 s | slices into strips |
| Automation | the arm comes up out of the platform at his feet and lifts him up to 3× height; it stays put, then sinks away | conveyor: the line slides ~40px and back |
| Sleepless | shows hidden ledges within 400px for 8 s | scrolls like a feed |
| Shoegaze | next jump 2× height, longer | ripple |

The Automation arm is hidden until X. With nothing to lift he still shows it
off, but never for a text effect.

**THE MACHINE.** Hear all six stories ("Stories 6/6") and THE MACHINE stands on
the name: talk to him with E, E again to switch. He cycles through every Mike's
look and picks the skill himself: a bridge at a gap, the arm for a high ledge,
the hidden ledges nearby, and a random one of the six text effects next to
text. He also joins the character select as a seventh face ("7 of 7"), where he
turns into the next Mike each time he loops his ability, and "Walk as The
Machine" starts play mode as him. His name, colour, skill text, stats and line
are in `_data/machine.yml`. Progress is
kept in `localStorage` (`mike.heard`); clear it to start over.

**Platforms** are page elements with `data-platform` (rebuilt from their
positions on load, resize, font load and layout changes). None of them is drawn
as a bar: near Mike, the canvas draws walkable top edges as a thin glowing line
in his colour that fades out by ~300px.

- `data-platform` solid: you can stand on it and bump your head under it.
- `"oneway"`: jump up through it; S or ↓ drops through.
- `"hidden"`: only there while Sleepless Mike shows it (one shortcut per section).
- `data-gap` marks where Hardware Mike can build a bridge; `data-skill` marks
  the ledge at its far end (only reachable with a skill).

The project cards are climbed on their own lines: the card top, the line under
"what I built" and the footer line are one-way platforms, with a floor under the
board. The few extra ledges (hero ladders, the select rails, hidden shortcuts)
are invisible elements in `index.html`, placed in `assets/css/level.css`.
`JUMP_HEIGHT` at the top of `assets/js/level.js` sets the jump; everything else
follows it.

**Debug overlay** (only with `bundle exec jekyll serve`): press the backtick key
while playing. It outlines every walkable edge (solid purple, one-way blue,
skill-only yellow, hidden red), marks the homes, draws the jump arc, and
crosses out anything a plain jump can't reach. The console also gets a report;
`MikeLevel.dev.check()` prints it again.

## Images

Put images under `assets/img/<project-name>/` and reference them with a
leading slash, e.g. `/assets/img/booster-t1/cover.jpg`.

## Preview locally (optional)

Needs Ruby (on Windows: RubyInstaller with DevKit). Then:

```
bundle install
bundle exec jekyll serve
```

and open http://localhost:4000.

## Files

| Path | What it is |
|---|---|
| `_config.yml` | Site name, intro line, links, collection settings |
| `_projects/` | One file per project |
| `_logs/` | One file per log entry |
| `index.html`, `log.html`, `about.md` | The Home, Log and About pages |
| `_layouts/` | Page templates (`default`, `page`, `project`) |
| `_includes/` | Reusable pieces: header (`topbar.html`), footer (`footer.html`), link helper (`ext-link.html`), project rows, card, part number, status, tags, timeline, links |
| `assets/css/site.css` | The site stylesheet: dark theme (plus the light one), header, footer, buttons, seams, inner pages. Fonts from Google Fonts: Big Shoulders Display, Chakra Petch, Schibsted Grotesk |
| `assets/js/site.js` | The light/dark toggle in the header (every page) |
| `assets/css/game.css`, `assets/js/game.js` | Home page: hero Mikes, the wipe, the full-screen select and the gig board (only loaded on the home page) |
| `assets/css/level.css`, `assets/js/level.js` | Play mode: platforms, physics, talking and switching, skills, THE MACHINE, HUD, touch buttons, debug overlay (home page, every screen size) |
| `_data/mikes.yml` | The six Mikes: texts, stats, home spots and short stories |
| `_data/machine.yml` | THE MACHINE, the seventh form in play mode once all six stories are heard |
| `assets/img/shoegaze/` | Album covers shown on the shoegaze Mike's card |
| `assets/sprites/` | Sprite sheets and `sprites.json` |
| `tools/make_sprites.py` | Generates the sprites (Python + Pillow, not needed to build the site) |
