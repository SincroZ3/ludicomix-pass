// Taverna 3D — scena interattiva: tavoli, sedie, avatar, etichette, camera e animazioni.
// La scena non conosce nomi né dati personali: riceve solo tavoli, stato delle sessioni
// e codici estetici degli avatar.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Builder, Inst, MAT, jitter, mulberry32, radialTexture, canvasTexture, hashStr } from './lowpoly.js';
import { buildRoom, CELL } from './room.js';
import { buildAvatar, disposeAvatar, addMarker, animateWalk, animateSit, animatePlay, codeFromKey, isValidCode } from './avatar.js';

const TABLE_TOP = 0.78, TABLE_W = 2, TABLE_H = 4; // impronta in celle, come nel gestionale
const NAV = 0.25, WALK_SPEED = 2.1, MAX_WALKERS = 14;
const HOME_AZ = 0.24;

function tableGeometry() {
  const rng = mulberry32(7), b = new Builder();
  [-0.3, 0, 0.3].forEach(x => b.box(0.292, 0.06, 2.0, x, 0.75, 0, jitter(0x8a5c30, rng, 0.05)));
  b.box(0.74, 0.1, 1.78, 0, 0.67, 0, 0x5a3a1e);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(s => b.box(0.09, 0.72, 0.09, s[0] * 0.33, 0.36, s[1] * 0.84, 0x4a2c16));
  b.box(0.06, 0.07, 1.62, 0, 0.24, 0, 0x4a2c16);
  [-0.84, 0.84].forEach(z => b.box(0.6, 0.07, 0.06, 0, 0.24, z, 0x4a2c16));
  return b.build();
}
function chairGeometry() {
  const b = new Builder(), c = 0x7a4a26, d = 0x5c3518;
  b.box(0.42, 0.05, 0.42, 0, 0.445, 0, c);
  [-1, 1].forEach(s => b.box(0.05, 0.42, 0.05, s * 0.18, 0.21, 0.18, d));
  [-1, 1].forEach(s => b.box(0.05, 0.97, 0.05, s * 0.18, 0.485, -0.185, d));
  b.box(0.36, 0.1, 0.03, 0, 0.86, -0.185, c); b.box(0.36, 0.07, 0.03, 0, 0.66, -0.185, c);
  return b.build();
}
function screenGeometry() { // schermo del master
  // le fasce dorate sono appena più larghe e alte del pannello: nessuna faccia coincide con un'altra (niente sfarfallio sui bordi)
  const b = new Builder(), c = 0x7a2a22, g = 0xc9972b;
  b.box(0.42, 0.24, 0.015, 0, 0.12, 0, c); b.box(0.43, 0.03, 0.02, 0, 0.228, 0, g);
  [-1, 1].forEach(s => { b.box(0.26, 0.24, 0.015, s * 0.32, 0.12, -0.07, c, s * 0.6); b.box(0.27, 0.03, 0.02, s * 0.32, 0.228, -0.07, g, s * 0.6); });
  return b.build();
}
function sheetGeometry() { const b = new Builder(); b.box(0.17, 0.006, 0.23, 0, 0.003, 0, 0xeadfbe); b.box(0.11, 0.007, 0.012, 0, 0.004, -0.07, 0x6b5238); b.box(0.11, 0.007, 0.012, 0, 0.004, -0.03, 0x8a7350); b.box(0.07, 0.007, 0.012, -0.02, 0.004, 0.01, 0x8a7350); return b.build(); }
function mapGeometry() {
  const b = new Builder(), rng = mulberry32(11);
  b.box(0.4, 0.006, 0.72, 0, 0.003, 0, 0xe2cf9c);
  for (let i = 0; i < 9; i++) b.box(0.04 + rng() * 0.08, 0.007, 0.05 + rng() * 0.1, (rng() - 0.5) * 0.28, 0.004, (rng() - 0.5) * 0.56, [0x6b8a4a, 0x8a7350, 0x5a7a9a, 0x9a6a4a][i % 4]);
  return b.build();
}
function candleGeometry() { const b = new Builder(); b.cyl(0.055, 0.065, 0.02, 7, 0, 0.01, 0, 0x8a6a2a); b.cyl(0.022, 0.026, 0.11, 5, 0, 0.075, 0, 0xf2e6c8); return b.build(); }

// Disposizione delle sedie attorno a un tavolo da 90×200 cm (coordinate locali del tavolo).
// Il master sta a capotavola (z negativo); i giocatori sui due lati lunghi, l'eventuale nono in fondo.
function seatLayout(n) {
  const out = [], L = 1.9;
  let side = n, foot = false;
  if (n > 8) { foot = true; side = n - 1; }
  const a = Math.ceil(side / 2), bb = side - a, A = [], B = [];
  const mk = (cnt, sgn, arr) => { const sp = L / cnt, s = Math.max(0.5, Math.min(1, sp / 0.47)); for (let k = 0; k < cnt; k++) arr.push({ dir: sgn, z: -L / 2 + sp * (k + 0.5), ry: sgn > 0 ? -Math.PI / 2 : Math.PI / 2, s, x: 0 }); };
  mk(a, 1, A); if (bb) mk(bb, -1, B);
  for (let i = 0; i < a; i++) { out.push(A[i]); if (B[i]) out.push(B[i]); }
  if (foot) out.push({ dir: 0, z: 1.0, ry: Math.PI, s: 1, x: 0, foot: true });
  return out;
}
const MASTER_SLOT = { dir: 0, z: -1.0, ry: 0, s: 1, x: 0, head: true };
// posizione locale del centro sedia: "pull" = quanto è scostata dal bordo del tavolo
function slotPos(slot, pull) {
  if (slot.head) return [0, slot.z - pull];
  if (slot.foot) return [0, slot.z + pull];
  return [slot.dir * (0.45 + pull), slot.z];
}

export class TavernScene {
  constructor(canvas, labelsEl, opts = {}) {
    this.canvas = canvas; this.labelsEl = labelsEl;
    this.reduced = !!opts.reducedMotion;
    this.onPick = opts.onPick || (() => {}); this.onArrive = opts.onArrive || (() => {}); this.onSlow = opts.onSlow || (() => {});
    this.onInteract = opts.onInteract || (() => {}); this.onHoverProp = opts.onHoverProp || (() => {}); this._hp = null; this._hitDist = Infinity;
    this.coarse = window.matchMedia('(pointer: coarse)').matches;
    this.quality = opts.quality || (this.coarse || Math.min(window.innerWidth, window.innerHeight) < 600 ? 'low' : 'high');

    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x150d08);
    this.scene.fog = new THREE.Fog(0x150d08, 30, 70);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 120);

    const c = this.controls = new OrbitControls(this.camera, canvas);
    c.enableDamping = true; c.dampingFactor = 0.09;
    c.screenSpacePanning = false; c.zoomToCursor = !this.coarse;
    c.rotateSpeed = this.coarse ? 0.55 : 0.7; c.zoomSpeed = 0.9; c.panSpeed = 0.9;
    c.minPolarAngle = 0.12; c.maxPolarAngle = 1.36; c.minAzimuthAngle = -1.3; c.maxAzimuthAngle = 1.3;
    c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    c.addEventListener('change', () => this.clampTarget());
    c.addEventListener('start', () => { this.tween = null; this.userMoved = true; this.autoView = false; });

    this.geo = { table: tableGeometry(), chair: chairGeometry(), screen: screenGeometry(), sheet: sheetGeometry(), map: mapGeometry(), candle: candleGeometry() };
    this.geo.flame = new THREE.ConeGeometry(0.02, 0.07, 4); this.geo.flame.translate(0, 0.035, 0);
    this.geo.blob = new THREE.PlaneGeometry(1, 1); this.geo.blob.rotateX(-Math.PI / 2);
    this.geo.hit = new THREE.BoxGeometry(2.5, 1.7, 3.3);
    this.mat = {
      flame: new THREE.MeshBasicMaterial({ color: 0xffc04a, toneMapped: false }),
      blob: new THREE.MeshBasicMaterial({ map: radialTexture(64, [[0, 'rgba(0,0,0,0.5)'], [0.55, 'rgba(0,0,0,0.3)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false }),
      hit: new THREE.MeshBasicMaterial({ visible: false }),
      dice: [0xb5271f, 0x2f5f8a, 0xe8dcc0, 0x3f6b2f, 0x6b3f8a].map(col => new THREE.MeshLambertMaterial({ color: col, flatShading: true })),
    };
    this.geo.d20 = new THREE.IcosahedronGeometry(0.05, 0); this.geo.d6 = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    const ringTex = canvasTexture(128, 176, (ctx, w, h) => {
      ctx.strokeStyle = 'rgba(255,214,110,1)'; ctx.lineWidth = 7; ctx.shadowColor = 'rgba(255,190,70,1)'; ctx.shadowBlur = 14;
      const rr = 22, x = 14, y = 14, ww = w - 28, hh = h - 28;
      ctx.beginPath(); ctx.moveTo(x + rr, y); ctx.arcTo(x + ww, y, x + ww, y + hh, rr); ctx.arcTo(x + ww, y + hh, x, y + hh, rr); ctx.arcTo(x, y + hh, x, y, rr); ctx.arcTo(x, y, x + ww, y, rr); ctx.closePath(); ctx.stroke();
    });
    const mkRing = () => { const g = new THREE.PlaneGeometry(2.7, 3.7); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 })); m.position.y = 0.02; m.visible = false; m.renderOrder = 2; this.scene.add(m); return m; };
    this.ringSel = mkRing(); this.ringHover = mkRing();

    this.inst = {}; this.tables = []; this.byId = new Map(); this.walkers = []; this.candleFlames = [];
    this.layoutSig = ''; this.selectedId = null; this.hoverId = null; this.time = 0;
    this.raycaster = new THREE.Raycaster(); this.hitGroup = new THREE.Group(); this.scene.add(this.hitGroup);
    this.avGroup = new THREE.Group(); this.scene.add(this.avGroup);
    this.diceGroup = new THREE.Group(); this.scene.add(this.diceGroup);
    this.frameMs = []; this.slowTold = false; this.running = false; this.last = 0;
    this._v = new THREE.Vector3(); this._m = new THREE.Matrix4();

    this.bindPointer();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement);
    this.applyQuality();
    this.loop = this.loop.bind(this);
    // gatto, bardo, taverniere e bacheca: moduli a parte, se non si caricano la sala funziona come prima
    import('./extras.js').then(m => m.initExtras(this)).catch(e => { if (window.console) console.warn('[taverna] extra non caricati', e); });
  }

  // ── qualità e dimensioni ───────────────────────────────────────────────────
  applyQuality() {
    const high = this.quality === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 2 : 1.25));
    this.renderer.shadowMap.enabled = high;
    if (this.room) this.room.setShadows(high);
    MAT.needsUpdate = true;
    this.resize();
  }
  setQuality(q) { if (q !== this.quality) { this.quality = q; this.applyQuality(); } }
  resize() {
    const p = this.canvas.parentElement, w = Math.max(50, p.clientWidth), h = Math.max(50, p.clientHeight);
    if (w === this.w && h === this.h && this.pr === this.renderer.getPixelRatio()) return;
    this.w = w; this.h = h; this.pr = this.renderer.getPixelRatio();
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.room && !this.userMoved) this.resetView(true);
    else if (this.room) this.controls.maxDistance = this.fitDistance() * 1.25;
  }

  // ── pianta: sala e tavoli (dalla mappa dello staff) ────────────────────────
  setLayout(grid, tables) {
    const placed = tables.filter(t => Number.isInteger(t.gx) && Number.isInteger(t.gy));
    const sig = JSON.stringify([grid.cols, grid.rows, placed.map(t => [t.id, t.gx, t.gy, t.rot])]);
    if (sig === this.layoutSig) return false;
    const gridChanged = !this.room || this.gridSig !== grid.cols + 'x' + grid.rows;
    if (gridChanged) {
      if (this.room) { this.scene.remove(this.room.group); this.room.dispose(); }
      this.room = buildRoom(grid); this.gridSig = grid.cols + 'x' + grid.rows;
      this.scene.add(this.room.group); this.room.setShadows(this.quality === 'high');
      if (this.daylight != null) this.room.setDaylight(this.daylight);
    }
    this.layoutSig = sig;
    // azzera tavoli, avatar, etichette
    this.walkers.forEach(w => disposeAvatar(w.av)); this.walkers = [];
    this.tables.forEach(T => { this.clearTable(T); T.labelEl.remove(); });
    this.hitGroup.clear(); this.tables = []; this.byId.clear();
    const { W, D } = this.room.area;
    placed.forEach(t => {
      const rot = t.rot === 90, fw = rot ? TABLE_H : TABLE_W, fh = rot ? TABLE_W : TABLE_H;
      const x = (t.gx + fw / 2) * CELL - W / 2, z = (t.gy + fh / 2) * CELL - D / 2, ry = rot ? Math.PI / 2 : 0;
      const T = { id: t.id, table: t, x, z, ry, mat: Builder.matrix(x, 0, z, 0, ry, 0), session: null, slots: [], occ: [], avs: new Map(), masterAv: null, dice: [], label: null };
      const hit = new THREE.Mesh(this.geo.hit, this.mat.hit); hit.position.set(x, 0.85, z); hit.rotation.y = ry; hit.userData.id = t.id; this.hitGroup.add(hit);
      const el = document.createElement('button'); el.type = 'button'; el.className = 'tlabel'; el.dataset.id = t.id;
      el.innerHTML = '<span class="tl-short"></span><span class="tl-full"><b></b><span></span></span>';
      el.addEventListener('click', () => this.onPick(t.id));
      el.addEventListener('pointerenter', () => { this.hoverId = t.id; }); el.addEventListener('pointerleave', () => { if (this.hoverId === t.id) this.hoverId = null; });
      el.addEventListener('focus', () => { this.hoverId = t.id; }); el.addEventListener('blur', () => { if (this.hoverId === t.id) this.hoverId = null; });
      this.labelsEl.append(el); T.labelEl = el;
      this.tables.push(T); this.byId.set(t.id, T);
    });
    this.fill('tables', this.tables.map(T => T.mat), this.geo.table, MAT, true);
    this.fill('blobs', this.tables.map(T => this.local(T, 0, 0.012, 0, 0, 1).scale(this._v.set(2.9, 1, 3.6))), this.geo.blob, this.mat.blob, false);
    this.inst.blobs.mesh.renderOrder = 1;
    this.buildNav();
    if (gridChanged) { this.userMoved = false; this.resetView(true); }
    return true;
  }

  local(T, x, y, z, ry = 0, s = 1, rx = 0, rz = 0) { return new THREE.Matrix4().multiplyMatrices(T.mat, Builder.matrix(x, y, z, rx, ry, rz, s, s, s)); }
  fill(name, list, geo, material, shadow) {
    let inst = this.inst[name];
    if (!inst || inst.max < list.length) {
      if (inst) { this.scene.remove(inst.mesh); inst.mesh.dispose(); }
      inst = this.inst[name] = new Inst(geo, material, Math.max(16, Math.ceil(list.length * 1.4)));
      inst.mesh.castShadow = !!shadow; inst.mesh.receiveShadow = !!shadow; this.scene.add(inst.mesh);
    }
    inst.reset(); list.forEach(m => inst.push(m)); inst.commit();
  }

  // ── stato delle sessioni ───────────────────────────────────────────────────
  // data: Map idTavolo → { session: null | { id, status, seats, master, occupants:[{k,a,me}] }, label:{title,sub,short,tone} }
  setData(data, { animate = false } = {}) {
    if (this.reduced) animate = false;
    for (const T of this.tables) {
      const d = data.get(T.id) || { session: null, label: null };
      const s = d.session && d.session.status !== 'annullata' ? d.session : null;
      const sameSession = s && T.session && T.session.id === s.id;
      const anim = animate && sameSession;
      const live = s && (s.status === 'programmata' || s.status === 'in_corso');
      T.prevStatus = T.session ? T.session.status : null;
      T.session = s;
      T.slots = live ? seatLayout(s.seats) : [];
      const occ = live ? s.occupants.slice(0, s.seats) : [];
      const keys = new Set(occ.map(o => o.k));
      // chi non c'è più: si alza ed esce (o sparisce, senza animazione)
      for (const [k, rec] of [...T.avs]) {
        if (keys.has(k)) continue;
        T.avs.delete(k);
        if (anim && this.walkers.length < MAX_WALKERS) this.spawnLeaver(T, rec); else disposeAvatar(rec.av);
      }
      this.walkers = this.walkers.filter(w => { if (w.tableId === T.id && w.dir === 'in' && !keys.has(w.k)) { disposeAvatar(w.av); return false; } return true; });
      T.occ = occ;
      occ.forEach((o, i) => {
        const code = isValidCode(o.a) ? o.a : codeFromKey(o.k);
        const rec = T.avs.get(o.k), walking = this.walkers.find(w => w.tableId === T.id && w.k === o.k && w.dir === 'in');
        if (walking) { walking.me = !!o.me; return; }
        if (rec && rec.code === code) { rec.idx = i; this.placeSeated(T, rec.av, T.slots[i]); if (o.me) addMarker(rec.av); return; }
        if (rec) { disposeAvatar(rec.av); T.avs.delete(o.k); }
        if (anim && !rec && this.walkers.length < MAX_WALKERS) this.spawnWalker(T, o, code);
        else this.seatNow(T, o.k, code, i, !!o.me);
      });
      // master a capotavola
      const mcode = live ? (isValidCode(s.master) ? s.master : codeFromKey('m:' + s.id)) : null;
      if (T.masterAv && T.masterAv.userData.code !== mcode) { disposeAvatar(T.masterAv); T.masterAv = null; }
      if (mcode && !T.masterAv) { T.masterAv = buildAvatar(mcode, { seated: true, master: true }); this.avGroup.add(T.masterAv); this.placeSeated(T, T.masterAv, MASTER_SLOT); }
      // dadi solo sui tavoli in gioco
      const playing = s && s.status === 'in_corso';
      if (playing && !T.dice.length) this.addDice(T);
      if (!playing && T.dice.length) { T.dice.forEach(dd => this.diceGroup.remove(dd.mesh)); T.dice = []; }
      this.setLabel(T, d.label);
    }
    this.rebuildProps();
  }

  clearTable(T) {
    T.avs.forEach(rec => disposeAvatar(rec.av)); T.avs.clear();
    if (T.masterAv) { disposeAvatar(T.masterAv); T.masterAv = null; }
    T.dice.forEach(dd => this.diceGroup.remove(dd.mesh)); T.dice = [];
  }

  setLabel(T, label) {
    const el = T.labelEl, l = label || { title: T.table.name, sub: '', short: '', tone: 'none' };
    el.className = 'tlabel tone-' + l.tone + (T.id === this.selectedId ? ' selected' : '') + (l.dim ? ' dim' : '');
    el.querySelector('.tl-short').textContent = l.short;
    el.querySelector('b').textContent = l.title;
    el.querySelector('.tl-full span').textContent = l.sub;
    el.setAttribute('aria-label', l.aria || (l.title + (l.sub ? ', ' + l.sub : '')));
  }

  placeSeated(T, av, slot) {
    const [lx, lz] = slotPos(slot, 0.3 * slot.s), u = av.userData;
    this._v.set(lx, 0, lz).applyMatrix4(T.mat);
    av.position.set(this._v.x, u.seatY * slot.s, this._v.z);
    av.rotation.y = T.ry + slot.ry; av.scale.setScalar(slot.s);
  }
  seatNow(T, k, code, idx, me, pop) {
    const av = buildAvatar(code, { seated: true });
    this.avGroup.add(av); this.placeSeated(T, av, T.slots[idx]);
    if (me) addMarker(av);
    if (pop) av.userData.pop = 0.35;
    T.avs.set(k, { av, code, idx });
    return av;
  }

  // sedie, boccali, schede, schermi del master, candele: tutto ricalcolato dallo stato
  rebuildProps() {
    const chairs = [], mugs = [], sheets = [], screens = [], candles = [], maps = [];
    this.candleFlames = [];
    for (const T of this.tables) {
      const s = T.session;
      if (!s) { // nessuna sessione: sedie capovolte sul tavolo
        const n = Math.min(T.table.seats || 6, 8), a = Math.ceil(n / 2), b = n - a;
        [[a, 1], [b, -1]].forEach(([cnt, sgn]) => { for (let k = 0; k < cnt; k++) chairs.push(this.local(T, sgn * 0.27, TABLE_TOP + 0.47, -0.95 + 1.9 * (k + 0.5) / cnt, -sgn * Math.PI / 2, 1, 0, Math.PI)); });
        continue;
      }
      if (s.status === 'conclusa') { // partita finita: sedie accostate, qualche boccale rimasto
        seatLayout(Math.min(s.seats, 8)).forEach(sl => { const [x, z] = slotPos(sl, 0.2); chairs.push(this.local(T, x, 0, z, sl.ry, sl.s)); });
        const rng = mulberry32(hashStr(T.id));
        for (let i = 0; i < 3; i++) mugs.push(this.local(T, (rng() - 0.5) * 0.5, TABLE_TOP, (rng() - 0.5) * 1.5, rng() * 6));
        continue;
      }
      const taken = new Set(T.occ.map((o, i) => i));
      T.slots.forEach((sl, i) => {
        const on = taken.has(i), [x, z] = slotPos(sl, (on ? 0.33 : 0.21) * sl.s);
        chairs.push(this.local(T, x, 0, z, sl.ry, sl.s));
        if (on) this.seatProps(T, sl, 0.33 * sl.s, sheets, mugs);
      });
      const [mx, mz] = slotPos(MASTER_SLOT, 0.33);
      chairs.push(this.local(T, mx, 0, mz, 0));
      screens.push(this.local(T, 0, TABLE_TOP, -0.7, 0));
      sheets.push(this.local(T, 0.08, TABLE_TOP + 0.008, -0.86, 0.2)); mugs.push(this.local(T, -0.26, TABLE_TOP, -0.88, 2.2));
      maps.push(this.local(T, 0, TABLE_TOP, 0.02, 0));
      candles.push(this.local(T, 0, TABLE_TOP + 0.006, 0.62, 0));
      this.candleFlames.push(new THREE.Vector3(0, TABLE_TOP + 0.14, 0.62).applyMatrix4(T.mat));
    }
    this.fill('chairs', chairs, this.geo.chair, MAT, true);
    this.fill('mugs', mugs, this.room.mugGeo, MAT, true);
    this.fill('sheets', sheets, this.geo.sheet, MAT, false);
    this.fill('screens', screens, this.geo.screen, MAT, true);
    this.fill('maps', maps, this.geo.map, MAT, false);
    this.fill('candles', candles, this.geo.candle, MAT, false);
    this.fill('flames', this.candleFlames.map(p => new THREE.Matrix4().setPosition(p)), this.geo.flame, this.mat.flame, false);
  }
  seatProps(T, sl, pull, sheets, mugs) {
    const [x, z] = slotPos(sl, pull);
    const frame = new THREE.Matrix4().multiplyMatrices(T.mat, Builder.matrix(x, 0, z, 0, sl.ry, 0));
    const k = Math.min(1, sl.s + 0.15);
    sheets.push(new THREE.Matrix4().multiplyMatrices(frame, Builder.matrix(0, TABLE_TOP + 0.008, 0.5 + pull * 0.2, 0, 0.1, 0, k, 1, k)));
    mugs.push(new THREE.Matrix4().multiplyMatrices(frame, Builder.matrix(0.16 * k, TABLE_TOP, 0.56 + pull * 0.2, 0, 1.2, 0, k, k, k)));
  }

  // ── dadi ───────────────────────────────────────────────────────────────────
  addDice(T) {
    const rng = mulberry32(hashStr('d' + T.id));
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(i === 1 ? this.geo.d6 : this.geo.d20, this.mat.dice[Math.floor(rng() * this.mat.dice.length)]);
      mesh.castShadow = true;
      const rest = new THREE.Vector3((rng() - 0.5) * 0.4, TABLE_TOP + 0.045, (rng() - 0.5) * 0.6);
      mesh.position.copy(rest).applyMatrix4(T.mat); mesh.rotation.set(rng() * 6, rng() * 6, rng() * 6);
      this.diceGroup.add(mesh);
      T.dice.push({ mesh, t: 1, dur: 1, from: rest.clone(), to: rest.clone(), spin: new THREE.Vector3() });
    }
  }
  rollDice(T, av) {
    const from = this._v.copy(av.position).applyMatrix4(this._m.copy(T.mat).invert()).clone();
    from.multiplyScalar(0.55); from.y = TABLE_TOP + 0.1;
    T.dice.forEach((d, i) => {
      if (d.t < 1 || (i && Math.random() < 0.4)) return;
      d.from.copy(from); d.to.set((Math.random() - 0.5) * 0.42, TABLE_TOP + 0.045, (Math.random() - 0.5) * 0.7);
      d.t = 0; d.dur = 0.55 + Math.random() * 0.25; d.spin.set(8 + Math.random() * 10, 6 + Math.random() * 10, 7 + Math.random() * 8);
    });
  }

  // ── navigazione: griglia di ostacoli e percorso A* ─────────────────────────
  buildNav() {
    const b = this.room.bounds, nx = Math.ceil((b.x1 - b.x0) / NAV), nz = Math.ceil((b.z1 - b.z0) / NAV), g = new Uint8Array(nx * nz);
    const block = (xa, za, xb, zb) => {
      const i0 = Math.max(0, Math.floor((xa - b.x0) / NAV)), i1 = Math.min(nx - 1, Math.floor((xb - b.x0) / NAV)), j0 = Math.max(0, Math.floor((za - b.z0) / NAV)), j1 = Math.min(nz - 1, Math.floor((zb - b.z0) / NAV));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g[j * nx + i] = 1;
    };
    this.room.obstacles.forEach(o => block(o[0] - 0.15, o[1] - 0.15, o[2] + 0.15, o[3] + 0.15));
    this.tables.forEach(T => { const hx = 0.45 + 0.5, hz = 1.0 + 0.12; if (T.ry) block(T.x - hz, T.z - hx, T.x + hz, T.z + hx); else block(T.x - hx, T.z - hz, T.x + hx, T.z + hz); });
    for (let i = 0; i < nx; i++) { g[i] = 1; }
    for (let j = 0; j < nz; j++) { g[j * nx] = 1; g[j * nx + nx - 1] = 1; }
    this.nav = { g, nx, nz, x0: b.x0, z0: b.z0 };
  }
  navCell(x, z) { const n = this.nav; return [Math.max(0, Math.min(n.nx - 1, Math.floor((x - n.x0) / NAV))), Math.max(0, Math.min(n.nz - 1, Math.floor((z - n.z0) / NAV)))]; }
  navFree(i, j) { const n = this.nav; return i >= 0 && j >= 0 && i < n.nx && j < n.nz && !n.g[j * n.nx + i]; }
  nearestFree(x, z) {
    const [ci, cj] = this.navCell(x, z);
    for (let r = 0; r < 14; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      if (this.navFree(ci + di, cj + dj)) return [ci + di, cj + dj];
    }
    return null;
  }
  cellPoint(i, j) { return new THREE.Vector3(this.nav.x0 + (i + 0.5) * NAV, 0, this.nav.z0 + (j + 0.5) * NAV); }
  lineFree(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / (NAV * 0.5));
    for (let k = 1; k < n; k++) { const t = k / n, [i, j] = this.navCell(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t); if (!this.navFree(i, j)) return false; }
    return true;
  }
  findPath(from, to) {
    const s = this.nearestFree(from.x, from.z), e = this.nearestFree(to.x, to.z);
    if (!s || !e) return [from.clone(), to.clone()];
    const { nx, nz } = this.nav, N = nx * nz, gs = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const si = s[1] * nx + s[0], ei = e[1] * nx + e[0], open = [si], fs = new Float32Array(N).fill(Infinity);
    const hh = i => { const dx = Math.abs(i % nx - e[0]), dz = Math.abs(Math.floor(i / nx) - e[1]); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    gs[si] = 0; fs[si] = hh(si);
    let found = false, guard = 0;
    while (open.length && guard++ < 20000) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (fs[open[k]] < fs[open[bi]]) bi = k;
      const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (cur === ei) { found = true; break; }
      if (closed[cur]) continue; closed[cur] = 1;
      const ci = cur % nx, cj = Math.floor(cur / nx);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (!this.navFree(ni, nj)) continue;
        if (di && dj && (!this.navFree(ci + di, cj) || !this.navFree(ci, cj + dj))) continue;
        const id = nj * nx + ni, cost = gs[cur] + (di && dj ? 1.414 : 1);
        if (cost < gs[id]) { gs[id] = cost; fs[id] = cost + hh(id); came[id] = cur; open.push(id); }
      }
    }
    if (!found) return [from.clone(), to.clone()];
    const cells = []; for (let c = ei; c !== -1; c = came[c]) cells.push(c); cells.reverse();
    const pts = cells.map(c => this.cellPoint(c % nx, Math.floor(c / nx)));
    const out = [pts[0]]; let a = 0;
    while (a < pts.length - 1) { let bIdx = pts.length - 1; while (bIdx > a + 1 && !this.lineFree(pts[a], pts[bIdx])) bIdx--; out.push(pts[bIdx]); a = bIdx; }
    return [from.clone(), ...out, to.clone()];
  }
  seatApproach(T, slot) {
    const [lx, lz] = slotPos(slot, 0.3 * slot.s), [ox, oz] = slotPos(slot, 0.95);
    return { seat: new THREE.Vector3(lx, 0, lz).applyMatrix4(T.mat), near: new THREE.Vector3(ox, 0, oz).applyMatrix4(T.mat) };
  }

  // ── chi entra e chi esce ───────────────────────────────────────────────────
  spawnWalker(T, o, code) {
    const idx = T.occ.findIndex(x => x.k === o.k), ap = this.seatApproach(T, T.slots[idx]), door = this.room.door;
    const av = buildAvatar(code, {}); this.avGroup.add(av);
    av.position.copy(door.spawn); av.rotation.y = -Math.PI / 2;
    if (o.me) addMarker(av);
    const delay = this.walkers.filter(w => w.dir === 'in').length * 0.7;
    this.walkers.push({ av, k: o.k, code, tableId: T.id, dir: 'in', me: !!o.me, path: [door.spawn.clone(), ...this.findPath(door.inside, ap.near), ap.seat], seg: 0, phase: 0, delay });
  }
  spawnLeaver(T, rec) {
    const slot = T.slots[rec.idx] || MASTER_SLOT, ap = this.seatApproach(T, slot), door = this.room.door;
    const av = buildAvatar(rec.code, {}); this.avGroup.add(av);
    av.position.copy(ap.seat); av.rotation.y = rec.av.rotation.y + Math.PI;
    disposeAvatar(rec.av);
    this.walkers.push({ av, k: null, code: rec.code, tableId: T.id, dir: 'out', path: [ap.seat, ...this.findPath(ap.near, door.inside), door.spawn.clone()], seg: 0, phase: 0, delay: 0 });
  }
  updateWalkers(dt) {
    for (let n = this.walkers.length - 1; n >= 0; n--) {
      const w = this.walkers[n];
      if (w.delay > 0) { w.delay -= dt; w.av.visible = false; continue; }
      w.av.visible = true;
      let step = WALK_SPEED * dt;
      while (step > 0 && w.seg < w.path.length - 1) {
        const tgt = w.path[w.seg + 1], dx = tgt.x - w.av.position.x, dz = tgt.z - w.av.position.z, d = Math.hypot(dx, dz);
        if (d < 1e-4) { w.seg++; continue; }
        const mv = Math.min(step, d); w.av.position.x += dx / d * mv; w.av.position.z += dz / d * mv; step -= mv; w.phase += mv * 6.5;
        let da = Math.atan2(dx, dz) - w.av.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da));
        w.av.rotation.y += da * Math.min(1, dt * 12);
        if (mv >= d - 1e-4) w.seg++;
      }
      animateWalk(w.av, w.phase, dt);
      if (w.seg >= w.path.length - 1) {
        this.walkers.splice(n, 1); disposeAvatar(w.av);
        if (w.dir === 'in') {
          const T = this.byId.get(w.tableId), idx = T ? T.occ.findIndex(o => o.k === w.k) : -1;
          if (idx >= 0) { this.seatNow(T, w.k, w.code, idx, w.me, true); if (w.me) this.onArrive(T.id); }
        }
      }
    }
    // la porta si apre se qualcuno sta per attraversarla (in entrata o in uscita) e si richiude dopo il passaggio
    if (this.room.setDoorOpen) {
      const rb = this.room.bounds, dz = this.room.door.spawn.z;
      this.room.setDoorOpen(this.walkers.some(w => w.av.visible && w.av.position.x > rb.x1 - 2.4 && Math.abs(w.av.position.z - dz) < 1.8));
    }
  }

  // ── camera ─────────────────────────────────────────────────────────────────
  // distanza a cui tutta la sala entra nell'inquadratura di partenza (calcolata sui suoi spigoli)
  fitDistance() {
    const a = this.camera.aspect, key = a.toFixed(3) + this.gridSig;
    if (this._fit && this._fit.key === key) return this._fit.d;
    const b = this.room.bounds, c = this.room.center, pts = [];
    [b.x0 - 0.3, b.x1 + 0.5].forEach(x => { pts.push([x, 0, b.z0], [x, 0, b.z1 + 0.2], [x, b.H, b.z0], [x, b.H * 0.75, b.z1]); });
    const cam = this._fitCam || (this._fitCam = new THREE.PerspectiveCamera()); cam.fov = this.camera.fov; cam.aspect = a; cam.updateProjectionMatrix();
    const polar = this.homePolar(), th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const target = new THREE.Vector3(c.x, 0.6, c.z - 0.2), dir = new THREE.Vector3(Math.sin(polar) * Math.sin(HOME_AZ), Math.cos(polar), Math.sin(polar) * Math.cos(HOME_AZ));
    const box = { x0: 0, x1: 0, y0: 0, y1: 0 };
    const fits = d => {
      cam.position.copy(target).addScaledVector(dir, d); cam.lookAt(target); cam.updateMatrixWorld();
      box.x0 = box.y0 = Infinity; box.x1 = box.y1 = -Infinity;
      pts.forEach(p => { const v = this._v.set(p[0], p[1], p[2]).project(cam); box.x0 = Math.min(box.x0, v.x); box.x1 = Math.max(box.x1, v.x); box.y0 = Math.min(box.y0, v.y); box.y1 = Math.max(box.y1, v.y); });
      return box.x0 > -0.96 && box.x1 < 0.96 && box.y0 > -0.88 && box.y1 < 0.86;
    };
    let hi = 120;
    for (let pass = 0; pass < 4; pass++) { // adatta la distanza, poi centra la sala nell'inquadratura
      let lo = 4; hi = 120;
      for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
      fits(hi);
      target.z -= (box.y0 + box.y1 - 0.02) / 2 * hi * th / Math.cos(polar) * 0.8;
      target.x += (box.x0 + box.x1) / 2 * hi * th * a * 0.8;
    }
    this._fitTarget = target.clone();
    this._fit = { key, d: hi }; return hi;
  }
  // sui telefoni in verticale la sala intera sarebbe minuscola: si guarda più dall'alto e si parte più vicini
  homePolar() { return this.camera.aspect < 0.8 ? 0.52 : 0.9; }
  homeDistance() { const a = this.camera.aspect, d = this.fitDistance(); return a < 0.8 ? d * Math.max(0.55, Math.min(1, a * 1.05)) : d; }
  homePose() {
    const c = this.room.center, dist = this.homeDistance(), polar = this.homePolar(), az = HOME_AZ;
    const target = this._fitTarget.clone();
    return { target, pos: new THREE.Vector3(target.x + dist * Math.sin(polar) * Math.sin(az), target.y + dist * Math.cos(polar), target.z + dist * Math.sin(polar) * Math.cos(az)) };
  }
  flyTo(pos, target, instant) {
    this.controls.minDistance = 2.5; this.controls.maxDistance = this.fitDistance() * 1.25;
    if (instant || this.reduced) { this.camera.position.copy(pos); this.controls.target.copy(target); this.tween = null; this.controls.update(); return; }
    this.tween = { t: 0, dur: 0.9, p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: pos.clone(), t1: target.clone() };
  }
  resetView(instant) { const h = this.homePose(); this.flyTo(h.pos, h.target, instant); this.autoView = false; if (!instant) this.userMoved = false; }
  topView() { const c = this.room.center, d = this.homeDistance() * 1.02; this.flyTo(new THREE.Vector3(c.x, d, c.z + d * 0.14), new THREE.Vector3(c.x, 0.6, c.z)); }
  zoom(f) {
    const off = this.camera.position.clone().sub(this.controls.target), len = THREE.MathUtils.clamp(off.length() * f, this.controls.minDistance, this.controls.maxDistance);
    this.flyTo(this.controls.target.clone().add(off.setLength(len)), this.controls.target.clone());
  }
  focusTable(id, dist = 8.5) {
    const T = this.byId.get(id); if (!T) return;
    const target = new THREE.Vector3(T.x, 0.7, T.z), off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off); sph.radius = Math.min(dist, this.fitDistance()); sph.phi = THREE.MathUtils.clamp(sph.phi, 0.6, 1.02);
    this.flyTo(target.clone().add(new THREE.Vector3().setFromSpherical(sph)), target); this.userMoved = true; this.autoView = true;
  }
  clampTarget() {
    if (!this.room) return;
    const b = this.room.bounds, t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, b.x0, b.x1); t.z = THREE.MathUtils.clamp(t.z, b.z0, b.z1); t.y = THREE.MathUtils.clamp(t.y, 0.3, 1.2);
  }
  setSelected(id) {
    this.selectedId = id;
    this.tables.forEach(T => T.labelEl.classList.toggle('selected', T.id === id));
  }
  setDaylight(hour) { this.daylight = hour; if (this.room) this.room.setDaylight(hour); }

  // ── puntatore: tocco o clic su un tavolo ───────────────────────────────────
  pickAt(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    const hit = this.raycaster.intersectObjects(this.hitGroup.children, false)[0];
    this._hitDist = hit ? hit.distance : Infinity;
    return hit ? hit.object.userData.id : null;
  }
  // elementi interattivi della sala (gatto, bardo, taverniere, bacheca): { id, dist } oppure null
  pickProp(cx, cy) {
    if (!this.room || !this.room.hits) return null;
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    const hit = this.raycaster.intersectObjects(this.room.hits, false)[0];
    return hit ? { id: hit.object.userData.interact, dist: hit.distance } : null;
  }
  bindPointer() {
    const cv = this.canvas; let down = null;
    cv.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
    cv.addEventListener('pointerup', e => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), quick = performance.now() - down.t < 600; down = null;
      if (moved < 9 && quick) {
        const id = this.pickAt(e.clientX, e.clientY), td = id ? this._hitDist : Infinity, it = this.pickProp(e.clientX, e.clientY);
        if (it && it.dist < td) this.onInteract(it.id, it); else this.onPick(id);
      }
    });
    cv.addEventListener('pointercancel', () => { down = null; });
    cv.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      const id = this.pickAt(e.clientX, e.clientY), td = id ? this._hitDist : Infinity, it = this.pickProp(e.clientX, e.clientY), prop = it && it.dist < td ? it.id : null;
      this.hoverId = prop ? null : id; cv.style.cursor = id || prop ? 'pointer' : 'grab';
      if (prop !== this._hp || prop) { this._hp = prop; this.onHoverProp(prop, e); }
    });
    cv.addEventListener('pointerleave', () => { this.hoverId = null; if (this._hp) { this._hp = null; this.onHoverProp(null); } });
    cv.addEventListener('dblclick', e => { const id = this.pickAt(e.clientX, e.clientY); if (id) this.focusTable(id); });
    this.labelsEl.addEventListener('wheel', e => { e.preventDefault(); cv.dispatchEvent(new WheelEvent('wheel', { deltaY: e.deltaY, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true })); }, { passive: false });
  }

  // ── ciclo di disegno ───────────────────────────────────────────────────────
  start() { if (this.running) return; this.running = true; this.last = performance.now(); requestAnimationFrame(this.loop); }
  stop() { this.running = false; }
  loop() {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, 0.1); this.last = now; this.time += dt;
    if (!this.room) return;
    const time = this.time;
    this.room.update(time, dt);
    for (const T of this.tables) {
      if (!T.session) continue;
      const playing = T.session.status === 'in_corso';
      const roll = av => this.rollDice(T, av);
      T.avs.forEach(rec => {
        const u = rec.av.userData;
        if (u.pop > 0) { u.pop -= dt; const k = Math.max(0, u.pop) / 0.35; rec.av.position.y = u.seatY * rec.av.scale.x + Math.sin(k * Math.PI) * 0.12; }
        if (playing) animatePlay(rec.av, time, dt, roll); else animateSit(rec.av, time, dt);
      });
      if (T.masterAv) { if (playing) animatePlay(T.masterAv, time, dt, roll); else animateSit(T.masterAv, time, dt); }
      for (const d of T.dice) {
        if (d.t >= 1) continue;
        d.t = Math.min(1, d.t + dt / d.dur);
        const e = d.t, p = this._v.lerpVectors(d.from, d.to, e); p.y += Math.sin(e * Math.PI) * 0.2 + (e > 0.75 ? Math.abs(Math.sin((e - 0.75) * 25)) * 0.02 : 0);
        d.mesh.position.copy(p).applyMatrix4(T.mat);
        d.mesh.rotation.x += d.spin.x * dt * (1 - e); d.mesh.rotation.y += d.spin.y * dt * (1 - e); d.mesh.rotation.z += d.spin.z * dt * (1 - e);
      }
    }
    this.updateWalkers(dt);
    // fiammelle sui tavoli
    const fl = this.inst.flames;
    if (fl && fl.n) {
      for (let i = 0; i < this.candleFlames.length; i++) { const p = this.candleFlames[i], k = 0.9 + 0.25 * Math.sin(time * 14 + i * 2.3) + 0.1 * Math.sin(time * 31 + i); this._m.makeScale(1, k, 1).setPosition(p.x + Math.sin(time * 7 + i) * 0.003, p.y, p.z); fl.mesh.setMatrixAt(i, this._m); }
      fl.mesh.instanceMatrix.needsUpdate = true;
    }
    // anelli di selezione
    const ring = (mesh, id, base) => {
      const T = id ? this.byId.get(id) : null;
      if (!T) { mesh.visible = false; return; }
      mesh.visible = true; mesh.position.set(T.x, 0.02, T.z); mesh.rotation.y = T.ry; mesh.material.opacity = base + Math.sin(time * 3.2) * 0.12;
    };
    ring(this.ringSel, this.selectedId, 0.85); ring(this.ringHover, this.hoverId !== this.selectedId ? this.hoverId : null, 0.4);
    // camera
    if (this.tween) {
      const tw = this.tween; tw.t = Math.min(1, tw.t + dt / tw.dur);
      const e = tw.t < 0.5 ? 4 * tw.t ** 3 : 1 - ((-2 * tw.t + 2) ** 3) / 2;
      this.camera.position.lerpVectors(tw.p0, tw.p1, e); this.controls.target.lerpVectors(tw.t0, tw.t1, e);
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
    this.watch(dt);
  }

  updateLabels() {
    const w = this.w, h = this.h, dist = this.camera.position.distanceTo(this.controls.target);
    const pxPerM = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * dist);
    this.labelsEl.classList.toggle('compact', pxPerM * 2.5 < 128);
    for (const T of this.tables) {
      const v = this._v.set(T.x, T.session && T.session.status !== 'conclusa' ? 1.72 : 1.42, T.z).project(this.camera);
      const el = T.labelEl;
      if (v.z > 1 || v.x < -1.15 || v.x > 1.15 || v.y < -1.2 || v.y > 1.2) { el.style.visibility = 'hidden'; continue; }
      el.style.visibility = '';
      el.style.transform = `translate3d(${((v.x + 1) / 2 * w).toFixed(1)}px,${((1 - v.y) / 2 * h).toFixed(1)}px,0) translate(-50%,-100%)`;
      el.style.zIndex = String(Math.round((1 - v.z) * 100000));
    }
  }

  // se il telefono fatica: prima si abbassa la qualità, poi si suggerisce l'elenco
  watch(dt) {
    this.frameMs.push(dt * 1000);
    if (this.frameMs.length < 120) return;
    const avg = this.frameMs.reduce((a, b) => a + b, 0) / this.frameMs.length; this.frameMs = [];
    if (avg > 42 && this.quality === 'high') this.setQuality('low');
    else if (avg > 55 && !this.slowTold) { this.slowTold = true; this.onSlow(); }
  }

  dispose() {
    this.stop(); this.ro.disconnect(); this.controls.dispose();
    this.tables.forEach(T => { this.clearTable(T); T.labelEl.remove(); });
    this.walkers.forEach(w => disposeAvatar(w.av));
    if (this.room) this.room.dispose();
    this.renderer.dispose();
  }
}
