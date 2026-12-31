import * as THREE from 'three';
import { setFold, gentle } from './models/fold.js';

const SCAN = .95, SWAY = .5, ACCENT = '#6fd3ff';      // seconds for the scan to build a weapon, how far it turns by itself (radians), colour of light and lines (the page uses --accent in arsenal.css)
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ease = x => 1 - (1 - x) ** 3;
const POSE = (() => { const y = V(-.95, .31, 0).normalize(), x = V(0, 0, -1); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))); })();      // blade to the upper left, edge down
const glow = (opacity, extra) => new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, ...extra });
const el = (tag, cls, text, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; parent?.append(e); return e; };

/** Weapon selection. The game stands still while it is open; `snapshot` draws one frame of it to put behind the weapon. */
export class Arsenal {
  constructor(renderer, weapon, player, snapshot) {
    Object.assign(this, { renderer, weapon, player, snapshot }); this.open = false; this.index = 0; this.time = 0; this.yaw = this.pitch = 0; this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.build(); this.page(); this.bind(); this.resize(); renderer.compile(this.scene, this.camera);
  }

  build() {
    const scene = this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(26, 1, .1, 20); scene.environment = this.weapon.environment; scene.environmentIntensity = .75;
    const key = new THREE.DirectionalLight('#ffffff', 1.9), rim = new THREE.DirectionalLight(ACCENT, 2.2); key.position.set(-1, 2, 3); rim.position.set(2, .6, -2.5); scene.add(key, rim);
    this.back = document.createElement('canvas'); this.back.width = 480; this.back.height = 270; scene.background = new THREE.CanvasTexture(this.back); scene.background.colorSpace = THREE.SRGBColorSpace;
    this.renderer.localClippingEnabled = true; this.solidCut = new THREE.Plane(); this.wireCut = new THREE.Plane(); this.turn = new THREE.Group(); scene.add(this.turn);
    const wire = glow(.16, { wireframe: true, clippingPlanes: [this.wireCut] });
    this.shows = this.weapon.arms.map(({ root, box, info, folds: folding }) => {
      // Shares geometry and textures with the weapon in the hand; only materials are copied, to be cut by the scan
      const group = new THREE.Group(), solid = new THREE.Group(), ghost = new THREE.Group(), copies = new Map(), centre = box.getCenter(V());
      root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), folds = [];
      const walk = o => { if (o.isMesh) { const m = o.material; if (!copies.has(m)) { const c = m.clone(); c.clippingPlanes = [this.solidCut]; copies.set(m, c); } for (const [g, mat] of o.userData.ink || o.userData.dense ? [[solid, copies.get(m)]] : [[solid, copies.get(m)], [ghost, wire]]) { const c = new THREE.Mesh(o.geometry, mat); inv.clone().multiply(o.matrixWorld).decompose(c.position, c.quaternion, c.scale); c.frustumCulled = false; g.add(c); if (folding?.includes(o)) folds.push(c); } } o.children.forEach(walk); };
      walk(root); for (const g of [solid, ghost]) { g.position.copy(centre).negate(); group.add(g); } group.quaternion.copy(POSE); group.visible = false; this.turn.add(group);
      const size = box.getSize(V()), fit = Math.min(1, 1.12 / size.y); group.scale.setScalar(fit);      // long weapons are shown smaller, to stay between the panels
      return { info, group, ghost, box, centre, fit, folds: folding && folds, opened: 0, goal: 0, wide: Math.max(1, Math.max(size.x, size.z) / 2 * fit / .16) };
    });
    // The bright ring that travels along the blade
    this.ring = new THREE.Mesh(new THREE.RingGeometry(.17, .176, 64), glow(.95)); this.ring.add(new THREE.Mesh(new THREE.CircleGeometry(.17, 64), glow(.09))); scene.add(this.ring);
    // Projector under the weapon
    const pad = this.pad = new THREE.Group(); pad.position.y = -.36; pad.rotation.x = -Math.PI / 2; scene.add(pad); const ring = (r, w, o, parts = 1, fill = 1) => { const g = new THREE.Group(); for (let i = 0; i < parts; i++) g.add(new THREE.Mesh(new THREE.RingGeometry(r, r + w, 96, 1, i / parts * Math.PI * 2, Math.PI * 2 / parts * fill), glow(o))); pad.add(g); return g; };
    ring(.36, .003, .8); this.dial = ring(.41, .02, .32, 48, .3); this.arcs = ring(.47, .006, .7, 3, .55); ring(.6, .002, .35);
  }

  page() {
    const root = this.dom = el('section', 'arsenal'); root.hidden = true; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', '武器庫'); document.body.append(root);
    const head = el('header', '', '', root); el('h1', '', '武器庫', head); const close = el('button', 'close', '關閉', head); el('kbd', '', 'P', close); close.onclick = () => this.toggle(false);
    const list = el('nav', '', '', root); list.setAttribute('aria-label', '武器');
    this.cards = this.shows.map(({ info }, i) => { const b = el('button', 'card', '', list); el('kbd', '', String(i + 1), b); const t = el('span', 'names', '', b); el('strong', '', info.name, t); el('small', '', info.shape, t); el('em', '', '使用中', b); b.onclick = () => this.index === i ? this.confirm() : this.select(i); return b; });
    const data = this.data = el('article', '', '', root); data.setAttribute('aria-live', 'polite'); this.latin = el('p', 'latin', '', data); this.title = el('h2', '', '', data); this.text = el('p', 'text', '', data); const dl = el('dl', '', '', data);
    this.rows = ['全長', '最寬處', '材質', '招式'].map(n => { el('dt', '', n, dl); return el('dd', '', '', dl); }); this.take = el('button', 'take', '', data); this.takeText = el('span', '', '', this.take); el('kbd', '', 'Enter', this.take); this.take.onclick = () => this.confirm(); this.flip = el('button', 'flip', '', data); this.flipText = el('span', '', '', this.flip); el('kbd', '', 'F', this.flip); this.flip.onclick = () => this.fold();
    this.shows.forEach(s => { const z = s.box.getSize(V()); s.data = [`${Math.round(z.y * 100)} 公分`, `${s.info.width} 公分`, s.info.material, '三段連續斬']; });
  }

  bind() {
    // Runs before the game's own key handlers and keeps keys from them while open. event.code works with a Chinese input method active.
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyP') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this.toggle(); return; }
      if (!this.open) return; e.stopImmediatePropagation(); if (e.code === 'Tab') return;
      const n = this.shows.length, press = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space', digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (press && e.target.closest?.('.arsenal button')) return;      // the focused button handles it
      const step = { ArrowUp: -1, ArrowLeft: -1, KeyW: -1, KeyA: -1, ArrowDown: 1, ArrowRight: 1, KeyS: 1, KeyD: 1 }[e.code];
      if (step) this.select((this.index + step + n) % n); else if (digit && digit[1] <= n) this.select(digit[1] - 1); else if (press) { if (!e.repeat) this.confirm(); } else if (e.code === 'KeyF') { if (!e.repeat) this.fold(); } else if (e.code === 'Escape') this.toggle(false); else return;
      e.preventDefault();
    }, true);
    let drag = false; this.dom.addEventListener('pointerdown', e => { drag = !e.target.closest('button, article'); if (drag) this.dom.setPointerCapture(e.pointerId); });
    this.dom.addEventListener('pointermove', e => { if (!drag) return; this.yaw += e.movementX * .008; this.pitch = clamp(this.pitch + e.movementY * .006, -1.1, 1.1); });
    for (const n of ['pointerup', 'pointercancel']) this.dom.addEventListener(n, () => { drag = false; });
  }

  toggle(open = !this.open) {
    if (open === this.open) return; this.open = open; const { player, renderer } = this;
    if (open) {
      player.keys.clear(); this.locked = document.pointerLockElement === player.dom; if (this.locked) document.exitPointerLock();
      this.snapshot(); const c = this.back.getContext('2d'), { width: w, height: h } = this.back; c.filter = 'blur(5px) saturate(.6)'; c.drawImage(renderer.domElement, -10, -10, w + 20, h + 20); c.filter = 'none';
      c.fillStyle = 'rgba(5,13,20,.74)'; c.fillRect(0, 0, w, h); const g = c.createRadialGradient(w / 2, h * .55, 0, w / 2, h * .55, w * .42); g.addColorStop(0, 'rgba(56,128,168,.30)'); g.addColorStop(1, 'rgba(56,128,168,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); this.scene.background.needsUpdate = true;
      this.select(this.weapon.arms.indexOf(this.weapon.held), true);
    } else if (this.locked) player.dom.requestPointerLock()?.catch?.(() => {});      // refused: the next click on the picture captures the mouse
    this.dom.hidden = !open; document.body.classList.toggle('choosing', open); if (!open) document.activeElement?.blur?.();
  }

  select(i, again) {
    if (i === this.index && !again) return; this.index = i; this.scan = this.calm.matches ? 1 : 0; this.time = 0; this.yaw = this.pitch = 0;
    const s = this.shows[i], held = this.weapon.held.info.id; this.shows.forEach(o => { o.group.visible = o === s; });
    this.cards.forEach((c, k) => { c.setAttribute('aria-pressed', k === i); c.classList.toggle('held', this.shows[k].info.id === held); });
    this.latin.textContent = s.info.latin; this.title.textContent = s.info.name; this.text.textContent = s.info.text; s.data.forEach((t, k) => { this.rows[k].textContent = t; }); this.takeText.textContent = s.info.id === held ? '繼續使用' : '裝備';
    this.flip.hidden = !s.folds; if (s.folds) { s.goal = s.opened = 0; setFold(s.folds, 0); this.flipText.textContent = '開傘'; }
    this.data.classList.remove('in'); void this.data.offsetWidth; this.data.classList.add('in');
  }

  /** Try opening and closing here; the weapon in the hand is not touched. */
  fold() { const s = this.shows[this.index]; if (!s.folds) return; s.goal = 1 - s.goal; this.flipText.textContent = s.goal ? '收傘' : '開傘'; }

  confirm() { this.weapon.equip(this.shows[this.index].info.id); this.toggle(false); }

  resize() {
    // Fit the weapon and its projector between the two side panels, or above them on a narrow page
    const c = this.camera, narrow = innerWidth < 900, room = narrow ? .94 : 1 - 600 / innerWidth, tall = narrow ? .42 : .8, half = Math.tan(c.fov * Math.PI / 360); c.aspect = innerWidth / innerHeight;
    const d = Math.max(1.16 / (2 * half * c.aspect * room), .95 / (2 * half * tall)); c.position.set(0, .1 * d, d); c.lookAt(0, -.03, 0); c.setViewOffset(innerWidth, innerHeight, 0, narrow ? innerHeight * .24 : 0, innerWidth, innerHeight);
  }

  update(dt) {
    this.time += dt; const still = this.calm.matches, s = this.shows[this.index], { turn, solidCut, wireCut, ring } = this; this.scan = Math.min(1, this.scan + dt / SCAN);
    turn.rotation.set(this.pitch, this.yaw + (still ? 0 : Math.sin(this.time * .55) * SWAY), 0); turn.position.y = still ? 0 : Math.sin(this.time * 1.3) * .008; turn.updateMatrixWorld(true);
    if (!still) { this.dial.rotation.z += dt * .12; this.arcs.rotation.z -= dt * .45; }
    if (s.folds && s.opened !== s.goal) { const d = dt / .5; s.opened = s.opened < s.goal ? Math.min(s.goal, s.opened + d) : Math.max(s.goal, s.opened - d); setFold(s.folds, gentle(s.opened)); }
    // Solid up to the ring, a wire hologram beyond it
    const axis = V(0, 1, 0).transformDirection(s.group.matrixWorld), half = ((s.box.max.y - s.box.min.y) / 2 + .01) * s.fit, at = s.group.getWorldPosition(V()).addScaledVector(axis, (ease(this.scan) * 2 - 1) * half);
    wireCut.setFromNormalAndCoplanarPoint(axis, at); solidCut.copy(wireCut).negate(); s.ghost.visible = ring.visible = this.scan < 1; ring.position.copy(at); ring.scale.setScalar(s.wide); ring.quaternion.setFromUnitVectors(V(0, 0, 1), axis);
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
