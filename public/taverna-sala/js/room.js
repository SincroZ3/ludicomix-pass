// Taverna 3D — la sala: pavimento, muri a graticcio, camino, bancone, botti, lampadari, porta.
// Elementi con cui si può interagire (hits): gatto, bardo, taverniere, bacheca.
// La sala si adatta alla griglia disegnata dallo staff (una cella = 50 cm) e aggiunge un
// margine tutto intorno per camino, bancone e ingresso.
import * as THREE from 'three';
import { Builder, MAT, jitter, mulberry32, radialTexture, canvasTexture } from './lowpoly.js';
import { buildAvatar } from './avatar.js';

export const CELL = 0.5;
const H = 3.2, T = 0.3;
const WOOD = 0x7a5230, WOOD_D = 0x4a2c16, STONE = 0x8a8378, PLASTER = 0xc9b089, IRON = 0x2e2a28;
const LOGO_URL = '/taverna-sala/taverna-logo.png';

function barrel(b, rng, x, y, z, r, h, lay) {
  const m0 = b.mark, c = jitter(0x8a5a2c, rng, 0.05);
  b.cyl(r, r * 0.84, h / 2, 9, 0, -h / 4, 0, c);
  b.cyl(r * 0.84, r, h / 2, 9, 0, h / 4, 0, c);
  b.cyl(r * 0.95, r * 0.99, 0.05, 9, 0, -h * 0.3, 0, IRON);
  b.cyl(r * 0.99, r * 0.95, 0.05, 9, 0, h * 0.3, 0, IRON);
  b.cyl(r * 0.8, r * 0.8, 0.02, 9, 0, h / 2 + 0.001, 0, 0x6e4622);
  b.cyl(r * 0.8, r * 0.8, 0.02, 9, 0, -h / 2 - 0.001, 0, 0x6e4622);
  if (lay) { b.box(0.05, 0.07, 0.13, 0, h / 2 + 0.06, -r * 0.45, 0xb08a3a); b.transformFrom(m0, Builder.matrix(x, y, z, Math.PI / 2, 0, 0)); }
  else b.transformFrom(m0, Builder.matrix(x, y, z));
}

// Boccale di birra: corpo, cerchi, manico e schiuma. Origine alla base.
export function mugGeometry() {
  const b = new Builder();
  b.cyl(0.05, 0.046, 0.12, 8, 0, 0.06, 0, 0x9a6a36);
  b.cyl(0.053, 0.053, 0.014, 8, 0, 0.025, 0, IRON);
  b.cyl(0.055, 0.055, 0.014, 8, 0, 0.1, 0, IRON);
  b.box(0.018, 0.018, 0.045, 0, 0.095, 0.07, 0x7a5230);
  b.box(0.018, 0.018, 0.045, 0, 0.035, 0.07, 0x7a5230);
  b.box(0.018, 0.078, 0.018, 0, 0.065, 0.088, 0x7a5230);
  b.cyl(0.046, 0.05, 0.022, 8, 0, 0.128, 0, 0xfff4d8);
  b.ico(0.024, 0, 0.012, 0.142, -0.008, 0xfff8e6);
  b.ico(0.018, 0, -0.018, 0.14, 0.012, 0xfff8e6);
  return b.build();
}

function stoneRun(place, rng, a0, a1, y0, rows, rowH, depth, col = STONE) {
  for (let r = 0; r < rows; r++) {
    let u = a0 - (r % 2 ? 0.3 : 0);
    while (u < a1) {
      const len = 0.45 + rng() * 0.5, s = Math.max(u, a0), e = Math.min(u + len, a1);
      if (e - s > 0.06) place((s + e) / 2, y0 + rowH * (r + 0.5), depth, e - s - 0.025, rowH - 0.025, T, jitter(col, rng, 0.085));
      u += len;
    }
  }
}

function wall(b, rng, axis, a0, a1, fixed, out, opts = {}) {
  const place = (u, y, dep, su, sy, sd, color, rot = 0) => (axis === 'x'
    ? b.box(su, sy, sd, u, y, fixed + out * dep, color, 0, 0, rot)
    : b.box(sd, sy, su, fixed + out * dep, y, u, color, 0, rot, 0));
  // Alle estremità (anche sul bordo frontale) intonaco e montanti terminano 4 cm e 2 cm prima dei travi:
  // così le facce di testa non coincidono mai.
  // Nessuna faccia di due pezzi diversi deve stare sullo stesso piano (altrimenti sfarfalla):
  // gli elementi interni sono più corti/sottili dei travi che li racchiudono, e i muri laterali
  // sono 1,2 cm più bassi di quello di fondo dove si incontrano negli angoli.
  const len = a1 - a0, base = 1.02, top = H - (opts.hOff || 0);
  const yb = base + 0.04, yt = top - 0.04;
  stoneRun(place, rng, a0, a1, 0, 3, 0.34, T / 2);
  place((a0 + a1) / 2, (yb + yt) / 2, 0.15, len - 0.08, yt - yb, 0.18, jitter(PLASTER, rng, 0.03));
  place((a0 + a1) / 2, base + 0.07, T / 2 - 0.03, len, 0.14, T, WOOD_D);
  place((a0 + a1) / 2, top - 0.11, T / 2 - 0.03, len, 0.22, T, WOOD_D);
  const n = Math.max(1, Math.round(len / 2.3));
  for (let i = 0; i <= n; i++) {
    const u = a0 + 0.11 + (len - 0.22) * (i / n);
    place(u, (base + top) / 2, T / 2 - 0.03, 0.18, top - base - 0.04, T - 0.04, jitter(WOOD_D, rng, 0.03));
    if (i < n && !opts.noBrace && (i + (opts.braceShift || 0)) % 2 === 0) {
      const span = (len - 0.22) / n, mid = u + span / 2;
      const ang = Math.atan2(H - base - 0.5, span - 0.2) * (i % 4 === 0 ? 1 : -1);
      place(mid, (base + top) / 2, 0.0, Math.hypot(span - 0.2, H - base - 0.5), 0.12, 0.1, jitter(WOOD_D, rng, 0.03), axis === 'x' ? ang : -ang);
    }
  }
}

export function buildRoom(grid) {
  const rng = mulberry32(20261215);
  const W = grid.cols * CELL, D = grid.rows * CELL;
  const x0 = -W / 2 - 2.6, x1 = W / 2 + 1.7, z0 = -D / 2 - 1.8, z1 = D / 2 + 1.1;
  const zd = z1 - 1.9; // centro della porta sul muro destro
  const group = new THREE.Group();
  const shell = new Builder(), props = new Builder();
  const flames = []; // fiammelle animate (camino escluso)
  const obstacles = [];

  // ── basamento e pavimento a tavole ─────────────────────────────────────────
  shell.box(x1 - x0 + 2 * T + 0.3, 0.45, z1 - z0 + T + 0.3, (x0 + x1) / 2, -0.305, (z0 + z1) / 2 - T / 2, 0x2b241f);
  for (let z = z0; z < z1 - 0.01; z += 0.42) {
    let x = x0 - rng() * 1.2;
    const w = Math.min(0.42, z1 - z);
    while (x < x1) {
      const len = 1.6 + rng() * 1.6, s = Math.max(x, x0), e = Math.min(x + len, x1);
      if (e - s > 0.05) shell.box(e - s - 0.02, 0.08, w - 0.02, (s + e) / 2, -0.04, z + w / 2, jitter(WOOD, rng, 0.06));
      x += len;
    }
  }

  // ── muri ───────────────────────────────────────────────────────────────────
  wall(shell, rng, 'x', x0 - T, x1 + T, z0, -1, { braceShift: 1 });
  wall(shell, rng, 'z', z0, z1, x0, -1, { hOff: 0.012 });
  wall(shell, rng, 'z', z0, zd - 0.65, x1, 1, { braceShift: 1, hOff: 0.012 });
  wall(shell, rng, 'z', zd + 0.65, z1, x1, 1, { noBrace: true, hOff: 0.012 });
  shell.box(T, H - 2.2, 1.3, x1 + T / 2 - 0.03, (H + 2.2) / 2, zd, WOOD_D);          // architrave sopra la porta
  shell.box(T * 0.6, 0.69, 1.3, x1 + 0.165, 2.815, zd, PLASTER);

  // porta: anta vera, incernierata sul lato lontano, chiusa di default (si apre quando qualcuno la attraversa)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(x1 + 0.12, 0, zd - 0.65);
  {
    const db = new Builder();
    for (let i = 0; i < 4; i++) db.box(0.07, 2.1, 0.318, 0, 1.07, 0.16 + i * 0.325, jitter(0x6a4424, rng, 0.05));
    db.box(0.088, 0.07, 1.3, 0, 0.5, 0.65, IRON);
    db.box(0.088, 0.07, 1.3, 0, 1.65, 0.65, IRON);
    db.box(0.12, 0.06, 0.06, 0, 1.05, 1.18, 0xb08a3a);
    const leaf = db.mesh(MAT); leaf.castShadow = true; leaf.receiveShadow = true;
    doorPivot.add(leaf);
  }
  group.add(doorPivot);
  obstacles.push([x1 - 1.4, zd - 0.9, x1, zd - 0.55]);
  // soglia e vialetto esterno
  shell.box(2.6, 0.45, 2.0, x1 + T + 1.3, -0.305, zd, 0x3a342e);
  for (let i = 0; i < 14; i++) shell.box(0.5 + rng() * 0.25, 0.06, 0.4 + rng() * 0.2, x1 + T + 0.35 + (i % 4) * 0.62, -0.05, zd - 0.7 + Math.floor(i / 4) * 0.47 + rng() * 0.05, jitter(0x6f6a62, rng, 0.07));

  // ── finestre finte, stendardi e torce sul muro di fondo ────────────────────
  const paneMat = new THREE.MeshBasicMaterial({ color: 0xbfe2ff, toneMapped: false });
  const panes = new Builder();
  const xw = Math.min(Math.max(3.4, W * 0.3), W / 2 + 0.5);
  const torch = (x, y, z, dx, dz) => {
    props.box(0.05, 0.05, 0.22, x + dx * 0.1, y, z + dz * 0.1, IRON, Math.atan2(dx, dz));
    props.cyl(0.035, 0.025, 0.3, 5, x + dx * 0.2, y + 0.12, z + dz * 0.2, 0x5a3a20);
    flames.push({ x: x + dx * 0.2, y: y + 0.27, z: z + dz * 0.2, s: 1.5 });
  };
  [-xw, xw].forEach(x => {
    panes.box(0.9, 1.0, 0.02, x, 2.05, z0 - 0.04, 0xffffff);
    props.box(1.12, 0.1, 0.12, x, 2.6, z0 - 0.0, WOOD_D); props.box(1.12, 0.1, 0.16, x, 1.5, z0 + 0.02, WOOD_D);
    props.box(0.1, 1.18, 0.13, x - 0.5, 2.05, z0, WOOD_D); props.box(0.1, 1.18, 0.13, x + 0.5, 2.05, z0, WOOD_D);
    for (let i = -1; i <= 1; i++) props.box(0.025, 1.0, 0.03, x + i * 0.225, 2.05, z0 - 0.01, IRON);
    for (let i = -1; i <= 1; i++) props.box(0.9, 0.025, 0.034, x, 2.05 + i * 0.25, z0 - 0.01, IRON);
    if (Math.abs(x) + 1.15 < Math.min(-x0, x1) - 0.3) torch(x + Math.sign(x) * 1.15, 1.75, z0, 0, 1);
  });
  [-2.05, 2.05].forEach((x, i) => {
    props.box(0.62, 0.05, 0.05, x, 2.92, z0 + 0.05, IRON);
    props.box(0.52, 1.25, 0.02, x, 2.28, z0 + 0.05, i ? 0x8a2f3f : 0x2f5f8a);
    props.box(0.54, 0.12, 0.025, x, 2.62, z0 + 0.052, 0xc9972b);
    props.ico(0.11, 0, x, 2.25, z0 + 0.06, 0xc9972b, 1, 1, 0.2);
  });
  const midZ = (z0 + zd - 0.65) / 2;
  torch(x1, 1.8, midZ - 1.4, -1, 0);

  // bacheca delle missioni sul muro destro
  props.box(0.06, 0.95, 1.4, x1 - 0.03, 1.75, midZ + 0.3, 0x6a4424);
  props.box(0.08, 0.08, 1.5, x1 - 0.04, 2.25, midZ + 0.3, WOOD_D); props.box(0.08, 0.08, 1.5, x1 - 0.04, 1.25, midZ + 0.3, WOOD_D);
  for (let i = 0; i < 6; i++) props.box(0.012, 0.26 + rng() * 0.1, 0.2 + rng() * 0.06, x1 - 0.07, 1.55 + (i % 2) * 0.4 + rng() * 0.05, midZ - 0.22 + Math.floor(i / 2) * 0.5 + rng() * 0.06, jitter(0xead9b0, rng, 0.05), 0, (rng() - 0.5) * 0.25);
  props.ico(0.035, 0, x1 - 0.08, 1.52, midZ + 0.28, 0xb5271f);
  const boardZ = midZ + 0.3;

  // ── camino ─────────────────────────────────────────────────────────────────
  const fz = z0; // filo interno del muro di fondo
  props.box(3.0, 0.18, 1.25, 0, 0.09, fz + 0.625, jitter(0x6f6860, rng, 0.03));
  [-1.08, 1.08].forEach(x => { for (let i = 0; i < 4; i++) props.box(0.5 + rng() * 0.05, 0.3, 0.92 + rng() * 0.05, x, 0.18 + 0.317 * (i + 0.5), fz + 0.47, jitter(STONE, rng, 0.08)); });
  props.box(1.7, 1.3, 0.1, 0, 0.83, fz + 0.06, 0x1c1512);
  props.box(0.1, 1.3, 0.85, -0.8, 0.83, fz + 0.45, 0x241a15); props.box(0.1, 1.3, 0.85, 0.8, 0.83, fz + 0.45, 0x241a15);
  for (let i = 0; i < 5; i++) props.box(0.53, 0.36 + (i === 2 ? 0.06 : 0), 1.0, -1.08 + i * 0.54, 1.63, fz + 0.5, jitter(STONE, rng, 0.08));
  props.box(3.05, 0.1, 1.14, 0, 1.87, fz + 0.57, WOOD_D);
  const tier = (w, d, y0, y1) => {
    const rows = Math.round((y1 - y0) / 0.27), rh = (y1 - y0) / rows;
    for (let r = 0; r < rows; r++) {
      let x = -w / 2 - (r % 2 ? 0.2 : 0);
      while (x < w / 2) { const len = 0.4 + rng() * 0.35, s = Math.max(x, -w / 2), e = Math.min(x + len, w / 2); if (e - s > 0.05) props.box(e - s - 0.02, rh - 0.02, d, (s + e) / 2, y0 + rh * (r + 0.5), fz + d / 2, jitter(STONE, rng, 0.08)); x += len; }
    }
  };
  tier(2.4, 0.75, 1.92, 2.95); tier(1.9, 0.6, 2.95, H + 0.55);
  // ciocchi e letto di braci
  props.box(1.2, 0.06, 0.55, 0, 0.21, fz + 0.5, 0x241610);
  [[-0.05, 0.3, 0.45, 0.2], [0.1, 0.3, 0.62, -0.25], [0, 0.42, 0.53, 0.05]].forEach(l => props.cyl(0.075, 0.07, 1.0, 6, l[0], l[1], fz + l[2], jitter(0x3a2416, rng, 0.04), 0, l[3], Math.PI / 2));
  // sulla mensola: candele, un grande d20 dorato e un gatto addormentato sul focolare
  props.ico(0.11, 0, 0.95, 2.03, fz + 0.72, 0xd9a441);
  [-1.1, -0.85].forEach((x, i) => { props.cyl(0.03, 0.035, 0.16 - i * 0.05, 5, x, 2.0 - i * 0.025, fz + 0.75, 0xf2e6c8); flames.push({ x, y: 2.1 - i * 0.05, z: fz + 0.75, s: 0.8 }); });
  // (il gatto è un oggetto a parte, più sotto: si anima e si può accarezzare)
  obstacles.push([-1.6, z0, 1.6, z0 + 1.35]);

  // ── bancone, sgabelli, scaffali e botti ────────────────────────────────────
  const bx = x0 + 1.55, zb0 = z0 + 1.6, zb1 = Math.max(zb0 + 1.6, Math.min(zb0 + 4.6, z1 - 2.2)), bl = zb1 - zb0;
  props.box(0.5, 1.0, bl, bx, 0.5, (zb0 + zb1) / 2, 0x3e2714);
  for (let z = zb0; z < zb1 - 0.01; z += 0.3) props.box(0.08, 1.0, Math.min(0.28, zb1 - z - 0.02), bx + 0.27, 0.5, z + 0.15, jitter(0x6a4424, rng, 0.06));
  props.box(0.8, 0.08, bl + 0.25, bx, 1.06, (zb0 + zb1) / 2, 0x7a4e28);
  props.box(1.45, 1.0, 0.5, x0 + 0.725, 0.5, zb1 - 0.25, 0x3e2714); props.box(1.6, 0.08, 0.62, x0 + 0.8, 1.06, zb1 - 0.22, 0x7a4e28);
  props.box(bl + 0.3, 0.14, 0.14, bx + 0.33, 0.07, (zb0 + zb1) / 2, IRON, Math.PI / 2);
  obstacles.push([x0, zb0 - 0.2, bx + 0.45, zb1 + 0.2]);
  const stools = Math.max(1, Math.floor(bl / 1.2));
  for (let i = 0; i < stools; i++) {
    const z = zb0 + bl * (i + 0.5) / stools, x = bx + 0.75;
    props.cyl(0.17, 0.15, 0.06, 7, x, 0.7, z, jitter(WOOD, rng, 0.05));
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(s => props.box(0.04, 0.68, 0.04, x + s[0] * 0.1, 0.34, z + s[1] * 0.1, WOOD_D));
  }
  obstacles.push([bx + 0.45, zb0, bx + 1.0, zb1]);
  [1.45, 1.95, 2.45].forEach(y => {
    props.box(0.24, 0.04, bl * 0.86, x0 + 0.13, y, (zb0 + zb1) / 2 - 0.15, WOOD_D);
    for (let z = zb0 + 0.1; z < zb0 + bl * 0.8; z += 0.16 + rng() * 0.14) {
      const hgt = 0.16 + rng() * 0.14, c = [0x3f6b2f, 0x8a5a1c, 0x2f5f8a, 0x8a2f3f, 0xb08a3a][Math.floor(rng() * 5)];
      props.cyl(0.02, 0.045, hgt, 6, x0 + 0.13, y + 0.02 + hgt / 2, z, c);
    }
  });
  // botti coricate nell'angolo in fondo, botti e casse negli altri angoli
  barrel(props, rng, x0 + 0.62, 0.52, z0 + 0.62, 0.44, 1.0, true); barrel(props, rng, x0 + 1.56, 0.52, z0 + 0.62, 0.44, 1.0, true);
  barrel(props, rng, x0 + 1.09, 1.28, z0 + 0.62, 0.44, 1.0, true);
  props.box(1.9, 0.1, 0.12, x0 + 1.09, 0.05, z0 + 0.3, WOOD_D); props.box(1.9, 0.1, 0.12, x0 + 1.09, 0.05, z0 + 0.95, WOOD_D);
  obstacles.push([x0, z0, x0 + 2.1, z0 + 1.3]);
  barrel(props, rng, x0 + 0.5, 0.42, z1 - 0.55, 0.33, 0.84); barrel(props, rng, x0 + 1.2, 0.42, z1 - 0.45, 0.33, 0.84);
  obstacles.push([x0, z1 - 1.0, x0 + 1.6, z1]);
  barrel(props, rng, x1 - 0.5, 0.42, z0 + 0.5, 0.33, 0.84);
  [[x1 - 1.25, 0.25, z0 + 0.45, 0.5], [x1 - 1.2, 0.72, z0 + 0.42, 0.42]].forEach(c => { props.box(c[3], c[3], c[3], c[0], c[1], c[2], jitter(0x8a6a3a, rng, 0.05), 0.2); props.box(c[3] + 0.03, 0.06, c[3] + 0.03, c[0], c[1], c[2], WOOD_D, 0.2); });
  props.ico(0.26, 0, x1 - 0.55, 0.2, z0 + 1.15, 0xa89060, 1, 0.75, 1); props.ico(0.22, 0, x1 - 0.95, 0.17, z0 + 1.2, 0x9a8456, 1, 0.75, 1);
  obstacles.push([x1 - 1.6, z0, x1, z0 + 1.5]);

  // ── travi e lampadari a ruota ──────────────────────────────────────────────
  const chandeliers = [];
  const bxs = W >= 7 ? [-W * 0.27, W * 0.27] : [0];
  bxs.forEach(x => {
    // mensola a sbalzo dal muro di fondo: regge il lampadario senza coprire i tavoli
    const cy = 2.55, cz = 0;
    props.box(0.14, 0.16, cz + 0.35 - z0, x, H - 0.02, (z0 + cz + 0.35) / 2, WOOD_D);
    props.box(0.12, 0.9, 0.12, x, H - 0.42, z0 + 0.38, WOOD_D, -0.75);
    props.box(0.03, H - cy - 0.14, 0.03, x, (H + cy) / 2 - 0.07, cz, IRON);
    const tor = new THREE.TorusGeometry(0.55, 0.045, 4, 10);
    props.add(tor, WOOD_D, Builder.matrix(x, cy, cz, Math.PI / 2, 0, 0)); tor.dispose();
    props.box(1.1, 0.05, 0.06, x, cy, cz, WOOD_D); props.box(0.06, 0.05, 1.1, x, cy, cz, WOOD_D);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2, px = x + Math.cos(a) * 0.55, pz = cz + Math.sin(a) * 0.55;
      props.cyl(0.028, 0.03, 0.13, 5, px, cy + 0.1, pz, 0xf2e6c8);
      flames.push({ x: px, y: cy + 0.19, z: pz, s: 0.9 });
    }
    chandeliers.push(new THREE.Vector3(x, cy - 0.2, cz));
  });

  // ── logo del ciuchino: insegna appesa sopra il bancone e stendardi alle pareti ──
  // L'immagine è un file del portale: se non si carica, i loghi si nascondono e la sala resta com'era.
  const logoGroup = new THREE.Group();
  const logoTex = new THREE.TextureLoader().load(LOGO_URL, undefined, undefined, () => { logoGroup.visible = false; });
  logoTex.colorSpace = THREE.SRGBColorSpace; logoTex.anisotropy = 4;
  const logoMat = new THREE.MeshLambertMaterial({ map: logoTex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
  const logoGeo = new THREE.PlaneGeometry(1, 1);
  const logoPlane = (x, y, z, ry, size) => {
    const m = new THREE.Mesh(logoGeo, logoMat);
    m.scale.set(size, size, 1); m.position.set(x, y, z); m.rotation.y = ry;
    logoGroup.add(m);
  };
  // insegna a bandiera: braccio di ferro dal muro, due catenelle e il logo da entrambi i lati
  {
    const zs = (zb0 + zb1) / 2, xs = x0 + 0.85, sz = 0.9, ytop = 2.75;
    props.box(1.3, 0.05, 0.05, x0 + 0.65, 2.98, zs, IRON);
    props.box(0.07, 0.6, 0.07, x0 + 0.05, 2.75, zs, IRON);
    props.box(0.012, 0.22, 0.012, xs - 0.36, 2.86, zs, IRON); props.box(0.012, 0.22, 0.012, xs + 0.36, 2.86, zs, IRON);
    logoPlane(xs, ytop - sz / 2, zs + 0.012, 0, sz);
    logoPlane(xs, ytop - sz / 2, zs - 0.012, Math.PI, sz);
  }
  // la stessa insegna a bandiera anche fuori, accanto alla porta: braccio di ferro dal muro, catenelle, logo su due lati
  {
    const zs = zd - 1.75, wall = x1 + 0.27, xs = wall + 0.85, sz = 0.9, ytop = 2.75;
    props.box(1.3, 0.05, 0.05, wall + 0.65, 2.98, zs, IRON);
    props.box(0.07, 0.6, 0.07, wall + 0.04, 2.75, zs, IRON);
    props.box(0.012, 0.22, 0.012, xs - 0.36, 2.86, zs, IRON); props.box(0.012, 0.22, 0.012, xs + 0.36, 2.86, zs, IRON);
    logoPlane(xs, ytop - sz / 2, zs + 0.012, 0, sz);
    logoPlane(xs, ytop - sz / 2, zs - 0.012, Math.PI, sz);
  }
  // stendardi: asta, drappo con bordi dorati, nappe e logo
  const banner = (face, u0, color, w = 0.8, h = 1.8, yc = 2.1) => {
    const back = face === 'back', sgn = face === 'right' ? -1 : 1;
    const base = back ? z0 : face === 'left' ? x0 : x1;
    const put = (u, v, n, su, sy, sn, col) => (back
      ? props.box(su, sy, sn, u0 + u, v, base + n, col)
      : props.box(sn, sy, su, base + sgn * n, v, u0 + u, col));
    const gold = 0xc9972b;
    put(0, yc + h / 2 + 0.05, 0.05, w + 0.24, 0.05, 0.05, IRON);
    put(-(w / 2 + 0.13), yc + h / 2 + 0.05, 0.05, 0.07, 0.07, 0.07, gold); put(w / 2 + 0.13, yc + h / 2 + 0.05, 0.05, 0.07, 0.07, 0.07, gold);
    put(0, yc, 0.045, w, h, 0.025, color);
    put(0, yc + h / 2 - 0.07, 0.06, w + 0.02, 0.1, 0.012, gold);
    put(0, yc - h / 2 + 0.1, 0.06, w + 0.02, 0.06, 0.012, gold);
    for (let i = 0; i < 5; i++) put(-w / 2 + 0.1 + i * (w - 0.2) / 4, yc - h / 2 - 0.05, 0.05, 0.03, 0.1, 0.03, gold);
    const ly = yc + 0.14, lz = base + sgn * 0.066, size = w * 0.78;
    if (back) logoPlane(u0, ly, lz, 0, size);
    else logoPlane(lz, ly, u0, face === 'left' ? Math.PI / 2 : -Math.PI / 2, size);
  };
  {
    const cols = [0x6b2230, 0x24406a, 0x2f4f2a], lim = Math.min(-x0, x1) - 0.9;
    let ci = 0;
    [-(xw + 2.4), xw + 2.4].forEach(x => { if (Math.abs(x) <= lim) banner('back', x, cols[ci++ % 3]); });
    const l0 = zb1 + 0.7, l1 = z1 - 1.2;
    if (l1 - l0 >= 1.1) banner('left', (l0 + l1) / 2, cols[ci++ % 3]);
    const r0 = midZ + 1.05, r1 = zd - 0.8;
    if (r1 - r0 >= 1.1) banner('right', (r0 + r1) / 2, cols[ci++ % 3]);
  }

  // sgabello alto dietro il bancone: il taverniere ci sta in piedi sopra e si vede da tutta la sala
  const keeperX = x0 + 0.8, keeperZ = (zb0 + zb1) / 2 - 0.3, keeperY = 0.64;
  props.cyl(0.28, 0.26, 0.07, 10, keeperX, keeperY - 0.035, keeperZ, WOOD);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(sg => props.box(0.05, keeperY - 0.07, 0.05, keeperX + sg[0] * 0.16, (keeperY - 0.07) / 2, keeperZ + sg[1] * 0.16, WOOD_D));
  props.box(0.37, 0.03, 0.03, keeperX, 0.25, keeperZ - 0.16, WOOD_D); props.box(0.37, 0.03, 0.03, keeperX, 0.25, keeperZ + 0.16, WOOD_D);
  props.box(0.03, 0.03, 0.37, keeperX - 0.16, 0.25, keeperZ, WOOD_D); props.box(0.03, 0.03, 0.37, keeperX + 0.16, 0.25, keeperZ, WOOD_D);
  // sgabello del bardo nell'angolo vicino alla porta
  const bardX = x1 - 0.78, bardZ = z1 - 0.72;
  props.cyl(0.19, 0.17, 0.05, 8, bardX, 0.44, bardZ, WOOD);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(sg => props.box(0.04, 0.42, 0.04, bardX + sg[0] * 0.1, 0.21, bardZ + sg[1] * 0.1, WOOD_D));
  obstacles.push([x1 - 1.35, z1 - 1.25, x1, z1]);
  // cornice per l'insegna fuori dalla porta, sopra l'architrave
  props.box(0.08, 0.9, 2.2, x1 + 0.31, 2.62, zd, WOOD_D);
  props.box(0.1, 0.05, 2.26, x1 + 0.31, 3.09, zd, WOOD); props.box(0.1, 0.05, 2.26, x1 + 0.31, 2.15, zd, WOOD);
  props.box(0.14, 0.05, 0.05, x1 + 0.3, 3.15, zd - 0.9, IRON); props.box(0.14, 0.05, 0.05, x1 + 0.3, 3.15, zd + 0.9, IRON);

  const shellMesh = shell.mesh(MAT); shellMesh.receiveShadow = true;
  const propsMesh = props.mesh(MAT); propsMesh.castShadow = true; propsMesh.receiveShadow = true;
  group.add(shellMesh, propsMesh, new THREE.Mesh(panes.build(), paneMat), logoGroup);

  // luce che entra dalla porta
  const doorGlowMat = new THREE.MeshBasicMaterial({ color: 0xd8ecff, toneMapped: false, side: THREE.DoubleSide });
  const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.2), doorGlowMat);
  doorGlow.rotation.y = Math.PI / 2; doorGlow.position.set(x1 + T + 0.02, 1.1, zd); doorGlow.visible = false;
  group.add(doorGlow);

  // insegna sopra il camino
  const signTex = canvasTexture(512, 176, (ctx, w, h) => {
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`; ctx.fillRect(0, Math.random() * h, w, 1 + Math.random() * 2); }
    ctx.strokeStyle = '#c9972b'; ctx.lineWidth = 6; ctx.strokeRect(9, 9, w - 18, h - 18);
    ctx.fillStyle = '#f8e3b0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 30px Georgia, "Palatino Linotype", serif'; ctx.fillText('TAVERNA DEL', w / 2, 56);
    ctx.font = '700 50px Georgia, "Palatino Linotype", serif'; ctx.fillText('Ciuchino Volante', w / 2, 112);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.65), new THREE.MeshLambertMaterial({ map: signTex }));
  sign.position.set(0, 2.43, fz + 0.775);
  group.add(sign);
  // la stessa insegna anche fuori, sopra la porta d'ingresso
  const signOut = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 0.7), new THREE.MeshLambertMaterial({ map: signTex }));
  signOut.rotation.y = Math.PI / 2; signOut.position.set(x1 + 0.355, 2.62, zd);
  group.add(signOut);

  // ── elementi interattivi: aree di clic invisibili e punti a cui agganciare i fumetti ──
  const hits = [];
  const mkHit = (id, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
    m.position.set(x, y, z); m.userData.interact = id; group.add(m); hits.push(m); return m;
  };
  const anchors = {};

  // gatto sul focolare: oggetto a parte, respira e si lascia accarezzare
  const catBuilder = new Builder(), CAT = 0x3a3230, CAT_L = 0xd9d2c4;
  catBuilder.ico(0.16, 0, 0, 0, 0, CAT, 1.25, 0.7, 1);
  catBuilder.ico(0.085, 0, 0.16, 0.06, 0.1, CAT);
  catBuilder.cone(0.03, 0.06, 3, 0.13, 0.15, 0.1, CAT); catBuilder.cone(0.03, 0.06, 3, 0.21, 0.15, 0.1, CAT);
  catBuilder.ico(0.05, 0, 0.1, -0.03, 0.13, CAT_L, 1, 0.7, 0.8);
  catBuilder.ico(0.04, 0, -0.2, -0.02, 0.1, CAT, 1.6, 0.6, 0.6); catBuilder.ico(0.035, 0, -0.31, 0.0, 0.17, CAT);
  const cat = new THREE.Group();
  const catMesh = catBuilder.mesh(MAT); catMesh.castShadow = true; cat.add(catMesh);
  cat.position.set(1.2, 0.3, fz + 1.02);
  group.add(cat);
  mkHit('cat', 0.7, 0.5, 0.6, 1.2, 0.35, fz + 1.05);
  anchors.cat = new THREE.Vector3(1.3, 0.75, fz + 1.1);

  // bardo con il liuto, seduto nell'angolo
  const bard = buildAvatar('012265301', { seated: true });
  bard.position.set(bardX, bard.userData.seatY, bardZ); bard.rotation.y = Math.atan2(-1, -1);
  const luteB = new Builder();
  luteB.ico(0.12, 1, 0, 0, 0, 0x7a3b16, 1, 1.1, 0.55);
  luteB.cyl(0.092, 0.092, 0.012, 10, 0, 0, 0.062, 0xe6cf93, Math.PI / 2, 0, 0);
  luteB.cyl(0.03, 0.03, 0.014, 8, 0, 0.01, 0.07, 0x241309, Math.PI / 2, 0, 0);
  luteB.box(0.05, 0.36, 0.04, 0, 0.28, -0.005, 0xcaa05f);
  luteB.box(0.075, 0.1, 0.045, 0, 0.52, -0.03, 0x3a200e);
  luteB.box(0.1, 0.012, 0.02, 0, 0.12, 0.07, 0x241309);
  const lute = luteB.mesh(MAT); lute.castShadow = true;
  lute.position.set(0.02, 0.5, 0.27); lute.rotation.set(-0.2, 0, -1.0); lute.scale.setScalar(1.25);
  bard.userData.inner.add(lute);
  group.add(bard);
  mkHit('bard', 0.95, 1.5, 0.95, bardX, 0.8, bardZ);
  anchors.bard = new THREE.Vector3(bardX, 1.55, bardZ);
  // note musicali che salgono mentre suona
  const noteTex = canvasTexture(64, 64, (ctx, w, h) => { ctx.fillStyle = '#f8e3b0'; ctx.font = '700 46px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 6; ctx.fillText('\u266A', w / 2, h / 2); });
  const notes = [0, 1, 2].map(() => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: noteTex, transparent: true, depthWrite: false, toneMapped: false })); sp.scale.set(0.22, 0.22, 1); sp.visible = false; group.add(sp); return sp; });

  // ── oste dietro il bancone e boccali sul bancone ───────────────────────────
  const keeper = buildAvatar('02104021', { innkeeper: true });
  keeper.position.set(keeperX, keeperY, keeperZ);
  keeper.scale.setScalar(1.15);
  keeper.rotation.y = Math.PI / 2;
  group.add(keeper);
  mkHit('keeper', 0.9, 1.8, 0.9, keeperX, 1.55, keeperZ);
  anchors.keeper = new THREE.Vector3(keeperX, 2.6, keeperZ);
  mkHit('board', 0.5, 1.2, 1.6, x1 - 0.2, 1.75, boardZ);
  anchors.board = new THREE.Vector3(x1 - 0.2, 2.45, boardZ);
  const mugGeo = mugGeometry();
  const barMugs = new THREE.InstancedMesh(mugGeo, MAT, 12);
  const mm = new THREE.Matrix4(); let mi = 0;
  const putMug = (x, y, z, ry, s = 1.15) => { mm.copy(Builder.matrix(x, y, z, 0, ry, 0, s, s, s)); barMugs.setMatrixAt(mi++, mm); };
  for (let i = 0; i < 4; i++) putMug(bx + 0.12 - (i % 2) * 0.2, 1.1, zb0 + 0.5 + i * (bl - 0.9) / 4 + rng() * 0.2, rng() * 6);
  putMug(x0 + 0.5, 0.86, z1 - 0.55, 1); putMug(-0.4, 1.92, fz + 0.7, 2); putMug(-0.15, 1.92, fz + 0.8, 4);
  putMug(x0 + 0.5, 1.1, zb1 - 0.25, 0.5); putMug(x0 + 0.13, 1.47, zb0 + bl * 0.84, 1, 1); putMug(x0 + 0.13, 1.97, zb0 + bl * 0.84, 2, 1);
  barMugs.count = mi; barMugs.castShadow = true; barMugs.frustumCulled = false;
  group.add(barMugs);
  const keeperMug = new THREE.Mesh(mugGeo, MAT); keeperMug.scale.setScalar(1.1);
  keeper.userData.armR.add(keeperMug); keeperMug.position.set(0, -0.36, 0.02); keeperMug.rotation.x = Math.PI / 2;

  // ── fuoco del camino ───────────────────────────────────────────────────────
  const fire = new THREE.Group(); fire.position.set(0, 0.3, fz + 0.52); group.add(fire);
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xff5a1a, toneMapped: false });
  const emberBed = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 0.42), emberMat); emberBed.position.y = -0.06; fire.add(emberBed);
  const fmats = [0xff5a14, 0xff8a1e, 0xffc23c, 0xfff0a0].map(c => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, transparent: true, opacity: 0.93 }));
  const flameGeo = new THREE.ConeGeometry(0.5, 1, 5); flameGeo.translate(0, 0.5, 0);
  const tongues = [];
  [[-0.34, 0.2, 0.62, 0, 0], [0.33, 0.21, 0.66, 0, 0.03], [0, 0.26, 0.92, 0, -0.03], [-0.17, 0.17, 0.66, 1, 0.06], [0.17, 0.17, 0.6, 1, 0.07], [0, 0.17, 0.72, 2, 0.1], [-0.07, 0.1, 0.44, 3, 0.14], [0.09, 0.09, 0.36, 3, 0.15]].forEach((f, i) => {
    const m = new THREE.Mesh(flameGeo, fmats[f[3]]);
    m.position.set(f[0], 0, f[4]); m.userData = { r: f[1] * 2, h: f[2], x: f[0], ph: i * 1.7, sp: 7 + (i % 3) * 2.3 };
    fire.add(m); tongues.push(m);
  });
  const glowTex = radialTexture(128, [[0, 'rgba(255,170,70,0.75)'], [0.4, 'rgba(255,110,30,0.28)'], [1, 'rgba(255,90,20,0)']]);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
  glow.scale.set(3.6, 2.9, 1); glow.position.set(0, 0.5, 0.35); fire.add(glow);
  const N_SPARK = 40, sparkPos = new Float32Array(N_SPARK * 3), sparks = [];
  for (let i = 0; i < N_SPARK; i++) sparks.push({ life: rng() * 2, max: 1.2 + rng() * 1.6, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
  const sparkGeo = new THREE.BufferGeometry(); sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkTex = radialTexture(32, [[0, 'rgba(255,230,150,1)'], [0.5, 'rgba(255,150,50,0.6)'], [1, 'rgba(255,120,30,0)']]);
  const sparkPts = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ map: sparkTex, size: 0.09, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  sparkPts.frustumCulled = false; fire.add(sparkPts);

  // fiammelle di candele e torce: un solo gruppo istanziato
  const smallGeo = new THREE.ConeGeometry(0.028, 0.1, 4); smallGeo.translate(0, 0.05, 0);
  const smallFl = new THREE.InstancedMesh(smallGeo, new THREE.MeshBasicMaterial({ color: 0xffc04a, toneMapped: false }), flames.length);
  smallFl.frustumCulled = false; group.add(smallFl);

  // ── luci ───────────────────────────────────────────────────────────────────
  const hemi = new THREE.HemisphereLight(0xffd9b0, 0x2a160c, 0.55);
  const key = new THREE.DirectionalLight(0xffe2bd, 0.75);
  key.position.set((x0 + x1) / 2 + 3, 13, (z0 + z1) / 2 + 6.5); key.target.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const span = Math.max(x1 - x0, z1 - z0) / 2 + 2.5;
  Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 40 });
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
  const fireLight = new THREE.PointLight(0xff7e30, 34, 26, 1.5); fireLight.position.set(0, 1.0, fz + 1.5);
  const chLights = chandeliers.map(p => { const l = new THREE.PointLight(0xffb45e, 13, 16, 1.5); l.position.copy(p); return l; });
  const doorLight = new THREE.PointLight(0xcfe6ff, 9, 9, 1.6); doorLight.position.set(x1 - 0.7, 1.7, zd);
  group.add(hemi, key, key.target, fireLight, doorLight, ...chLights);

  const fm = new THREE.Matrix4(), fq = new THREE.Quaternion(), fs = new THREE.Vector3(), fp = new THREE.Vector3();
  let pop = 0;

  function update(time, dt) {
    // lingue di fuoco
    for (const m of tongues) {
      const u = m.userData, n = Math.sin(time * u.sp + u.ph) * 0.5 + Math.sin(time * u.sp * 1.9 + u.ph * 2.3) * 0.3 + Math.sin(time * u.sp * 3.1 + u.ph) * 0.2;
      m.scale.set(u.r * (1 - n * 0.12), u.h * (1 + n * 0.3), u.r * (1 - n * 0.12));
      m.position.x = u.x + Math.sin(time * 3.1 + u.ph) * 0.025; m.rotation.z = Math.sin(time * 4.3 + u.ph) * 0.1; m.rotation.y += dt * 0.8;
    }
    // scoppiettii: ogni tanto un guizzo più forte
    if (Math.random() < dt * 1.6) pop = 1;
    pop = Math.max(0, pop - dt * 5);
    const fl = 0.5 + 0.5 * (Math.sin(time * 11.3) * 0.5 + Math.sin(time * 17.7 + 1.3) * 0.3 + Math.sin(time * 29.1 + 4.1) * 0.2);
    fireLight.intensity = fireBase * (0.8 + fl * 0.3 + pop * 0.3);
    fireLight.position.x = Math.sin(time * 7.1) * 0.12; fireLight.position.y = 1.0 + Math.sin(time * 9.7) * 0.06;
    glow.material.opacity = 0.75 + fl * 0.25; glow.scale.set(3.6 + fl * 0.3, 2.9 + fl * 0.25, 1);
    emberMat.color.setRGB(1, 0.28 + fl * 0.2, 0.06);
    chLights.forEach((l, i) => { l.intensity = chBase * (0.9 + 0.1 * Math.sin(time * 8.3 + i * 2.1) + 0.05 * Math.sin(time * 21 + i)); });
    // faville
    for (let i = 0; i < N_SPARK; i++) {
      const s = sparks[i]; s.life += dt;
      if (s.life > s.max) { s.life = 0; s.max = 1.0 + Math.random() * 1.8; s.x = (Math.random() - 0.5) * 0.8; s.y = 0.1 + Math.random() * 0.3; s.z = (Math.random() - 0.5) * 0.3; s.vx = (Math.random() - 0.5) * 0.3; s.vy = 0.5 + Math.random() * 0.8; s.vz = 0.1 + Math.random() * 0.35; }
      s.x += (s.vx + Math.sin(time * 3 + i) * 0.15) * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const hide = s.y > 1.25 && s.z < 0.42; // dentro la cappa
      sparkPos[i * 3] = s.x; sparkPos[i * 3 + 1] = hide ? -5 : s.y; sparkPos[i * 3 + 2] = s.z;
    }
    sparkGeo.attributes.position.needsUpdate = true;
    // candele e torce
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i], k = f.s * (0.85 + 0.25 * Math.sin(time * 13 + i * 1.9) + 0.1 * Math.sin(time * 27 + i));
      fm.compose(fp.set(f.x + Math.sin(time * 6 + i) * 0.004, f.y, f.z), fq, fs.set(f.s, k, f.s));
      smallFl.setMatrixAt(i, fm);
    }
    smallFl.instanceMatrix.needsUpdate = true;
    // gatto: respira piano; accarezzato, inarca la schiena e fa le fusa
    if (catPet > 0) {
      catPet = Math.max(0, catPet - dt);
      const k = Math.min(1, catPet / 0.8);
      cat.scale.set(1 + 0.04 * k, 1 + 0.14 * k, 1 + 0.04 * k);
      cat.position.y = 0.3 + Math.abs(Math.sin(time * 26)) * 0.012 * k;
      cat.rotation.z = Math.sin(time * 9) * 0.05 * k;
    } else {
      cat.scale.set(1, 1 + Math.sin(time * 1.7) * 0.025, 1); cat.rotation.z = 0; cat.position.y = 0.3;
    }
    // bardo: suona quando lo si ascolta, altrimenti accorda e dondola appena
    const bu = bard.userData;
    if (bardOn) {
      bu.armL.rotation.x = -1.25 + Math.sin(time * 7.5) * 0.2; bu.armL.rotation.z = 0.35;
      bu.armR.rotation.x = -1.45 + Math.sin(time * 1.3) * 0.05; bu.armR.rotation.z = 0.5;
      bu.inner.rotation.z = Math.sin(time * 2.4) * 0.05; bu.inner.rotation.y = Math.sin(time * 1.1) * 0.12;
    } else {
      bu.armL.rotation.x = -1.2; bu.armL.rotation.z = 0.3;
      bu.armR.rotation.x = -1.35; bu.armR.rotation.z = 0.4;
      bu.inner.rotation.z = Math.sin(time * 0.9) * 0.015; bu.inner.rotation.y = Math.sin(time * 0.35) * 0.1;
    }
    notes.forEach((sp, i) => {
      sp.visible = bardOn;
      if (!bardOn) return;
      const ph = (time * 0.55 + i / 3) % 1;
      sp.position.set(bardX + Math.sin(time * 1.7 + i * 2.1) * 0.18, 1.05 + ph * 0.9, bardZ + Math.cos(time * 1.3 + i) * 0.12);
      sp.material.opacity = Math.sin(ph * Math.PI);
    });
    // porta: si apre quando la scena segnala un passaggio, poi si richiude
    if (doorWant) doorHold = 0.6; else doorHold = Math.max(0, doorHold - dt);
    doorOpen += Math.max(-dt * 1.6, Math.min(dt * 1.6, (doorHold > 0 ? 1 : 0) - doorOpen));
    const de = doorOpen * doorOpen * (3 - 2 * doorOpen);
    doorPivot.rotation.y = -1.75 * de;
    doorGlow.visible = doorOpen > 0.02;
    doorLight.intensity = doorBase * (0.12 + 0.88 * de);
    // l'oste asciuga un boccale
    const ku = keeper.userData;
    ku.armR.rotation.x = -1.25 + Math.sin(time * 2.2) * 0.08; ku.armR.rotation.z = -0.45;
    ku.armL.rotation.x = -1.2 + Math.sin(time * 5) * 0.18; ku.armL.rotation.z = 0.55 + Math.sin(time * 5 + 1) * 0.1;
    ku.inner.rotation.y = Math.sin(time * 0.35) * 0.35;
  }

  let fireBase = 34, chBase = 13, doorBase = 9, doorOpen = 0, doorHold = 0, doorWant = false, catPet = 0, bardOn = false;
  function petCat() { catPet = 1.6; }
  function setBardPlaying(on) { bardOn = !!on; }
  function setDoorOpen(v) { doorWant = !!v; } // chiamata dalla scena: true finché qualcuno sta attraversando la porta
  function setDaylight(hour) {
    const d = hour < 12.5 ? { pane: 0xbfe2ff, glow: 0xdcefff, light: 0xcfe6ff, li: 10, hemi: 0.62, key: 0.85 }
      : hour < 17 ? { pane: 0xffd48a, glow: 0xffe6b8, light: 0xffd9a0, li: 9, hemi: 0.55, key: 0.72 }
        : { pane: 0x2c3a6e, glow: 0x1c2648, light: 0x6a7ab8, li: 4, hemi: 0.4, key: 0.5 };
    paneMat.color.set(d.pane); doorGlowMat.color.set(d.glow); doorLight.color.set(d.light); doorBase = d.li;
    hemi.intensity = d.hemi; key.intensity = d.key;
  }
  function setShadows(on) { key.castShadow = on; }

  function dispose() {
    group.traverse(n => { if (n.geometry) n.geometry.dispose(); if (n.material && n.material !== MAT && n.material.dispose) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); } });
  }

  return {
    group, update, setDaylight, setShadows, setDoorOpen, petCat, setBardPlaying, hits, anchors, dispose, obstacles, mugGeo,
    bounds: { x0, x1, z0, z1, H },
    area: { W, D },
    door: { spawn: new THREE.Vector3(x1 + T + 1.7, 0, zd), inside: new THREE.Vector3(x1 - 0.9, 0, zd) },
    center: new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2),
  };
}
