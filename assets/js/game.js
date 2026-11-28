/* Home page: all six Mikes on the hero name, the wipe into the full-screen character
   select, and the gig board carousel. "Walk as …" hands over to level.js (play mode:
   the whole page becomes a platformer level, desktop only) through window.MikeHome.
   Vanilla JS + <canvas>. Mike texts come from #game-data (_data/mikes.yml), project
   cards from Liquid, so nothing here is hard-coded. */
(function () {
  'use strict';

  var dataEl = document.getElementById('game-data');
  if (!dataEl) return;
  var DATA;
  try { DATA = JSON.parse(dataEl.textContent); } catch (e) { return; }

  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var MIKES = DATA.mikes || [];
  var BY = {};
  MIKES.forEach(function (m) { BY[m.id] = m; });
  var FORMS = MIKES.map(function (m) { return m.id; });
  var BASE = (DATA.base || '/').replace(/\/$/, '');
  // THE MACHINE (_data/machine.yml): a seventh choice once all six stories are heard.
  var MACHINE = 'machine', MC = DATA.machine || {};
  var MACHINE_M = {
    id: MACHINE, name: MC.title || 'The Machine', color: MC.color || '#c4b5fd',
    ability: MC.ability || '', ability_text: MC.ability_text || '', style: MC.style || '',
    origin: MC.text || '', stats: MC.stats || {}, albums: []
  };
  function mikeOf(f) { return f === MACHINE ? MACHINE_M : BY[f]; }

  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = mqReduce.matches;
  var hasTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

  /* ---------- saved choice (localStorage can throw: private mode, blocked storage) ---------- */
  var KEY = 'mike.form';
  function loadForm() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function saveForm(f) { try { localStorage.setItem(KEY, f); } catch (e) { /* not saved, fine */ } }
  // Stories heard in play mode (level.js), shown on the portraits too.
  function loadList(k) {
    try { var v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function saveList(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* not saved, fine */ } }
  function machineOpen() {
    var h = loadList('mike.heard');
    return FORMS.length > 0 && FORMS.every(function (f) { return h.indexOf(f) >= 0; });
  }
  // everyone on the select: the six, plus THE MACHINE once he is unlocked
  function selForms() { return machineOpen() ? FORMS.concat([MACHINE]) : FORMS.slice(); }
  // which sprites a form shows: THE MACHINE takes each Mike's look in turn
  function lookAt(f, i) { return f === MACHINE ? FORMS[((i % FORMS.length) + FORMS.length) % FORMS.length] : f; }
  var form = loadForm();
  if (selForms().indexOf(form) < 0) form = FORMS[0] || 'hardware';

  /* ---------- sprites ---------- */
  var SPR = null; // SPR[group][anim] = { img, frames, fps, loop, w, h }

  function loadSprites() {
    var base = new URL(DATA.sprites, location.href);
    return fetch(base.href).then(function (r) {
      if (!r.ok) throw new Error('sprites.json ' + r.status);
      return r.json();
    }).then(function (man) {
      var out = {}, waits = [];
      Object.keys(man).forEach(function (group) {
        out[group] = {};
        Object.keys(man[group]).forEach(function (name) {
          var a = man[group][name];
          var img = new Image();
          out[group][name] = { img: img, frames: a.frames, fps: a.fps, loop: a.loop, w: a.frameWidth, h: a.frameHeight };
          waits.push(new Promise(function (ok, fail) {
            img.onload = ok;
            img.onerror = function () { fail(new Error('missing ' + a.file)); };
            img.src = new URL(a.file, base).href;
          }));
        });
      });
      return Promise.all(waits).then(function () { return out; });
    });
  }

  // One frame with its top-left at (x, y); flip mirrors it inside its own box.
  function drawFrame(ctx, a, f, x, y, flip) {
    f = Math.max(0, Math.min(a.frames - 1, f | 0));
    if (!flip) { ctx.drawImage(a.img, f * a.w, 0, a.w, a.h, x, y, a.w, a.h); return; }
    ctx.save();
    ctx.translate(x + a.w, y);
    ctx.scale(-1, 1);
    ctx.drawImage(a.img, f * a.w, 0, a.w, a.h, 0, 0, a.w, a.h);
    ctx.restore();
  }
  function pixelCtx(c) { var ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false; return ctx; }
  // Each sprite pixel maps to a whole number of device pixels.
  function fitCanvas(c, w, h, cssScale) {
    var dpr = window.devicePixelRatio || 1;
    var k = Math.max(1, Math.round(cssScale * dpr));
    c.width = w * k;
    c.height = h * k;
    c.style.width = (w * k / dpr) + 'px';
    c.style.height = (h * k / dpr) + 'px';
    return k;
  }
  function rect(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
  function lighten(hex, amt) {
    var n = parseInt(hex.slice(1), 16), out = '#';
    [16, 8, 0].forEach(function (sh) {
      var v = (n >> sh) & 255;
      v = Math.round(v + (255 - v) * amt);
      out += (v < 16 ? '0' : '') + v.toString(16);
    });
    return out;
  }
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function smooth() { return reduced ? 'auto' : 'smooth'; }
  function easeInOut(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
  function headH() { var h = $('topbar'); return h ? h.offsetHeight : 0; }
  // Jump straight to a scroll position, even with html { scroll-behavior: smooth }.
  function jumpTo(y) {
    var old = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    root.style.scrollBehavior = old;
  }

  // The arm stands this far behind Mike (in sprite pixels); was 30, the user found it too close.
  var ARM_GAP = 46, BOT_GAP = 26;
  // Idle → ability → idle loop for a Mike standing still. off staggers them.
  var AB_DUR = 0.6;
  function loopState(t, len) {
    var u = ((t % len) + len) % len;
    if (u < len - AB_DUR) return { anim: 'idle', frame: Math.floor(u * 5) % 4 };
    return { anim: 'ability', frame: Math.min(5, Math.floor((u - (len - AB_DUR)) * 10)) };
  }

  /* ================= hero: all six Mikes on the name ================= */
  var heroEl = $('hero'), heroName = $('hero-name'), castC = $('hero-cast'), picksEl = $('hero-picks');
  var heroLines = Array.prototype.slice.call(heroName.querySelectorAll('.hero-line'));
  var cast = { ctx: pixelCtx(castC), k: 1, S: 1, dpr: 1, t: 0, slots: [], btns: [] };
  var heroVisible = true;
  var measureCtx = document.createElement('canvas').getContext('2d');

  function layoutHero() {
    var dpr = window.devicePixelRatio || 1;
    var cs = getComputedStyle(heroLines[0]);
    var fs = parseFloat(cs.fontSize) || 120;
    measureCtx.font = cs.fontWeight + ' ' + fs + 'px ' + cs.fontFamily;
    var mm = measureCtx.measureText('H');
    var asc = mm.fontBoundingBoxAscent || fs * 0.9;
    var cap = mm.actualBoundingBoxAscent || fs * 0.7;
    // Mike about half the letter height, at a whole number of device pixels per sprite pixel,
    // and never below one CSS pixel per sprite pixel (on phones half the letter is too small to see or tap)
    var k = Math.max(1, Math.round(dpr), Math.round(cap * 0.5 / 58 * dpr));
    cast.k = k; cast.dpr = dpr; cast.S = k / dpr;
    heroName.style.setProperty('--mh', Math.round(60 * cast.S + 8) + 'px');

    var W = heroEl.clientWidth, H = heroEl.clientHeight;
    castC.width = Math.round(W * dpr); castC.height = Math.round(H * dpr);
    cast.ctx = pixelCtx(castC);
    var hr = heroEl.getBoundingClientRect();

    // three Mikes per line, each on a letter, spread along the line
    var slots = [], glyph = [];
    heroLines.forEach(function (line) {
      var node = line.firstChild;
      if (!node || node.nodeType !== 3) return;
      var lr = document.createRange();
      lr.selectNodeContents(node);
      var lb = lr.getBoundingClientRect();
      glyph.push({ top: lb.top - hr.top + (asc - cap), left: lb.left - hr.left, right: lb.right - hr.left, bottom: lb.bottom - hr.top });
      var text = node.textContent, idx = [];
      for (var i = 0; i < text.length; i++) if (/\S/.test(text[i])) idx.push(i);
      var per = Math.min(3, idx.length);
      for (var j = 0; j < per; j++) {
        var ci = idx[Math.floor((j + 0.5) * idx.length / per)];
        var r = document.createRange();
        r.setStart(node, ci); r.setEnd(node, ci + 1);
        var b = r.getBoundingClientRect();
        // b.top is the top of the font's content box: baseline = top + ascent, letters start cap above it
        slots.push({ x: b.left + b.width / 2 - hr.left, y: b.top - hr.top + (asc - cap) + Math.max(1, Math.round(cast.S)) });
      }
    });
    cast.slots = slots.slice(0, FORMS.length).map(function (s, i) {
      return { x: s.x, y: s.y, form: FORMS[i], facing: s.x < W / 2 ? 1 : -1, len: 2.5 + ((i * 7) % 5) * 0.34, off: i * 0.87 };
    });
    // Where the letters are, for the level's hand-placed platforms in the hero (level.css).
    if (glyph.length) {
      heroEl.style.setProperty('--l1', Math.round(glyph[0].top) + 'px');
      heroEl.style.setProperty('--l2', Math.round(glyph[glyph.length - 1].top) + 'px');
      heroEl.style.setProperty('--nb', Math.round(glyph[glyph.length - 1].bottom) + 'px');
      heroEl.style.setProperty('--nl', Math.round(Math.min.apply(null, glyph.map(function (g) { return g.left; }))) + 'px');
      heroEl.style.setProperty('--nr', Math.round(W - Math.max.apply(null, glyph.map(function (g) { return g.right; }))) + 'px');
    }
    placePicks();
    drawCast();
  }

  // An invisible button over each Mike: click (or Enter) picks him and goes to the select.
  function placePicks() {
    var S = cast.S;
    cast.slots.forEach(function (s, i) {
      var b = cast.btns[i];
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.className = 'hero-pick';
        b.addEventListener('click', function () { pickFromHero(i); });
        picksEl.appendChild(b);
        cast.btns[i] = b;
      }
      var m = BY[s.form];
      b.setAttribute('aria-label', 'Pick ' + (m ? m.name : s.form));
      b.setAttribute('aria-pressed', s.form === form ? 'true' : 'false');
      b.style.left = Math.round(s.x - 18 * S) + 'px';
      b.style.top = Math.round(s.y - 58 * S) + 'px';
      b.style.width = Math.round(36 * S) + 'px';
      b.style.height = Math.round(58 * S) + 'px';
      b.hidden = !SPR;
    });
  }

  function pickFromHero(i) {
    var s = cast.slots[i];
    if (!s) return;
    var hr = heroEl.getBoundingClientRect();
    var from = { x: hr.left + s.x, y: hr.top + s.y, scale: cast.S, facing: s.facing };
    if (s.form !== form) selectForm(s.form, 0);
    goToSelect(from);
  }

  function drawCast() {
    var g = cast.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, castC.width, castC.height);
    if (!SPR || cast.off) return; // play mode: the Mikes stand at their homes instead
    var k = cast.k, u = cast.dpr / k, S = cast.S;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.imageSmoothingEnabled = false;
    cast.slots.forEach(function (s) {
      if (s.hidden) return;
      var set = SPR[s.form];
      if (!set) return;
      var st = reduced ? { anim: 'idle', frame: 0 } : loopState(cast.t + s.off, s.len);
      var sx = Math.round(s.x * u), sy = Math.round(s.y * u), flip = s.facing < 0;
      if (s.form === 'robotic' && SPR['robotic-companion']) {
        // the robot replays Mike's moves 0.4 s later
        var bs = reduced ? st : loopState(cast.t + s.off - 0.4, s.len);
        var ra = SPR['robotic-companion'][bs.anim];
        drawFrame(g, ra, bs.frame, Math.round(sx - s.facing * BOT_GAP) - 32, sy - 63, flip);
      }
      if (s.form === 'automation' && SPR['automation-companion']) {
        var aa = SPR['automation-companion'][st.anim] || SPR['automation-companion'].idle;
        drawFrame(g, aa, st.frame, Math.round(sx - s.facing * ARM_GAP) - (flip ? 40 : 24), sy - 63, flip);
      }
      drawFrame(g, set[st.anim], st.frame, sx - 32, sy - 63, flip);
    });
    void S;
  }

  $('hero-go').addEventListener('click', function (e) {
    e.preventDefault();
    var i = -1;
    cast.slots.forEach(function (s, j) { if (s.form === form) i = j; });
    if (i >= 0 && SPR) pickFromHero(i); else goToSelect(null);
  });

  /* ---- the scroll-driven wedge on the seam between the hero and the select ---- */
  var band = $('wedge-band'), wedge = $('wedge'), wedgeRaf = 0;
  function moveWedge() {
    wedgeRaf = 0;
    if (reduced) { wedge.style.removeProperty('--wx'); return; }
    var r = band.getBoundingClientRect(), vh = window.innerHeight;
    if (r.bottom < -50 || r.top > vh + 50) return;
    var p = Math.max(0, Math.min(1, (vh - r.top) / (vh + r.height)));
    wedge.style.setProperty('--wx', (-85 + 170 * p).toFixed(2) + '%');
  }
  window.addEventListener('scroll', function () { if (!wedgeRaf) wedgeRaf = requestAnimationFrame(moveWedge); }, { passive: true });

  /* ================= the orchestrated move: hero → select (about 1 s) =================
     A purple wedge wipes across while the chosen Mike jumps out of the hero; behind the
     wedge the page jumps to the select; Mike falls into the card and the shutters open. */
  var going = false;
  function selectTop() { return selEl.getBoundingClientRect().top + window.pageYOffset - headH(); }

  function goToSelect(from) {
    if (going) return;
    if (reduced || !SPR || !window.requestAnimationFrame) {
      jumpTo(selectTop());
      focusCard();
      return;
    }
    going = true;
    var wipe = document.createElement('div'), slab = document.createElement('i');
    wipe.className = 'wipe';
    wipe.setAttribute('aria-hidden', 'true');
    wipe.appendChild(slab);
    document.body.appendChild(wipe);

    var fly = document.createElement('canvas');
    fly.className = 'flyer';
    fly.setAttribute('aria-hidden', 'true');
    var fk = fitCanvas(fly, 64, 64, sel.k / (window.devicePixelRatio || 1));
    var fw = parseFloat(fly.style.width), fh = parseFloat(fly.style.height);
    var fctx = pixelCtx(fly);
    document.body.appendChild(fly);

    var vw = window.innerWidth, vh = window.innerHeight;
    var src = from || { x: vw / 2, y: vh * 0.55, scale: 2, facing: 1 };
    var s0 = Math.min(1, (src.scale || 2) / (fw / 64));
    var target = null, t0 = 0, jumped = false, opened = false, landed = false;

    function drawFly(f) {
      fctx.setTransform(1, 0, 0, 1, 0, 0);
      fctx.clearRect(0, 0, fly.width, fly.height);
      fctx.setTransform(fk, 0, 0, fk, 0, 0);
      fctx.imageSmoothingEnabled = false;
      drawFrame(fctx, SPR[lookAt(form, sel.look)].jump, f, 0, 0, false);
    }
    function place(x, y, s) {
      // (x, y) = feet in viewport px
      fly.style.transform = 'translate(' + Math.round(x - fw / 2) + 'px,' + Math.round(y - fh * 63 / 64) + 'px) scale(' + s.toFixed(3) + ')';
      fly.style.transformOrigin = '50% 98%';
    }
    place(src.x, src.y, s0);
    drawFly(0);

    function stepT(now) {
      if (!t0) t0 = now;
      var t = now - t0;
      // wedge: in (0-450 ms), out (450-1000 ms)
      var wx = t < 450 ? -120 + 120 * easeInOut(t / 450) : 120 * easeInOut(Math.min(1, (t - 450) / 550));
      slab.style.transform = 'translateX(' + wx.toFixed(2) + '%)';

      if (t < 450) {
        var p = t / 450;
        var x = src.x + (vw / 2 - src.x) * p;
        var y = src.y - Math.sin(p * Math.PI * 0.5) * (src.y + fh * 0.2) * 1.05;
        place(x, y, s0 + (1 - s0) * p);
        drawFly(p < 0.15 ? 0 : 1);
      } else {
        if (!jumped) {
          jumped = true;
          booted = true;
          card.classList.add('pre-boot');
          selCanvas.style.visibility = 'hidden';
          jumpTo(selectTop());
          var cr = selCanvas.getBoundingClientRect();
          target = { x: cr.left + cr.width / 2, y: cr.top + cr.height * 63 / 64 };
        }
        if (t >= 680 && !opened) { opened = true; card.classList.remove('pre-boot'); }
        var q = Math.min(1, (t - 450) / 470);
        var e = q * q;
        place(target.x, -fh * 0.1 + (target.y + fh * 0.1) * e, 1);
        drawFly(q < 0.85 ? 2 : 3);
        if (q >= 1 && !landed) {
          landed = true;
          fly.remove();
          selCanvas.style.visibility = '';
          sel.drop = null;
          sel.anim = 'ability'; sel.t = 0;
          drawSelect(true);
          kick();
        }
      }
      if (t < 1000) requestAnimationFrame(stepT);
      else { wipe.remove(); if (!landed) { fly.remove(); selCanvas.style.visibility = ''; } going = false; focusCard(); }
    }
    requestAnimationFrame(stepT);
  }
  function focusCard() { try { selMikeBtn.focus({ preventScroll: true }); } catch (e) { /* old browsers */ } }

  /* ================= the Mike card: full screen ================= */
  var STATS = [['power', 'Power'], ['speed', 'Speed'], ['range', 'Range'], ['brain', 'Brain'], ['sleep', 'Sleep']];
  var selEl = $('select'), card = $('card'), screen = card.querySelector('.mcard-screen');
  var selStage = $('sel-stage'), selCanvas = $('sel-canvas'), selPlat = $('sel-platform'), cardBg = $('card-bg');
  var selMikeBtn = $('sel-mike'), selLive = $('sel-live'), startBtn = $('press-start');
  var panelText = $('sel-text'), albumsEl = $('sel-albums');
  var portraits = Array.prototype.slice.call(document.querySelectorAll('.portrait'));
  // look: which Mike THE MACHINE looks like right now (moves on at each ability)
  var sel = { anim: 'idle', t: 0, drawn: '', ctx: pixelCtx(selCanvas), k: 1, pctx: pixelCtx(selPlat), pk: 1, drop: null, look: 0 };
  var selInView = false, portraitT = 0;
  var IDLE_FOR = 2.2; // seconds of idle between two abilities on the card

  var statRows = {};
  STATS.forEach(function (s) {
    var li = selEl.querySelector('[data-stat="' + s[0] + '"]');
    if (!li) return;
    statRows[s[0]] = { label: s[1], segs: li.querySelectorAll('.bar i'), num: li.querySelector('.stat-num'), sr: li.querySelector('.vh'), painted: null, tw: null };
  });

  var portraitState = portraits.map(function (b) {
    var c = b.querySelector('canvas');
    var k = fitCanvas(c, 32, 32, 2);
    return { el: b, form: b.getAttribute('data-form'), ctx: pixelCtx(c), k: k, drawn: -1 };
  });

  var mqNarrow = window.matchMedia('(max-width: 1100px)');
  // The big Mike scales with the screen height (whole pixels), the card fills the viewport.
  function sizeSelect() {
    var sw = screen.clientWidth || 300, sh = screen.clientHeight || 400;
    // narrow: the card can grow with its content (phones), so go by the viewport, not the card
    var vh = Math.max(300, (window.innerHeight || sh) - headH());
    var s = mqNarrow.matches
      ? Math.floor(Math.min(sw * 0.6, vh * 0.34) / 64)
      : Math.floor(Math.min(sh * 0.5, sw * 0.3) / 64);
    s = Math.max(2, Math.min(10, s));
    sel.k = fitCanvas(selCanvas, 64, 64, s);
    sel.pk = fitCanvas(selPlat, 64, 6, s);
    sel.ctx = pixelCtx(selCanvas);
    sel.pctx = pixelCtx(selPlat);
    drawSelect(true);
    drawPlatform();
    placeArrows();
  }

  // On narrow screens the big Mike isn't in the middle of the card: move the arrows to him.
  function placeArrows() {
    if (mqNarrow.matches) screen.style.setProperty('--arrow-y', Math.round(selStage.offsetTop + selStage.offsetHeight / 2) + 'px');
    else screen.style.removeProperty('--arrow-y');
  }

  function drawSelect(force) {
    var a, f, look = lookAt(form, sel.look);
    if (sel.drop) {
      a = SPR && SPR[look] && SPR[look].jump;
      f = sel.drop.t < 0.36 ? 2 : 3;
    } else {
      a = SPR && SPR[look] && SPR[look][sel.anim];
      if (!a) return;
      f = reduced ? 0 : sel.anim === 'idle' ? Math.floor(sel.t * a.fps) % a.frames : Math.min(a.frames - 1, Math.floor(sel.t * a.fps));
    }
    if (!a) return;
    var key = form + look + (sel.drop ? 'drop' : sel.anim) + f + sel.k;
    if (!force && key === sel.drawn) return;
    sel.drawn = key;
    var g = sel.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, selCanvas.width, selCanvas.height);
    g.setTransform(sel.k, 0, 0, sel.k, 0, 0);
    g.imageSmoothingEnabled = false;
    drawFrame(g, a, f, 0, 0, false);
  }

  // A small pixel platform in the current Mike's colour.
  function drawPlatform() {
    var m = mikeOf(form), c = m ? m.color : '#6d5ff0', hi = lighten(c, 0.5);
    var g = sel.pctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, selPlat.width, selPlat.height);
    g.setTransform(sel.pk, 0, 0, sel.pk, 0, 0);
    rect(g, 14, 0, 36, 1, '#ffffff');
    rect(g, 13, 1, 38, 1, hi);
    rect(g, 12, 2, 40, 3, c);
    rect(g, 13, 5, 38, 1, 'rgba(0,0,0,0.35)');
  }

  // Faint circuit traces behind everything on the card, drawn once per size.
  function drawCardBg() {
    var w = Math.ceil(screen.clientWidth / 3), h = Math.ceil(screen.clientHeight / 3);
    if (!w || !h) return;
    cardBg.width = w; cardBg.height = h;
    var g = cardBg.getContext('2d'), rand = rng(11);
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(237,233,254,0.08)';
    function px(x, y, ww, hh) { g.fillRect(x, y, ww, hh); }
    var n = Math.round(w * h / 2600);
    for (var i = 0; i < n; i++) {
      var x = Math.floor(rand() * w), y = 4 + Math.floor(rand() * (h - 8) / 3) * 3;
      var len = 6 + Math.floor(rand() * 30);
      px(x - 1, y - 1, 3, 3);
      px(x, y, len, 1);
      x += len;
      var dy = (rand() < 0.5 ? -1 : 1) * (3 + Math.floor(rand() * 3) * 3);
      var sg = dy < 0 ? -1 : 1;
      for (var s = 0; s < Math.abs(dy); s++) { x++; y += sg; px(x, y, 1, 1); }
      var len2 = 6 + Math.floor(rand() * 34);
      px(x, y, len2, 1);
      x += len2;
      if (rand() < 0.5) { px(x - 1, y - 2, 3, 1); px(x - 1, y + 2, 3, 1); px(x - 2, y - 1, 1, 3); px(x + 2, y - 1, 1, 3); }
      else px(x, y - 1, 3, 3);
    }
  }

  function drawPortraits(force) {
    portraitState.forEach(function (ps) {
      if (ps.el.hidden) return;
      var look = lookAt(ps.form, Math.floor(portraitT / 0.6));
      var a = SPR && SPR[look] && SPR[look].idle;
      if (!a) return;
      var f = reduced ? 0 : Math.floor(portraitT * a.fps) % a.frames;
      if (!force && look + f === ps.drawn) return;
      ps.drawn = look + f;
      var g = ps.ctx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, g.canvas.width, g.canvas.height);
      g.setTransform(ps.k, 0, 0, ps.k, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(a.img, f * a.w + 16, 2, 32, 32, 0, 0, 32, 32); // head and shoulders
    });
  }

  function paintStat(row, v) {
    row.painted = v;
    for (var i = 0; i < row.segs.length; i++) row.segs[i].classList.toggle('on', i < v);
  }
  function setStat(key, v, animate) {
    var row = statRows[key];
    if (!row) return;
    v = Math.max(0, Math.min(10, Math.round(+v || 0)));
    row.num.textContent = v;
    row.sr.textContent = row.label + ' ' + v + ' of 10';
    var from = row.painted == null ? v : row.painted;
    if (animate && !reduced && from !== v) row.tw = { from: from, to: v, t: 0 };
    else { row.tw = null; paintStat(row, v); }
  }

  // Story and skill in one panel. Album titles from mikes.yml get their own colour,
  // their covers go under the story.
  function renderPanel() {
    var m = mikeOf(form);
    if (!m) return;
    panelText.textContent = '';
    albumsEl.textContent = '';
    var s = m.origin || '', albums = m.albums || [], marks = [];
    albums.forEach(function (a) { var i = s.indexOf(a.title); if (i >= 0) marks.push({ i: i, a: a }); });
    marks.sort(function (p, q) { return p.i - q.i; });
    var pos = 0;
    marks.forEach(function (mk) {
      if (mk.i < pos) return;
      panelText.appendChild(document.createTextNode(s.slice(pos, mk.i)));
      var sp = document.createElement('span');
      sp.className = 'album';
      sp.style.color = mk.a.color;
      sp.textContent = mk.a.title;
      panelText.appendChild(sp);
      pos = mk.i + mk.a.title.length;
    });
    panelText.appendChild(document.createTextNode(s.slice(pos)));
    albums.forEach(function (a) {
      if (!a.cover) return;
      var li = document.createElement('li'), img = document.createElement('img');
      img.src = /^https?:/.test(a.cover) ? a.cover : BASE + a.cover;
      img.alt = a.title + ' album cover';
      img.title = a.title;
      img.width = 60; img.height = 60;
      img.loading = 'lazy';
      li.style.setProperty('--ac', a.color || '#fff');
      li.appendChild(img);
      albumsEl.appendChild(li);
    });
    albumsEl.hidden = !albumsEl.children.length;
    $('sel-skill-name').textContent = (m.ability || '') + '.';
    $('sel-skill-text').textContent = [m.ability_text, m.style].filter(Boolean).join(' ');
  }

  // Fill in everything for the current Mike. dir: -1 / 1 for a slide, 0 for none.
  function updateSelect(dir, announce) {
    var list = selForms(), i = list.indexOf(form), m = mikeOf(form);
    if (!m) return;
    $('sel-total').textContent = list.length;
    root.style.setProperty('--c', m.color);
    selEl.style.setProperty('--c', m.color);
    $('sel-num').textContent = i + 1;
    $('sel-name').textContent = m.name;
    $('sel-ability').textContent = m.ability;
    $('press-name').textContent = m.name;
    selMikeBtn.setAttribute('aria-label', 'Walk as ' + m.name);
    renderPanel();
    STATS.forEach(function (s) { setStat(s[0], (m.stats || {})[s[0]], announce); });
    portraits.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-form') === form ? 'true' : 'false'); });
    cast.btns.forEach(function (b, j) { var s = cast.slots[j]; if (s) b.setAttribute('aria-pressed', s.form === form ? 'true' : 'false'); });
    if (announce) selLive.textContent = m.name + ', ' + (i + 1) + ' of ' + list.length + '. ' + m.ability + '.';
    sel.t = 0;
    sel.anim = announce && !reduced ? 'ability' : 'idle';
    if (dir && !reduced && selCanvas.animate) {
      selCanvas.animate(
        [{ transform: 'translateX(' + (dir * 40) + '%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' }
      );
    }
    drawSelect(true);
    drawPlatform();
    kick();
  }

  function tickSelect(dt) {
    if (sel.drop) {
      sel.drop.t += dt;
      if (sel.drop.t > 0.5) { sel.drop = null; sel.anim = 'ability'; sel.t = 0; }
    } else if (!reduced) {
      sel.t += dt;
      // idle → ability → idle, on a loop
      if (sel.anim === 'ability') {
        var a = SPR[lookAt(form, sel.look)].ability;
        if (sel.t >= a.frames / a.fps) { sel.anim = 'idle'; sel.t = 0; }
      } else if (sel.t >= IDLE_FOR) {
        // THE MACHINE turns into the next Mike for each ability
        if (form === MACHINE) sel.look++;
        sel.anim = 'ability'; sel.t = 0;
      }
    }
    drawSelect(false);
    portraitT += dt;
    drawPortraits(false);
    Object.keys(statRows).forEach(function (k) {
      var row = statRows[k], tw = row.tw;
      if (!tw) return;
      tw.t = Math.min(1, tw.t + dt / 0.35);
      var e = 1 - Math.pow(1 - tw.t, 3);
      paintStat(row, Math.round(tw.from + (tw.to - tw.from) * e));
      if (tw.t >= 1) row.tw = null;
    });
  }

  function selectForm(f, dir) {
    if (f === form || selForms().indexOf(f) < 0) return;
    form = f;
    saveForm(f);
    updateSelect(dir, true);
  }
  function switchBy(delta) {
    var list = selForms(), n = list.length, i = list.indexOf(form);
    selectForm(list[((i + delta) % n + n) % n], delta > 0 ? 1 : -1);
  }

  $('sel-prev').addEventListener('click', function () { switchBy(-1); });
  $('sel-next').addEventListener('click', function () { switchBy(1); });
  startBtn.addEventListener('click', startWalk);
  portraits.forEach(function (b) {
    b.addEventListener('click', function () {
      var f = b.getAttribute('data-form');
      var list = selForms();
      selectForm(f, list.indexOf(f) > list.indexOf(form) ? 1 : -1);
    });
  });
  // Play mode is desktop only (level.js); below that the card only switches Mikes.
  var mqDesk = window.matchMedia('(min-width: 1000px)');
  function canPlay() { return mqDesk.matches && !!window.MikeLevel && !!SPR; }
  function setKeysHint() {
    $('sel-keys').textContent = hasTouch && !mqDesk.matches ? 'Swipe or tap a face to switch'
      : mqDesk.matches ? '← → or A D to switch · Enter to walk' : '← → or A D to switch';
  }
  setKeysHint();
  mqDesk.addEventListener && mqDesk.addEventListener('change', setKeysHint);
  function startWalk() { if (canPlay()) window.MikeLevel.start(form); }
  function levelOn() { return !!(window.MikeLevel && window.MikeLevel.isOn()); }

  // A check mark on the portraits whose story was heard in play mode; THE MACHINE's face
  // shows up once all six are heard.
  function markPortraits() {
    var heard = loadList('mike.heard'), open = machineOpen();
    portraits.forEach(function (b) {
      var f = b.getAttribute('data-form'), m = mikeOf(f);
      if (f === MACHINE) { b.hidden = !open; return; }
      var h = heard.indexOf(f) >= 0;
      b.setAttribute('data-heard', h ? 'true' : 'false');
      b.setAttribute('aria-label', (m ? m.name : f) + (h ? ', story heard' : ''));
    });
    $('sel-total').textContent = selForms().length;
    if (!open && form === MACHINE) selectForm(FORMS[0], 0); // progress was cleared
    drawPortraits(true);
  }
  markPortraits();

  // Swipe (or mouse-drag) on the big Mike. A press that moved never counts as a click.
  var swipeX = null, swipeY = 0, dragged = false;
  selStage.addEventListener('pointerdown', function (e) { swipeX = e.clientX; swipeY = e.clientY; dragged = false; });
  selStage.addEventListener('pointerup', function (e) {
    if (swipeX == null) return;
    var dx = e.clientX - swipeX, dy = e.clientY - swipeY;
    swipeX = null;
    dragged = Math.abs(dx) > 10 || Math.abs(dy) > 10;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) switchBy(dx < 0 ? 1 : -1);
  });
  selStage.addEventListener('pointercancel', function () { swipeX = null; dragged = true; });
  selMikeBtn.addEventListener('click', function () {
    if (dragged) { dragged = false; return; }
    startWalk();
  });

  // The first time the card scrolls in on its own, the shutters open and Mike drops in.
  var booted = reduced || !('IntersectionObserver' in window);
  if (!booted) { card.classList.add('pre-boot'); selCanvas.style.visibility = 'hidden'; }
  function boot() {
    if (booted) return;
    booted = true;
    card.classList.remove('pre-boot');
    setTimeout(function () {
      selCanvas.style.visibility = '';
      sel.drop = { t: 0 };
      if (selCanvas.animate) {
        selCanvas.animate([{ transform: 'translateY(-110%)' }, { transform: 'none' }],
          { duration: 360, easing: 'cubic-bezier(.55,0,1,.45)' });
      }
      kick();
    }, 320);
  }

  /* ================= the gig board ================= */
  var gigsEl = $('gigs'), view = $('gig-view'), track = $('gig-track');
  var cards = Array.prototype.slice.call(track.querySelectorAll('.gig'));
  var chips = Array.prototype.slice.call(gigsEl.querySelectorAll('.chip'));
  var pgPrev = $('pg-prev'), pgNext = $('pg-next'), pgNum = $('pg-num'), pgTotal = $('pg-total');
  var page = 0, pages = 1;

  function perView() { return Math.max(1, parseInt(getComputedStyle(view).getPropertyValue('--per'), 10) || 1); }
  function gapPx() { return parseFloat(getComputedStyle(track).columnGap) || 16; }
  // One page = per cards. Measured from the cards, since on phones a card is narrower than the view.
  function stride() {
    if (cards.length > 1) {
      var d = cards[1].getBoundingClientRect().left - cards[0].getBoundingClientRect().left;
      if (d > 0) return d * perView();
    }
    return view.clientWidth + gapPx();
  }
  function maxScroll() { return Math.max(0, view.scrollWidth - view.clientWidth); }

  function updatePager() {
    var per = perView();
    pages = Math.max(1, Math.ceil(cards.length / per));
    var sl = view.scrollLeft;
    page = sl >= maxScroll() - 2 && maxScroll() > 0 ? pages - 1 : Math.min(pages - 1, Math.round(sl / stride()));
    pgNum.textContent = page + 1;
    pgTotal.textContent = pages;
    pgPrev.disabled = page <= 0;
    pgNext.disabled = page >= pages - 1;
    var first = cards[page * per];
    var g = first ? first.getAttribute('data-status') : '';
    chips.forEach(function (c) { c.classList.toggle('is-on', c.getAttribute('data-group') === g); });
  }
  function goPage(i) {
    i = Math.max(0, Math.min(pages - 1, i));
    view.scrollTo({ left: Math.min(i * stride(), maxScroll()), behavior: smooth() });
    page = i;
  }
  pgPrev.addEventListener('click', function () { goPage(page - 1); });
  pgNext.addEventListener('click', function () { goPage(page + 1); });
  chips.forEach(function (c) {
    c.addEventListener('click', function () {
      var g = c.getAttribute('data-group');
      for (var i = 0; i < cards.length; i++) {
        if (cards[i].getAttribute('data-status') === g) { goPage(Math.floor(i / perView())); break; }
      }
    });
  });
  var pagerRaf = 0, pageCbs = [];
  view.addEventListener('scroll', function () {
    if (!pagerRaf) pagerRaf = requestAnimationFrame(function () { pagerRaf = 0; updatePager(); pageCbs.forEach(function (cb) { cb(); }); });
  }, { passive: true });
  // Tabbing to a card that's off the page brings its page into view (the browser scrolls it).

  /* ================= visibility ================= */
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) { selInView = entries[0].isIntersecting; kick(); }, { threshold: 0.15 }).observe(selEl);
    new IntersectionObserver(function (entries) { if (entries[0].isIntersecting && !going) boot(); }, { threshold: 0.35 }).observe(card);
    new IntersectionObserver(function (entries) { heroVisible = entries[0].isIntersecting; kick(); }).observe(heroEl);
  } else { selInView = true; }

  /* ================= one loop for everything, paused when nothing is visible ================= */
  var raf = 0, last = 0;
  function wantRun() {
    if (document.hidden || !SPR || reduced) return false;
    return heroVisible || selInView || !!sel.drop;
  }
  function frame(now) {
    raf = 0;
    var dt = last ? Math.min(0.25, (now - last) / 1000) : 0;
    last = now;
    if (!reduced && heroVisible) { cast.t += dt; drawCast(); }
    if (!reduced && (selInView || sel.drop)) tickSelect(dt);
    if (wantRun()) raf = requestAnimationFrame(frame);
    else last = 0;
  }
  function kick() { if (!raf && wantRun()) { last = 0; raf = requestAnimationFrame(frame); } }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (raf) { cancelAnimationFrame(raf); raf = 0; } last = 0; }
    else kick();
  });

  // Card keys: ←/→ or A/D switch Mike, Enter walks. Only while the card is on screen and
  // play mode is off (level.js owns the keys while it runs).
  window.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (levelOn() || !selInView || going) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    var delta = (e.code === 'ArrowLeft' || e.code === 'KeyA') ? -1 : (e.code === 'ArrowRight' || e.code === 'KeyD') ? 1 : 0;
    if (delta) {
      e.preventDefault();
      switchBy(delta);
      if (t && t.classList && t.classList.contains('portrait')) {
        var cur = document.querySelector('.portrait[aria-pressed="true"]');
        if (cur) cur.focus();
      }
      return;
    }
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && (!t || t === document.body || t === root || t === selEl)) {
      e.preventDefault();
      startWalk();
    }
  });

  function relayout() { layoutHero(); sizeSelect(); drawCardBg(); updatePager(); moveWedge(); }
  if (window.ResizeObserver) {
    new ResizeObserver(function () { sizeSelect(); drawCardBg(); }).observe(screen);
    new ResizeObserver(function () { updatePager(); }).observe(view);
    new ResizeObserver(function () { layoutHero(); }).observe(heroEl);
  } else window.addEventListener('resize', relayout);
  mqNarrow.addEventListener && mqNarrow.addEventListener('change', function () { sizeSelect(); });
  mqReduce.addEventListener && mqReduce.addEventListener('change', function (e) {
    reduced = e.matches;
    sel.anim = 'idle'; sel.t = 0;
    drawSelect(true); drawPortraits(true); drawCast(); moveWedge();
    kick();
  });

  /* ================= what level.js gets to use ================= */
  var readyCbs = [];
  window.MikeHome = {
    data: DATA,
    mikes: MIKES,
    byId: BY,
    forms: function () { return FORMS.slice(); },
    sprites: function () { return SPR; },
    onReady: function (cb) { if (SPR) cb(SPR); else readyCbs.push(cb); },
    form: function () { return form; },
    setForm: function (f) { if (f !== form) selectForm(f, 0); },
    reduced: function () { return reduced; },
    drawFrame: drawFrame,
    pixelCtx: pixelCtx,
    lighten: lighten,
    jumpTo: jumpTo,
    headH: headH,
    ARM_GAP: ARM_GAP,
    BOT_GAP: BOT_GAP,
    loadList: loadList,
    saveList: saveList,
    markPortraits: markPortraits,
    // the hero cast hides while the Mikes stand at their homes
    castOff: function (off) { cast.off = !!off; picksEl.hidden = !!off; drawCast(); },
    relayoutHero: layoutHero,
    // carousel
    page: function () { return page; },
    pages: function () { return pages; },
    goPage: function (i, instant) {
      i = Math.max(0, Math.min(pages - 1, i));
      view.scrollTo({ left: Math.min(i * stride(), maxScroll()), behavior: instant || reduced ? 'auto' : 'smooth' });
      page = i;
    },
    pageOf: function (li) {
      var i = Array.prototype.indexOf.call(track.children, li);
      return i < 0 ? 0 : Math.min(pages - 1, Math.floor(i / perView()));
    },
    onPageScroll: function (cb) { pageCbs.push(cb); },
    refreshCards: function () { cards = Array.prototype.slice.call(track.querySelectorAll('.gig')); updatePager(); }
  };

  /* ================= start ================= */
  updateSelect(0, false);
  relayout();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);

  loadSprites().then(function (s) {
    SPR = s;
    FORMS = FORMS.filter(function (f) { return !!SPR[f]; });
    if (selForms().indexOf(form) < 0) form = FORMS[0];
    updateSelect(0, false);
    relayout();
    drawPortraits(true);
    kick();
    readyCbs.splice(0).forEach(function (cb) { cb(SPR); });
  }).catch(function () {
    startBtn.hidden = true;
  });
})();
