// Taverna 3D — avatar anonimi low-poly.
// Un avatar è descritto da un codice di 8 caratteri (es. "02130410"): solo scelte estetiche,
// nessun dato personale. Lo stesso codice produce sempre la stessa figurina.
import * as THREE from 'three';
import { Builder, MAT, shade, hashStr, mulberry32 } from './lowpoly.js';

export const OPTIONS = [
  { key: 'race', label: 'Stirpe', items: ['Umano', 'Elfo', 'Nano', 'Halfling', 'Orco', 'Tiefling'] },
  { key: 'skin', label: 'Pelle', colors: [0xf2c9a0, 0xe0a878, 0xc68a5a, 0x9a6238, 0x6b4226, 0x7fa860, 0xc4564a, 0x8fa3b8] },
  { key: 'hair', label: 'Capelli', items: ['Nessuno', 'Corti', 'Lunghi', 'Chignon', 'Cresta'] },
  { key: 'hairColor', label: 'Colore capelli', colors: [0x2a1c12, 0x5a3418, 0x9a5a24, 0xd9a441, 0xb8421f, 0xd8d4cc, 0x3a6a8a] },
  { key: 'hat', label: 'Copricapo', items: ['Nessuno', 'Cappuccio', 'Cappello da mago', 'Elmo', 'Elmo cornuto', 'Corona', 'Cappello piumato'] },
  { key: 'robe', label: 'Veste', colors: [0xb5471f, 0x3f6b2f, 0x2f5f8a, 0x6b3f8a, 0xc9972b, 0x8a2f3f, 0x2f7a72, 0x5a5f66, 0xd8cdb4, 0x3a2f4a] },
  { key: 'beard', label: 'Barba', items: ['Nessuna', 'Corta', 'Lunga'] },
  { key: 'acc', label: 'Sulle spalle', items: ['Niente', 'Mantello', 'Scudo', 'Spada', 'Liuto'] },
];
const COUNT = OPTIONS.map(o => (o.items || o.colors).length);
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const RACE_SCALE = [[1, 1, 1], [0.94, 1.06, 0.94], [1.16, 0.84, 1.14], [0.9, 0.8, 0.9], [1.16, 1.07, 1.12], [1, 1.02, 1]];

export function isValidCode(code) {
  if (typeof code !== 'string' || code.length !== OPTIONS.length) return false;
  for (let i = 0; i < code.length; i++) { const v = B36.indexOf(code[i]); if (v < 0 || v >= COUNT[i]) return false; }
  return true;
}
export function decode(code) {
  const out = {};
  OPTIONS.forEach((o, i) => { out[o.key] = isValidCode(code) ? B36.indexOf(code[i]) : 0; });
  return out;
}
export function encode(obj) {
  return OPTIONS.map((o, i) => B36[Math.max(0, Math.min(COUNT[i] - 1, obj[o.key] | 0))]).join('');
}
function codeFromRng(rng) {
  const o = {};
  OPTIONS.forEach((op, i) => { o[op.key] = Math.floor(rng() * COUNT[i]); });
  // qualche regola di buon gusto: pelli "fantastiche" solo per le stirpi adatte, barbe più rare
  if (o.race === 4) o.skin = rng() < 0.75 ? 5 : o.skin;
  else if (o.race === 5) o.skin = rng() < 0.75 ? 6 : 7;
  else if (o.skin > 4) o.skin = Math.floor(rng() * 5);
  if (o.race === 2) o.beard = 1 + Math.floor(rng() * 2);
  else if (rng() < 0.6) o.beard = 0;
  if (rng() < 0.35) o.hat = 0;
  if (rng() < 0.4) o.acc = 0;
  return encode(o);
}
export function randomCode() { return codeFromRng(Math.random); }
// Aspetto stabile ricavato da una chiave anonima: tutti vedono la stessa figurina.
export function codeFromKey(key) { return codeFromRng(mulberry32(hashStr('tav:' + key))); }

const HIP_Y = 0.3, SHOULDER_Y = 0.61, HEAD_Y = 0.8;
export const SEAT_TOP = 0.47;

function addLeg(b, side, robeDark) {
  const m0 = b.mark;
  b.box(0.105, 0.2, 0.12, 0, -0.1, 0, robeDark);
  b.box(0.115, 0.1, 0.16, 0, -0.25, 0.015, 0x3a2414);
  return m0;
}

// Costruisce la figurina. opts.seated: gambe piegate e fuse nel corpo (meno oggetti da disegnare).
export function buildAvatar(code, opts = {}) {
  const o = decode(code);
  if (opts.master) o.hat = 2;
  if (opts.innkeeper) { o.hat = 0; o.acc = 0; }
  const skin = new THREE.Color(OPTIONS[1].colors[o.skin]);
  const hairC = new THREE.Color(OPTIONS[3].colors[o.hairColor]);
  const robe = new THREE.Color(opts.innkeeper ? 0x7a5a3a : OPTIONS[5].colors[o.robe]);
  const robeDark = shade(robe, 0.62);
  const hatC = opts.master ? new THREE.Color(0x4b2a6b) : robeDark;
  const gold = 0xe0b040, steel = 0x9aa3ad, dark = 0x1c120c;

  const b = new Builder();
  // busto, cintura
  b.cyl(0.15, 0.2, 0.36, 6, 0, 0.46, 0, robe);
  b.cyl(0.19, 0.2, 0.05, 6, 0, 0.36, 0, 0x4a2f1a);
  b.box(0.05, 0.05, 0.02, 0, 0.36, 0.178, gold);
  if (opts.innkeeper) b.box(0.24, 0.3, 0.02, 0, 0.42, 0.185, 0xe6dcc6);
  // testa e occhi
  b.ico(0.17, 1, 0, HEAD_Y, 0, skin, 1, 0.96, 0.96);
  b.box(0.035, 0.045, 0.02, -0.06, 0.815, 0.157, dark);
  b.box(0.035, 0.045, 0.02, 0.06, 0.815, 0.157, dark);
  // tratti della stirpe
  if (o.race === 1) { b.cone(0.035, 0.15, 4, 0.185, 0.83, 0, skin, 0, 0, -1.05); b.cone(0.035, 0.15, 4, -0.185, 0.83, 0, skin, 0, 0, 1.05); }
  if (o.race === 2) b.ico(0.042, 0, 0, 0.775, 0.165, shade(skin, 0.88));
  if (o.race === 3) { b.box(0.04, 0.03, 0.02, -0.1, 0.765, 0.145, 0xe08a7a); b.box(0.04, 0.03, 0.02, 0.1, 0.765, 0.145, 0xe08a7a); }
  if (o.race === 4) {
    b.cone(0.02, 0.075, 4, -0.055, 0.735, 0.15, 0xf2ead8); b.cone(0.02, 0.075, 4, 0.055, 0.735, 0.15, 0xf2ead8);
    b.box(0.2, 0.03, 0.03, 0, 0.856, 0.148, shade(skin, 0.75));
  }
  if (o.race === 5) {
    b.cone(0.032, 0.17, 4, -0.095, 0.975, 0.03, 0x2a2026, -0.5, 0, 0.35); b.cone(0.032, 0.17, 4, 0.095, 0.975, 0.03, 0x2a2026, -0.5, 0, -0.35);
    if (!opts.seated) b.cone(0.028, 0.36, 4, 0, 0.26, -0.27, skin, -2.1, 0, 0);
  }
  // capelli
  const covered = [1, 2, 3, 4, 6].includes(o.hat);
  if (o.hair >= 1 && o.hair <= 3 && !covered) b.cap(0.183, 7, 3, Math.PI * 0.55, 0, HEAD_Y, 0, hairC, -0.38);
  if (o.hair === 2) b.box(0.3, 0.3, 0.07, 0, 0.69, -0.135, hairC);
  if (o.hair === 3 && !covered) b.ico(0.07, 0, 0, 0.985, -0.07, hairC);
  if (o.hair === 4 && !covered) b.box(0.05, 0.1, 0.3, 0, 0.985, -0.02, hairC);
  // copricapo
  if (o.hat === 1) { b.cap(0.2, 7, 3, Math.PI * 0.68, 0, HEAD_Y, 0, hatC, -0.5); b.cyl(0.17, 0.21, 0.06, 6, 0, 0.655, 0, hatC); }
  if (o.hat === 2) {
    b.cyl(0.27, 0.27, 0.025, 8, 0, 0.925, 0, hatC);
    b.cone(0.165, 0.36, 6, 0, 1.115, -0.025, hatC, -0.18);
    b.cyl(0.17, 0.172, 0.035, 6, 0, 0.955, 0, gold);
    if (opts.master) b.ico(0.035, 0, 0, 1.3, -0.06, gold);
  }
  if (o.hat === 3 || o.hat === 4) {
    b.cap(0.19, 7, 3, Math.PI * 0.56, 0, HEAD_Y, 0, steel, -0.15);
    b.box(0.03, 0.1, 0.02, 0, 0.83, 0.176, steel);
    if (o.hat === 4) { b.cone(0.035, 0.17, 4, 0.19, 0.94, 0, 0xe8dcc0, 0, 0, -0.85); b.cone(0.035, 0.17, 4, -0.19, 0.94, 0, 0xe8dcc0, 0, 0, 0.85); }
  }
  if (o.hat === 5) {
    b.cyl(0.14, 0.14, 0.05, 6, 0, 0.962, 0, gold);
    for (let i = 0; i < 3; i++) { const a = (i - 1) * 1.05; b.cone(0.025, 0.06, 4, Math.sin(a) * 0.12, 1.01, Math.cos(a) * 0.12, gold); }
  }
  if (o.hat === 6) { b.cyl(0.2, 0.215, 0.06, 7, 0, 0.955, 0, hatC, 0, 0, 0.16); b.box(0.03, 0.22, 0.07, 0.14, 1.05, -0.03, 0xc8402a, 0, 0, -0.5); }
  // barba
  if (o.beard >= 1) b.box(0.17, 0.085, 0.05, 0, 0.705, 0.135, hairC);
  if (o.beard === 2) b.cone(0.095, 0.24, 5, 0, 0.615, 0.15, hairC, Math.PI);
  // sulle spalle
  if (o.acc === 1) b.box(0.36, 0.44, 0.03, 0, 0.43, -0.2, shade(new THREE.Color(OPTIONS[5].colors[(o.robe + 4) % 10]), 0.8), 0, 0.12);
  if (o.acc === 2) { b.cyl(0.17, 0.17, 0.035, 8, 0, 0.47, -0.215, 0x7a5230, Math.PI / 2); b.ico(0.045, 0, 0, 0.47, -0.24, steel); }
  if (o.acc === 3) {
    const m0 = b.mark;
    b.box(0.035, 0.45, 0.015, 0, -0.05, 0, steel); b.box(0.14, 0.03, 0.03, 0, 0.19, 0, gold); b.box(0.03, 0.1, 0.03, 0, 0.25, 0, 0x4a2f1a);
    b.transformFrom(m0, Builder.matrix(0, 0.5, -0.215, 0, 0, 0.6));
  }
  if (o.acc === 4) {
    const m0 = b.mark;
    b.ico(0.11, 0, 0, -0.08, 0, 0xb07a3c, 1, 1.25, 0.5); b.box(0.035, 0.3, 0.03, 0, 0.16, 0, 0x4a2f1a); b.box(0.05, 0.06, 0.03, 0, 0.32, 0, 0x4a2f1a);
    b.transformFrom(m0, Builder.matrix(0, 0.48, -0.225, 0, 0, -0.6));
  }

  const group = new THREE.Group();
  const inner = new THREE.Group();
  const sc = RACE_SCALE[o.race];
  inner.scale.set(sc[0], sc[1], sc[2]);
  group.add(inner);

  let legL = null, legR = null;
  if (opts.seated) {
    // gambe piegate in avanti, fuse nel corpo
    [-0.075, 0.075].forEach(x => { const m0 = addLeg(b, x, robeDark); b.transformFrom(m0, Builder.matrix(x, HIP_Y + 0.01, 0.03, -1.42, 0, 0)); });
  } else {
    [-0.075, 0.075].forEach((x, i) => {
      const lb = new Builder(); addLeg(lb, x, robeDark);
      const leg = lb.mesh(MAT); leg.position.set(x, HIP_Y, 0); inner.add(leg);
      if (i === 0) legL = leg; else legR = leg;
    });
  }
  const body = b.mesh(MAT);
  inner.add(body);

  const arms = [-1, 1].map(side => {
    const ab = new Builder();
    ab.box(0.085, 0.21, 0.085, 0, -0.105, 0, shade(robe, 0.85));
    ab.box(0.07, 0.075, 0.07, 0, -0.25, 0, skin);
    const arm = ab.mesh(MAT);
    arm.position.set(side * 0.215, SHOULDER_Y, 0);
    arm.rotation.z = side * 0.12;
    inner.add(arm);
    return arm;
  });

  group.userData = {
    code, inner, body, armL: arms[0], armR: arms[1], legL, legR, sy: sc[1],
    seated: !!opts.seated, master: !!opts.master,
    seatY: SEAT_TOP - 0.28 * sc[1],
    headTop: (o.hat === 2 ? 1.34 : 1.02) * sc[1],
    ph: Math.random() * 6.28,
    cur: { alx: 0, arx: 0, alz: -0.12, arz: 0.12, lean: 0, yaw: 0, hop: 0 },
    tgt: { alx: 0, arx: 0, alz: -0.12, arz: 0.12, lean: 0, yaw: 0, hop: 0 },
    act: null, nextAct: 0,
  };
  group.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = false; } });
  return group;
}

export function disposeAvatar(av) {
  av.traverse(n => { if (n.isMesh) n.geometry.dispose(); });
  if (av.parent) av.parent.remove(av);
}

// Segnalino dorato sopra la testa del proprio avatar ("sei tu").
const MARK_GEO = new THREE.OctahedronGeometry(0.1, 0); MARK_GEO.scale(0.8, 1.25, 0.8);
const MARK_MAT = new THREE.MeshBasicMaterial({ color: 0xffd23c, toneMapped: false });
export function addMarker(av) {
  if (av.userData.marker) return;
  const m = new THREE.Mesh(MARK_GEO, MARK_MAT);
  m.position.y = av.userData.headTop + 0.2;
  av.userData.inner.add(m);
  av.userData.marker = m;
}

// ── Animazioni ───────────────────────────────────────────────────────────────
function applyPose(av, dt) {
  const u = av.userData, c = u.cur, t = u.tgt, k = 1 - Math.exp(-dt * 9);
  for (const key in c) c[key] += (t[key] - c[key]) * k;
  u.armL.rotation.x = c.alx; u.armR.rotation.x = c.arx;
  u.armL.rotation.z = c.alz; u.armR.rotation.z = c.arz;
  u.inner.rotation.x = c.lean; u.inner.rotation.y = c.yaw; u.inner.position.y = c.hop;
  if (u.marker) { u.marker.rotation.y += dt * 2; u.marker.position.y = u.headTop + 0.2 + Math.sin(u.ph * 3) * 0.03; }
}

export function animateWalk(av, phase, dt) {
  const u = av.userData, s = Math.sin(phase), t = u.tgt;
  if (u.legL) { u.legL.rotation.x = s * 0.75; u.legR.rotation.x = -s * 0.75; }
  t.alx = -s * 0.6; t.arx = s * 0.6; t.alz = -0.12; t.arz = 0.12; t.lean = 0.06; t.yaw = 0;
  t.hop = Math.abs(Math.cos(phase)) * 0.035;
  u.cur.alx = t.alx; u.cur.arx = t.arx; u.cur.hop = t.hop;
  u.ph += dt;
  applyPose(av, dt);
}

// Seduto in attesa: braccia sul tavolo, respiro, ogni tanto uno sguardo intorno.
// Il master in attesa si guarda intorno più spesso e ogni tanto saluta.
export function animateSit(av, time, dt) {
  const u = av.userData, t = u.tgt;
  u.ph += dt;
  const p = u.ph;
  t.alx = -1.18; t.arx = -1.18; t.alz = -0.1; t.arz = 0.1; t.lean = 0.05;
  t.hop = Math.sin(p * 1.6) * 0.006;
  t.yaw = Math.sin(p * (u.master ? 0.45 : 0.23)) * (u.master ? 0.5 : 0.22);
  if (u.master) {
    const cycle = (p * 0.12) % 1;
    if (cycle > 0.9) { t.arx = -2.75; t.arz = 0.35 + Math.sin(p * 9) * 0.3; }
  }
  applyPose(av, dt);
}

const ACTIONS = ['talk', 'talk', 'roll', 'cheer', 'drink', 'idle', 'think'];
// Partita in corso: gesti, tiri di dado, esultanze, sorsi.
export function animatePlay(av, time, dt, onRoll) {
  const u = av.userData, t = u.tgt;
  u.ph += dt;
  const p = u.ph;
  if (!u.act || time >= u.nextAct) {
    const pool = u.master ? ['talk', 'talk', 'talk', 'cheer', 'roll', 'think'] : ACTIONS;
    u.act = pool[Math.floor(Math.random() * pool.length)];
    u.actStart = time;
    u.nextAct = time + 1.4 + Math.random() * 2.6;
    if (u.act === 'roll' && onRoll) onRoll(av);
  }
  const a = time - u.actStart;
  t.alx = -1.18; t.arx = -1.18; t.alz = -0.1; t.arz = 0.1; t.lean = 0.06; t.yaw = Math.sin(p * 0.6) * 0.18; t.hop = 0;
  switch (u.act) {
    case 'talk':
      t.arx = -1.5 + Math.sin(p * 6.5) * 0.4; t.arz = 0.3 + Math.sin(p * 4.3) * 0.2;
      t.alx = -1.3 + Math.sin(p * 5.1 + 1) * 0.25; t.yaw = Math.sin(p * 2.1) * 0.35;
      if (u.master) { t.alx = -1.7 + Math.sin(p * 4.5) * 0.5; t.alz = -0.45; t.arz = 0.45; }
      break;
    case 'roll':
      t.lean = 0.24;
      t.arx = a < 0.35 ? -2.3 : -0.95; t.arz = 0.05;
      break;
    case 'cheer':
      t.alx = -2.95 + Math.sin(p * 12) * 0.12; t.arx = -2.95 - Math.sin(p * 12) * 0.12; t.alz = -0.4; t.arz = 0.4;
      t.hop = Math.abs(Math.sin(p * 9)) * 0.07; t.lean = -0.08;
      break;
    case 'drink':
      t.alx = -2.35; t.alz = 0.25; t.lean = -0.16;
      break;
    case 'think':
      t.arx = -2.2; t.arz = -0.35; t.lean = 0.12; t.yaw = 0.25;
      break;
    default: break;
  }
  applyPose(av, dt);
}
