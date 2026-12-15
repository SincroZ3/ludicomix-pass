// Taverna 3D — avatar anonimi low-poly.
// Un avatar è descritto da un codice di 10 caratteri (es. "0213041012"): solo scelte estetiche,
// nessun dato personale. Lo stesso codice produce sempre la stessa figurina.
// I vecchi codici di 8 caratteri restano validi: le scelte aggiunte dopo valgono 0 (aspetto di prima).
import * as THREE from 'three';
import { Builder, MAT, shade, hashStr, mulberry32 } from './lowpoly.js';

// L'ordine delle voci è l'ordine dei caratteri del codice: le nuove voci vanno SEMPRE in coda.
export const OPTIONS = [
  { key: 'race', label: 'Stirpe', items: ['Umano', 'Elfo', 'Nano', 'Halfling', 'Orco', 'Tiefling'] },
  { key: 'skin', label: 'Pelle', colors: [0xf2c9a0, 0xe0a878, 0xc68a5a, 0x9a6238, 0x6b4226, 0x7fa860, 0xc4564a, 0x8fa3b8] },
  { key: 'hair', label: 'Capelli', items: ['Nessuno', 'Corti', 'Lunghi', 'Chignon', 'Cresta', 'Codino', 'Treccia', 'Ricci'] },
  { key: 'hairColor', label: 'Colore capelli', colors: [0x2a1c12, 0x5a3418, 0x9a5a24, 0xd9a441, 0xb8421f, 0xd8d4cc, 0x3a6a8a, 0x7a3fa0, 0x2f8a5a, 0xd9669a] },
  { key: 'hat', label: 'Copricapo', items: ['Nessuno', 'Cappuccio', 'Cappello da mago', 'Elmo', 'Elmo cornuto', 'Corona', 'Cappello piumato', 'Tricorno', 'Bandana', 'Berretto', 'Diadema', 'Elmo alato', 'Cilindro', 'Corna di cervo'] },
  { key: 'robe', label: 'Veste', colors: [0xb5471f, 0x3f6b2f, 0x2f5f8a, 0x6b3f8a, 0xc9972b, 0x8a2f3f, 0x2f7a72, 0x5a5f66, 0xd8cdb4, 0x3a2f4a, 0x7a4a2a, 0x2a2a2e, 0xb8587a, 0xe0c25a] },
  { key: 'beard', label: 'Barba', items: ['Nessuna', 'Corta', 'Lunga', 'Pizzetto', 'Baffi', 'Intrecciata', 'Basette'] },
  { key: 'acc', label: 'Sulle spalle', items: ['Niente', 'Mantello', 'Scudo', 'Spada', 'Liuto', 'Arco', 'Bastone', 'Zaino', 'Ascia', 'Pappagallo'] },
  { key: 'gender', label: 'Sesso', items: ['Neutro', 'Maschile', 'Femminile'] },
  { key: 'face', label: 'Viso', items: ['Niente', 'Benda', 'Occhiali', 'Cicatrice', 'Maschera'] },
];
const LEGACY_LEN = 8;
const COUNT = OPTIONS.map(o => (o.items || o.colors).length);
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const RACE_SCALE = [[1, 1, 1], [0.94, 1.06, 0.94], [1.16, 0.84, 1.14], [0.9, 0.8, 0.9], [1.16, 1.07, 1.12], [1, 1.02, 1]];

export function isValidCode(code) {
  if (typeof code !== 'string' || code.length < LEGACY_LEN || code.length > OPTIONS.length) return false;
  for (let i = 0; i < code.length; i++) { const v = B36.indexOf(code[i]); if (v < 0 || v >= COUNT[i]) return false; }
  return true;
}
export function decode(code) {
  const ok = isValidCode(code), out = {};
  OPTIONS.forEach((o, i) => { out[o.key] = ok && i < code.length ? B36.indexOf(code[i]) : 0; });
  return out;
}
export function encode(obj) {
  let s = OPTIONS.map((o, i) => B36[Math.max(0, Math.min(COUNT[i] - 1, obj[o.key] | 0))]).join('');
  // senza le scelte nuove il codice resta di 8 caratteri, come prima (compatibile con i dati già salvati)
  while (s.length > LEGACY_LEN && s.endsWith('0')) s = s.slice(0, -1);
  return s;
}
function codeFromRng(rng) {
  const o = {};
  OPTIONS.forEach((op, i) => { o[op.key] = Math.floor(rng() * COUNT[i]); });
  // qualche regola di buon gusto: pelli "fantastiche" solo per le stirpi adatte, barbe più rare
  if (o.race === 4) o.skin = rng() < 0.75 ? 5 : o.skin;
  else if (o.race === 5) o.skin = rng() < 0.75 ? 6 : 7;
  else if (o.skin > 4) o.skin = Math.floor(rng() * 5);
  if (o.race === 2 && o.gender !== 2) o.beard = 1 + Math.floor(rng() * 2);
  else if (rng() < 0.6) o.beard = 0;
  if (o.gender === 2) o.beard = 0;
  if (rng() < 0.35) o.hat = 0;
  if (rng() < 0.4) o.acc = 0;
  if (rng() < 0.7) o.face = 0;
  return encode(o);
}
export function randomCode() { return codeFromRng(Math.random); }
// Aspetto stabile ricavato da una chiave anonima: tutti vedono la stessa figurina.
export function codeFromKey(key) { return codeFromRng(mulberry32(hashStr('tav:' + key))); }

const HIP_Y = 0.3, SHOULDER_Y = 0.61, HEAD_Y = 0.8;
export const SEAT_TOP = 0.47;
const HAT_COVERS_HAIR = [1, 2, 3, 4, 6, 7, 9, 11, 12];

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
  if (opts.innkeeper) { o.hat = 0; o.acc = 0; o.face = 0; }
  const skin = new THREE.Color(OPTIONS[1].colors[o.skin]);
  const hairC = new THREE.Color(OPTIONS[3].colors[o.hairColor]);
  const robe = new THREE.Color(opts.innkeeper ? 0x7a5a3a : OPTIONS[5].colors[o.robe]);
  const robeDark = shade(robe, 0.62);
  const hatC = opts.master ? new THREE.Color(0x4b2a6b) : robeDark;
  const gold = 0xe0b040, steel = 0x9aa3ad, dark = 0x1c120c, wood = 0x7a4a2a, white = 0xf2ead8;
  const male = o.gender === 1, female = o.gender === 2;

  const b = new Builder();
  // busto, cintura (spalle più larghe per lui, più strette per lei)
  if (male) b.cyl(0.17, 0.2, 0.36, 6, 0, 0.46, 0, robe);
  else if (female) b.cyl(0.13, 0.18, 0.36, 6, 0, 0.46, 0, robe);
  else b.cyl(0.15, 0.2, 0.36, 6, 0, 0.46, 0, robe);
  b.cyl(female ? 0.17 : 0.19, female ? 0.17 : 0.2, 0.05, 6, 0, 0.36, 0, 0x4a2f1a);
  b.box(0.05, 0.05, 0.02, 0, 0.36, female ? 0.158 : 0.178, gold);
  if (female) b.cyl(0.18, 0.29, 0.24, 8, 0, 0.26, 0, robe);
  if (opts.innkeeper) b.box(0.24, 0.3, 0.02, 0, 0.42, 0.185, 0xe6dcc6);
  // testa e occhi
  b.ico(0.17, 1, 0, HEAD_Y, 0, skin, 1, 0.96, 0.96);
  b.box(0.035, 0.045, 0.02, -0.06, 0.815, 0.157, dark);
  b.box(0.035, 0.045, 0.02, 0.06, 0.815, 0.157, dark);
  if (female) {
    b.box(0.05, 0.014, 0.02, -0.062, 0.845, 0.158, dark); b.box(0.05, 0.014, 0.02, 0.062, 0.845, 0.158, dark);
    b.box(0.05, 0.016, 0.02, 0, 0.752, 0.16, 0xb0443a);
  } else if (male) {
    b.box(0.058, 0.016, 0.02, -0.062, 0.848, 0.158, shade(hairC, 0.8)); b.box(0.058, 0.016, 0.02, 0.062, 0.848, 0.158, shade(hairC, 0.8));
  }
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
  // viso: benda, occhiali, cicatrice, maschera
  if (o.face === 1) { b.box(0.075, 0.07, 0.03, -0.06, 0.815, 0.16, dark); b.cyl(0.176, 0.176, 0.02, 8, 0, 0.84, 0, dark, 0, 0, 0.22); }
  if (o.face === 2) {
    b.box(0.085, 0.07, 0.012, -0.06, 0.815, 0.164, 0x3a2a1a); b.box(0.085, 0.07, 0.012, 0.06, 0.815, 0.164, 0x3a2a1a);
    b.box(0.062, 0.05, 0.012, -0.06, 0.815, 0.171, 0xbfe8ff); b.box(0.062, 0.05, 0.012, 0.06, 0.815, 0.171, 0xbfe8ff);
    b.box(0.03, 0.012, 0.012, 0, 0.822, 0.166, 0x3a2a1a);
  }
  if (o.face === 3) b.box(0.012, 0.11, 0.01, 0.075, 0.8, 0.166, 0xa8504a, 0, 0, 0.4);
  if (o.face === 4) {
    b.box(0.23, 0.075, 0.02, 0, 0.815, 0.162, dark);
    b.box(0.03, 0.026, 0.01, -0.06, 0.815, 0.174, white); b.box(0.03, 0.026, 0.01, 0.06, 0.815, 0.174, white);
  }
  // capelli
  const covered = HAT_COVERS_HAIR.includes(o.hat);
  if ([1, 2, 3, 5, 6].includes(o.hair) && !covered) b.cap(0.183, 7, 3, Math.PI * 0.55, 0, HEAD_Y, 0, hairC, -0.38);
  if (o.hair === 2) b.box(0.3, 0.3, 0.07, 0, 0.69, -0.135, hairC);
  if (o.hair === 3 && !covered) b.ico(0.07, 0, 0, 0.985, -0.07, hairC);
  if (o.hair === 4 && !covered) b.box(0.05, 0.1, 0.3, 0, 0.985, -0.02, hairC);
  if (o.hair === 5 && !covered) b.cone(0.06, 0.26, 5, 0, 0.74, -0.215, hairC, Math.PI + 0.35);
  if (o.hair === 6) {
    b.box(0.065, 0.36, 0.065, 0, 0.62, -0.195, hairC);
    b.box(0.085, 0.035, 0.085, 0, 0.45, -0.195, gold);
  }
  if (o.hair === 7 && !covered) b.ico(0.215, 1, 0, 0.86, -0.01, hairC, 1.08, 0.9, 1.08);
  // copricapo
  if (o.hat === 1) { b.cap(0.2, 7, 3, Math.PI * 0.68, 0, HEAD_Y, 0, hatC, -0.5); b.cyl(0.17, 0.21, 0.06, 6, 0, 0.655, 0, hatC); }
  if (o.hat === 2) {
    b.cyl(0.27, 0.27, 0.025, 8, 0, 0.925, 0, hatC);
    b.cone(0.165, 0.36, 6, 0, 1.115, -0.025, hatC, -0.18);
    b.cyl(0.17, 0.172, 0.035, 6, 0, 0.955, 0, gold);
    if (opts.master) b.ico(0.035, 0, 0, 1.3, -0.06, gold);
  }
  if (o.hat === 3 || o.hat === 4 || o.hat === 11) {
    b.cap(0.19, 7, 3, Math.PI * 0.56, 0, HEAD_Y, 0, steel, -0.15);
    b.box(0.03, 0.1, 0.02, 0, 0.83, 0.176, steel);
    if (o.hat === 4) { b.cone(0.035, 0.17, 4, 0.19, 0.94, 0, 0xe8dcc0, 0, 0, -0.85); b.cone(0.035, 0.17, 4, -0.19, 0.94, 0, 0xe8dcc0, 0, 0, 0.85); }
    if (o.hat === 11) { b.box(0.025, 0.17, 0.11, 0.2, 0.97, -0.02, white, 0, 0, -0.55); b.box(0.025, 0.17, 0.11, -0.2, 0.97, -0.02, white, 0, 0, 0.55); }
  }
  if (o.hat === 5) {
    b.cyl(0.14, 0.14, 0.05, 6, 0, 0.962, 0, gold);
    for (let i = 0; i < 3; i++) { const a = (i - 1) * 1.05; b.cone(0.025, 0.06, 4, Math.sin(a) * 0.12, 1.01, Math.cos(a) * 0.12, gold); }
  }
  if (o.hat === 6) { b.cyl(0.2, 0.215, 0.06, 7, 0, 0.955, 0, hatC, 0, 0, 0.16); b.box(0.03, 0.22, 0.07, 0.14, 1.05, -0.03, 0xc8402a, 0, 0, -0.5); }
  if (o.hat === 7) {
    b.cyl(0.28, 0.28, 0.03, 3, 0, 0.945, 0, hatC, 0, 0.3, 0);
    b.cyl(0.16, 0.17, 0.12, 6, 0, 0.995, 0, hatC);
    b.cyl(0.171, 0.173, 0.03, 6, 0, 0.965, 0, gold);
  }
  if (o.hat === 8) { b.cyl(0.178, 0.18, 0.07, 8, 0, 0.88, 0, 0xc8402a); b.box(0.07, 0.07, 0.04, 0.1, 0.87, -0.165, 0xc8402a, 0, 0, 0.5); }
  if (o.hat === 9) {
    b.cap(0.19, 7, 3, Math.PI * 0.62, 0, HEAD_Y, 0, hatC, -0.2);
    b.cyl(0.192, 0.192, 0.05, 7, 0, 0.885, 0, shade(hatC, 1.45));
    b.ico(0.045, 0, 0, 1.0, -0.02, gold);
  }
  if (o.hat === 10) { b.cyl(0.172, 0.172, 0.025, 10, 0, 0.9, 0, gold); b.cone(0.03, 0.07, 4, 0, 0.945, 0.17, gold); b.ico(0.022, 0, 0, 0.9, 0.172, 0x6ad0ff); }
  if (o.hat === 12) {
    b.cyl(0.22, 0.22, 0.02, 10, 0, 0.91, 0, 0x2a2024);
    b.cyl(0.14, 0.14, 0.26, 10, 0, 1.04, 0, 0x2a2024);
    b.cyl(0.142, 0.142, 0.045, 10, 0, 0.96, 0, 0xc8402a);
  }
  if (o.hat === 13) {
    b.box(0.022, 0.24, 0.022, 0.1, 1.0, 0, 0xd8c8a0, 0, 0, -0.35); b.box(0.022, 0.24, 0.022, -0.1, 1.0, 0, 0xd8c8a0, 0, 0, 0.35);
    b.box(0.022, 0.12, 0.022, 0.17, 1.1, 0, 0xd8c8a0, 0, 0, -0.95); b.box(0.022, 0.12, 0.022, -0.17, 1.1, 0, 0xd8c8a0, 0, 0, 0.95);
    b.box(0.022, 0.1, 0.022, 0.11, 1.14, 0, 0xd8c8a0, 0, 0, 0.25); b.box(0.022, 0.1, 0.022, -0.11, 1.14, 0, 0xd8c8a0, 0, 0, -0.25);
  }
  // barba
  if ([1, 2, 5].includes(o.beard)) b.box(0.17, 0.085, 0.05, 0, 0.705, 0.135, hairC);
  if (o.beard === 2) b.cone(0.095, 0.24, 5, 0, 0.615, 0.15, hairC, Math.PI);
  if (o.beard === 3) b.cone(0.04, 0.15, 5, 0, 0.66, 0.15, hairC, Math.PI);
  if (o.beard === 4) { b.box(0.16, 0.03, 0.04, 0, 0.745, 0.158, hairC); b.box(0.05, 0.022, 0.03, 0.095, 0.73, 0.15, hairC, 0, 0, 0.5); b.box(0.05, 0.022, 0.03, -0.095, 0.73, 0.15, hairC, 0, 0, -0.5); }
  if (o.beard === 5) { b.box(0.03, 0.22, 0.03, 0.045, 0.57, 0.152, hairC); b.box(0.03, 0.22, 0.03, -0.045, 0.57, 0.152, hairC); b.box(0.04, 0.025, 0.04, 0.045, 0.47, 0.152, gold); b.box(0.04, 0.025, 0.04, -0.045, 0.47, 0.152, gold); }
  if (o.beard === 6) { b.box(0.03, 0.13, 0.05, 0.148, 0.745, 0.095, hairC); b.box(0.03, 0.13, 0.05, -0.148, 0.745, 0.095, hairC); }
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
  if (o.acc === 5) { // arco
    const m0 = b.mark;
    b.box(0.03, 0.2, 0.03, 0, 0, 0, wood); b.box(0.03, 0.22, 0.03, 0.045, 0.19, 0, wood, 0, 0, -0.4); b.box(0.03, 0.22, 0.03, 0.045, -0.19, 0, wood, 0, 0, 0.4);
    b.box(0.008, 0.6, 0.008, 0.095, 0, 0, 0xe8e0c8);
    b.transformFrom(m0, Builder.matrix(0.1, 0.5, -0.215, 0, 0, 0.35));
  }
  if (o.acc === 6) { // bastone
    const m0 = b.mark;
    b.box(0.03, 0.9, 0.03, 0, 0, 0, wood); b.ico(0.06, 0, 0, 0.5, 0, 0x9a6af0);
    b.transformFrom(m0, Builder.matrix(-0.17, 0.42, -0.215, 0, 0, 0.12));
  }
  if (o.acc === 7) { // zaino
    b.box(0.26, 0.32, 0.12, 0, 0.44, -0.2, wood); b.box(0.26, 0.1, 0.13, 0, 0.58, -0.2, shade(new THREE.Color(wood), 0.75));
    b.cyl(0.05, 0.05, 0.3, 6, 0, 0.67, -0.2, 0xb59a6a, 0, 0, Math.PI / 2);
  }
  if (o.acc === 8) { // ascia
    const m0 = b.mark;
    b.box(0.03, 0.46, 0.03, 0, 0, 0, wood); b.box(0.15, 0.11, 0.025, 0.07, 0.17, 0, steel);
    b.transformFrom(m0, Builder.matrix(0, 0.5, -0.215, 0, 0, 0.6));
  }
  if (o.acc === 9) { // pappagallo sulla spalla
    b.ico(0.055, 0, 0.19, 0.74, 0.0, 0xc8402a, 1, 1.25, 1); b.ico(0.04, 0, 0.19, 0.82, 0.03, 0xc8402a);
    b.cone(0.02, 0.05, 4, 0.19, 0.815, 0.075, 0xe8b830, Math.PI / 2); b.box(0.04, 0.16, 0.02, 0.19, 0.64, -0.05, 0x2f8a5a, 0.4);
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

  const armX = male ? 0.235 : female ? 0.195 : 0.215;
  const arms = [-1, 1].map(side => {
    const ab = new Builder();
    ab.box(0.085, 0.21, 0.085, 0, -0.105, 0, shade(robe, 0.85));
    ab.box(0.07, 0.075, 0.07, 0, -0.25, 0, skin);
    const arm = ab.mesh(MAT);
    arm.position.set(side * armX, SHOULDER_Y, 0);
    arm.rotation.z = side * 0.12;
    inner.add(arm);
    return arm;
  });

  const hatTop = o.hat === 2 ? 1.34 : o.hat === 12 ? 1.2 : (o.hat === 13 || o.hat === 7 || o.hat === 9) ? 1.1 : 1.02;
  group.userData = {
    code, inner, body, armL: arms[0], armR: arms[1], legL, legR, sy: sc[1],
    seated: !!opts.seated, master: !!opts.master,
    seatY: SEAT_TOP - 0.28 * sc[1],
    headTop: hatTop * sc[1],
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
