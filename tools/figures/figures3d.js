// 3D-Figuren für die Agenten-Schilder: weiche Knetwesen in Three.js.
// Alle teilen denselben runden Körper mit Füßchen und Ärmchen; Farbe, Gesicht und
// Requisit zeigen den Beruf: Leitung Krone + Funkeln, Design Baskenmütze + Stift (zwinkert),
// Code </> auf dem Bauch, SEO Hologramm-Globus, Redaktion Bleistift, Research Lupe,
// QA Daumen hoch + Häkchen-Schild, Video Kopfhörer + Filmklappe. Eigene Agenten: Körper in ihrer Farbe, dynamische: grau.
// Nur Werkzeug: wird beim Bauen von tools/render-figures.js benutzt, nicht in der App.
// Zustände: idle = ruhig, work = arbeitet (hüpft), wait = wartet (still, „!“).
import * as THREE from './vendor/three/three.module.js';
import { RoomEnvironment } from './vendor/three/RoomEnvironment.js';

const A = 0.95, B = 0.93, C = 0.88;     // Halbachsen des Körpers
const V = (x, y, z) => new THREE.Vector3(x, y, z);

let renderer, envMap;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  const pmrem = new THREE.PMREMGenerator(renderer);
  envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
} catch (e) {
  console.warn('3D-Figuren: WebGL nicht verfügbar, Pixel-Figuren bleiben.', e);
  renderer = null;
}

// ---------- Bausteine ----------
const clay = (color, sheen = 0xffffff) => new THREE.MeshPhysicalMaterial({
  color, roughness: 0.55, clearcoat: 0.2, clearcoatRoughness: 0.45, sheen: 0.35, sheenColor: sheen, sheenRoughness: 0.6,
});
const INK = new THREE.MeshPhysicalMaterial({ color: 0x2a140a, roughness: 0.35, clearcoat: 0.6 });
const WHITE = new THREE.MeshBasicMaterial({ color: 0xffffff });
const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });
const metal = (color, rough = 0.25) => new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness: rough, clearcoat: 0.4, envMapIntensity: 2 });

// Punkt und Normale auf der Körperoberfläche (obere Hälfte, unverformt).
function stick(obj, x, y, lift = 0) {
  const z = C * Math.sqrt(Math.max(0, 1 - (x * x) / (A * A) - (y * y) / (B * B)));
  const n = V(x / (A * A), y / (B * B), z / (C * C)).normalize();
  obj.position.set(x, y, z).addScaledVector(n, lift);
  obj.quaternion.setFromUnitVectors(V(0, 0, 1), n);
  return obj;
}

let BODY_GEO;
function bodyGeometry() {
  if (BODY_GEO) return BODY_GEO;
  const g = new THREE.SphereGeometry(1, 64, 48);
  const pos = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let x = v.x * A, y = v.y * B, z = v.z * C;
    if (y < -0.15) { const k = 1 + 0.07 * Math.min(1, (-y - 0.15) / 0.6); x *= k; z *= k; } // unten etwas breiter
    if (y < -0.7) y = -0.7 - (-0.7 - y) * 0.55;                                            // flacher Boden
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return (BODY_GEO = g);
}

let SHADOW_TEX;
function shadowTexture() {
  if (SHADOW_TEX) return SHADOW_TEX;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const cx = cv.getContext('2d'); const gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  return (SHADOW_TEX = new THREE.CanvasTexture(cv));
}

let HALO_TEX;
function haloTexture() {
  if (HALO_TEX) return HALO_TEX;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const cx = cv.getContext('2d'); const gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  return (HALO_TEX = new THREE.CanvasTexture(cv));
}
const halo = (color, size, opacity = 0.6) => new THREE.Mesh(new THREE.PlaneGeometry(size, size),
  new THREE.MeshBasicMaterial({ map: haloTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));

// Gesicht ---------------------------------------------------------------
function eyeHappy() { return new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.032, 12, 28, Math.PI), INK); }
function eyeDot() {
  const g = new THREE.Group();
  const e = new THREE.Mesh(new THREE.SphereGeometry(0.085, 24, 16), INK); e.scale.set(0.85, 1, 0.45); g.add(e);
  const h = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), WHITE); h.position.set(-0.025, 0.035, 0.04); g.add(h);
  g.userData.blink = true;
  return g;
}
function mouthOpen() {
  const s = new THREE.Shape();
  s.moveTo(-0.16, 0); s.lineTo(0.16, 0); s.absarc(0, 0, 0.16, 0, -Math.PI, true);
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3, curveSegments: 20 }), INK);
  const t = new THREE.Mesh(new THREE.CircleGeometry(0.075, 20), new THREE.MeshStandardMaterial({ color: 0xe8606a, roughness: 0.6 }));
  t.scale.set(1, 0.55, 1); t.position.set(0, -0.1, 0.04); m.add(t);
  return m;
}
function mouthSmile(r = 0.11) { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.028, 12, 28, Math.PI), INK); m.rotation.z = Math.PI; return m; }

function buildFace(body, f, cheek) {
  const face = new THREE.Group(); body.add(face);
  const blinkers = [];
  const eye = (kind, s) => {
    const e = kind === 'happy' ? eyeHappy() : eyeDot();
    const y = kind === 'happy' ? 0.2 : 0.2;
    const holder = stick(new THREE.Group(), s * 0.3, y, 0.004); holder.add(e); face.add(holder);
    if (e.userData.blink) blinkers.push(e);
  };
  const [l, r] = f.eyes === 'wink' ? ['dot', 'happy'] : [f.eyes, f.eyes];
  eye(l, -1); eye(r, 1);
  if (f.brows) for (const s of [-1, 1]) {
    const b = stick(new THREE.Group(), s * 0.3, 0.4, 0.01);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.13, 4, 10), INK);
    m.rotation.z = Math.PI / 2 + s * 0.45; b.add(m); face.add(b);
  }
  const mouth = f.mouth === 'open' ? mouthOpen() : mouthSmile(f.mouth === 'small' ? 0.08 : 0.11);
  const mh = stick(new THREE.Group(), 0, f.mouth === 'open' ? 0.0 : 0.04, f.mouth === 'open' ? -0.01 : 0.004);
  mh.add(mouth); face.add(mh);
  const cheekMat = new THREE.MeshBasicMaterial({ color: cheek, transparent: true, opacity: 0.35, depthWrite: false });
  for (const s of [-1, 1]) {
    const c = stick(new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), cheekMat), s * 0.5, 0.0, 0.004);
    c.scale.set(1, 0.6, 1); face.add(c);
  }
  return { face, blinkers };
}

// Arme: Drehpunkt an der Schulter, Arm zeigt bei Winkel 0 nach oben; Fäustchen an der Spitze.
function buildArm(body, mat, s, angle) {
  const pivot = new THREE.Group(); pivot.position.set(s * 0.78, -0.05, 0.12);
  const arm = new THREE.Group(); arm.rotation.z = -s * angle; pivot.add(arm);
  const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.32, 6, 18), mat); up.position.y = 0.22; arm.add(up);
  const fist = new THREE.Group(); fist.position.y = 0.48; arm.add(fist);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 18), mat); ball.scale.set(1, 0.9, 0.95); fist.add(ball);
  body.add(pivot);
  return { pivot, arm, fist, s, base: angle };
}

// Kleine Schwungstriche neben dem Kopf (wie im Vorbild bei Design, Redaktion, Research, QA).
function motionLines(parent, color, x, y, flip = 1) {
  const g = new THREE.Group(); g.position.set(x, y, 0.3);
  const mat = glow(color);
  [[0, 0.16, 0.12], [0.13, 0.06, 0.09], [0.16, -0.1, 0.07]].forEach(([dx, dy, len], i) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, len, 4, 8), mat);
    m.position.set(dx * flip, dy, 0); m.rotation.z = flip * (-0.5 + i * 0.55); g.add(m);
  });
  parent.add(g);
  return g;
}

// ---------- Requisiten ----------
function crown() {
  const gold = metal(0xffc83a, 0.22);
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.3, 0.17, 48, 1, true), gold.clone());
  band.material.side = THREE.DoubleSide; band.position.y = -0.03; g.add(band);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.035, 10, 40), gold); rim.rotation.x = Math.PI / 2; rim.position.y = -0.1; g.add(rim);
  for (let i = 0; i < 5; i++) {
    const a = ((i + 0.5) / 5) * Math.PI * 2;
    const holder = new THREE.Group(); holder.rotation.y = a;
    const flat = new THREE.Group(); flat.position.set(0, 0.16, 0.3); flat.scale.set(1, 1, 0.3);
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.22, 4, 1), gold); spike.rotation.y = Math.PI / 4;
    flat.add(spike); holder.add(flat); g.add(holder);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), gold); ball.position.set(Math.sin(a) * 0.3, 0.285, Math.cos(a) * 0.3); g.add(ball);
  }
  return g;
}
function sparkleShape(r1 = 0.13, r2 = 0.035) {
  const s = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? r2 : r1, a = (i / 8) * Math.PI * 2 + Math.PI / 2;
    i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s);
}
function beret() {
  const g = new THREE.Group();
  const mat = clay(0xc4456f, 0xffb0c8);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 20), mat); cap.scale.set(1, 0.36, 0.95); g.add(cap);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.1, 10), mat); stem.position.y = 0.2; g.add(stem);
  return g;
}
function brush() {
  // Malpinsel: Holzstiel, Metallzwinge, Borsten mit lila Farbe an der Spitze.
  const g = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.5, 16), new THREE.MeshPhysicalMaterial({ color: 0xb5713a, roughness: 0.4, clearcoat: 0.7 }));
  handle.position.y = 0.08; g.add(handle);
  const end = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8), handle.material); end.position.y = 0.33; g.add(end);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.13, 16), metal(0xc8ccd4, 0.25)); ferrule.position.y = -0.235; g.add(ferrule);
  const bristles = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshStandardMaterial({ color: 0xe8d8b8, roughness: 0.9 }));
  bristles.scale.set(0.9, 1.9, 0.9); bristles.position.y = -0.37; g.add(bristles);
  const paint = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), new THREE.MeshPhysicalMaterial({ color: 0xff5fa8, roughness: 0.25, clearcoat: 1 }));
  paint.scale.set(1, 1.5, 1); paint.position.y = -0.44; g.add(paint);
  return g;
}
function codeGlyph() {
  // „</>“ aus leuchtenden Stäbchen, flach auf dem Bauch.
  const g = new THREE.Group(); const mat = glow(0xa9e4ff);
  const bar = (x, y, rot, len = 0.17) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, len, 4, 8), mat); m.position.set(x, y, 0); m.rotation.z = rot; g.add(m); };
  bar(-0.25, 0.055, -0.9); bar(-0.25, -0.055, 0.9);
  bar(0.25, 0.055, 0.9); bar(0.25, -0.055, -0.9);
  bar(0, 0, -0.38, 0.3);
  const h = halo(0x5fb8ff, 0.95, 0.55); h.position.z = -0.01; g.add(h);
  return g;
}
function globe() {
  const g = new THREE.Group();
  const line = new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.9, toneMapped: false });
  const R = 0.3, tube = 0.012;
  const sph = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16), new THREE.MeshBasicMaterial({ color: 0x55c8ff, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }));
  g.add(sph);
  const spin = new THREE.Group(); g.add(spin);
  for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 6, 40), line); m.rotation.y = (i / 3) * Math.PI; spin.add(m); }
  for (const y of [-0.15, 0, 0.15]) {
    const r = Math.sqrt(R * R - y * y);
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 40), line); m.rotation.x = Math.PI / 2; m.position.y = y; spin.add(m);
  }
  const orbit = new THREE.Mesh(new THREE.TorusGeometry(R * 1.45, tube * 1.3, 6, 48), line); orbit.rotation.set(Math.PI / 2.3, 0.3, 0); g.add(orbit);
  const h = halo(0x4fd8ff, 1.3, 0.45); h.position.z = -0.1; g.add(h);
  g.userData.spin = spin;
  return g;
}
function pencil() {
  const g = new THREE.Group();
  const wood = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.5, 6), new THREE.MeshPhysicalMaterial({ color: 0xf5bf2a, roughness: 0.45, clearcoat: 0.3 }));
  g.add(wood);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.07, 16), metal(0xc8ccd4, 0.3)); ferrule.position.y = 0.285; g.add(ferrule);
  const eraser = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.05, 4, 12), clay(0xf28aa5)); eraser.position.y = 0.35; g.add(eraser);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.14, 6), new THREE.MeshStandardMaterial({ color: 0xf0cf9c, roughness: 0.8 }));
  cone.position.y = -0.32; cone.rotation.z = Math.PI; g.add(cone);
  const lead = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.05, 8), INK); lead.position.y = -0.4; lead.rotation.z = Math.PI; g.add(lead);
  return g;
}
function magnifier() {
  const g = new THREE.Group();
  const rimMat = metal(0xd6dbe4, 0.22);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 12, 40), rimMat); g.add(rim);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.235, 32), new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false }));
  g.add(glass);
  const shine = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 6, 20, 1.1), glow(0xffffff, 0.7)); shine.rotation.z = 1.9; shine.position.z = 0.01; g.add(shine);
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.28, 4, 12), new THREE.MeshPhysicalMaterial({ color: 0x3b3f4a, roughness: 0.4, clearcoat: 0.5 }));
  handle.position.y = -0.42; g.add(handle);
  return g;
}
function checkBadge() {
  const g = new THREE.Group();
  const s = new THREE.Shape(); const w = 0.22, r = 0.08;
  s.moveTo(-w + r, -w); s.lineTo(w - r, -w); s.quadraticCurveTo(w, -w, w, -w + r); s.lineTo(w, w - r); s.quadraticCurveTo(w, w, w - r, w);
  s.lineTo(-w + r, w); s.quadraticCurveTo(-w, w, -w, w - r); s.lineTo(-w, -w + r); s.quadraticCurveTo(-w, -w, -w + r, -w);
  const plate = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 4, curveSegments: 8 }), clay(0x3dbb6a, 0xb8ffd0));
  plate.position.z = -0.06; g.add(plate);
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.1, 4, 8), white); a.position.set(-0.06, -0.02, 0.07); a.rotation.z = 0.8; g.add(a);
  const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.22, 4, 8), white); b.position.set(0.05, 0.03, 0.07); b.rotation.z = -0.65; g.add(b);
  return g;
}
function headphones() {
  // Bügel über dem Kopf, zwei Muscheln mit orangen Polstern an den Seiten.
  const g = new THREE.Group();
  const dark = new THREE.MeshPhysicalMaterial({ color: 0x2b2e36, roughness: 0.4, clearcoat: 0.6 });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.055, 12, 48, Math.PI), dark); band.position.y = 0.05; g.add(band);
  for (const s of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 28), dark);
    cup.rotation.z = Math.PI / 2; cup.position.set(s * 0.9, 0.02, 0); g.add(cup);
    const pad = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.05, 10, 24), clay(0xff9f43, 0xffd8a8));
    pad.rotation.y = Math.PI / 2; pad.position.set(s * 0.82, 0.02, 0); g.add(pad);
  }
  return g;
}
function clapperboard() {
  // Filmklappe, breiter als hoch wie eine echte: dunkle Tafel mit zwei Schreiblinien,
  // darüber Leiste und Klappe mit schrägen weißen Streifen (Drehpunkt links).
  const W = 0.96, BAR = 0.12, BOARD = 0.32, D = 0.06;
  const g = new THREE.Group();
  const dark = new THREE.MeshPhysicalMaterial({ color: 0x23252c, roughness: 0.45, clearcoat: 0.4 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(W, BOARD, D), dark); board.position.y = -BOARD / 2; g.add(board);
  for (const y of [-0.11, -0.22]) { const l = new THREE.Mesh(new THREE.BoxGeometry(W * 0.74, 0.035, 0.01), white); l.position.set(0, y, D / 2 + 0.004); g.add(l); }
  // Schräge Streifen: Parallelogramme, an den Leisten-Enden sauber abgeschnitten.
  const clip = (pts, x, keepLeft) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      const pin = keepLeft ? p[0] <= x : p[0] >= x, qin = keepLeft ? q[0] <= x : q[0] >= x;
      if (pin) out.push(p);
      if (pin !== qin) { const k = (x - p[0]) / (q[0] - p[0]); out.push([x, p[1] + k * (q[1] - p[1])]); }
    }
    return out;
  };
  const stripes = (parent) => {
    const h = BAR / 2, sw = 0.09, slant = 0.08;
    for (let x0 = -W / 2 - slant; x0 < W / 2; x0 += sw * 2) {
      let pts = [[x0, -h], [x0 + sw, -h], [x0 + sw + slant, h], [x0 + slant, h]];
      pts = clip(clip(pts, -W / 2, false), W / 2, true);
      if (pts.length < 3) continue;
      const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false }), white);
      m.position.z = D / 2; parent.add(m);
    }
  };
  const base = new THREE.Mesh(new THREE.BoxGeometry(W, BAR, D), dark); base.position.y = BAR / 2 + 0.01; g.add(base); stripes(base);
  const hinge = new THREE.Group(); hinge.position.set(-W / 2, BAR + 0.02, 0); g.add(hinge);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(W, BAR, D), dark); arm.position.set(W / 2, BAR / 2, 0); hinge.add(arm); stripes(arm);
  g.userData.hinge = hinge;
  return g;
}
function thumb(mat) {
  const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.12, 4, 10), mat);
  t.position.set(0, 0.2, 0.02); return t;
}
function bang(color) {
  const g = new THREE.Group(); const mat = glow(color);
  const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.2, 4, 10), mat); bar.position.y = 0.12; g.add(bar);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), mat); dot.position.y = -0.1; g.add(dot);
  return g;
}

// ---------- Figuren ----------
// arms: [links, rechts] als Winkel (0 = nach oben, ~0.6 = jubeln, ~2.3 = hängend).
const SPECS = {
  claude: {
    color: 0xf0a21a, sheen: 0xffd27a, cheek: 0xff7a5a, face: { eyes: 'happy', mouth: 'open' }, arms: [0.55, 0.55],
    props(P) {
      P.crown = crown(); P.crown.rotation.order = 'ZYX'; P.crown.position.set(0, 1.03, 0); P.crown.rotation.z = 0.12; P.fig.add(P.crown);
      const geo = sparkleShape(), mat = glow(0xffe08a);
      P.sparkles = [[-1.05, 0.95, 0.9], [1.05, 0.8, 0.7], [0.8, 1.35, 0.45]].map(([x, y, s], i) => {
        const m = new THREE.Mesh(geo, mat); m.position.set(x, y, 0.3); m.userData = { s, ph: i * 1.7 }; P.fig.add(m); return m;
      });
    },
    anim(P, t, st) {
      const work = st === 'work';
      for (const a of P.arms) a.pivot.rotation.z = a.s * (work ? 0.15 + Math.sin(t * 12 + a.s) * 0.3 : st === 'wait' ? -0.5 : Math.sin(t * 2 + a.s) * 0.12);
      P.crown.position.y = 1.03 + Math.sin(t * 2) * 0.04 + P.hop * 0.3;
      P.crown.rotation.y = t * (work ? 1.2 : 0.4);   // 5 Zacken: Vielfache von 0.2 schließen die Schleife
      P.crown.rotation.z = st === 'wait' ? Math.sin(t * 14) * 0.12 : 0.12;
      for (const m of P.sparkles) {
        const k = 0.5 + 0.5 * Math.sin(t * 3 + m.userData.ph);
        m.scale.setScalar(m.userData.s * (0.4 + 0.8 * k) * (work ? 1.3 : 1)); m.rotation.z = t * 0.5;
      }
    },
  },
  design: {
    color: 0x9466d6, sheen: 0xe0c8ff, cheek: 0xff7aa8, face: { eyes: 'wink', mouth: 'smile' }, arms: [2.3, 0.55],
    props(P) {
      const b = beret(); b.position.set(-0.22, 0.86, 0.02); b.rotation.set(0.15, 0, 0.42); P.body.add(b);
      P.pen = brush(); P.pen.scale.setScalar(1.25); P.pen.position.set(-0.04, 0.3, 0.16); P.pen.rotation.set(0.3, 0, Math.PI + 0.35); P.arms[1].fist.add(P.pen);
      P.lines = motionLines(P.fig, 0xc9a8ff, 0.75, 1.05);
    },
    anim(P, t, st) {
      const r = P.arms[1];
      r.pivot.rotation.z = st === 'work' ? Math.sin(t * 14) * 0.12 : Math.sin(t) * 0.05;
      P.pen.rotation.x = 0.3 + (st === 'work' ? Math.sin(t * 20) * 0.15 : 0);
      P.lines.visible = st !== 'wait';
      P.lines.scale.setScalar(st === 'work' ? 0.9 + 0.2 * Math.sin(t * 10) : 1);
    },
  },
  code: {
    color: 0x3c6fe0, sheen: 0xb8d0ff, cheek: 0xff8a9a, face: { eyes: 'dot', mouth: 'small', brows: true }, arms: [2.55, 2.55],
    props(P) {
      P.glyph = codeGlyph(); stick(P.glyph, 0, -0.36, 0.03); P.body.add(P.glyph);
    },
    anim(P, t, st) {
      const work = st === 'work';
      for (const a of P.arms) { a.pivot.rotation.z = a.s * (work ? Math.sin(t * 16 + a.s * 2) * 0.12 : 0); a.fist.position.z = 0.05; }
      const k = work ? 0.85 + 0.25 * Math.abs(Math.sin(t * 8)) : 0.95 + 0.05 * Math.sin(t * 2);
      P.glyph.scale.setScalar(1.45 * k);
    },
  },
  seo: {
    color: 0x45ad5b, sheen: 0xc8ffd0, cheek: 0xff8a7a, face: { eyes: 'dot', mouth: 'smile' }, arms: [2.3, 0.2],
    props(P) {
      P.globe = globe(); P.globe.scale.setScalar(1.05); P.globe.position.set(-0.32, 0.42, 0); P.arms[1].fist.add(P.globe);
    },
    anim(P, t, st) {
      const work = st === 'work';
      P.globe.userData.spin.rotation.y = t * (work ? 3 : 5 / 6);   // Längenkreise alle 60°: Vielfache von 1/6
      P.globe.position.y = 0.42 + Math.sin(t * 2) * 0.04;
      P.globe.scale.setScalar(1.05 * (work ? 1 + 0.06 * Math.sin(t * 9) : 1));
    },
  },
  redaktion: {
    color: 0xe0679c, sheen: 0xffc8de, cheek: 0xff4f6a, face: { eyes: 'happy', mouth: 'smile' }, arms: [2.3, 0.3],
    props(P) {
      P.pencil = pencil(); P.pencil.scale.setScalar(0.9); P.pencil.position.set(0, 0.28, 0.08); P.pencil.rotation.set(0, 0, -0.2); P.arms[1].fist.add(P.pencil);
      P.lines = motionLines(P.fig, 0xff8fa0, 0.45, 1.25);
    },
    anim(P, t, st) {
      const work = st === 'work';
      P.arms[1].pivot.rotation.z = work ? Math.sin(t * 15) * 0.15 : Math.sin(t) * 0.05;
      P.pencil.rotation.z = -0.2 + (work ? Math.sin(t * 22) * 0.2 : 0);
      P.lines.visible = st !== 'wait';
    },
  },
  research: {
    color: 0x45bfc6, sheen: 0xc8ffff, cheek: 0xff8a8a, face: { eyes: 'dot', mouth: 'smile' }, arms: [2.0, 0.2],
    props(P) {
      P.lens = magnifier(); P.lens.scale.setScalar(1.3); P.lens.position.set(-0.22, 0.5, 0.3); P.lens.rotation.set(0, -0.3, 0.1); P.arms[1].fist.add(P.lens);
      P.lines = motionLines(P.fig, 0x9ff3ff, -0.05, 1.3, -1);
    },
    anim(P, t, st) {
      const work = st === 'work';
      P.arms[1].pivot.rotation.z = work ? Math.sin(t * 4) * 0.3 : Math.sin(t) * 0.06;
      P.lines.visible = st !== 'wait';
    },
  },
  qa: {
    color: 0xe0583f, sheen: 0xffc8b8, cheek: 0xff4a4a, face: { eyes: 'happy', mouth: 'open' }, arms: [0.9, 1.75],
    props(P) {
      P.arms[0].fist.add(thumb(P.mat));
      P.badge = checkBadge(); P.badge.scale.setScalar(1.1); P.badge.position.set(0.58, -0.3, 0.8); P.badge.rotation.set(0, 0.35, -0.12); P.body.add(P.badge);
      P.lines = motionLines(P.fig, 0xffd166, 0.45, 1.2);
    },
    anim(P, t, st) {
      const work = st === 'work';
      P.arms[0].pivot.rotation.z = -(work ? 0.1 + Math.sin(t * 10) * 0.15 : Math.sin(t * 2) * 0.06);
      P.badge.scale.setScalar(1.1 * (work ? 1 + 0.12 * Math.max(0, Math.sin(t * 8)) : 1));
      P.lines.visible = st !== 'wait';
    },
  },
  video: {
    color: 0x5d61d6, sheen: 0xd0d2ff, cheek: 0xff7aa8, face: { eyes: 'dot', mouth: 'smile' }, arms: [2.45, 2.45],
    props(P) {
      P.phones = headphones(); P.phones.position.set(0, 0.42, 0); P.body.add(P.phones);
      // Große Klappe vor dem Bauch, beide Hände greifen die Seiten (Gesicht bleibt frei).
      P.clap = clapperboard(); P.clap.scale.setScalar(0.9); P.clap.position.set(0.02, -0.5, 0.98); P.clap.rotation.set(-0.12, 0.12, 0.03); P.fig.add(P.clap);
      for (const a of P.arms) {
        a.pivot.position.set(a.s * 0.62, -0.4, 0.58);
        a.arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(a.s * -0.05, -0.3, 0.95).normalize());
      }
    },
    anim(P, t, st) {
      const work = st === 'work';
      P.clap.position.y = -0.5 + (work ? Math.sin(t * 6) * 0.02 : Math.sin(t) * 0.012);
      for (const a of P.arms) a.pivot.position.y = P.clap.position.y + 0.1;
      // Klappe: bei der Arbeit klappt sie im Takt auf und zu, sonst bleibt sie zu.
      P.clap.userData.hinge.rotation.z = work ? 0.26 * Math.abs(Math.sin(t * 3)) : st === 'wait' ? 0.22 : 0;
    },
  },
  custom: { color: 0x8a8780, cheek: 0xff8a8a, face: { eyes: 'dot', mouth: 'smile' }, arms: [2.2, 2.2] },
  dynamic: { color: 0x8a8780, cheek: 0xff9a9a, face: { eyes: 'dot', mouth: 'small' }, arms: [2.3, 2.3] },
};

function buildFigure(kind, colorOverride, accent, phase = 0) {
  const spec = SPECS[kind] || SPECS.custom;
  const scene = new THREE.Scene();
  scene.environment = envMap; scene.environmentIntensity = 0.3;
  const key = new THREE.DirectionalLight(0xfff1d6, 2.8); key.position.set(-2, 3, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(new THREE.Color(spec.sheen ?? 0xffffff), 2.3); rim.position.set(2.5, 1.5, -3); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xfff4e0, 0x1c1408, 0.3));

  const mat = clay(colorOverride ?? spec.color, spec.sheen ?? 0xffffff);
  const fig = new THREE.Group(); scene.add(fig);
  const body = new THREE.Group(); fig.add(body);
  body.add(new THREE.Mesh(bodyGeometry(), mat));
  const { blinkers } = buildFace(body, spec.face, spec.cheek);
  const arms = [-1, 1].map((s, i) => buildArm(body, mat, s, spec.arms[i]));
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 16), mat);
    f.scale.set(1.1, 0.55, 1.2); f.position.set(s * 0.38, -0.72, 0.25); fig.add(f);
  }
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -0.83; scene.add(shadow);
  const alert = bang(accent); alert.position.set(0.95, 1.15, 0.3); alert.visible = false; fig.add(alert);

  const P = { scene, fig, body, arms, mat, hop: 0 };
  spec.props?.(P);
  fig.rotation.y = -0.18;

  function update(time, st) {
    const t = time + phase;
    const work = st === 'work', wait = st === 'wait';
    const breath = Math.sin(t * (work ? 4 : 2));
    P.hop = work ? Math.max(0, Math.sin(t * 6)) * 0.16 : 0;
    const squash = work ? (P.hop < 0.02 ? 0.06 : -0.03) : 0;
    body.scale.set(1 + 0.02 * breath + squash, 1 - 0.025 * breath - squash, 1 + 0.02 * breath + squash);
    fig.position.y = P.hop;
    fig.rotation.z = wait ? 0 : Math.sin(t) * 0.05;
    fig.rotation.y = -0.18 + (wait ? 0 : Math.sin(t) * 0.12);
    fig.rotation.x = wait ? -0.08 : 0;
    // Blinzeln alle paar Sekunden (nur offene Augen).
    const b = (t % Math.PI) < 0.12 ? 0.15 : 1;
    for (const e of blinkers) e.scale.y = b;
    if (!spec.anim) for (const a of arms) a.pivot.rotation.z = a.s * (work ? Math.sin(t * 12 + a.s) * 0.2 : Math.sin(t + a.s) * 0.05);
    spec.anim?.(P, t, st);
    alert.visible = wait;
    if (wait) { alert.position.y = 1.15 + Math.abs(Math.sin(t * 5)) * 0.1; alert.rotation.z = -0.2; }
    shadow.scale.setScalar(1 - P.hop * 1.2);
  }
  return { scene, update };
}

// ---------- Bilder backen ----------
// Alle Bewegungen wiederholen sich exakt nach LOOP Sekunden (nur ganzzahlige Frequenzen).
// bake() rechnet einen Durchgang als Einzelbilder; tools/render-figures.js macht daraus
// kleine Animationen (WebP), die die App nur noch abspielt.
export const LOOP = Math.PI * 2;
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
camera.position.set(0, 0.3, 5.2); camera.lookAt(0, 0.22, 0);

export function bake(kind, colorHex, st, frames, px, phase) {
  if (!renderer) throw new Error('WebGL nicht verfügbar');
  renderer.setPixelRatio(1); renderer.setSize(px, px, false);
  const f = buildFigure(kind, colorHex ? new THREE.Color(colorHex) : null, new THREE.Color(0xffb347), phase);
  const out = [];
  for (let i = 0; i < frames; i++) {
    f.update((i / frames) * LOOP, st);
    renderer.render(f.scene, camera);
    out.push(renderer.domElement.toDataURL('image/png'));
  }
  f.scene.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); } });
  return out;
}
