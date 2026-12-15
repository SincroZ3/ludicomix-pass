// Taverna 3D — anteprima dell'avatar (creatore e miniature). Un piccolo renderer a parte.
import * as THREE from 'three';
import { buildAvatar, disposeAvatar, animateWalk } from './avatar.js';

export class AvatarPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.1;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    this.scene.add(new THREE.HemisphereLight(0xffe8c8, 0x4a3020, 1.5));
    const key = new THREE.DirectionalLight(0xffd9a0, 2.2); key.position.set(1.5, 2.5, 3); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xff8a3c, 1.1); rim.position.set(-2, 1.5, -2); this.scene.add(rim);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.06, 20), new THREE.MeshLambertMaterial({ color: 0x5a3a22 }));
    base.position.y = -0.03; this.scene.add(base); this.base = base;
    this.av = null; this.spin = 0.35; this.running = false; this.last = 0; this.phase = 0;
    this.loop = this.loop.bind(this);
  }
  frame(w, h, close) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (close) { this.camera.position.set(0, 0.86, 2.15); this.camera.lookAt(0, 0.78, 0); }
    else { this.camera.position.set(0, 0.95, 3.25); this.camera.lookAt(0, 0.6, 0); }
    this.camera.updateProjectionMatrix();
  }
  setCode(code) {
    if (this.av) disposeAvatar(this.av);
    this.av = buildAvatar(code, {}); this.av.rotation.y = this.spin; this.scene.add(this.av);
    this.render();
  }
  render() { this.renderer.render(this.scene, this.camera); }
  // miniatura (solo testa e spalle) come immagine
  snapshot(code, size = 96) {
    const keep = this.av ? this.av.userData.code : null, w = this.canvas.width, h = this.canvas.height, pr = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1); this.frame(size, size, true); this.base.visible = false;
    const spin = this.spin; this.spin = 0.3; this.setCode(code);
    const url = this.canvas.toDataURL('image/png');
    this.spin = spin; this.base.visible = true; this.renderer.setPixelRatio(pr); this.frame(w / pr, h / pr, false);
    if (keep) this.setCode(keep);
    return url;
  }
  start() { if (this.running) return; this.running = true; this.last = performance.now(); requestAnimationFrame(this.loop); }
  stop() { this.running = false; }
  loop() {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, 0.1); this.last = now;
    if (this.av) { if (!this.still) { this.spin += dt * 0.6; this.phase += dt * 5; animateWalk(this.av, this.phase, dt); } this.av.rotation.y = this.spin; }
    this.render();
  }
}
