/* Play mode: the whole home page as a small platformer level, on every screen size.
   "Walk as …" on the character select starts it; Esc or the Exit button ends it.
   Below 1000px (phones, tablets) the world is scaled down (U < 1: smaller Mike, lower
   jumps, slower walk, same feel) and touch buttons appear at the bottom of the screen.

   - The platforms are page elements marked with data-platform (see index.html). Their top
     edges are read with getBoundingClientRect, in page coordinates, and rebuilt on load,
     resize, font load and layout changes. The extra platform elements are invisible; the
     canvas draws walkable edges near Mike as thin glowing lines in his colour.
   - One canvas overlay (fixed, pointer-events: none) draws the Mikes and the effects, so
     every link and button stays clickable. The page scrolls to keep Mike in view.
   - Only the existing sprite sheets are used (idle, walk, jump, ability per form, plus the
     robot and the arm). Lines, bridges, stairs, bubbles and the HUD are code or CSS.
   - X: a movement shortcut when there is one in front of him, otherwise a text effect on
     the nearest line of text. E: talk to a Mike, switch to him, open a link.
   - Hear all six stories and THE MACHINE joins as a seventh form (_data/machine.yml).
   Mike texts and homes come from _data/mikes.yml through #game-data.
   Uses window.MikeHome from game.js. */
(function () {
  'use strict';

  var H = window.MikeHome;
  if (!H || !window.requestAnimationFrame || !window.Map) return;

  var root = document.documentElement;
  var DATA = H.data || {};
  var BY = H.byId;
  var MC = DATA.machine || {};
  var MACHINE = 'machine';
  var DEV = !!DATA.dev;
  var mqDesk = window.matchMedia('(min-width: 1000px)');
  // touch buttons: phones and tablets, and any window too narrow for the desktop layout
  var mqTouch = window.matchMedia('(pointer: coarse)');
  function touchUI() { return mqTouch.matches || !mqDesk.matches; }

  /* ================= tuning: everything follows JUMP_HEIGHT ================= */
  // U scales the whole world: 1 on desktop; below 1000px the jump is SMALL_JUMP px and
  // every other distance and speed shrinks with it (the timing stays the same).
  var DESK_JUMP = 176;                 // px. Mike's plain jump on desktop.
  var SMALL_JUMP = 132;                // px. On phones: about twice the height of the 64 px Mike.
  var U = 1, SPRITE = 2;               // SPRITE: CSS px per sprite pixel (64 px Mike on phones, like the hero)
  var JUMP_HEIGHT, G, JUMP_V, PLAIN_REACH, STAIR_W, BRIDGE_MAX, REVEAL_R, BODY_H, HALF_W, GLOW_R, TEXT_R, TEXT_DY;
  function vFor(h) { return Math.sqrt(2 * G * h); }
  var BOOST = 2.5;                     // robotic: jump off the crouching robot
  var AMP = 2;                         // shoegaze: the next jump after Wall of Sound
  var LIFT = 3;                        // automation: the arm lifts this far
  var STAIR_RISE = 0.55, STAIRS_T = 10; // print: 4 steps, 10 s
  var REVEAL_T = 8;                    // sleepless: seconds
  var ARM_UP = 0.15;                   // the arm rises out of / sinks into the platform
  var STEP = 1 / 60;
  function tune() {
    JUMP_HEIGHT = mqDesk.matches ? DESK_JUMP : SMALL_JUMP;
    U = JUMP_HEIGHT / DESK_JUMP;
    SPRITE = mqDesk.matches ? 2 : 1;
    G = 2300 * U;                      // gravity, px/s²
    JUMP_V = vFor(JUMP_HEIGHT);
    PLAIN_REACH = 0.95 * JUMP_HEIGHT;  // anything higher needs a skill
    STAIR_W = 64 * U;                  // print: width of a step
    BRIDGE_MAX = 400 * U;              // hardware: longest bridge
    REVEAL_R = 400 * U;                // sleepless: radius
    BODY_H = 56 * SPRITE; HALF_W = 7 * SPRITE; // Mike's collision box (feet at y), the size he's drawn
    GLOW_R = 300 * U;                  // walkable edges show within this distance of Mike
    TEXT_R = 200 * U; TEXT_DY = 120 * U; // text effects: how far a line of text may be
    root.style.setProperty('--jh', JUMP_HEIGHT + 'px');
  }
  tune();
  root.classList.add('has-level');

  var reduced = H.reduced();
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', function (e) { reduced = e.matches; });

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function docW() { return Math.max(document.documentElement.scrollWidth, document.body.scrollWidth); }
  function docH() { return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight); }
  function gapX(x, p) { return x < p.x1 ? p.x1 - x : x > p.x2 ? x - p.x2 : 0; }
  function ivDist(a, b) { return Math.max(0, b.x1 - a.x2, a.x1 - b.x2); }
  function forms() { return H.forms(); }
  // name, colour and story of a form, THE MACHINE included
  function info(f) {
    if (f === MACHINE) return { name: MC.title || 'The Machine', color: MC.color || '#c4b5fd', short_origin: MC.text || '' };
    return BY[f] || null;
  }
  function walkSpeed(f) {
    var st = f === MACHINE ? MC.stats : BY[f] && BY[f].stats, s = st ? st.speed : null;
    return (226 + 8 * (s == null ? 5 : s)) * U;
  }
  function colorOf(f) { var i = info(f); return (i && i.color) || '#a78bfa'; }
  function rgb(hex) { var n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function mix(hex, t) { var c = rgb(hex); return c.map(function (v) { return Math.round(v + (255 - v) * t); }); }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a.toFixed(3) + ')'; }

  /* ================= saved progress: the stories heard ================= */
  var heard = H.loadList('mike.heard');
  function heardCount() { return forms().filter(function (f) { return heard.indexOf(f) >= 0; }).length; }
  function machineOpen() { return heardCount() === forms().length; }
  function markHeard(f) {
    if (!BY[f] || heard.indexOf(f) >= 0) return;
    heard.push(f);
    H.saveList('mike.heard', heard);
    H.markPortraits();
    hud();
    if (machineOpen() && machineP) {
      // all six heard: THE MACHINE shows up on the name
      if (!reduced) flashes.push({ g: forms()[0], x: (machineP.x1 + machineP.x2) / 2, y: machineP.y, t: -0.2, dur: 0.7, appear: true });
      live.textContent += ' All six stories heard: THE MACHINE now stands on the name at the top. Talk to him to switch.';
    }
  }

  /* ================= the overlay, the layer for labels, the HUD ================= */
  function make(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; (parent || document.body).appendChild(e); return e; }
  var canvas = make('canvas', 'lv-canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  var ctx = canvas.getContext('2d');
  var layer = make('div', 'lv-layer');
  layer.setAttribute('aria-hidden', 'true');
  var promptE = make('div', 'lv-prompt', layer); promptE.hidden = true;
  var promptX = make('div', 'lv-prompt', layer); promptX.hidden = true;
  var bubble = make('div', 'lv-bubble', layer); bubble.hidden = true;
  var live = make('p', 'vh');
  live.setAttribute('aria-live', 'polite');

  var hudEl = make('div', 'lv-hud');
  hudEl.hidden = true;
  hudEl.setAttribute('role', 'region');
  hudEl.setAttribute('aria-label', 'Play mode');
  var keysEl = make('p', 'lv-keys', hudEl);
  var hudRow = make('div', 'lv-hud-row', hudEl);
  var storiesEl = make('p', 'lv-count', hudRow);
  var exitBtn = make('button', 'lv-exit', hudRow);
  exitBtn.type = 'button';
  exitBtn.addEventListener('click', function () { stop(); });
  // the words follow the controls: keys on desktop, the buttons on touch screens
  function hudWords() {
    var t = touchUI();
    hudEl.classList.toggle('is-touch', t);
    keysEl.textContent = t ? '◀ ▶ walk · ▲ jump · ▼ drop down · X skill · E talk / open'
      : '← → walk · Space jump · S or ↓ drop down · X skill · E talk / open · Esc exit';
    exitBtn.textContent = t ? 'Exit' : 'Exit · Esc';
  }

  /* ================= touch buttons ================= */
  // ◀ ▶ walk while held; ▲ jump, ▼ drop down, X skill, E talk / open on each tap.
  // Several fingers at once work (hold ▶ and tap ▲). Screen readers use the keys instead.
  var pad = make('div', 'lv-pad');
  pad.hidden = true;
  pad.setAttribute('aria-hidden', 'true');
  var padMove = make('div', 'lv-pad-group', pad), padAct = make('div', 'lv-pad-group', pad);
  function padBtn(group, label, act, cls) {
    var b = make('button', 'lv-pad-btn' + (cls ? ' ' + cls : ''), group);
    b.type = 'button';
    b.tabIndex = -1;
    b.textContent = label;
    b.setAttribute('data-act', act);
    return b;
  }
  padBtn(padMove, '◀', 'left');
  padBtn(padMove, '▼', 'drop');
  padBtn(padMove, '▶', 'right');
  padBtn(padAct, 'X', 'skill');
  padBtn(padAct, 'E', 'interact');
  padBtn(padAct, '▲', 'jump', 'is-jump');
  var held = {};                       // pointerId → 'left' | 'right'
  function padDown(e) {
    var b = e.target.closest && e.target.closest('[data-act]');
    if (!b || !on) return;
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch (err) { /* old browsers */ }
    b.classList.add('is-down');
    var a = b.getAttribute('data-act');
    if (a === 'left' || a === 'right') { held[e.pointerId] = a; keys[a] = true; }
    else pressed[a] = true;
  }
  function padUp(e) {
    var b = e.target.closest && e.target.closest('[data-act]');
    if (b) b.classList.remove('is-down');
    var a = held[e.pointerId];
    if (!a) return;
    delete held[e.pointerId];
    keys[a] = Object.keys(held).some(function (id) { return held[id] === a; });
  }
  pad.addEventListener('pointerdown', padDown);
  pad.addEventListener('pointerup', padUp);
  pad.addEventListener('pointercancel', padUp);
  pad.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  function padOff() {
    held = {};
    pad.querySelectorAll('.is-down').forEach(function (b) { b.classList.remove('is-down'); });
  }
  function hud() {
    storiesEl.textContent = 'Stories ' + heardCount() + '/' + forms().length;
    storiesEl.classList.toggle('is-done', machineOpen());
    storiesEl.title = machineOpen() ? 'THE MACHINE is on the name' : '';
  }

  /* ================= state ================= */
  var on = false, SPR = null, form = null, clock = 0, debug = false;
  var plats = [], byEl = new Map(), spots = {}, gaps = [], dyn = [], view = null, machineP = null;
  var bridges = new Map();           // gap element → bridge (they last the visit)
  var M = null;
  var keys = { left: false, right: false, down: false };
  var pressed = { jump: false, skill: false, interact: false, drop: false };
  var bot = null, arm = null, history = [], DELAY = 24;
  var bubbleState = null, carry = null;
  var particles = [], flashes = [], hideHome = {}, fx = [], shake = 0;
  var k = 2, S = 1, DPR = 1;

  function newMike(x, y) {
    return {
      x: x, y: y, vy: 0, facing: 1, ground: null, groundEl: null, coyote: 0,
      anim: 'idle', frame: 0, walkT: 0, idleT: 0, jumpT: 0, landT: 0, abilityT: 0,
      dropFrom: null, dropT: 0, skillPath: false, ampT: 0, amp: false, freeze: 0, turnCool: 0,
      safe: null, moved: false, lock: null, dropIn: null
    };
  }

  // which sprite set a form shows right now: THE MACHINE runs through all six
  function lookOf(f, t) {
    if (f !== MACHINE) return f;
    var fs = forms();
    return fs[Math.floor(t / 0.35) % fs.length];
  }
  function playerLook() { return form === MACHINE ? (M.lock || lookOf(MACHINE, clock)) : form; }

  /* ================= platforms, from the page ================= */
  var measure = document.createElement('canvas').getContext('2d');
  // The hero name: stand on the letters, not on the line box.
  function glyphBox(el) {
    var node = el.firstChild;
    if (!node || node.nodeType !== 3) return null;
    var r = document.createRange();
    r.selectNodeContents(node);
    var b = r.getBoundingClientRect();
    var cs = getComputedStyle(el), fs = parseFloat(cs.fontSize) || 100;
    measure.font = cs.fontWeight + ' ' + fs + 'px ' + cs.fontFamily;
    var mm = measure.measureText('H');
    var asc = mm.fontBoundingBoxAscent || fs * 0.9, cap = mm.actualBoundingBoxAscent || fs * 0.7;
    return { left: b.left, right: b.right, top: b.top + (asc - cap), bottom: b.top + asc };
  }
  function clipOf(el) {
    var box = null, a = el.parentElement;
    while (a && a !== document.body) {
      if (a.hasAttribute('data-clip')) {
        var r = a.getBoundingClientRect();
        box = box ? { left: Math.max(box.left, r.left), top: Math.max(box.top, r.top), right: Math.min(box.right, r.right), bottom: Math.min(box.bottom, r.bottom) }
                  : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }
      a = a.parentElement;
    }
    return box;
  }
  function linkOf(el) {
    if (el.matches('.portrait, #press-start, .mcard-arrow')) return null;
    var a = el.closest('a[href]');
    if (a) return a.getAttribute('href').charAt(0) === '#' ? null : a;
    return el.tagName === 'BUTTON' ? el : null;
  }

  function build() {
    var sx = window.pageXOffset, sy = window.pageYOffset;
    var old = byEl;
    plats = []; byEl = new Map(); spots = {}; gaps = []; machineP = null;
    var list = document.querySelectorAll('[data-platform]');
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      var b = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      if (el.getAttribute('data-top') === 'glyph') { var g = glyphBox(el); if (g) b = g; }
      if (el.getAttribute('data-edge') === 'bottom') b = { left: r.left, right: r.right, top: r.bottom - 1, bottom: r.bottom + 1 };
      var c = clipOf(el);
      if (c) {
        if (b.top < c.top - 1 || b.top > c.bottom + 1) continue;
        b.left = Math.max(b.left, c.left);
        b.right = Math.min(b.right, c.right);
      }
      if (b.right - b.left < 8) continue;
      var prev = old.get(el);
      var kind = el.getAttribute('data-platform') || 'solid';
      // phones and tablets: everything stacks close together in one column, so solid things
      // would leave no head room; Mike jumps up through all of them instead
      if (kind === 'solid' && !mqDesk.matches) kind = 'oneway';
      var p = {
        el: el, kind: kind,
        x1: b.left + sx, x2: b.right + sx, y: Math.round(b.top + sy), bottom: b.bottom + sy,
        skill: el.hasAttribute('data-skill'), link: linkOf(el),
        revealUntil: prev ? prev.revealUntil : 0
      };
      plats.push(p);
      byEl.set(el, p);
      noteSpot(el, p);
    }
    // bare spot markers: the platform right under them
    document.querySelectorAll('.lv-spot[data-spot]').forEach(function (el) {
      var r = el.getBoundingClientRect(), x = r.left + r.width / 2 + sx, y = r.top + sy;
      var best = null;
      plats.forEach(function (p) {
        if (p.kind === 'hidden' || x < p.x1 || x > p.x2 || p.y < y - 2) return;
        if (!best || p.y < best.y) best = p;
      });
      if (best) spots[el.getAttribute('data-spot')] = { p: best, x: x };
    });
    document.querySelectorAll('[data-gap]').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (!r.width) return;
      gaps.push({ el: el, x1: r.left + sx, x2: Math.min(r.right, r.left + BRIDGE_MAX) + sx, y: Math.round(r.top + sy + 5) });
    });
    bridges.forEach(function (br, el) {
      var g = gaps.filter(function (q) { return q.el === el; })[0];
      if (g) { br.x1 = g.x1; br.x2 = g.x2; br.y = g.y; br.bottom = g.y + 4; }
    });
    var v = document.getElementById('gig-view');
    if (v) { var vr = v.getBoundingClientRect(); view = { x1: vr.left + sx, x2: vr.right + sx, y1: vr.top + sy, y2: vr.bottom + sy }; }
    // keep Mike (and the arm) on the thing they stand on
    if (M && M.groundEl) {
      var np = byEl.get(M.groundEl);
      if (np) { if (arm && arm.state !== 'hidden') arm.y += np.y - M.y; M.ground = np; M.y = np.y; } else { M.ground = null; M.groundEl = null; }
    }
    if (debug) reachCache = null;
  }
  function noteSpot(el, p) {
    if (el.hasAttribute('data-spot')) {
      var fx = parseFloat(el.getAttribute('data-spot-x'));
      if (isNaN(fx)) fx = 0.5;
      spots[el.getAttribute('data-spot')] = { p: p, x: p.x1 + (p.x2 - p.x1) * fx };
    }
    if (el.hasAttribute('data-machine')) machineP = p;
  }
  var buildT = 0;
  function rebuildSoon(ms) { clearTimeout(buildT); buildT = setTimeout(build, ms == null ? 80 : ms); }

  function revealed(p) { return p.revealUntil > clock; }
  function droppable(p) { return p.kind !== 'solid' || !!p.dyn; }
  // can Mike land on p right now?
  function canStand(p) {
    if (p === M.dropFrom && M.dropT > 0) return false;
    if (p.born != null && clock < p.born + 0.16) return false; // a step still printing
    if (p.kind === 'hidden') return revealed(p);
    return true;
  }

  /* ================= homes, the Mikes standing around ================= */
  function homeOf(f) {
    if (f === MACHINE) return machineP ? { p: machineP, x: (machineP.x1 + machineP.x2) / 2 } : null;
    var m = BY[f];
    return m && m.home ? spots[m.home] || null : null;
  }
  function startSpot(f) {
    return homeOf(f) || spots['select-top'] || (plats[0] ? { p: plats[0], x: (plats[0].x1 + plats[0].x2) / 2 } : null);
  }
  // everyone standing at home: the six Mikes, and THE MACHINE once all stories are heard
  function idleMikes() {
    var out = [], list = forms().slice();
    if (machineOpen()) list.push(MACHINE);
    list.forEach(function (f, i) {
      if (f === form || (hideHome[f] && clock < hideHome[f])) return;
      var s = homeOf(f);
      if (s) out.push({ f: f, x: s.x, y: s.p.y, i: i });
    });
    return out;
  }

  /* ================= start and stop ================= */
  function start(f) {
    if (!SPR) return;
    if (on) stop(true);
    tune();
    heard = H.loadList('mike.heard');
    on = true;
    form = BY[f] || (f === MACHINE && machineOpen()) ? f : forms()[0];
    if (H.form() !== form) H.setForm(form);
    root.classList.add('level-on');
    canvas.hidden = false;
    hudEl.hidden = false;
    hudWords();
    pad.hidden = !touchUI();
    keysEl.hidden = touchUI();   // touch: the buttons and the X / E labels over Mike say it
    H.castOff(true);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    clock = 0;
    build();
    var s = startSpot(form);
    M = newMike(s ? s.x : 200, s ? s.p.y : 200);
    if (!reduced && s) { M.y -= 90 * U; M.vy = 0; M.dropIn = s.p; } else if (s) land(s.p);
    M.facing = s && s.x > docW() / 2 ? -1 : 1;
    resetCompanions();
    hideHome = {};
    flashes = [];
    ctxAt = -1;
    hud();
    say({ kind: 'start', f: form, ax: M.x, ay: s ? s.p.y : M.y });
    live.textContent = 'Play mode. You are ' + info(form).name + '. Arrow keys walk, Space jumps, S drops down, X uses the skill, E talks, Escape exits.' +
      (touchUI() ? ' On a touch screen, the buttons at the bottom do the same.' : '');
    loop();
  }

  function stop(quiet) {
    if (!on) return;
    on = false;
    root.classList.remove('level-on');
    canvas.hidden = true;
    hudEl.hidden = true;
    pad.hidden = true;
    padOff();
    promptE.hidden = promptX.hidden = true;
    closeBubble();
    H.castOff(false);
    keys.left = keys.right = keys.down = false;
    endInputs();
    carry = null;
    fx.slice().forEach(endText);
    document.querySelectorAll('.lv-hl').forEach(function (e) { e.classList.remove('lv-hl'); });
    plats.forEach(function (p) { p.revealUntil = 0; });
    dyn = [];
    particles = [];
    flashes = [];
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!quiet) live.textContent = 'Play mode off. The page scrolls normally again.';
  }

  /* ================= the companions ================= */
  function resetCompanions() {
    history.length = 0;
    bot = { x: M.x - M.facing * H.BOT_GAP * S, y: M.y, facing: M.facing, mode: 'follow', anim: 'idle', frame: 0, t: 0, until: 0 };
    arm = { state: 'hidden', x: M.x, y: M.y, t: 0, frame: 0, flip: false };
  }

  // The arm: hidden until X, then it comes up out of the platform at Mike's feet, does its
  // job where it stands, and sinks back in.
  function deployArm() {
    var p = M.ground;
    if (!p) return;
    var gapPx = H.ARM_GAP * S * 0.7;
    var x = M.x - M.facing * gapPx;
    if (x < p.x1 + 10 || x > p.x2 - 10) x = M.x + M.facing * gapPx;   // no room behind him: in front
    arm.x = clamp(x, p.x1 + 10, p.x2 - 10);
    arm.y = p.y;
    arm.flip = M.x < arm.x;                                           // reaching towards Mike
    arm.state = reduced ? 'act' : 'rise';
    arm.t = 0;
    arm.frame = 0;
  }
  function stepArm(dt) {
    if (arm.state === 'hidden') return;
    arm.t += dt;
    var ab = SPR['automation-companion'].ability;
    if (arm.state === 'rise') { arm.frame = 0; if (arm.t >= ARM_UP) { arm.state = 'act'; arm.t = 0; } }
    else if (arm.state === 'act') {
      if (carry) return;                                              // the lift sets the frames
      arm.frame = Math.floor(arm.t * ab.fps);
      if (arm.frame >= ab.frames) { arm.frame = 0; arm.state = reduced ? 'hidden' : 'sink'; arm.t = 0; }
    } else if (arm.state === 'sink') { arm.frame = 0; if (arm.t >= ARM_UP) arm.state = 'hidden'; }
  }

  /* ================= simulation ================= */
  function land(p) {
    M.dropIn = null;
    M.ground = p;
    M.groundEl = p.el || null;
    M.y = p.y;
    M.vy = 0;
    M.landT = 0.08;
    M.amp = false;
    M.skillPath = !!p.skill || p.kind === 'hidden' || !!p.dyn;
    if (!p.dyn && p.kind !== 'hidden' && p.el) M.safe = { el: p.el, x: M.x };
  }

  function respawn() {
    var p = M.safe && byEl.get(M.safe.el);
    if (!p) { var s = startSpot(form); p = s && s.p; }
    if (!p) return;
    M.x = clamp(M.safe ? M.safe.x : (p.x1 + p.x2) / 2, p.x1 + 10, p.x2 - 10);
    land(p);
    resetCompanions();
    if (!reduced) flashes.push({ g: playerLook(), x: M.x, y: M.y, t: 0, dur: 0.3 });
  }

  function drop() {
    M.dropFrom = M.ground; M.dropT = 0.3;
    M.ground = null; M.groundEl = null; M.vy = 60 * U; M.jumpT = 0.2;
  }

  function step(dt) {
    clock += dt;
    if (M.dropT > 0) M.dropT -= dt;
    if (M.ampT > 0) M.ampT -= dt;
    if (M.turnCool > 0) M.turnCool -= dt;
    if (shake > 0) shake -= dt;
    // things that run out
    for (var i = dyn.length - 1; i >= 0; i--) if (dyn[i].until && clock > dyn[i].until) { if (M.ground === dyn[i]) { M.ground = null; M.groundEl = null; } dyn.splice(i, 1); }
    if (M.ground && M.ground.kind === 'hidden' && !revealed(M.ground)) { M.ground = null; M.groundEl = null; }
    bridges.forEach(function (br) { if (br.t < 1) br.t = Math.min(1, br.t + dt / 0.7); });

    if (M.freeze > 0) { M.freeze -= dt; if (M.freeze <= 0) build(); endInputs(); return; }
    if (carry) { stepCarry(dt); stepCompanions(dt); endInputs(); return; }

    if (M.abilityT > 0) { M.abilityT -= dt; if (M.abilityT <= 0) M.lock = null; }
    var busy = M.abilityT > 0;
    var set = SPR[playerLook()];
    var dir = busy ? 0 : (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (dir) { M.facing = dir; firstMove(); }

    // S or ↓ on its own drops through a one-way platform (↓ + Space too)
    if ((pressed.drop || (pressed.jump && keys.down)) && !busy && M.ground && droppable(M.ground)) {
      firstMove();
      drop();
    } else if (pressed.jump && !busy && (M.ground || M.coyote > 0)) {
      firstMove();
      var g0 = M.ground, h = JUMP_HEIGHT, skill = !!(g0 && (g0.skill || g0.kind === 'hidden' || g0.dyn));
      if (form === 'robotic' && bot.mode === 'crouch' && Math.abs(M.x - bot.x) < 50 * U && Math.abs(M.y - bot.y) < 6) {
        h = BOOST * JUMP_HEIGHT; skill = true; bot.mode = 'spring'; bot.t = 0;
      } else if (M.ampT > 0) {
        h = AMP * JUMP_HEIGHT; skill = true; M.amp = true; M.ampT = 0;
      }
      M.vy = -vFor(h);
      M.ground = null; M.groundEl = null; M.coyote = 0; M.jumpT = 0;
      M.skillPath = skill;
    }

    var sp = walkSpeed(form) * (M.amp && !M.ground ? 1.6 : 1);
    M.x = clamp(M.x + dir * sp * dt, HALF_W, docW() - HALF_W);
    gigEdge(dir);
    if (M.freeze > 0) { endInputs(); return; }

    if (M.ground) {
      var gp = M.ground;
      if ((gp.dyn && dyn.indexOf(gp) < 0 && !gp.bridge) || M.x < gp.x1 - 4 || M.x > gp.x2 + 4) {
        M.ground = null; M.groundEl = null; M.vy = 0; M.coyote = 0.08;
      } else M.y = gp.y;
    }
    if (!M.ground) {
      if (M.coyote > 0) M.coyote -= dt;
      var prevY = M.y, prevHead = M.y - BODY_H;
      M.vy = Math.min(1500 * U, M.vy + G * dt);
      M.y += M.vy * dt;
      M.jumpT += dt;
      var all = plats.concat(dyn, bridgeList());
      if (M.vy < 0) {
        // bump your head on solid things (one-way ones let you through)
        for (var a = 0; a < all.length; a++) {
          var q = all[a];
          if (q.kind !== 'solid' || q.dyn || M.x <= q.x1 + 4 || M.x >= q.x2 - 4) continue;
          if (prevHead >= q.bottom - 0.5 && M.y - BODY_H < q.bottom) { M.y = q.bottom + BODY_H; M.vy = 0; break; }
        }
      } else {
        var best = null;
        for (var b = 0; b < all.length; b++) {
          var p = all[b];
          if (M.x < p.x1 - 6 || M.x > p.x2 + 6 || !(prevY <= p.y + 0.5 && M.y >= p.y) || !canStand(p)) continue;
          if (M.dropIn && p !== M.dropIn) continue; // dropping in at his home spot
          if (!best || p.y < best.y) best = p;
        }
        if (best) land(best);
      }
      if (M.y > docH() + 60) respawn();
    }
    if (M.landT > 0) M.landT -= dt;

    if (pressed.skill) useSkill();
    if (pressed.interact) interact();

    // what Mike looks like
    set = SPR[playerLook()];
    if (M.abilityT > 0) { var ab = set.ability; M.anim = 'ability'; M.frame = Math.min(ab.frames - 1, Math.floor((M.abilityDur - M.abilityT) * ab.fps)); }
    else if (!M.ground) { M.anim = 'jump'; M.frame = M.jumpT < 0.07 ? 0 : M.vy < 0 ? 1 : 2; }
    else if (M.landT > 0) { M.anim = 'jump'; M.frame = 3; }
    else if (dir) { M.walkT += dt; M.idleT = 0; M.anim = 'walk'; M.frame = Math.floor(M.walkT * set.walk.fps) % set.walk.frames; }
    else { M.idleT += dt; M.walkT = 0; M.anim = 'idle'; M.frame = Math.floor(M.idleT * set.idle.fps) % set.idle.frames; }

    stepCompanions(dt);
    endInputs();
  }
  function endInputs() { pressed.jump = pressed.skill = pressed.interact = pressed.drop = false; }
  function abilityDur(g) { var a = SPR[g].ability; return a.frames / a.fps; }
  function firstMove() { if (!M.moved) { M.moved = true; keysEl.hidden = true; } }

  // Walking off the edge of the gig board turns its page.
  function gigEdge(dir) {
    if (!dir || !view || M.turnCool > 0 || M.y < view.y1 - 10 || M.y > view.y2 + 30) return;
    if (dir > 0 && M.x > view.x2 - 6 && H.page() < H.pages() - 1) turnPage(1, view.x1 + 30 * U);
    else if (dir < 0 && M.x < view.x1 + 6 && H.page() > 0) turnPage(-1, view.x2 - 30 * U);
  }
  function turnPage(d, nx) {
    H.goPage(H.page() + d);
    M.x = nx;
    M.freeze = reduced ? 0.06 : 0.45;
    M.turnCool = 0.8;
    resetCompanions();
  }

  function stepCompanions(dt) {
    history.push({ x: M.x, y: M.y, anim: M.anim, frame: M.frame, facing: M.facing });
    while (history.length > DELAY + 1) history.shift();
    if (form === 'robotic') stepBot(dt);
    stepArm(dt);
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.vy += (p.g || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (var j = flashes.length - 1; j >= 0; j--) { flashes[j].t += dt; if (flashes[j].t > flashes[j].dur) flashes.splice(j, 1); }
  }

  function stepBot(dt) {
    var B = bot;
    B.t += dt;
    if (B.mode === 'follow') {
      var h = history[0] || { x: M.x, y: M.y, anim: 'idle', frame: 0, facing: M.facing };
      B.x = h.x - h.facing * H.BOT_GAP * S; B.y = h.y; B.facing = h.facing; B.anim = h.anim; B.frame = h.frame;
    } else if (B.mode === 'crouch') {
      B.anim = 'jump'; B.frame = 1;
      if (clock > B.until) B.mode = 'follow';
    } else if (B.mode === 'spring') {
      B.anim = 'jump'; B.frame = B.t < 0.12 ? 2 : 3;
      if (B.t > 0.3) B.mode = 'follow';
    }
  }

  /* ================= talking and switching ================= */
  function nearestMike() {
    if (!M.ground) return null;
    var best = null, bd = 1e9;
    idleMikes().forEach(function (o) {
      var dx = Math.abs(M.x - o.x), dy = Math.abs(M.y - o.y);
      if (dx < 72 * U && dy < 50 * U && dx < bd) { best = o; bd = dx; }
    });
    return best;
  }

  function storyNode(m) {
    var frag = document.createDocumentFragment();
    var s = m.short_origin || m.origin || '', marks = [];
    (m.albums || []).forEach(function (a) { var i = s.indexOf(a.title); if (i >= 0) marks.push({ i: i, a: a }); });
    marks.sort(function (p, q) { return p.i - q.i; });
    var pos = 0;
    marks.forEach(function (mk) {
      if (mk.i < pos) return;
      frag.appendChild(document.createTextNode(s.slice(pos, mk.i)));
      var sp = document.createElement('span');
      sp.className = 'album';
      sp.style.color = mk.a.color;
      sp.textContent = mk.a.title;
      frag.appendChild(sp);
      pos = mk.i + mk.a.title.length;
    });
    frag.appendChild(document.createTextNode(s.slice(pos)));
    return frag;
  }

  // Open a bubble. st: { kind: start | talk | note, f?, ax, ay } where (ax, ay) is the feet it floats over.
  function say(st) {
    bubbleState = st;
    bubble.textContent = '';
    bubble.className = 'lv-bubble';
    var m = st.f ? info(st.f) : null;
    bubble.style.setProperty('--bc', st.f ? colorOf(st.f) : '#a78bfa');
    var name = make('span', 'lv-bubble-name', bubble);
    var text = make('p', 'lv-bubble-text', bubble);
    if (m) {
      name.textContent = m.name;
      text.appendChild(storyNode(m));
      live.textContent = m.name + ': ' + (m.short_origin || m.origin) + (st.kind === 'talk' ? ' Press E to switch to him.' : '');
      if (st.kind === 'talk') make('span', 'lv-bubble-act', bubble).textContent = 'E: Switch to me';
      markHeard(st.f);
    } else {
      name.textContent = st.title || '';
      text.textContent = st.text || '';
      live.textContent = st.text || '';
    }
    bubble.hidden = false;
    placeLabels();
  }
  function closeBubble() { bubbleState = null; bubble.hidden = true; }

  function switchTo(f) {
    var s = homeOf(f);
    if (!s || f === form) return;
    var prev = form, ps = homeOf(prev);
    if (!reduced) {
      flashes.push({ g: playerLook(), x: M.x, y: M.y, facing: M.facing, t: 0, dur: 0.35 });
      if (ps) { flashes.push({ g: lookOf(prev, 0), x: ps.x, y: ps.p.y, t: -0.3, dur: 0.65, appear: true }); hideHome[prev] = clock + 0.35; }
    }
    form = f;
    H.setForm(f);
    carry = null;
    M.abilityT = 0; M.ampT = 0; M.amp = false; M.lock = null;
    M.x = s.x;
    land(s.p);
    M.facing = M.x > docW() / 2 ? -1 : 1;
    resetCompanions();
    closeBubble();
    live.textContent = 'You are ' + info(f).name + ' now.' + (BY[f] ? ' ' + BY[f].ability + ': ' + BY[f].ability_text : ' He has every skill and picks the right one.');
  }

  function interact() {
    var o = nearestMike();
    if (bubbleState && bubbleState.kind === 'talk' && o && o.f === bubbleState.f) { switchTo(o.f); return; }
    if (bubbleState && bubbleState.kind !== 'talk') { closeBubble(); if (!o) return; }
    if (o) { say({ kind: 'talk', f: o.f, ax: o.x, ay: o.y }); return; }
    var link = M.ground && M.ground.link;
    if (link) link.click();
  }

  /* ================= skills (X): a shortcut in front of him, otherwise text ================= */
  var MOVE_LABEL = { hardware: 'X: Bridge', robotic: 'X: Boost', print: 'X: Print stairs', automation: 'X: Lift', sleepless: 'X: Reveal', shoegaze: 'X: Amp jump' };
  var TEXT_LABEL = { hardware: 'X: Short circuit', robotic: 'X: Mirror text', print: 'X: Slice text', automation: 'X: Conveyor', sleepless: 'X: Doomscroll', shoegaze: 'X: Ripple', machine: 'X: Remix text' };
  var MAX_RISE = { robotic: BOOST, print: 4 * STAIR_RISE + 0.95, automation: LIFT, shoegaze: AMP };
  var REACH_X = { robotic: 150, print: 260, automation: 220, shoegaze: 240 };

  function skillCtx() {
    if (!M.ground || M.abilityT > 0 || carry || M.ground.dyn) return null;
    var mv = moveCtx();
    if (mv) return mv;
    var t = textNear();
    return t ? { kind: 'text', target: t, label: TEXT_LABEL[form] } : null;
  }

  // THE MACHINE: a bridge over a gap, the arm for a high ledge, hidden ledges nearby
  function moveCtx() {
    var f = form;
    if (f === 'hardware' || f === MACHINE) { var g = gapCtx(); if (g || f === 'hardware') return g; }
    if (f === 'sleepless') return revealCtx();
    if (f === MACHINE) return targetCtx('automation') || revealCtx();
    return targetCtx(f);
  }
  function gapCtx() {
    for (var i = 0; i < gaps.length; i++) {
      var g = gaps[i];
      if (bridges.has(g.el) || Math.abs(M.y - g.y) > 14 * U) continue;
      if ((Math.abs(M.x - g.x1) < 64 * U && M.facing > 0) || (Math.abs(M.x - g.x2) < 64 * U && M.facing < 0)) return { kind: 'move', as: 'hardware', gap: g, label: MOVE_LABEL.hardware };
    }
    return null;
  }
  function revealCtx() {
    var hs = plats.filter(function (p) { return p.kind === 'hidden' && !revealed(p) && Math.hypot(gapX(M.x, p), M.y - p.y) <= REVEAL_R; });
    return hs.length ? { kind: 'move', as: 'sleepless', hidden: hs, label: MOVE_LABEL.sleepless } : null;
  }
  function targetCtx(as) {
    if (!MAX_RISE[as]) return null;
    var maxRise = MAX_RISE[as] * JUMP_HEIGHT - 8, rx = REACH_X[as] * U, g0 = M.ground, v = walkSpeed(form), best = null, bs = 1e9;
    plats.forEach(function (p) {
      if (p.kind === 'hidden') return;
      var rise = M.y - p.y, dx = gapX(M.x, p);
      if (rise <= PLAIN_REACH || rise > maxRise || dx > rx) return;
      // in front of him or right above: turning away leaves X for the text nearby
      if (dx > 0 && ((p.x1 + p.x2) / 2 - M.x) * M.facing < 0) return;
      // only a real shortcut: something two plain jumps can't reach
      if (plats.some(function (q) { return q !== g0 && (q.kind === 'solid' || q.kind === 'oneway') && canGo(g0, q, v) && canGo(q, p, v); })) return;
      var score = as === 'automation' ? rise : dx + rise * 0.2;
      if (score < bs) { bs = score; best = p; }
    });
    return best ? { kind: 'move', as: as, target: best, label: MOVE_LABEL[as] } : null;
  }

  // Text near Mike, measured line by line, so a big paragraph only counts where it is close.
  var TEXT_SEL = '.hero-line, .hero-who, .hero-top .micro, .mcard-name, .mcard-ability, #sel-text, .mcard-skill, .gig-word, .gig-intro p, .gig-title, .gig-sum, .gig-built, .gig-latest, .sec-title, .entry-title, .entry-project';
  var textEls = [];
  function lineRects(el) {
    var r = document.createRange();
    r.selectNodeContents(el);
    var rs = r.getClientRects(), lines = [];
    for (var i = 0; i < rs.length; i++) {
      var q = rs[i];
      if (q.width < 2 || q.height < 2) continue;
      var mid = (q.top + q.bottom) / 2, hit = null;
      for (var j = 0; j < lines.length; j++) if (mid > lines[j].top && mid < lines[j].bottom) { hit = lines[j]; break; }
      if (hit) { hit.left = Math.min(hit.left, q.left); hit.right = Math.max(hit.right, q.right); hit.top = Math.min(hit.top, q.top); hit.bottom = Math.max(hit.bottom, q.bottom); }
      else lines.push({ left: q.left, right: q.right, top: q.top, bottom: q.bottom });
    }
    return lines;
  }
  function textNear() {
    if (!textEls.length) textEls = Array.prototype.slice.call(document.querySelectorAll(TEXT_SEL));
    var sx = window.pageXOffset, sy = window.pageYOffset, vh = window.innerHeight;
    var top = M.y - BODY_H, bottom = M.y, best = null, bd = 1e9;
    textEls.forEach(function (el) {
      if (el.classList.contains('lv-src-hidden')) return;
      var er = el.getBoundingClientRect();
      if (!er.width || !er.height || er.bottom < 0 || er.top > vh) return;
      if (er.left + sx > M.x + TEXT_R || er.right + sx < M.x - TEXT_R || er.top + sy > bottom + TEXT_DY || er.bottom + sy < top - TEXT_DY) return;
      if (getComputedStyle(el).visibility === 'hidden') return;
      var clip = clipOf(el);
      lineRects(el).forEach(function (l) {
        if (clip && (l.right < clip.left || l.left > clip.right || l.bottom < clip.top || l.top > clip.bottom)) return;
        var x1 = l.left + sx, x2 = l.right + sx, y1 = l.top + sy, y2 = l.bottom + sy;
        var dx = M.x < x1 ? x1 - M.x : M.x > x2 ? M.x - x2 : 0;
        var dy = y2 < top ? top - y2 : y1 > bottom ? y1 - bottom : 0;
        if (dx > TEXT_R || dy > TEXT_DY) return;
        var d = Math.hypot(dx, dy);
        if (d < bd) { bd = d; best = { el: el, line: { x1: x1, x2: x2, y1: y1, y2: y2 } }; }
      });
    });
    return best;
  }

  function useSkill() {
    if (!M.ground || M.abilityT > 0 || carry) return;
    var c = skillCtx();
    var as = form;
    if (c && c.kind === 'move') as = c.as;
    else if (form === MACHINE) as = forms()[Math.floor(Math.random() * forms().length)];
    M.lock = form === MACHINE ? as : null;
    M.abilityDur = M.abilityT = abilityDur(playerLook());
    // the arm comes up for a lift, or just to show off; never for text
    if (as === 'automation' && !(c && c.kind === 'text')) deployArm();
    if (!c) return;
    if (c.kind === 'move') doMove(c);
    else textFx(c.target, as);
  }

  function burst(x, y, n, color, spread, g) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.3 + Math.random()) * (spread || 160);
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, g: g == null ? 600 : g, life: 0.3 + Math.random() * 0.4, c: color, s: 2 + (Math.random() * 2 | 0) });
    }
  }

  function doMove(c) {
    var as = c.as;
    if (as === 'hardware') {
      var g = c.gap, fromLeft = Math.abs(M.x - g.x1) <= Math.abs(M.x - g.x2);
      bridges.set(g.el, { bridge: true, dyn: true, kind: 'oneway', skill: true, x1: g.x1, x2: g.x2, y: g.y, bottom: g.y + 4, t: reduced ? 1 : 0, fromLeft: fromLeft });
      live.textContent = 'Bridge built.';
    } else if (as === 'robotic') {
      bot.mode = 'crouch';
      bot.x = clamp(M.x + M.facing * 36 * U, HALF_W, docW() - HALF_W);
      bot.y = M.y;
      bot.facing = M.facing;
      bot.until = clock + 6;
      live.textContent = 'The robot crouches. Jump next to it to launch.';
    } else if (as === 'print') {
      var t = c.target, d = (t.x1 + t.x2) / 2 > M.x ? 1 : -1;
      if (gapX(M.x, t) === 0) d = M.facing;
      M.facing = d;
      // a stepped block: each step runs to the far end, so a running jump always lands on the next one
      var far = d > 0 ? M.x + 20 * U + 4 * STAIR_W : M.x - 20 * U - 4 * STAIR_W;
      for (var i = 0; i < 4; i++) {
        var near = d > 0 ? M.x + 20 * U + i * STAIR_W : M.x - 20 * U - i * STAIR_W;
        dyn.push({ dyn: true, step: true, kind: 'oneway', skill: true, x1: Math.min(near, far), x2: Math.max(near, far), y: Math.round(M.y - (i + 1) * STAIR_RISE * JUMP_HEIGHT), bottom: M.y, base: M.y,
          born: clock + (reduced ? 0 : 0.12 + i * 0.16), until: clock + STAIRS_T, i: i });
      }
      live.textContent = 'Printed four steps. They last ten seconds.';
    } else if (as === 'automation') {
      var p = c.target;
      carry = { t: 0, fx: M.x, fy: M.y, p: p, tx: clamp(M.x, p.x1 + 18 * U, p.x2 - 18 * U), ty: p.y };
      M.abilityT = 0;
      live.textContent = 'The arm lifts him up.';
    } else if (as === 'sleepless') {
      c.hidden.forEach(function (p) { p.revealUntil = clock + REVEAL_T; });
      live.textContent = 'Hidden ledges showing for eight seconds.';
    } else if (as === 'shoegaze') {
      M.ampT = 4;
      live.textContent = 'Wall of Sound: the next jump goes twice as high.';
    }
  }

  // The lift: the arm stays where it came up; it grabs Mike and he flies to the ledge.
  var GRAB = 0.22, LIFT_T = 0.8;
  function stepCarry(dt) {
    var C = carry;
    C.t += dt;
    var up = arm.state === 'rise' ? ARM_UP - arm.t : 0;               // wait for the arm
    var t = C.t - Math.max(0, up);
    if (t < GRAB) { arm.frame = t < GRAB / 2 ? 1 : 2; M.anim = 'idle'; M.frame = 0; return; }
    var u = reduced ? 1 : Math.min(1, (t - GRAB) / LIFT_T), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    M.x = C.fx + (C.tx - C.fx) * e;
    M.y = C.fy + (C.ty - C.fy) * e - Math.sin(Math.PI * u) * 30 * U;
    M.anim = 'jump'; M.frame = u < 0.7 ? 2 : 3;
    arm.frame = 1;
    if (u >= 1) {
      // slam: let go on the platform, the arm finishes its loop and sinks away
      M.skillPath = true;
      land(C.p);
      if (!reduced) { shake = 0.18; burst(M.x, M.y, 10, '#c7d2fe', 140); }
      carry = null;
      M.lock = null;
      arm.state = 'act';
      arm.t = 3 / SPR['automation-companion'].ability.fps;
    }
  }

  /* ---------- text effects: a visual copy laid over the text, transforms only ---------- */
  var COPY_PROPS = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariant', 'letterSpacing', 'textTransform', 'color',
    'textShadow', 'webkitTextStroke', 'webkitTextFillColor', 'webkitMaskImage', 'maskImage', 'fontFeatureSettings'];
  // The copy covers the whole element (the real one goes invisible meanwhile); the chars of
  // the chosen line sit in their own box, which is what the effect moves.
  function buildCopy(el, line) {
    var er = el.getBoundingClientRect(), sx = window.pageXOffset, sy = window.pageYOffset;
    var bx = er.left + sx, by = er.top + sy;
    var L = line || { x1: bx, x2: bx + er.width, y1: by, y2: by + er.height };
    var box = document.createElement('div');
    box.className = 'lv-textfx';
    box.setAttribute('aria-hidden', 'true');
    box.style.left = bx + 'px';
    box.style.top = by + 'px';
    box.style.width = er.width + 'px';
    box.style.height = er.height + 'px';
    var lb = document.createElement('div');
    lb.className = 'lv-line';
    lb.style.left = (L.x1 - bx) + 'px';
    lb.style.top = (L.y1 - by) + 'px';
    lb.style.width = (L.x2 - L.x1) + 'px';
    lb.style.height = (L.y2 - L.y1) + 'px';
    box.appendChild(lb);
    var chars = [], csCache = new Map(), range = document.createRange(), word = 0;
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n;
    while ((n = walker.nextNode())) {
      var par = n.parentElement, cs = csCache.get(par);
      if (!cs) { cs = getComputedStyle(par); csCache.set(par, cs); }
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      var s = n.textContent;
      for (var i = 0; i < s.length; i++) {
        if (/\s/.test(s[i])) { word++; continue; }
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        var rs = range.getClientRects();
        if (!rs.length || !rs[0].width) continue;
        var r = rs[0], px = r.left + sx, py = r.top + sy, mid = py + r.height / 2;
        var inLine = mid >= L.y1 - 1 && mid <= L.y2 + 1;
        var sp = document.createElement('span');
        sp.textContent = s[i];
        COPY_PROPS.forEach(function (p) { if (cs[p]) sp.style[p] = cs[p]; });
        sp.style.height = r.height + 'px';
        sp.style.lineHeight = r.height + 'px';
        if (inLine) {
          sp.style.left = (px - L.x1) + 'px';
          sp.style.top = (py - L.y1) + 'px';
          lb.appendChild(sp);
          chars.push({ sp: sp, x: px - L.x1 + r.width / 2, y: py - L.y1 + r.height / 2, w: r.width, h: r.height, word: word, lit: -1 });
        } else {
          sp.style.left = (px - bx) + 'px';
          sp.style.top = (py - by) + 'px';
          box.appendChild(sp);
        }
      }
      word++;
    }
    if (!chars.length) return null;
    document.body.appendChild(box);
    return { box: box, line: lb, chars: chars, x: L.x1, y: L.y1, w: L.x2 - L.x1, h: L.y2 - L.y1 };
  }

  var TEXT_DUR = { hardware: 2.6, robotic: 2.2, print: 2.3, sleepless: 2.2, shoegaze: 2.6 };
  function textFx(target, as) {
    var el = target.el;
    if (reduced) {
      // the instant version: a short highlight in his colour
      el.style.setProperty('--hl', colorOf(form));
      el.classList.add('lv-hl');
      setTimeout(function () { el.classList.remove('lv-hl'); }, 1200);
      return;
    }
    var cp = buildCopy(el, target.line);
    if (!cp) return;
    el.classList.add('lv-src-hidden');
    var e = { el: el, f: as, t: 0, dur: TEXT_DUR[as] || 2.4, cp: cp, mx: M.x, my: M.y - BODY_H / 2 };
    if (as === 'automation') {
      // the conveyor: a CSS animation on the copy, nothing per frame
      e.dur = Infinity;
      cp.line.classList.add('lv-conveyor');
      var done = function () { endText(e); };
      cp.line.addEventListener('animationend', done);
      e.timer = setTimeout(done, 1000);
    } else if (as === 'print') {
      // four strips of the line that slide apart and snap back
      var strips = [];
      for (var s = 0; s < 4; s++) {
        var st = document.createElement('div');
        st.className = 'lv-strip';
        st.style.clipPath = 'inset(' + (s * 25) + '% 0 ' + (75 - s * 25) + '% 0)';
        cp.chars.forEach(function (c) { st.appendChild(c.sp.cloneNode(true)); });
        strips.push(st);
      }
      cp.line.textContent = '';
      strips.forEach(function (st) { cp.line.appendChild(st); });
      e.strips = strips;
    } else if (as === 'sleepless') {
      var feed = document.createElement('div');
      feed.className = 'lv-feed';
      feed.style.inset = '0';
      for (var q = 0; q < 6; q++) {
        var copy = document.createElement('div');
        copy.style.transform = 'translateY(' + (q * (cp.h + 8)) + 'px)';
        cp.chars.forEach(function (c) { copy.appendChild(c.sp.cloneNode(true)); });
        feed.appendChild(copy);
      }
      cp.line.textContent = '';
      cp.line.style.overflow = 'hidden';
      cp.line.appendChild(feed);
      e.feed = feed;
    } else if (as === 'robotic') {
      cp.line.style.transformOrigin = '50% 50%';
    }
    fx.push(e);
    live.textContent = TEXT_LABEL[as].replace('X: ', '') + '.';
  }

  function tickText(dt) {
    for (var i = fx.length - 1; i >= 0; i--) {
      var e = fx[i];
      e.t += dt;
      var t = e.t, cs = e.cp.chars, n = cs.length;
      if (e.f === 'hardware') {
        var col = colorOf('hardware'), tick = Math.floor(t / 0.07);
        cs.forEach(function (c, j) {
          var st;
          if (t < 0.9) st = ((tick * 31 + j * 17) % 7) < 3 ? 0 : 1;
          else st = j < Math.floor((t - 0.9) / 1.3 * n) || t > 2.2 ? 2 : 0;
          if (st === c.lit) return;
          c.lit = st;
          c.sp.style.opacity = st === 0 ? '0.18' : '1';
          if (st === 2) { c.sp.style.color = '#f5f3ff'; c.sp.style.textShadow = '0 0 6px ' + col + ', 0 0 14px ' + col; }
        });
      } else if (e.f === 'robotic') {
        var sc = t < 0.18 ? Math.cos(Math.PI * t / 0.18) : t < 1.5 ? -1 : t < 1.68 ? -Math.cos(Math.PI * (t - 1.5) / 0.18) : 1;
        e.cp.line.style.transform = 'scaleX(' + sc.toFixed(3) + ')';
      } else if (e.f === 'print') {
        var env = t < 0.35 ? t / 0.35 : t < 1.6 ? 1 : t < 1.9 ? 1 - (t - 1.6) / 0.3 : 0;
        e.strips.forEach(function (st, s) {
          st.style.transform = 'translateX(' + ((s % 2 ? 1 : -1) * (18 + s * 12) * env).toFixed(1) + 'px)';
        });
      } else if (e.f === 'sleepless') {
        var u = Math.min(1, t / 1.7), ease = 1 - Math.pow(1 - u, 3);
        e.feed.style.transform = 'translateY(' + (-5 * (e.cp.h + 8) * ease).toFixed(1) + 'px)';
      } else if (e.f === 'shoegaze') {
        var front = t * 700, fade = Math.max(0, 1 - t / e.dur);
        cs.forEach(function (c) {
          var d = Math.hypot(e.cp.x + c.x - e.mx, e.cp.y + c.y - e.my);
          var en = Math.exp(-Math.pow((d - front) / 90, 2)) * fade;
          c.sp.style.transform = 'translateY(' + (-12 * en * Math.sin(t * 14 - d * 0.05)).toFixed(1) + 'px)';
          c.sp.style.filter = en > 0.05 ? 'blur(' + (2.2 * en).toFixed(2) + 'px)' : '';
        });
      }
      if (e.t >= e.dur) endText(e);
    }
  }
  function endText(e) {
    var i = fx.indexOf(e);
    if (i < 0) return;
    fx.splice(i, 1);
    clearTimeout(e.timer);
    if (e.cp && e.cp.box) e.cp.box.remove();
    if (!fx.some(function (o) { return o.el === e.el; })) e.el.classList.remove('lv-src-hidden');
  }

  /* ================= camera ================= */
  function camera(dt) {
    var vh = window.innerHeight, head = H.headH(), sy = window.pageYOffset, maxY = Math.max(0, docH() - vh);
    var target = sy;
    // touch: the buttons cover the bottom, and Mike stays a bit lower so his bubble fits above him
    var touch = !pad.hidden, room = vh - head - (touch ? pad.offsetHeight : 0);
    var top = sy + head + room * (touch ? 0.42 : 0.3), bot = sy + head + room * (touch ? 0.78 : 0.72);
    var cy = M.y - BODY_H * 0.55;
    if (cy < top) target = sy - (top - cy);
    else if (cy > bot) target = sy + (cy - bot);
    target = clamp(Math.round(target), 0, maxY);
    if (Math.abs(target - sy) < 1) return;
    var next = reduced ? target : sy + (target - sy) * Math.min(1, dt * 8);
    if (Math.abs(next - sy) < 1) next = target;
    H.jumpTo(Math.round(next));
  }

  /* ================= drawing ================= */
  function sizeCanvas() {
    DPR = window.devicePixelRatio || 1;
    k = Math.max(1, Math.round(SPRITE * DPR));
    S = k / DPR;
    var w = Math.round(window.innerWidth * DPR), h = Math.round(window.innerHeight * DPR);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      canvas.style.width = window.innerWidth + 'px';
      canvas.style.height = window.innerHeight + 'px';
      ctx = canvas.getContext('2d');
    }
  }
  var ox = 0, oy = 0;
  // one frame with the feet at world (wx, wy)
  function spr(group, anim, frame, wx, wy, flip) {
    var set = SPR[group];
    var a = set && (set[anim] || set.idle);
    if (!a) return;
    var px = Math.round((wx - window.pageXOffset + ox) * DPR / k) - 32;
    var py = Math.round((wy - window.pageYOffset + oy) * DPR / k) - 63;
    H.drawFrame(ctx, a, ((frame % a.frames) + a.frames) % a.frames, px, py, flip);
  }

  function render() {
    sizeCanvas();
    var g = ctx, sx = window.pageXOffset, sy = window.pageYOffset, vh = window.innerHeight;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    ox = oy = 0;
    if (shake > 0 && !reduced) { ox = (Math.random() - 0.5) * 6; oy = (Math.random() - 0.5) * 6; }
    var y0 = sy - 40, y1 = sy + vh + 140;

    // world space, CSS px
    g.setTransform(DPR, 0, 0, DPR, (ox - sx) * DPR, (oy - sy) * DPR);
    g.imageSmoothingEnabled = false;
    drawEdges(g);
    drawBridges(g);
    drawSteps(g);
    drawAmp(g);
    particles.forEach(function (p) { g.fillStyle = p.c; g.globalAlpha = Math.min(1, p.life * 3); g.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s); });
    g.globalAlpha = 1;
    if (debug) drawDebug(g, y0, y1);

    // sprites, whole device pixels per sprite pixel
    g.setTransform(k, 0, 0, k, 0, 0);
    g.imageSmoothingEnabled = false;
    var nearO = nearestMike();
    idleMikes().forEach(function (o) {
      if (o.y < y0 || o.y > y1 + 60) return;
      var fr = reduced ? 0 : Math.floor(clock * 5 + o.i * 1.7);
      var face = nearO && nearO.f === o.f ? (M.x < o.x ? -1 : 1) : (o.x > docW() / 2 ? -1 : 1);
      spr(lookOf(o.f, clock + o.i), 'idle', fr, o.x, o.y, face < 0);
    });
    flashes.forEach(function (fl) {
      if (fl.t < 0) return;
      var u = fl.t / fl.dur;
      g.globalAlpha = fl.appear ? Math.min(1, u * 1.6) : 1 - u;
      spr(fl.g, 'idle', 0, fl.x, fl.y, (fl.facing || 1) < 0);
      g.globalAlpha = 1;
      // a white flash: a short bright bar where he stands
      g.save();
      g.setTransform(DPR, 0, 0, DPR, -sx * DPR, -sy * DPR);
      g.globalAlpha = fl.appear ? Math.max(0, 0.7 - u) : Math.max(0, 0.8 - u * 1.5);
      g.fillStyle = '#ffffff';
      var w = 30 * S * (1 - u * 0.6);
      g.fillRect(fl.x - w / 2, fl.y - 58 * S, w, 58 * S);
      g.restore();
    });
    g.globalAlpha = 1;
    if (form === 'robotic' && bot) spr('robotic-companion', bot.anim, bot.frame, bot.x, bot.y, bot.facing < 0);
    drawArm(g);
    spr(playerLook(), M.anim, M.frame, M.x, M.y, M.facing < 0);
    placeLabels();
  }

  // Walkable top edges near Mike: a thin line in his colour, fading out with distance.
  function drawEdges(g) {
    var col = mix(colorOf(form), 0.3), R = GLOW_R;
    g.save();
    g.lineWidth = 2;
    g.shadowColor = rgba(col, 0.9);
    g.shadowBlur = 6;
    plats.concat(dyn.filter(function (p) { return !p.step; })).forEach(function (p) {
      if (p.kind === 'hidden' && !revealed(p)) return;
      var dy = Math.abs(p.y - M.y);
      if (dy >= R) return;
      var half = Math.sqrt(R * R - dy * dy);
      var a = Math.max(p.x1, M.x - half), b = Math.min(p.x2, M.x + half);
      if (b - a < 2) return;
      var peak = (1 - dy / R) * (p.kind === 'hidden' ? 1 : 0.85);
      g.setLineDash(p.kind === 'hidden' ? [6, 4] : []);
      // a dark core under the glow, so the line also shows on the light sections
      var dark = g.createLinearGradient(M.x - half, 0, M.x + half, 0);
      dark.addColorStop(0, 'rgba(10,8,18,0)');
      dark.addColorStop(0.5, 'rgba(10,8,18,' + (peak * 0.9).toFixed(3) + ')');
      dark.addColorStop(1, 'rgba(10,8,18,0)');
      g.shadowBlur = 0;
      g.lineWidth = 4;
      g.strokeStyle = dark;
      g.beginPath();
      g.moveTo(a, p.y + 1);
      g.lineTo(b, p.y + 1);
      g.stroke();
      var grad = g.createLinearGradient(M.x - half, 0, M.x + half, 0);
      grad.addColorStop(0, rgba(col, 0));
      grad.addColorStop(0.5, rgba(col, peak));
      grad.addColorStop(1, rgba(col, 0));
      g.shadowBlur = 6;
      g.lineWidth = 2;
      g.strokeStyle = grad;
      g.beginPath();
      g.moveTo(a, p.y + 1);
      g.lineTo(b, p.y + 1);
      g.stroke();
    });
    // a gap he can bridge: a faint broken trace
    if (form === 'hardware' || form === MACHINE) {
      g.setLineDash([4, 8]);
      gaps.forEach(function (q) {
        if (bridges.has(q.el)) return;
        var d = Math.hypot(Math.max(0, q.x1 - M.x, M.x - q.x2), q.y - M.y);
        if (d >= R) return;
        g.strokeStyle = rgba(col, 0.6 * (1 - d / R));
        g.beginPath();
        g.moveTo(q.x1, q.y + 1);
        g.lineTo(q.x2, q.y + 1);
        g.stroke();
      });
    }
    g.restore();
  }

  function drawArm(g) {
    if (!arm || arm.state === 'hidden') return;
    var u = arm.state === 'rise' ? Math.min(1, arm.t / ARM_UP) : arm.state === 'sink' ? 1 - Math.min(1, arm.t / ARM_UP) : 1;
    var sink = (1 - u) * 60 * S;
    // only the part above the platform shows
    var cy = (arm.y - window.pageYOffset + oy) * DPR / k;
    g.save();
    g.beginPath();
    g.rect(0, 0, canvas.width / k, cy);
    g.clip();
    spr('automation-companion', 'ability', arm.frame, arm.x + (arm.flip ? -8 : 8) * S, arm.y + sink, arm.flip);
    g.restore();
  }

  function drawBridges(g) {
    var col = colorOf('hardware');
    bridges.forEach(function (br) {
      var len = (br.x2 - br.x1) * br.t;
      var a = br.fromLeft ? br.x1 : br.x2 - len, b = a + len;
      g.fillStyle = '#2d2342';
      g.fillRect(a, br.y, len, 6);
      g.fillStyle = col;
      g.fillRect(a, br.y, len, 2);
      g.fillStyle = '#ede9fe';
      for (var x = a + 10; x < b - 4; x += 36) g.fillRect(Math.round(x), br.y + 2, 4, 4);
      if (br.t < 1 && !reduced) {
        var hx = br.fromLeft ? b : a;
        for (var i = 0; i < 3; i++) particles.push({ x: hx, y: br.y, vx: (Math.random() - 0.5) * 220, vy: -Math.random() * 200, g: 900, life: 0.25 + Math.random() * 0.2, c: Math.random() < 0.5 ? '#ffffff' : col, s: 2 });
      }
    });
  }
  function bridgeList() {
    var out = [];
    bridges.forEach(function (b) {
      if (b.t >= 0.999) out.push(b);
      else { var len = (b.x2 - b.x1) * b.t; out.push({ dyn: true, bridge: true, kind: 'oneway', skill: true, y: b.y, bottom: b.bottom, x1: b.fromLeft ? b.x1 : b.x2 - len, x2: b.fromLeft ? b.x1 + len : b.x2 }); }
    });
    return out;
  }

  function drawSteps(g) {
    var col = colorOf('print');
    dyn.forEach(function (p) {
      if (!p.step) return;
      var u = clamp((clock - (p.born - 0.12)) / 0.16, 0, 1);
      if (u <= 0) return;
      var hgt = (p.base - p.y) * u, top = p.base - hgt;
      var fade = p.until - clock < 1 ? Math.max(0, p.until - clock) : 1;
      g.globalAlpha = 0.9 * fade;
      g.fillStyle = '#2d2342';
      g.fillRect(p.x1, top, p.x2 - p.x1, hgt);
      g.fillStyle = col;
      for (var y = p.base - 3; y > top; y -= 4) g.fillRect(p.x1 + 2, Math.round(y), p.x2 - p.x1 - 4, 1);
      g.fillStyle = '#c4b5fd';
      g.fillRect(p.x1, top, p.x2 - p.x1, 2);
      g.globalAlpha = 1;
    });
  }
  function drawAmp(g) {
    if (M.ampT <= 0 || reduced) return;
    g.strokeStyle = '#8da2f7';
    g.lineWidth = 2;
    for (var i = 0; i < 3; i++) {
      var q = (clock * 90 + i * 30) % 90, r = (30 + q) * U;
      g.globalAlpha = 1 - (30 + q) / 120;
      g.beginPath();
      g.arc(M.x, M.y - 50 * U, r, -0.8, 0.8);
      g.stroke();
      g.beginPath();
      g.arc(M.x, M.y - 50 * U, r, Math.PI - 0.8, Math.PI + 0.8);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /* ---------- labels: E above whoever you talk to, X above Mike, the bubble ---------- */
  var ctxCache = null, ctxAt = -1;
  // below: where it may go instead (under the feet) when there's no room above
  function placeAt(el, x, y, below) {
    var w = el.offsetWidth, h = el.offsetHeight;
    var left = clamp(x - w / 2, window.pageXOffset + 8, window.pageXOffset + window.innerWidth - w - 24);
    // never under the header (nor, on touch screens, under the HUD just below it)
    var hudH = hudEl.classList.contains('is-touch') ? hudRow.offsetHeight + 8 : 0;
    var minTop = window.pageYOffset + H.headH() + 8 + hudH;
    var flip = below != null && y - h < minTop;
    var top = flip ? below : Math.max(y - h, minTop);
    el.classList.toggle('is-below', flip);
    el.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
  }
  function placeLabels() {
    if (!on || !M) return;
    var headY = M.y - 58 * S - 14;
    // E
    var o = carry ? null : nearestMike(), eText = '', ex = 0, ey = 0;
    if (o && !(bubbleState && bubbleState.kind === 'talk' && bubbleState.f === o.f)) { eText = 'E: Talk'; ex = o.x; ey = o.y - 58 * S - 14; }
    else if (!o && M.ground && M.ground.link && !carry) { eText = M.ground.link.tagName === 'A' ? 'E: Open' : 'E: Press'; ex = M.x; ey = headY - 40; }
    promptE.hidden = !eText;
    if (eText) { promptE.textContent = eText; placeAt(promptE, ex, ey); }
    // X
    if (clock - ctxAt > 0.12 || ctxAt < 0) { ctxCache = skillCtx(); ctxAt = clock; }
    var c = ctxCache;
    promptX.hidden = !c;
    if (c) {
      promptX.textContent = c.label;
      // stack above the E label when they would overlap
      var xy = eText && Math.abs(ex - M.x) < 140 && Math.abs(ey - headY) < 30 ? Math.min(ey, headY) - 30 : headY;
      placeAt(promptX, M.x, xy);
    }
    // the bubble
    if (bubbleState) {
      var st = bubbleState;
      var far = Math.abs(M.x - st.ax) > 150 * U || Math.abs(M.y - st.ay) > 110 * U;
      if (st.kind === 'start' && !M.ground && !M.moved) far = false; // still dropping in
      if (st.kind === 'note') far = clock > st.until || Math.abs(M.x - st.ax) > 220 * U;
      if (far) { closeBubble(); return; }
      var bx = st.kind === 'talk' ? st.ax : M.x, feet = st.kind === 'talk' ? st.ay : M.y;
      var by = feet - 58 * S - (eText && st.kind !== 'talk' ? 70 : 34) - (c && st.kind !== 'talk' ? 30 : 0);
      placeAt(bubble, bx, by, feet + 18);
    }
  }

  /* ================= debug overlay (dev only, backtick) ================= */
  var reachCache = null;
  var KIND_COL = { solid: '#a78bfa', oneway: '#5cc6ff', hidden: '#ff5c74' };
  function drawDebug(g, y0, y1) {
    if (!reachCache) reachCache = reachability();
    g.save();
    g.font = '600 11px Chakra Petch, sans-serif';
    plats.forEach(function (p) {
      if (p.y < y0 || p.y > y1) return;
      g.strokeStyle = p.skill ? '#ffd23f' : KIND_COL[p.kind] || '#fff';
      g.lineWidth = 3;
      g.setLineDash(p.kind === 'hidden' ? [6, 4] : []);
      g.strokeRect(p.x1, p.y - 1, p.x2 - p.x1, 3);
      if (reachCache.miss.indexOf(p) >= 0 && !p.skill) { g.strokeStyle = '#ff2e4d'; g.setLineDash([]); g.beginPath(); g.moveTo(p.x1, p.y - 8); g.lineTo(p.x1 + 16, p.y + 8); g.moveTo(p.x1 + 16, p.y - 8); g.lineTo(p.x1, p.y + 8); g.stroke(); }
    });
    g.setLineDash([]);
    gaps.forEach(function (q) { g.strokeStyle = '#7CFC9A'; g.lineWidth = 1; g.strokeRect(q.x1, q.y - 6, q.x2 - q.x1, 12); g.fillStyle = '#7CFC9A'; g.fillText('gap', q.x1 + 4, q.y - 9); });
    dyn.concat(bridgeList()).forEach(function (p) { g.strokeStyle = '#7CFC9A'; g.lineWidth = 3; g.strokeRect(p.x1, p.y - 1, p.x2 - p.x1, 3); });
    // homes
    forms().concat([MACHINE]).forEach(function (f) {
      var s = homeOf(f);
      if (s) { g.fillStyle = colorOf(f); g.beginPath(); g.arc(s.x, s.p.y - 6, 6, 0, 7); g.fill(); g.fillText('home ' + f, s.x + 9, s.p.y - 10); }
    });
    // Mike's jump arc from here, and the 0.8 × jump height line
    var vx = M.facing * walkSpeed(form), vy = -JUMP_V, x = M.x, y = M.y;
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.5; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(x, y);
    for (var t = 0; t < 1.2; t += 0.02) { g.lineTo(x + vx * t, y + vy * t + 0.5 * G * t * t); }
    g.stroke();
    g.strokeStyle = 'rgba(255,210,63,0.7)';
    g.beginPath(); g.moveTo(M.x - 90, M.y - JUMP_HEIGHT); g.lineTo(M.x + 90, M.y - JUMP_HEIGHT); g.stroke();
    g.strokeStyle = 'rgba(124,252,154,0.7)';
    g.beginPath(); g.moveTo(M.x - 70, M.y - 0.8 * JUMP_HEIGHT); g.lineTo(M.x + 70, M.y - 0.8 * JUMP_HEIGHT); g.stroke();
    g.setLineDash([]);
    g.restore();
  }

  // can a plain jump (or a walk or fall) get from a to b?
  function canGo(a, b, vx, nodes) {
    var rise = a.y - b.y, gap = ivDist(a, b), v = vx || (226 + 8 * 2) * U;
    if (rise > 0) {
      if (rise > 0.97 * JUMP_HEIGHT) return false;
      var t = (JUMP_V + Math.sqrt(JUMP_V * JUMP_V - 2 * G * rise)) / G;
      return gap <= v * t - 8;
    }
    var t2 = (JUMP_V + Math.sqrt(JUMP_V * JUMP_V + 2 * G * -rise)) / G;
    return gap <= v * t2 && !(nodes && caught(a, b, nodes));
  }
  // a fall from a to b that some platform in between would always catch
  function caught(a, b, nodes) {
    var lo, hi;
    if (ivDist(a, b) === 0) { lo = Math.max(a.x1, b.x1); hi = Math.min(a.x2, b.x2); }
    else if (b.x1 >= a.x2) { lo = a.x2; hi = b.x1 + 24; }
    else { lo = b.x2 - 24; hi = a.x1; }
    for (var i = 0; i < nodes.length; i++) {
      var c = nodes[i];
      if (c !== a && c !== b && c.y > a.y + 2 && c.y < b.y - 2 && c.x1 <= lo && c.x2 >= hi) return true;
    }
    return false;
  }
  // Which platforms can the slowest Mike reach with plain jumps from where he stands?
  function reachability(fromP) {
    var nodes = plats.filter(function (p) { return p.kind === 'solid' || p.kind === 'oneway'; });
    var start = fromP || (M && M.ground && nodes.indexOf(M.ground) >= 0 ? M.ground : null);
    if (!start) { var s = startSpot(form || forms()[0]); start = s && s.p; }
    var seen = new Set([start]), queue = [start];
    while (queue.length) {
      var a = queue.shift();
      nodes.forEach(function (b) { if (!seen.has(b) && canGo(a, b, 0, nodes)) { seen.add(b); queue.push(b); } });
    }
    return { seen: seen, miss: nodes.filter(function (p) { return !seen.has(p); }) };
  }
  function describe(p) {
    if (!p.el) return (p.step ? 'printed step' : p.bridge ? 'bridge' : 'dyn') + ' @' + Math.round(p.x1) + ',' + p.y;
    var el = p.el, id = el.id ? '#' + el.id : '';
    var cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    var t = el.closest('.gig') ? ' in ' + ((el.closest('.gig').querySelector('.gig-title') || {}).textContent || '') : '';
    return el.tagName.toLowerCase() + id + (cls ? '.' + cls : '') + t + ' @' + Math.round(p.x1) + ',' + p.y;
  }
  function check() {
    build();
    var r = reachability();
    var must = plats.filter(function (p) {
      return (p.el.classList.contains('gig-link') || p.el.classList.contains('entry') || p === machineP) && (p.kind === 'solid' || p.kind === 'oneway');
    });
    forms().forEach(function (f) { var s = homeOf(f); if (s) must.push(s.p); });
    var missing = must.filter(function (p) { return !r.seen.has(p); }).map(describe);
    var homes = forms().concat([MACHINE]).map(function (f) { return f + ': ' + (homeOf(f) ? 'ok' : 'NO SPOT (' + ((BY[f] || {}).home || 'data-machine') + ')'); });
    // somewhere Mike would stand with a solid thing right above his head
    var lowCeilings = [];
    plats.forEach(function (p) {
      if (p.kind === 'hidden') return;
      plats.forEach(function (c) {
        if (c === p || c.kind !== 'solid' || c.bottom >= p.y || c.bottom <= p.y - BODY_H) return;
        var w = Math.min(p.x2, c.x2) - Math.max(p.x1, c.x1);
        if (w > (p.x2 - p.x1) * 0.5) lowCeilings.push(describe(p) + ' under ' + describe(c));
      });
    });
    return {
      viewport: window.innerWidth + 'x' + window.innerHeight, platforms: plats.length,
      unreachable: r.miss.filter(function (p) { return !p.skill; }).map(describe),
      mustReachButCannot: missing, homes: homes, lowCeilings: lowCeilings
    };
  }

  /* ================= the loop ================= */
  var raf = 0, last = 0, acc = 0;
  function loop() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = 0;
    if (!on) return;
    var dt = last ? Math.min(0.1, (now - last) / 1000) : STEP;
    last = now;
    acc += dt;
    var n = 0;
    while (acc >= STEP && n < 8) { step(STEP); acc -= STEP; n++; }
    if (n === 8) acc = 0;
    tickText(dt);
    camera(dt);
    render();
    raf = requestAnimationFrame(frame);
  }

  /* ================= keys: only in play mode ================= */
  var CODES = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowDown: 'down', KeyS: 'down',
    Space: 'jump', ArrowUp: 'jump', KeyW: 'jump', KeyX: 'skill', KeyE: 'interact'
  };
  window.addEventListener('keydown', function (e) {
    if (!on || e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === 'Escape') { e.preventDefault(); stop(); return; }
    if (DEV && e.code === 'Backquote') { debug = !debug; reachCache = null; if (debug) console.log('[level] check', check()); return; }
    var a = CODES[e.code];
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (a === 'left' || a === 'right' || a === 'down') keys[a] = true;
    if (a === 'down' && !e.repeat) pressed.drop = true;
    if (!e.repeat && (a === 'jump' || a === 'skill' || a === 'interact')) pressed[a] = true;
  }, true);
  window.addEventListener('keyup', function (e) {
    var a = CODES[e.code];
    if (a === 'left' || a === 'right' || a === 'down') keys[a] = false;
  }, true);
  window.addEventListener('blur', function () { keys.left = keys.right = keys.down = false; });

  /* ================= layout changes ================= */
  // (on phones the address bar showing and hiding resizes the window: just measure again)
  window.addEventListener('resize', function () { if (on) rebuildSoon(); });
  // across 1000px the layout and the scale of the world change: end the run
  mqDesk.addEventListener && mqDesk.addEventListener('change', function () { stop(); });
  mqTouch.addEventListener && mqTouch.addEventListener('change', function () { if (on) { hudWords(); pad.hidden = !touchUI(); } });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (on) build(); });
  if (window.ResizeObserver) new ResizeObserver(function () { if (on) rebuildSoon(); textEls = []; }).observe(document.getElementById('content') || document.body);
  H.onPageScroll(function () { if (on && !M.freeze) rebuildSoon(120); });
  window.addEventListener('load', function () { if (on) build(); });

  H.onReady(function (s) { SPR = s; });

  window.MikeLevel = {
    start: start,
    stop: function () { stop(); },
    isOn: function () { return on; },
    JUMP_HEIGHT: JUMP_HEIGHT
  };
  if (DEV) {
    // for tuning by hand from the console: MikeLevel.dev.check(), .tp(x, y), .state()
    window.MikeLevel.dev = {
      check: check,
      // from each home: what a plain-jumping Mike can't reach (homes, gig cards, log entries)
      fromHomes: function () {
        build();
        var must = plats.filter(function (p) {
          return (p.el.classList.contains('gig-link') || p.el.classList.contains('entry') || p === machineP) && p.kind !== 'hidden';
        });
        forms().forEach(function (f) { var s = homeOf(f); if (s) must.push(s.p); });
        var out = {};
        forms().forEach(function (f) {
          var s = homeOf(f);
          if (!s) { out[f] = 'NO HOME'; return; }
          var r = reachability(s.p);
          out[f] = must.filter(function (p) { return !r.seen.has(p); }).map(describe);
        });
        return out;
      },
      build: build,
      state: function () { return M; },
      plats: function () { return plats; },
      spots: function () { return spots; },
      arm: function () { return arm; },
      step: function (n, press) { for (var i = 0; i < (n || 1); i++) { if (press) { Object.keys(press).forEach(function (kk) { if (kk in keys) keys[kk] = press[kk]; else pressed[kk] = press[kk]; }); } step(STEP); tickText(STEP); } camera(1); render(); return { x: M.x, y: M.y, ground: M.ground && describe(M.ground), form: form }; },
      tp: function (x, y) { M.dropIn = null; M.x = x; M.y = y; M.vy = 0; M.ground = null; M.groundEl = null; return this.step(1); },
      keys: keys,
      ctx: function () { var c = skillCtx(); return c && { kind: c.kind, label: c.label, as: c.as, target: c.target && (c.target.el && !c.target.x1 ? c.target.el.className : describe(c.target)) }; },
      bubble: function () { return bubbleState; },
      debug: function (v) { debug = v == null ? !debug : v; reachCache = null; render(); return debug; }
    };
  }
})();
