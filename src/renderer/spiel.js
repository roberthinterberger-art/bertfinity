// Bertfinity – Easter Egg: ein kleines Jump-and-Run in einem eigenen Tab ohne Terminal.
// „easter egg“ im Eingabefeld (composer.js) ruft openEasterEgg() auf. Held ist die Pixel-Figur
// „claude“ aus avatars.js (mit Krone); sie wird aus deren SVG in kleine Leinwände übertragen.
// Der Spiel-Tab hat kein PTY. Damit renderer.js ihn wie andere Tabs behandeln kann, bringt er
// Ersatzstücke für term (focus, dispose) und fit (fit) mit; tab.game markiert ihn.
// Aus renderer.js: $, tabs, tabCounter, activateTab, closeTab.
// Am Ende springt Bert (Pixel-Porträt von Robert, spiel/bert.png) aus einer großen Feuerwerks-Rakete.
(() => {
  const BERT = new Image();
  BERT.src = 'spiel/bert.png';
  const BERT_AT = 2.2;     // Sekunden nach dem Sieg, bis Bert erscheint
  const BERT_TEXT = 'Bert wünscht euch noch viel Spaß mit Bertfinity.';
  const T = 16;            // Kachelgröße in Spiel-Pixeln
  const VIEW_H = 208;      // sichtbare Höhe der Welt (13 Kacheln)
  const GROUND = 11;       // Reihe, auf der der Boden beginnt
  const FONT = '"SF Mono", Menlo, monospace';
  const STEP = 1 / 120;
  // Gefühl: schnell anlaufen, hoch springen, schneller fallen; kurz loslassen = kleiner Sprung.
  const MAXV = 105, JUMP = 330, G_UP = 850, G_DOWN = 1500, MAXFALL = 420;
  const COYOTE = 0.1, BUFFER = 0.12;

  // ---------- Farben aus styles.css ----------
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const rgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return `rgb(${A.map((v, i) => Math.round(v * t + B[i] * (1 - t))).join(',')})`; };
  function palette() {
    const P = {
      bg: css('--bg') || '#0d0e10', panel: css('--panel') || '#141518', panel2: css('--panel-2') || '#1b1c20',
      line: css('--line') || '#26282d', text: css('--text') || '#e6e3dc', muted: css('--muted') || '#8a8780',
      accent: css('--accent') || '#ffb347',
    };
    for (const c of ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan', 'indigo', 'lime']) P[c] = css(`--c-${c}`) || '#ffffff';
    P.fireworks = [P.accent, P.yellow, P.red, P.blue, P.green, P.purple, P.pink, P.cyan, P.orange, P.lime];
    P.blocks = [P.blue, P.purple, P.green, P.cyan, P.pink, P.orange];
    return P;
  }

  // ---------- Pixel-Figuren ----------
  // SVG der Agenten-Figur lesen: jedes <path> ist eine Farbe, Gruppen-Klassen sagen, wozu es gehört.
  function parseFigure(svgText) {
    const doc = new DOMParser().parseFromString(svgText, 'text/html');
    const svg = doc.querySelector('svg');
    const parts = [];
    for (const p of svg?.querySelectorAll('path') || []) {
      const tags = new Set();
      for (let el = p.parentElement; el && el !== svg; el = el.parentElement) {
        for (const c of (el.getAttribute('class') || '').split(/\s+/)) if (c) tags.add(c);
      }
      const rects = [...(p.getAttribute('d') || '').matchAll(/M(\d+) (\d+)h(\d+)/g)].map((m) => [+m[1], +m[2], +m[3]]);
      parts.push({ color: p.getAttribute('class'), tags, rects });
    }
    return parts;
  }

  function heroColors(P) {
    const a = P.accent;
    return {
      b: a, a, s: mix(a, '#000000', 0.58), l: mix(a, '#ffffff', 0.45), r: mix(P.pink, a, 0.55),
      e: P.red, k: P.bg, w: P.text, m: P.muted, y: P.yellow, p: P.pink, o: P.orange, g: P.green, c: P.cyan,
    };
  }

  // Ein Bild der Figur: Arme unten (fa) oder oben (fb), Gesicht ruhig oder fröhlich, Füße je nach Schritt.
  function heroFrame(parts, colors, { arms, face, feet }) {
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    const g = c.getContext('2d');
    for (const part of parts) {
      const t = part.tags;
      if (t.has('av-bubble') || t.has('av-fx') || t.has('av-wait')) continue;
      if (t.has('av-work') && face !== 'work') continue;
      if (t.has('av-idle') && face !== 'idle') continue;
      if (t.has('av-arm') && !t.has(arms)) continue;
      g.fillStyle = colors[part.color] || colors.b;
      for (const [x, y, w] of part.rects) if (y !== 20) g.fillRect(x, y, w, 1); // Reihe 20 = Füße
    }
    g.fillStyle = colors.s;
    for (const [x, w] of feet) g.fillRect(x, 20, w, 1);
    return c;
  }

  function sprite(rows, colors) {
    const c = document.createElement('canvas');
    c.width = rows[0].length;
    c.height = rows.length;
    const g = c.getContext('2d');
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '.') return;
      g.fillStyle = colors[ch];
      g.fillRect(x, y, 1, 1);
    }));
    return c;
  }

  const BUG_A = [
    '..k......k..',
    '...k....k...',
    '...rrrrrr...',
    '..rwkrrwkr..',
    '.rrrrrrrrrr.',
    '.rsrrsrrsrr.',
    '.rrrrrrrrrr.',
    '..k.k..k.k..',
  ];
  const BUG_B = [...BUG_A.slice(0, 7), '.k.k....k.k.'];
  const SEMI = ['.aa', '.aa', '...', '...', '.aa', '.aa', '..a', '.a.'];

  // ---------- Das Level ----------
  const CODE = [
    'const welt = bauen();', 'for (const s of semikolons) sammeln(s);', 'if (bug) fixen(bug);',
    'let sprung = 330;', 'function springen() {', 'return hoch;', 'while (spass) weiter();',
    '// TODO: Krone polieren', 'await claude.denken();', 'import { krone } from "./claude";',
    'export default welt;', 'const team = ["design", "code", "qa"];', '// hier wohnt kein Bug mehr',
    'try { landen(); } catch { nochmal(); }', 'map(ideen => code)', 'console.log("hallo Robert");',
  ];
  const BG_CODE = [
    '{ }', '</>', '=>', '0 1 1 0', '();', '[ ]', '&&', '!==', '// …', 'async', '1 0 1', '{ ... }', '#!', '::', '<div>', '<>',
  ];

  function buildLevel() {
    const solids = [], movers = [], semis = [], bugs = [], checkpoints = [];
    let n = 0;
    const ground = (a, b) => solids.push({ kind: 'ground', x: a * T, y: GROUND * T, w: (b - a) * T, h: VIEW_H - GROUND * T + 60, i: n++ });
    const block = (col, row, w, label) => solids.push({ kind: 'block', x: col * T, y: row * T, w: w * T, h: VIEW_H - row * T + 60, label, i: n++ });
    const plat = (col, row, w, label) => solids.push({ kind: 'plat', oneWay: true, x: col * T, y: row * T, w: w * T, h: 8, label, i: n++ });
    // Bewegte Plattform: pendelt weich um ax/ay Pixel (Kacheln) von der Grundstellung aus.
    const move = (col, row, w, label, ax, ay, speed) => {
      const m = { kind: 'move', oneWay: true, x: col * T, y: row * T, bx: col * T, by: row * T, w: w * T, h: 8, label, ax: ax * T, ay: ay * T, speed, dx: 0, dy: 0, i: n++ };
      solids.push(m); movers.push(m);
    };
    const semi = (col, row) => semis.push({ x: col * T + 8, y: row * T + 8, taken: false });
    const bug = (a, b, row = GROUND, speed = 26) => bugs.push({ x: a * T + 4, y: row * T - 8, w: 12, h: 8, min: a * T, max: b * T, vx: speed, alive: true, fixT: 0 });
    const checkpoint = (col, row = GROUND) => checkpoints.push({ x: col * T + 8, y: row * T, on: false });

    // A: Einstieg
    ground(0, 20);
    semi(6, 10); semi(7, 10); semi(8, 10);
    plat(11, 8, 4, 'if (neu) {');
    semi(12, 7); semi(13, 7);
    bug(14, 19);
    semi(21, 8); semi(22, 8);
    ground(23, 38);
    block(28, 9, 4, '{ }');
    semi(29, 8); semi(30, 8);
    bug(33, 37);
    ground(41, 50);
    checkpoint(44);
    // B: über den undefined-Abgrund
    plat(51, 9, 3, '</>'); semi(52, 8);
    plat(56, 8, 3, '=> {}'); semi(57, 7);
    plat(61, 7, 3, '[ ]'); semi(62, 6);
    plat(66, 8, 3, '( )'); semi(67, 7);
    ground(72, 82);
    bug(75, 81, GROUND, 30);
    move(83, 9, 3, 'while (true)', 5, 0, 1.1);
    semi(86, 7); semi(88, 7);
    ground(92, 110);
    block(97, 8, 3, 'fn()');
    semi(98, 7);
    checkpoint(104);
    bug(101, 109, GROUND, 32);
    // C: Inseln und Treppe
    ground(113, 119);
    bug(114, 119, GROUND, 22);
    ground(122, 133);
    block(126, 10, 2, '{');
    block(128, 9, 2, '{{');
    block(130, 8, 3, '{{{');
    semi(127, 9); semi(129, 8); semi(131, 7);
    ground(136, 150);
    plat(140, 8, 4, 'try {');
    semi(141, 7); semi(142, 7); semi(143, 7);
    bug(137, 145, GROUND, 28);
    bug(144, 150, GROUND, 36);
    checkpoint(148);
    // D: Aufzug und hohe Plattform
    move(152, 10, 3, 'loop()', 0, -4, 1.3);
    plat(157, 6, 3, 'await');
    semi(158, 5); semi(159, 5);
    ground(162, 185);
    bug(165, 172, GROUND, 30);
    plat(168, 8, 3, 'catch');
    semi(169, 7); semi(170, 7);
    bug(174, 183, GROUND, 34);
    checkpoint(177);
    // E: Endspurt zum Tor
    ground(188, 194);
    semi(190, 9); semi(191, 9);
    ground(197, 216);
    semi(199, 10); semi(200, 10); semi(201, 10);
    block(203, 10, 1, '}');
    block(204, 9, 1, '}');
    block(205, 8, 8, '');
    const goal = { x: 208 * T, y: 8 * T, w: 3 * T, h: 56 };
    return { solids, movers, semis, bugs, checkpoints, goal, width: 216 * T, start: { x: 2 * T, y: GROUND * T } };
  }

  // ---------- Das Spiel ----------
  function createGame(host) {
    const canvas = document.createElement('canvas');
    host.append(canvas);
    const ctx = canvas.getContext('2d');
    const P = palette();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');

    const parts = parseFigure(window.avatarFor('claude'));
    const hc = heroColors(P);
    const HERO = {
      idle: heroFrame(parts, hc, { arms: 'fa', face: 'idle', feet: [[7, 3], [14, 3]] }),
      runA: heroFrame(parts, hc, { arms: 'fa', face: 'idle', feet: [[6, 3], [15, 3]] }),
      runB: heroFrame(parts, hc, { arms: 'fb', face: 'idle', feet: [[8, 3], [13, 3]] }),
      jump: heroFrame(parts, hc, { arms: 'fb', face: 'work', feet: [[7, 2], [15, 2]] }),
      happy: heroFrame(parts, hc, { arms: 'fb', face: 'work', feet: [[7, 3], [14, 3]] }),
    };
    const bugColors = { r: P.red, s: mix(P.red, '#000000', 0.6), w: P.text, k: P.bg };
    const BUG = [sprite(BUG_A, bugColors), sprite(BUG_B, bugColors)];
    const SEMI_IMG = sprite(SEMI, { a: P.accent });

    const bgItems = Array.from({ length: 46 }, (_, i) => ({
      x: Math.random() * 1600, y: 8 + Math.random() * (VIEW_H - 50), depth: 0.15 + Math.random() * 0.3,
      text: i % 3 ? BG_CODE[i % BG_CODE.length] : CODE[i % CODE.length], alpha: 0.07 + Math.random() * 0.1,
    }));

    let L, player, state, elapsed, camX, popups, sparks, rockets, fwTimer, respawn, winAt, clock, winT, bertBurst;
    let ui = 0; // Uhr für Blinken in Anleitung und Pause (die Welt steht dann)
    let S = 1, viewW = 320, topExtra = 0, offY = 0;
    let raf = 0, last = 0, acc = 0, isActive = false, stopped = false;
    const keys = { left: false, right: false, jump: false };

    function reset(toPlay) {
      L = buildLevel();
      player = { x: L.start.x, y: L.start.y - 17, w: 12, h: 17, vx: 0, vy: 0, face: 1, grounded: false, on: null, coyote: 0, buf: 0, anim: 0, dead: 0, inv: 0, hop: 0 };
      respawn = { x: player.x, y: player.y };
      state = toPlay ? 'play' : 'intro';
      elapsed = 0; camX = 0; clock = 0;
      popups = []; sparks = []; rockets = []; fwTimer = 0; winAt = 0; winT = 0; bertBurst = false;
    }
    reset(false);

    // ---------- Größe: ganzzahlig hochskalieren, Boden unten, oben mehr Himmel ----------
    function resize() {
      const r = host.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      // Ganzzahlig, aber nicht zu groß: mindestens ca. 25 Kacheln Weite sichtbar.
      S = Math.max(1, Math.floor(Math.min(canvas.height / VIEW_H, canvas.width / 400)));
      viewW = canvas.width / S;
      offY = canvas.height - VIEW_H * S;
      topExtra = offY / S;
      draw();
    }

    // ---------- Eingabe ----------
    const MAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'jump', ArrowUp: 'jump', KeyW: 'jump' };
    host.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = MAP[e.code];
      if (e.code === 'KeyR') { e.preventDefault(); reset(true); return; }
      if (e.code === 'Escape') {
        e.preventDefault();
        if (state === 'play') state = 'pause';
        else if (state === 'pause') state = 'play';
        return;
      }
      if (!k && e.code !== 'Enter') return;
      e.preventDefault();
      if ((k === 'jump' || e.code === 'Enter') && !e.repeat) {
        if (state === 'intro' || state === 'pause') { state = 'play'; return; }
        if (k === 'jump' && state === 'play') player.buf = BUFFER;
      }
      if (k) keys[k] = true;
    });
    host.addEventListener('keyup', (e) => {
      const k = MAP[e.code];
      if (!k) return;
      keys[k] = false;
      // Taste früh losgelassen: kleiner Sprung.
      if (k === 'jump' && player.vy < -120) player.vy *= 0.55;
    });
    host.addEventListener('blur', () => {
      keys.left = keys.right = keys.jump = false;
      if (state === 'play') state = 'pause';
    });
    host.addEventListener('pointerdown', () => {
      host.focus({ preventScroll: true });
      if (state === 'pause') state = 'play';
    });

    // ---------- Physik ----------
    const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));
    const popup = (text, x, y, color) => popups.push({ text, x, y, t: 0, color });

    function die(why) {
      if (player.dead > 0 || player.inv > 0) return;
      popup(why, player.x + player.w / 2, Math.min(player.y, VIEW_H - 24), P.red);
      player.dead = 0.55;
      player.vx = player.vy = 0;
    }

    function step(dt) {
      clock += dt;
      for (const m of L.movers) {
        const f = (1 - Math.cos(clock * m.speed)) / 2;
        const nx = m.bx + m.ax * f, ny = m.by + m.ay * f;
        m.dx = nx - m.x; m.dy = ny - m.y; m.x = nx; m.y = ny;
      }
      for (const b of L.bugs) {
        if (!b.alive) { b.fixT += dt; continue; }
        b.x += b.vx * dt;
        if (b.x < b.min) { b.x = b.min; b.vx = Math.abs(b.vx); }
        if (b.x + b.w > b.max) { b.x = b.max - b.w; b.vx = -Math.abs(b.vx); }
      }
      for (const p of popups) p.t += dt;
      popups = popups.filter((p) => p.t < 1.2);
      for (const s of sparks) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 120 * dt; }
      sparks = sparks.filter((s) => s.t < s.life);

      const p = player;
      if (state === 'play') elapsed += dt;
      if (p.dead > 0) {
        p.dead -= dt;
        if (p.dead <= 0) { p.x = respawn.x; p.y = respawn.y; p.vx = p.vy = 0; p.inv = 1.2; p.on = null; p.face = 1; }
        return;
      }
      p.inv = Math.max(0, p.inv - dt);
      const ctrl = state === 'play';

      if (p.on?.kind === 'move') { p.x += p.on.dx; p.y += p.on.dy; }
      const dir = ctrl ? (keys.right ? 1 : 0) - (keys.left ? 1 : 0) : 0;
      p.vx = approach(p.vx, dir * MAXV, (p.grounded ? (dir ? 1100 : 1500) : 750) * dt);
      if (dir) p.face = dir;
      p.coyote = p.grounded ? COYOTE : p.coyote - dt;
      p.buf -= dt;
      if (ctrl && p.buf > 0 && p.coyote > 0) { p.vy = -JUMP; p.buf = 0; p.coyote = 0; p.grounded = false; p.on = null; }
      // Siegerhüpfer am Tor
      if (state === 'win' && p.grounded) { p.hop -= dt; if (p.hop <= 0) { p.vy = -200; p.hop = 0.9; } }
      p.vy = Math.min(p.vy + (p.vy < 0 && (keys.jump || state === 'win') ? G_UP : G_DOWN) * dt, MAXFALL);

      p.x += p.vx * dt;
      for (const s of L.solids) {
        if (s.oneWay || !overlap(p, s)) continue;
        if (p.vx > 0) p.x = s.x - p.w; else if (p.vx < 0) p.x = s.x + s.w;
        else p.x = p.x + p.w / 2 < s.x + s.w / 2 ? s.x - p.w : s.x + s.w;
        p.vx = 0;
      }
      p.x = Math.max(0, Math.min(p.x, L.width - p.w));

      const prevBottom = p.y + p.h;
      const vy = p.vy;
      p.y += p.vy * dt;
      p.grounded = false; p.on = null;
      for (const s of L.solids) {
        if (!overlap(p, s)) continue;
        if (s.oneWay) {
          if (p.vy >= 0 && prevBottom <= s.y - (s.dy || 0) + 1) { p.y = s.y - p.h; p.vy = 0; p.grounded = true; p.on = s; }
        } else if (p.vy > 0 || prevBottom <= s.y + 1) { p.y = s.y - p.h; p.vy = 0; p.grounded = true; p.on = s; }
        else if (p.vy < 0) { p.y = s.y + s.h; p.vy = 0; }
      }
      p.anim += Math.abs(p.vx) * dt;

      if (state !== 'play') return;
      if (p.y > VIEW_H + 30) { die('undefined'); return; }
      for (const b of L.bugs) {
        if (!b.alive || !overlap(p, b)) continue;
        if (vy > 0 && prevBottom <= b.y + 5) {
          b.alive = false;
          p.vy = keys.jump ? -JUMP * 0.95 : -220;
          popup('gefixt!', b.x + b.w / 2, b.y - 6, P.green);
          burst(b.x + b.w / 2, b.y + 4, ['✓', '+', '·'], [P.green, P.lime], 8);
        } else die('Bug!');
      }
      for (const s of L.semis) {
        if (s.taken || !overlap(p, { x: s.x - 4, y: s.y - 6, w: 8, h: 12 })) continue;
        s.taken = true;
        burst(s.x, s.y, [';', '·'], [P.accent, P.yellow], 5);
      }
      for (const c of L.checkpoints) {
        if (c.on || p.x + p.w / 2 < c.x) continue;
        c.on = true;
        respawn = { x: c.x - p.w / 2, y: c.y - p.h };
        popup('git commit ✓', c.x, c.y - 30, P.green);
      }
      const g = L.goal;
      if (p.grounded && p.x + p.w / 2 >= g.x + g.w / 2 - 4) {
        state = 'win';
        winAt = elapsed;
        p.hop = 0.35;
        fwTimer = 0;
        winT = 0;
        bertBurst = false;
      }
    }

    function burst(x, y, chars, colors, count) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 50;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, t: 0, life: 0.5 + Math.random() * 0.3, ch: chars[i % chars.length], color: colors[i % colors.length] });
      }
    }

    // ---------- Code-Feuerwerk (in Bildschirm-Koordinaten) ----------
    const FW_CHARS = ['{', '}', ';', '</>', '=>', '0', '1', '()', '[]'];
    function fireworks(dt) {
      const calm = reduced.matches;
      winT += dt;
      // Große Rakete in der Mitte: daraus springt Bert.
      if (!bertBurst && winT >= BERT_AT) {
        bertBurst = true;
        const c = bertLayout();
        const n = calm ? 16 : 44;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2, v = (calm ? 40 : 80) + Math.random() * (calm ? 30 : 70);
          rockets.push({ spark: true, x: viewW / 2, y: c.cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: calm ? 2.6 : 1.4 + Math.random() * 0.8, color: i % 2 ? P.accent : P.yellow, ch: FW_CHARS[i % FW_CHARS.length] });
        }
      }
      fwTimer -= dt;
      if (fwTimer <= 0) {
        fwTimer = calm ? 1.6 : 0.35 + Math.random() * 0.45;
        const tx = viewW * (0.15 + Math.random() * 0.7);
        rockets.push({ x: tx + (Math.random() - 0.5) * 40, y: VIEW_H + 4, vx: (Math.random() - 0.5) * 20, vy: -(calm ? 150 : 210 + Math.random() * 70), t: 0, color: P.fireworks[Math.floor(Math.random() * P.fireworks.length)] });
      }
      for (const r of [...rockets]) {
        if (r.spark) continue; // Funken werden unten bewegt, sie platzen nicht noch einmal
        r.t += dt; r.x += r.vx * dt; r.y += r.vy * dt; r.vy += 110 * dt;
        if (r.vy > -25 || r.y < -topExtra + 30) {
          r.done = true;
          const n = calm ? 12 : 26;
          const second = P.fireworks[Math.floor(Math.random() * P.fireworks.length)];
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + Math.random() * 0.3, v = (calm ? 25 : 45) + Math.random() * (calm ? 25 : 55);
            rockets.push({ spark: true, x: r.x, y: r.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: calm ? 2.4 : 1.3 + Math.random() * 0.9, color: i % 3 ? r.color : second, ch: FW_CHARS[Math.floor(Math.random() * FW_CHARS.length)] });
          }
        }
      }
      for (const s of rockets) {
        if (!s.spark) continue;
        s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt;
        s.vx *= 1 - 1.2 * dt; s.vy = s.vy * (1 - 1.2 * dt) + 45 * dt;
        if (s.t > s.life) s.done = true;
      }
      rockets = rockets.filter((r) => !r.done);
    }

    // ---------- Zeichnen ----------
    const font = (px, bold) => `${bold ? '700 ' : ''}${px}px ${FONT}`;
    const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

    function text(str, x, y, { size = 7, color = P.text, align = 'left', bold = false, alpha = 1 } = {}) {
      ctx.globalAlpha = alpha;
      ctx.font = font(size, bold);
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(str, x, y);
      ctx.globalAlpha = 1;
    }

    function drawSolid(s, cam) {
      const x = s.x - cam, y = Math.round(s.y);
      if (x > viewW + 4 || x + s.w < -4) return;
      const color = P.blocks[s.i % P.blocks.length];
      if (s.kind === 'ground' || s.kind === 'block') {
        ctx.fillStyle = s.kind === 'ground' ? P.panel : P.panel2;
        ctx.fillRect(x, y, s.w, VIEW_H - y + 2);
        ctx.fillStyle = s.kind === 'ground' ? P.line : color;
        ctx.fillRect(x, y, s.w, s.kind === 'ground' ? 2 : 1);
        if (s.kind === 'block') { ctx.fillRect(x, y, 1, VIEW_H - y); ctx.fillRect(x + s.w - 1, y, 1, VIEW_H - y); }
        ctx.save();
        ctx.beginPath(); ctx.rect(x + 1, y + 2, s.w - 2, VIEW_H - y); ctx.clip();
        let row = 0;
        if (s.label) { text(s.label, x + s.w / 2, y + 8, { size: 7, color, align: 'center', bold: true }); row = 1; }
        for (let ly = y + 8 + row * 10; ly < VIEW_H; ly += 10, row++) {
          const ln = s.i * 3 + row;
          text(String((ln % 97) + 1).padStart(2, ' '), x + 3, ly, { size: 5, color: P.muted, alpha: 0.45 });
          const line = CODE[ln % CODE.length];
          let tx = x + 16;
          const kw = line.match(/^(\/\/.*|\w+)/)?.[0] || '';
          if (kw) { text(kw, tx, ly, { size: 6, color: kw.startsWith('//') ? P.muted : P.purple, alpha: 0.75 }); ctx.font = font(6); tx += ctx.measureText(kw).width; }
          text(line.slice(kw.length) + '   ' + CODE[(ln + 5) % CODE.length], tx, ly, { size: 6, color: P.text, alpha: 0.42 });
        }
        ctx.restore();
        return;
      }
      // Plattform: ein Code-Schnipsel als Balken
      ctx.fillStyle = P.panel2;
      ctx.fillRect(x, y, s.w, s.h);
      ctx.fillStyle = s.kind === 'move' ? P.accent : color;
      ctx.fillRect(x, y, s.w, 1);
      ctx.fillRect(x, y, 1, s.h); ctx.fillRect(x + s.w - 1, y, 1, s.h);
      ctx.globalAlpha = 0.5; ctx.fillRect(x, y + s.h - 1, s.w, 1); ctx.globalAlpha = 1;
      text(s.label, x + s.w / 2, y + s.h / 2 + 0.5, { size: 6, color: s.kind === 'move' ? P.accent : color, align: 'center', bold: true });
    }

    function drawAbyss(cam) {
      // Lücken im Boden: dort wartet undefined.
      const grounds = L.solids.filter((s) => s.kind === 'ground' || s.kind === 'block').sort((a, b) => a.x - b.x);
      let edge = 0;
      const flick = reduced.matches ? 0.4 : 0.32 + 0.15 * Math.sin(clock * 3);
      for (const g of grounds) {
        if (g.x > edge) {
          for (let gx = edge + 4; gx < g.x - 20; gx += 44) {
            const x = gx - cam;
            if (x < -60 || x > viewW + 10) continue;
            text('undefined', x, VIEW_H - 7, { size: 6, color: P.red, alpha: flick });
          }
        }
        edge = Math.max(edge, g.x + g.w);
      }
    }

    function drawGoal(cam) {
      const g = L.goal, x = g.x - cam, top = g.y - g.h;
      if (x > viewW + 40 || x + g.w < -40) return;
      const glow = state === 'win' ? 0.32 : 0.1 + 0.06 * Math.sin(clock * 2.5);
      ctx.fillStyle = P.accent;
      ctx.globalAlpha = glow;
      ctx.fillRect(x + 3, top + 3, g.w - 6, g.h - 3);
      ctx.globalAlpha = 1;
      ctx.fillRect(x, top, 3, g.h); ctx.fillRect(x + g.w - 3, top, 3, g.h); ctx.fillRect(x, top, g.w, 3);
      text('{', x + 1.5, top + g.h / 2, { size: 9, color: P.bg, align: 'center', bold: true });
      text('}', x + g.w - 1.5, top + g.h / 2, { size: 9, color: P.bg, align: 'center', bold: true });
      text('return true;', x + g.w / 2, top - 8, { size: 8, color: P.accent, align: 'center', bold: true });
    }

    function drawCheckpoint(c, cam) {
      const x = Math.round(c.x - cam);
      if (x < -40 || x > viewW + 40) return;
      ctx.fillStyle = P.muted;
      ctx.fillRect(x, c.y - 24, 1, 24);
      ctx.fillStyle = c.on ? P.green : P.line;
      ctx.fillRect(x + 1, c.y - 24, 9, 6);
      if (!c.on) { ctx.fillStyle = P.muted; ctx.fillRect(x + 1, c.y - 24, 9, 1); }
      text(c.on ? 'commit ✓' : 'commit', x + 1, c.y - 30, { size: 5, color: c.on ? P.green : P.muted, align: 'center', alpha: c.on ? 1 : 0.7 });
    }

    function drawPlayer(cam) {
      const p = player;
      if (p.dead > 0) return;
      if (p.inv > 0 && Math.floor(p.inv * 12) % 2) return;
      let img = HERO.idle;
      if (state === 'win') img = p.grounded ? HERO.happy : HERO.jump;
      else if (!p.grounded) img = HERO.jump;
      else if (Math.abs(p.vx) > 8) img = Math.floor(p.anim / 9) % 2 ? HERO.runB : HERO.runA;
      const bob = img === HERO.runB ? 1 : 0;
      const x = Math.round(p.x - cam) - 6, y = Math.round(p.y) - 4 + bob;
      if (p.face < 0) {
        ctx.save();
        ctx.translate(x + 24, y);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, 0);
        ctx.restore();
      } else ctx.drawImage(img, x, y);
    }

    function panel(lines, cy) {
      const w = Math.min(viewW - 20, 230);
      const h = lines.reduce((a, l) => a + (l.gap ?? 12), 10);
      const x = Math.round(viewW / 2 - w / 2), y = Math.round(cy - h / 2);
      ctx.globalAlpha = 0.9; ctx.fillStyle = P.panel; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
      ctx.fillStyle = P.accent;
      ctx.fillRect(x, y, w, 1); ctx.fillRect(x, y + h - 1, w, 1); ctx.fillRect(x, y, 1, h); ctx.fillRect(x + w - 1, y, 1, h);
      let ly = y + 5;
      for (const l of lines) {
        const gap = l.gap ?? 12;
        text(l.t, viewW / 2, ly + gap / 2, { size: l.size || 7, color: l.color || P.text, align: 'center', bold: l.bold, alpha: l.alpha ?? 1 });
        ly += gap;
      }
    }

    // Lage von Bert und Text am Ende: Bert ganz groß, als Block mittig im sichtbaren Bild
    // (darf über den Boden reichen). Vergrößert so, dass jeder Bert-Pixel eine ganze Zahl
    // Bildschirm-Pixel bekommt, damit das Pixel-Porträt scharf bleibt.
    function bertLayout() {
      const bw = BERT.naturalWidth || 53, bh = BERT.naturalHeight || 75;
      const visH = VIEW_H + topExtra;
      const TEXT_H = 44, MARGIN = 12;
      const raw = Math.min((visH - TEXT_H - 2 * MARGIN) / bh, (viewW * 0.8) / bw);
      const zoom = Math.max(1, Math.floor(raw * S)) / S;
      const w = Math.round(bw * zoom), h = Math.round(bh * zoom);
      const top = -topExtra + Math.max(MARGIN, (visH - (h + TEXT_H)) / 2);
      return { w, h, top, cy: top + h / 2 };
    }

    // Text mit dunklem Rand, damit er vor dem Feuerwerk lesbar bleibt.
    function outlined(str, x, y, o) {
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) text(str, x + dx, y + dy, { ...o, color: P.bg });
      text(str, x, y, o);
    }

    function drawBert() {
      const t = winT - BERT_AT;
      if (t < 0 || !BERT.complete || !BERT.naturalWidth) return false;
      const c = bertLayout();
      const calm = reduced.matches;
      // Herausspringen: klein und hell, mit kurzem Überschwingen auf volle Größe.
      const k = Math.min(1, t / 0.55);
      const scale = calm ? 1 : k < 1 ? 0.2 + 0.8 * (1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2)) : 1;
      const bob = calm || k < 1 ? 0 : Math.round(Math.sin((t - 0.55) * 3) * 1.5);
      const w = Math.round(c.w * scale), h = Math.round(c.h * scale);
      ctx.globalAlpha = calm ? Math.min(1, t / 0.6) : Math.min(1, t / 0.15);
      ctx.drawImage(BERT, Math.round(viewW / 2 - w / 2), Math.round(c.cy - h / 2) + bob, w, h);
      if (!calm && t < 0.25) { // heller Blitz beim Platzen
        ctx.globalAlpha = 0.6 * (1 - t / 0.25);
        ctx.fillStyle = P.yellow;
        ctx.fillRect(Math.round(viewW / 2 - w / 2), Math.round(c.cy - h / 2), w, h);
      }
      ctx.globalAlpha = 1;
      const a = Math.max(0, Math.min(1, (t - 0.45) / 0.5));
      if (a > 0) {
        const fixed = L.bugs.filter((b) => !b.alive).length;
        const got = L.semis.filter((s) => s.taken).length;
        const ty = c.top + c.h + 12;
        outlined(BERT_TEXT, viewW / 2, ty, { size: 8, bold: true, color: P.accent, align: 'center', alpha: a });
        outlined(`Zeit ${fmtTime(winAt)}  ·  ; ${got} von ${L.semis.length}  ·  ${fixed} ${fixed === 1 ? 'Bug' : 'Bugs'} gefixt`, viewW / 2, ty + 14, { size: 6, color: P.text, align: 'center', alpha: a * 0.85 });
        outlined('Nochmal (R)', viewW / 2, ty + 27, { size: 7, bold: true, color: P.green, align: 'center', alpha: a });
      }
      return true;
    }

    function draw() {
      if (!L) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = P.bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(S, 0, 0, S, 0, offY);
      ctx.imageSmoothingEnabled = false;
      const cam = Math.round(camX);

      // Hintergrund: ferner Code, langsamer als die Welt
      const period = Math.max(1600, viewW + 200);
      for (const b of bgItems) {
        const x = (((b.x - cam * b.depth) % period) + period) % period - 100;
        text(b.text, x, b.y, { size: 6, color: b.depth > 0.3 ? P.blue : P.muted, alpha: b.alpha });
      }
      if (topExtra > 0) text('// Claude in der Code-Welt', 8, -topExtra / 2, { size: 6, color: P.muted, alpha: 0.25 });

      drawAbyss(cam);
      for (const s of L.solids) drawSolid(s, cam);
      for (const c of L.checkpoints) drawCheckpoint(c, cam);
      drawGoal(cam);
      for (const s of L.semis) {
        if (s.taken) continue;
        const x = Math.round(s.x - cam) - 2;
        if (x < -10 || x > viewW + 10) continue;
        const bob = reduced.matches ? 0 : Math.round(Math.sin(clock * 4 + s.x * 0.05));
        ctx.drawImage(SEMI_IMG, x, Math.round(s.y) - 4 + bob);
      }
      for (const b of L.bugs) {
        const x = Math.round(b.x - cam);
        if (x < -20 || x > viewW + 20) continue;
        if (b.alive) {
          const img = BUG[Math.floor(clock * 6) % 2];
          if (b.vx < 0) { ctx.save(); ctx.translate(x + b.w, Math.round(b.y)); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0); ctx.restore(); }
          else ctx.drawImage(img, x, Math.round(b.y));
        } else if (b.fixT < 0.5) {
          ctx.globalAlpha = 1 - b.fixT * 2;
          ctx.drawImage(BUG[0], 0, 4, 12, 4, x, Math.round(b.y) + 4, 12, 4);
          ctx.globalAlpha = 1;
        }
      }
      drawPlayer(cam);
      for (const s of sparks) text(s.ch, s.x - cam, s.y, { size: 6, color: s.color, align: 'center', bold: true, alpha: 1 - s.t / s.life });
      for (const p of popups) text(p.text, p.x - cam, p.y - p.t * 18, { size: 7, color: p.color, align: 'center', bold: true, alpha: Math.min(1, 2.2 - p.t * 2) });

      // Anzeige oben
      const hy = -topExtra + 10;
      const got = L.semis.filter((s) => s.taken).length;
      text(`; ${got}/${L.semis.length}`, 8, hy, { size: 8, color: P.accent, bold: true });
      text(fmtTime(state === 'win' ? winAt : elapsed), 62, hy, { size: 8, color: P.text });
      text('Esc Pause · R neu', viewW - 8, hy, { size: 6, color: P.muted, align: 'right', alpha: 0.8 });

      // Tafeln mittig im sichtbaren Himmel, damit Boden, Figur und Tor frei bleiben.
      const mid = Math.min(VIEW_H / 2 - 20, (VIEW_H - topExtra) / 2 - 10);
      if (state === 'intro') {
        panel([
          { t: 'Claude in der Code-Welt', size: 11, bold: true, color: P.accent, gap: 18 },
          { t: '← →  oder  A D   laufen' },
          { t: 'Leertaste  ↑  W   springen' },
          { t: 'Sammle die Semikolons  ;', color: P.accent },
          { t: 'Spring auf die Bugs, dann sind sie gefixt', gap: 16 },
          { t: 'Leertaste drücken', bold: true, size: 8, color: P.green, alpha: reduced.matches ? 1 : 0.65 + 0.35 * Math.sin(ui * 4), gap: 14 },
        ], mid);
      } else if (state === 'pause') {
        panel([
          { t: 'Pause', size: 11, bold: true, color: P.accent, gap: 18 },
          { t: 'Esc, Leertaste oder Klick: weiter' },
          { t: 'R: von vorn' },
        ], mid);
      } else if (state === 'win') {
        // Sobald Bert kommt, tritt die Spielwelt zurück: Porträt und Text stehen frei.
        const veil = winT - BERT_AT;
        if (veil > 0 && BERT.complete && BERT.naturalWidth) {
          ctx.globalAlpha = 0.72 * Math.min(1, veil / 0.5);
          ctx.fillStyle = P.bg;
          ctx.fillRect(0, -topExtra, viewW, VIEW_H + topExtra);
          ctx.globalAlpha = 1;
        }
        for (const r of rockets) {
          if (r.spark) text(r.ch, r.x, r.y, { size: 7, color: r.color, align: 'center', bold: true, alpha: Math.max(0, 1 - r.t / r.life) });
          else text('·', r.x, r.y, { size: 9, color: r.color, align: 'center', bold: true });
        }
        if (drawBert()) return;
        const fixed = L.bugs.filter((b) => !b.alive).length;
        panel([
          { t: 'Gebaut! 🎉', size: 13, bold: true, color: P.accent, gap: 22 },
          { t: `Zeit ${fmtTime(winAt)}   ·   ; ${got} von ${L.semis.length}` },
          { t: `${fixed} ${fixed === 1 ? 'Bug' : 'Bugs'} gefixt`, color: P.green, gap: 16 },
          { t: 'Nochmal (R)', bold: true, size: 8, color: P.text, gap: 14 },
        ], mid);
      }
    }

    // ---------- Schleife ----------
    function frame(now) {
      raf = 0;
      if (stopped || !isActive) return;
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      advance(dt);
      raf = requestAnimationFrame(frame);
    }

    function advance(dt) {
      if (state === 'play' || state === 'win') {
        acc += dt;
        while (acc >= STEP) { step(STEP); acc -= STEP; }
        const p = player;
        const target = p.x + p.w / 2 - viewW * 0.4;
        camX += (target - camX) * Math.min(1, dt * 6);
        camX = Math.max(0, Math.min(camX, Math.max(0, L.width - viewW)));
        if (state === 'win') fireworks(dt);
      }
      ui += dt;
      draw();
    }

    function setActive(on) {
      if (stopped) return;
      isActive = on;
      if (!on) {
        if (state === 'play') state = 'pause';
        keys.left = keys.right = keys.jump = false;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        return;
      }
      last = 0; acc = 0;
      resize();
      if (!raf) raf = requestAnimationFrame(frame);
    }

    function stop() {
      stopped = true;
      isActive = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      canvas.width = canvas.height = 0;
    }

    // Für Tests: Spieler an eine Stelle setzen ('goal' = kurz vor das Tor).
    function warp(where) {
      if (state === 'intro' || state === 'pause') state = 'play';
      const p = player;
      if (where === 'goal') { p.x = L.goal.x + L.goal.w / 2 - p.w / 2; p.y = L.goal.y - p.h; }
      else { p.x = where * T; p.y = 0; }
      p.vx = p.vy = 0; p.inv = 0; p.dead = 0;
      camX = Math.max(0, Math.min(p.x - viewW * 0.4, L.width - viewW));
    }

    // Für Tests: Zeit vorspulen (im Hintergrund-Fenster läuft requestAnimationFrame nicht).
    function tick(sec) { for (let t = 0; t < sec; t += 1 / 60) advance(1 / 60); }

    return { resize, setActive, stop, focus: () => host.focus({ preventScroll: true }), warp, tick, get state() { return state; } };
  }

  // ---------- Tab ----------
  function openEasterEgg() {
    const open = [...tabs.values()].find((t) => t.game);
    if (open) { activateTab(open); return open; }
    const key = `t${++tabCounter}`;
    const host = document.createElement('div');
    host.className = 'term-host spiel-host';
    host.tabIndex = 0;
    host.setAttribute('role', 'application');
    host.setAttribute('aria-label', 'Easter Egg: Jump-and-Run. Pfeiltasten laufen, Leertaste springt, Esc Pause, R neu.');
    $('#terminal').append(host);
    const game = createGame(host);
    const tab = {
      key, host, game, project: null, ptyId: null, kunde: null,
      running: new Map(), seenTypes: new Map(), claudeState: 'off',
      claudeRunning: false, lastOutput: 0, lastHook: 0,
      // Ersatz für Terminal und FitAddon, damit renderer.js nichts Besonderes wissen muss.
      term: { focus: () => game.focus(), dispose: () => { game.stop(); } },
      fit: { fit: () => game.resize() },
    };
    tabs.set(key, tab);
    const btn = document.createElement('div');
    btn.className = 'tab game';
    btn.innerHTML = '<span class="light"></span><span class="tab-name"></span><button class="tab-close" title="Tab schließen (⌘W)">✕</button>';
    btn.onclick = () => activateTab(tab);
    btn.querySelector('.tab-close').onclick = (e) => { e.stopPropagation(); closeTab(tab); };
    $('#tabs').insertBefore(btn, $('#newTab'));
    tab.btn = btn;
    activateTab(tab);
    return tab;
  }
  window.openEasterEgg = openEasterEgg;
})();
