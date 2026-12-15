// Taverna 3D — utilità low-poly.
// Tutta la scena è fatta di forme semplici generate dal codice: nessun modello esterno.
// Le forme vengono fuse in poche geometrie con colore per vertice, così il numero di
// "draw call" resta basso anche sui telefoni.
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _c = new THREE.Color();

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();

// Materiale unico condiviso da quasi tutta la scena (colori nei vertici, facce piatte).
export const MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
export const MAT_DOUBLE = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

// Generatore pseudo-casuale ripetibile: la sala è identica a ogni caricamento.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Schiarisce o scurisce un colore di una quantità casuale (dà vita a legno e pietra).
export function jitter(hex, rng, amount = 0.08) {
  _c.set(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  _c.getHSL(hsl);
  hsl.l = Math.max(0, Math.min(1, hsl.l + (rng() - 0.5) * 2 * amount));
  hsl.h = (hsl.h + (rng() - 0.5) * 0.012 + 1) % 1;
  return new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l);
}
export function shade(hex, k) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l * k)));
}

export class Builder {
  constructor() { this.pos = []; this.col = []; }

  // Aggiunge una geometria qualsiasi, con colore e trasformazione.
  add(geom, color, matrix) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    const p = g.attributes.position;
    const c = color && color.isColor ? color : _c.set(color);
    const r = c.r, gg = c.g, b = c.b;
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i);
      if (matrix) _v.applyMatrix4(matrix);
      this.pos.push(_v.x, _v.y, _v.z);
      this.col.push(r, gg, b);
    }
    if (g !== geom) g.dispose();
    return this;
  }

  static matrix(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
  }

  // Parallelepipedo centrato in (x,y,z).
  box(w, h, d, x, y, z, color, ry = 0, rx = 0, rz = 0) {
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(w, h, d));
    return this.add(UNIT_BOX, color, _m);
  }

  // Cilindro / tronco di cono con asse verticale, centrato in (x,y,z).
  cyl(rTop, rBottom, h, seg, x, y, z, color, rx = 0, ry = 0, rz = 0, open = false) {
    const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
    this.add(g, color, Builder.matrix(x, y, z, rx, ry, rz));
    g.dispose();
    return this;
  }

  cone(r, h, seg, x, y, z, color, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.ConeGeometry(r, h, seg);
    this.add(g, color, Builder.matrix(x, y, z, rx, ry, rz));
    g.dispose();
    return this;
  }

  // Sfera sfaccettata (icosaedro), con scala opzionale per schiacciarla.
  ico(r, detail, x, y, z, color, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.IcosahedronGeometry(r, detail);
    this.add(g, color, Builder.matrix(x, y, z, rx, ry, rz, sx, sy, sz));
    g.dispose();
    return this;
  }

  // Calotta (porzione superiore di sfera) per capelli, elmi e cappucci.
  cap(r, seg, rings, theta, x, y, z, color, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = new THREE.SphereGeometry(r, seg, rings, 0, Math.PI * 2, 0, theta);
    this.add(g, color, Builder.matrix(x, y, z, rx, ry, rz, sx, sy, sz));
    g.dispose();
    return this;
  }

  // Applica una trasformazione a tutto ciò che è stato aggiunto da "fromIndex" in poi.
  transformFrom(fromIndex, matrix) {
    for (let i = fromIndex; i < this.pos.length; i += 3) {
      _v.set(this.pos[i], this.pos[i + 1], this.pos[i + 2]).applyMatrix4(matrix);
      this.pos[i] = _v.x; this.pos[i + 1] = _v.y; this.pos[i + 2] = _v.z;
    }
    return this;
  }
  get mark() { return this.pos.length; }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals(); // geometria non indicizzata: normali per faccia (aspetto low-poly)
    g.computeBoundingSphere();
    return g;
  }
  mesh(material = MAT) { return new THREE.Mesh(this.build(), material); }
}

// Gruppo di copie identiche disegnate in blocco (sedie, boccali, fogli...).
export class Inst {
  constructor(geometry, material, max) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.max = max;
    this.n = 0;
  }
  reset() { this.n = 0; }
  push(matrix) {
    if (this.n >= this.max) return -1;
    this.mesh.setMatrixAt(this.n, matrix);
    return this.n++;
  }
  commit() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; }
}

// Tela 2D usata come texture (alone del fuoco, ombre morbide, insegna).
export function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
export function radialTexture(size, stops) {
  return canvasTexture(size, size, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    stops.forEach(s => g.addColorStop(s[0], s[1]));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  });
}
