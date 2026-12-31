import * as THREE from 'three';
import { rim } from './debris.js';

/**
 * The cars: "Concept Car" by Giimann (CC BY 4.0), cut into parts by tools/car.py. All stand there as copies of one mesh; one that is hit gets a mesh of its own, which bends, loses parts, and in the end blows up.
 * Everything here is in the frame of the car: x ahead from the middle between the axles, y up from the ground, z to its right; metres.
 */
export const CREDIT = ['汽車:"Concept Car",作者 Giimann,CC BY 4.0,已減面並分出可拆零件', 'sketchfab.com/3d-models/concept-car-fdc80c7005cd42cd935048a148fabfdc'];
/** How much each part takes before it comes off, in blows of an ordinary sword. A wheel first loses its air. Seats go only in the blast. */
const HOLD = { hood: 1.9, trunk: 2.1, door: 1.8, bumper: 1.6, roof: 2.4, mirror: .6, lamp: .5, wheel: 2.6 }, FLAT = .9;
/** Blows that would wreck a car altogether; and the share of that at which it steams, burns and blows up. */
export const FULL = 10, STAGES = { steam: .25, smoke: .5, blast: .8 };
export const AXLE = 1.225, R = .30, PAINT = [.88, .24, .015, .14];
const TONE = .55, DEEP = .27, SOFT = { damp: 3.2, stiff: 95 };      // how bright the model's colours are taken; deepest dent in metres; how the springs settle
/** Collision boxes: middle along the car, bottom and top, half length, half width: body and cabin. */
const SOLID = [[.01, .04, .76, 2.2, 1.12], [-.28, .76, 1.12, .82, .82]];
/** Where the scene was built with other cars (tools/blender/assets.py), told apart by half the length of their lower collision box: middle of that box from the middle between the axles. */
const FORMER = [[2.32, -.065], [2.275, -.04], [2.655, -.15]];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), any = (a, b) => a + Math.random() * (b - a);
const holdOf = part => HOLD[Object.keys(HOLD).find(k => part.startsWith(k))] ?? Infinity;

/** Puts this car's collision boxes where the scene had those of its former cars; returns the places: { x, z, yaw }. Call before anything uses map.boxes. */
export function placeCars(map) {
  const spots = []; for (let i = 0; i < map.boxes.length; i++) {
    const [x, y, z, hx, hy, hz, yaw] = map.boxes[i], was = FORMER.find(f => Math.abs(f[0] - hx) < .012); if (!was || Math.abs(hz - .93) > .001) continue; const c = Math.cos(yaw), s = Math.sin(yaw), ox = x - c * was[1], oz = z + s * was[1], ground = y - hy - .2; spots.push({ x: ox, z: oz, yaw, i });
    SOLID.forEach(([m, low, top, l, w], k) => { map.boxes[i + k] = [ox + c * m, ground + (low + top) / 2, oz - s * m, l, (top - low) / 2, w, yaw]; });
  } return spots;
}

/** The mesh all cars share, and which part each of its corners and triangles belongs to. */
export class Model {
  constructor(scene) {
    const place = [], normal = [], paint = [], index = [], parts = this.parts = {}; this.owner = []; scene.updateMatrixWorld(true); const list = []; scene.traverse(o => { if (o.isMesh) list.push(o); });
    for (const o of list.sort((a, b) => a.name < b.name ? -1 : 1)) {
      const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, ix = g.index; if (o.name === 'far') { this.far = g; g.setAttribute('aCol', new THREE.BufferAttribute(Float32Array.from({ length: c.count * 4 }, (_, i) => c.getComponent(i >> 2, i & 3) * ((i & 3) < 3 ? TONE : 1)), 4)); g.deleteAttribute('color'); continue; }
      const from = place.length / 3, first = index.length, box = new THREE.Box3(), v = V(); for (let i = 0; i < p.count; i++) { place.push(p.getX(i), p.getY(i), p.getZ(i)); normal.push(n.getX(i), n.getY(i), n.getZ(i)); paint.push(c.getX(i) * TONE, c.getY(i) * TONE, c.getZ(i) * TONE, c.getW(i)); box.expandByPoint(v.fromBufferAttribute(p, i)); }
      for (let i = 0; i < ix.count; i++) index.push(from + ix.getX(i)); for (let i = 0; i < ix.count / 3; i++) this.owner.push(o.name); parts[o.name] = { from, to: from + p.count, first, last: index.length, box };
    }
    this.place = new Float32Array(place); this.normal = new Float32Array(normal); this.paint = new Float32Array(paint); this.index = new Uint32Array(index); this.count = place.length / 3;
    // Corners in one place that face much the same way are bent as one
    const groups = new Map(); this.same = new Int32Array(this.count); this.bends = 0; for (let i = 0; i < this.count; i++) { const [x, y, z] = this.place.subarray(i * 3), [a, b, c] = this.normal.subarray(i * 3), key = Math.round(x * 2000) + ',' + Math.round(y * 2000) + ',' + Math.round(z * 2000), l = groups.get(key) || groups.set(key, []).get(key); let g = l.find(q => q[1] * a + q[2] * b + q[3] * c > .72); if (!g) l.push(g = [this.bends++, a, b, c]); this.same[i] = g[0]; }
    this.cells = new Map(); const C = this.cell = .2, p = this.place; for (let t = 0; t < index.length / 3; t++) { const c = [0, 1, 2].map(j => index[t * 3 + j] * 3), x = c.map(i => p[i]), z = c.map(i => p[i + 2]); for (let u = Math.floor(Math.min(...x) / C); u <= Math.floor(Math.max(...x) / C); u++) for (let v = Math.floor(Math.min(...z) / C); v <= Math.floor(Math.max(...z) / C); v++) { const k = u * 4096 + v, l = this.cells.get(k); if (l) l.push(t); else this.cells.set(k, [t]); } }
    this.seen = new Uint32Array(index.length / 3); this.turn = 0; this.a = V(); this.b = V(); this.c = V(); this.at = V();
  }

  /** What a line meets first, leaving out the parts in `gone`. The shape is that of the whole car: dents are reckoned from there. */
  cast(ray, from, to, best, gone) {
    const { a, b, c, at, cell: C, place: p, index: ix, seen } = this, turn = ++this.turn; let hit = null;
    for (let u = Math.floor(Math.min(from.x, to.x) / C); u <= Math.floor(Math.max(from.x, to.x) / C); u++) for (let v = Math.floor(Math.min(from.z, to.z) / C); v <= Math.floor(Math.max(from.z, to.z) / C); v++) for (const t of this.cells.get(u * 4096 + v) || []) {
      if (seen[t] === turn) continue; seen[t] = turn; if (gone.has(this.owner[t])) continue; a.fromArray(p, ix[t * 3] * 3); b.fromArray(p, ix[t * 3 + 1] * 3); c.fromArray(p, ix[t * 3 + 2] * 3); if (!ray.intersectTriangle(a, b, c, false, at)) continue; const d = at.distanceTo(from); if (d >= best) continue;
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); best = d; hit = { d, normal: n.dot(ray.direction) > 0 ? n.negate() : n, kind: 'car', part: this.owner[t] };
    } return hit;
  }
}

export class Car {
  /** all: the Wrecks, or whatever takes what falls off; root: the car's frame in the world. */
  constructor(all, model, root) { Object.assign(this, { all, model, root, harm: 0, gone: new Set(), hold: {}, dents: [], tilt: V(), speed: V(), rest: V(), corners: [0, 0, 0, 0], smoke: 0, awake: false, broken: false, hop: null }); this.shape = { cast: (ray, a, b, best) => model.cast(ray, a, b, best, this.gone) }; }

  /** Damage, 0 to 1. */
  get wear() { return Math.min(1, this.harm / FULL); }

  /** From now on it has a mesh of its own. */
  wake() {
    if (this.awake) return; this.awake = true; const { model: m, all } = this; Object.assign(this, { place: m.place.slice(), normal: m.normal.slice(), paint: m.paint.slice(), push: new Float32Array(m.count * 3), hurt: new Float32Array(m.count), touched: new Uint8Array(m.count), sums: new Float32Array(m.bends * 3) });
    const g = this.geometry = new THREE.BufferGeometry(); for (const [name, a, n] of [['position', this.place, 3], ['normal', this.normal, 3], ['aCol', this.paint, 4], ['aHurt', this.hurt, 1]]) g.setAttribute(name, new THREE.BufferAttribute(a, n)); g.boundingSphere = new THREE.Sphere(V(0, .8, 0), 3.6); this.body = new THREE.Mesh(g, all.fixed); this.root.add(this.body);
    this.wheels = [0, 1, 2, 3].map(() => { const w = new THREE.BufferGeometry(); for (const a in g.attributes) w.setAttribute(a, g.attributes[a]); w.boundingSphere = g.boundingSphere; const o = new THREE.Mesh(w, all.fixed); this.root.add(o); return o; }); this.scars = new Scars(all.fixed); this.body.add(this.scars.mesh); this.list(); this.root.updateMatrixWorld(true);
  }

  /** Tell the meshes which triangles are still there. */
  list() {
    const { model: m } = this, of = keep => { const l = Object.entries(m.parts).filter(([p]) => !this.gone.has(p) && keep(p)).map(([, q]) => m.index.subarray(q.first, q.last)), out = new Uint32Array(l.reduce((s, a) => s + a.length, 0)); let at = 0; for (const a of l) { out.set(a, at); at += a.length; } return new THREE.BufferAttribute(out, 1); };
    this.geometry.setIndex(of(p => !p.startsWith('wheel'))); this.wheels.forEach((w, i) => { w.geometry.setIndex(of(p => p === 'wheel' + i)); });
  }

  /** A blow at `point` (as on the whole car), pushing towards `dir`. */
  strike(point, normal, dir, power, part) {
    const { all, model: m } = this; this.wake(); const out = this.root.localToWorld(point.clone()), away = normal.clone().transformDirection(this.root.matrixWorld), wheel = part.startsWith('wheel');
    if (!wheel) this.dent(point, dir, .34 + .14 * power, .06 + .06 * power); if (!this.broken) this.harm += power;
    for (const [p, { box }] of Object.entries(m.parts)) { if (this.gone.has(p) || holdOf(p) === Infinity) continue; const d = box.distanceToPoint(point), share = p === part ? 1 : d < .7 ? (1 - d / .7) * (p.startsWith('lamp') ? .5 : .42) : 0; if (share) this.weaken(p, share * power, point, dir, power); }
    // Springs: the body gives way to the blow and swings back
    const lever = clamp((point.y - .2) / .7, .2, 1.2); this.speed.x += dir.z * lever * .42 * power; this.speed.z -= dir.x * lever * .26 * power; this.speed.y += dir.y * .30 * power; this.speed.x += dir.y * -point.z * .25 * power; this.speed.z += dir.y * point.x * .12 * power; this.restless = true;
    all.flakes(out, away, power, this.broken ? [.03, .028, .027, .04] : PAINT); if (!wheel) all.dirt(this, power); if (!this.broken && this.wear >= STAGES.blast) this.explode();
  }

  weaken(part, amount, point, dir, power) { const before = this.hold[part] || 0, now = this.hold[part] = before + amount; if (part.startsWith('wheel') && before < FLAT && now >= FLAT) this.flatten(+part[5]); if (now >= holdOf(part)) this.lose(part, point, dir, power); }

  flatten(i) { if (this.corners[i]) return; this.corners[i] = -.045; const w = this.wheels[i]; w.scale.set(1, .87, 1); this.settle(); const at = this.root.localToWorld(V(i < 2 ? AXLE : -AXLE, .1, i % 2 ? 1.05 : -1.05)); for (let k = 0; k < 4; k++) this.all.smoke.puff('dust', at, V(any(-1, 1), any(.1, .6), any(-1, 1)), .6); }

  /** Where the body comes to rest on what is left of its wheels: a plane through its four corners. */
  settle() { const [a, b, c, d] = this.corners; this.rest.set((a + c - b - d) / 2 / 2, (a + b + c + d) / 4, (a + b - c - d) / 2 / (2 * AXLE)); this.restless = true; }

  /** A part comes off: lamps in splinters, everything else in one piece. blast: thrown by the explosion. */
  lose(part, point, dir, power, blast = 0) {
    if (this.gone.has(part)) return; const { all, model: m } = this, box = m.parts[part].box, middle = box.getCenter(V()), size = box.getSize(V()), end = Math.abs(middle.x) > 1.6 && size.z > 1, out = V(end ? Math.sign(middle.x) : 0, .2, end ? 0 : Math.sign(middle.z)); if (/hood|roof|trunk|seat/.test(part)) out.set(middle.x * .25, 1, middle.z * .3); out.normalize();
    const world = p => this.body.localToWorld(p.clone()), way = out.clone().multiplyScalar(.75).addScaledVector(dir, .6).transformDirection(this.root.matrixWorld), within = () => world(V(any(box.min.x, box.max.x), any(box.min.y, box.max.y), any(box.min.z, box.max.z)));
    if (part.startsWith('lamp')) { this.gone.add(part); for (let i = 0; i < 20; i += 4) all.debris.scatter(4, within(), way, any(1, 3), [.01, .05], part[4] === 'B' ? [.8, .02, .02, .1] : [.75, .8, .8, .3], { flat: .3, spread: .7, around: .06 }); this.list(); return; }
    const wheel = part.startsWith('wheel') ? +part[5] : -1, holder = wheel < 0 ? this.body : this.wheels[wheel]; holder.updateWorldMatrix(true, false); const pos = holder.localToWorld(middle.clone()), turn = holder.getWorldQuaternion(new THREE.Quaternion()), mesh = this.piece(part, middle), half = size.toArray().map(v => v / 2), points = wheel < 0 ? mesh.userData.points : rim(R, half[2] * .9);
    this.gone.add(part); this.scars.lose(part); if (wheel >= 0) { this.corners[wheel] = -.16; this.settle(); this.wheels[wheel].visible = false; }
    const v = way.clone().multiplyScalar(any(1.3, 2.1) + .5 * power), spin = V(any(-1, 1), any(-1, 1), any(-1, 1)).multiplyScalar(wheel < 0 ? 2.2 : 1); v.y += any(.7, 1.4) + (part === 'hood' ? 1.6 : 0);
    if (blast) { const c = middle.clone().sub(V(0, .1, 0)); c.y *= .6; c.normalize().transformDirection(this.root.matrixWorld); v.copy(c).multiplyScalar(any(4, 8) * blast); v.y = any(4.5, 9) * blast; spin.set(any(-9, 9), any(-6, 6), any(-9, 9)); } else spin.addScaledVector(point.clone().sub(middle).cross(dir).transformDirection(this.root.matrixWorld), 1.5 + power);
    const b = all.debris.panel(mesh, points, half, pos.addScaledVector(way, .05), turn, v, spin); b.rolls = wheel >= 0; this.list(); if (blast) return;
    for (let i = 0; i < 3 + power * 2; i++) all.debris.shard(within(), way.clone().multiplyScalar(any(1, 3)).add(V(any(-1, 1), any(.5, 2.4), any(-1, 1))), any(.05, .2), wheel < 0 && Math.random() < .7 ? PAINT : [.10, .10, .105, .12]); all.debris.scatter(10, pos, way, 2.4, [.008, .04], [.09, .09, .095, .15], { around: .3 });
  }

  /** A part as a mesh of its own, as bent as it is now, with its middle at the origin. */
  piece(part, middle) {
    const { from, to, first, last } = this.model.parts[part], g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', this.place, 3], ['normal', this.normal, 3], ['aCol', this.paint, 4], ['aHurt', this.hurt, 1]]) g.setAttribute(k, new THREE.BufferAttribute(a.slice(from * n, to * n), n)); g.setIndex(new THREE.BufferAttribute(this.model.index.slice(first, last).map(i => i - from), 1));
    g.translate(-middle.x, -middle.y, -middle.z); g.computeBoundingSphere(); const m = new THREE.Mesh(g, this.all.loose), p = g.attributes.position, dirs = []; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) dirs.push([x, y, z]); const best = dirs.map(() => [-Infinity, 0]);
    for (let i = 0; i < p.count; i++) dirs.forEach(([x, y, z], k) => { const d = p.getX(i) * x + p.getY(i) * y + p.getZ(i) * z; if (d > best[k][0]) best[k] = [d, i]; }); m.userData.points = [...new Set(best.map(b => b[1]))].map(i => V().fromBufferAttribute(p, i)).filter((q, i, l) => l.findIndex(o => o.distanceTo(q) < .03) === i); return m;
  }

  /** It blows up: everything that can come off flies, the rest is thrown up, burnt and bent, and falls back on its belly. */
  explode() {
    this.broken = true; const { paint, hurt, model: m } = this; for (const q of Object.values(m.parts)) { const k = any(.05, .22); for (let i = q.from; i < q.to; i++) { const f = k * (.6 + .4 * Math.sin(m.place[i * 3] * 9 + m.place[i * 3 + 2] * 7)); for (let j = 0; j < 3; j++) paint[i * 4 + j] = paint[i * 4 + j] * f + .012; paint[i * 4 + 3] = .035; hurt[i] = Math.min(hurt[i], .3); } } this.geometry.attributes.aCol.needsUpdate = true;
    for (let i = 0; i < 5; i++) this.dent(V(any(-1.5, 1.5), any(.2, .8), any(-.8, .8)), V(any(-.6, .6), 1, any(-.6, .6)), any(.6, 1), any(.12, .24), 0);
    for (const p of Object.keys(m.parts)) if (p !== 'shell' && !this.gone.has(p)) this.lose(p, V(), V(0, 1, 0), 1, any(.7, 1.1)); this.corners.fill(-.2); this.settle(); this.hop = { y: 0, v: 4.6, roll: any(-1, 1) * 1.3, pitch: any(-1, 1) * .8 }; this.all.blast(this);
  }

  /** Bend everything near c towards d: radius r, depth in metres. Works on the shape of the whole car, so what touches bends together. */
  dent(c, d, r, depth, bare = .75) {
    const { push, place, hurt, touched, model: { place: still, count } } = this, dent = { c: c.clone(), d: d.clone().normalize(), r, depth, a: any(0, 6), b: any(0, 6) }; this.dents.push(dent); const o = [0, 0, 0];
    for (let i = 0; i < count; i++) { const k = i * 3, w = bend(dent, still[k], still[k + 1], still[k + 2], o); if (!w) continue; for (let j = 0; j < 3; j++) push[k + j] += o[j]; const l = Math.hypot(push[k], push[k + 1], push[k + 2]), s = l > DEEP ? DEEP / l : 1; for (let j = 0; j < 3; j++) { push[k + j] *= s; place[k + j] = still[k + j] + push[k + j]; } hurt[i] = Math.min(1, hurt[i] + w * w * bare); touched[i] = 1; }
    this.shade(); this.scars.follow(this); for (const k of ['position', 'normal', 'aHurt']) this.geometry.attributes[k].needsUpdate = true;
  }

  /** New normals wherever the metal moved. */
  shade() {
    const { place: p, normal, touched, sums: sum, model: { same, count, index: ix, normal: first } } = this; sum.fill(0);
    for (let t = 0; t < ix.length; t += 3) { const i = ix[t], j = ix[t + 1], k = ix[t + 2]; if (!(touched[i] | touched[j] | touched[k])) continue; const a = i * 3, b = j * 3, c = k * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [i, j, k]) { const g = same[q] * 3; sum[g] += x; sum[g + 1] += y; sum[g + 2] += z; } }
    for (let i = 0; i < count; i++) if (touched[i]) { const g = same[i] * 3, k = i * 3, l = Math.hypot(sum[g], sum[g + 1], sum[g + 2]); if (l > 1e-10) { const s = sum[g] * first[k] + sum[g + 1] * first[k + 1] + sum[g + 2] * first[k + 2] < -.6 * l ? -1 / l : 1 / l; for (let m = 0; m < 3; m++) normal[k + m] = sum[g + m] * s; } }
  }

  update(dt) {
    if (!this.awake || !this.restless && !this.hop) return; const { tilt, speed, rest, hop } = this, n = Math.max(1, Math.ceil(dt / .008)), h = dt / n;
    for (let i = 0; i < n; i++) {
      if (hop && this.hop) { hop.v -= 9.81 * h; hop.y += hop.v * h; tilt.x += hop.roll * h; tilt.z += hop.pitch * h; if (hop.y <= 0 && hop.v < 0) { speed.set(hop.roll * .5, hop.v * .35, hop.pitch * .5); this.hop = null; this.all.land(this, -hop.v); } continue; }
      for (const k of ['x', 'y', 'z']) { speed[k] += ((rest[k] - tilt[k]) * SOFT.stiff - speed[k] * SOFT.damp * (this.broken ? 2.5 : 1)) * h; tilt[k] += speed[k] * h; } tilt.x = clamp(tilt.x, -.8, .8); tilt.z = clamp(tilt.z, -.5, .5); tilt.y = clamp(tilt.y, -.24, .08);
    }
    this.body.rotation.set(tilt.x, 0, tilt.z); this.body.position.y = tilt.y + (this.hop?.y || 0); if (!this.hop && speed.lengthSq() < 1e-6 && tilt.distanceToSquared(rest) < 1e-7) this.restless = false;
  }
}

/** How a dent moves the place x, y, z, into o; returns how close to its middle that is, 0 to 1. Folds run through the metal, stronger towards the rim. */
function bend({ c, d, r, depth, a, b }, x, y, z, o) {
  const X = x - c.x, Y = y - c.y, Z = z - c.z, q = (X * X + Y * Y + Z * Z) / (r * r); if (q >= 1) return 0; const w = (1 - q) ** 2, f = Math.sin(x * 23 + a + Math.sin(y * 17 + b) * 1.3) * Math.sin(y * 21 + z * 19 + b), g = Math.sin((x + z) * 41 + b) * Math.sin(y * 37 + a), s = depth * w * (1 + .42 * f + .18 * g), t = depth * w * Math.sqrt(q) * .28;
  o[0] = d.x * s + t * g; o[1] = d.y * s + t * f; o[2] = d.z * s - t * g; return w;
}

/** Gashes that blades leave in the sheet metal: narrow bands with bright, torn edges and a dark middle. */
class Scars {
  constructor(material, most = 700) {
    this.most = most; this.n = 0; this.still = new Float32Array(most * 9); this.parts = []; const g = this.geometry = new THREE.BufferGeometry(), paint = new Float32Array(most * 12), ix = [];
    for (let i = 0; i < most; i++) for (let j = 0; j < 3; j++) paint.set(j === 1 ? [.006, .006, .007, .01] : [.42, .42, .43, .34], (i * 3 + j) * 4); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(most * 9), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(most * 9), 3)); g.setAttribute('aCol', new THREE.BufferAttribute(paint, 4)); g.setAttribute('aHurt', new THREE.BufferAttribute(new Float32Array(most * 3), 1));
    this.index = new THREE.BufferAttribute(new Uint32Array(most * 12), 1); g.setIndex(this.index); g.setDrawRange(0, 0); this.drawn = 0; const m = this.mesh = new THREE.Mesh(g, material); m.frustumCulled = false;
  }

  /** The blade is at `point` now; it goes on from the last place unless that belongs to another cut. */
  add(car, point, normal, part, fresh) {
    if (this.n >= this.most - 1 || /^(wheel|lamp|seat)/.test(part)) { this.last = null; return; } const last = !fresh && this.last && this.last.part === part ? this.last : null; if (last && last.point.distanceTo(point) < .02) return; const joined = last && last.point.distanceTo(point) < .30;
    if (!joined) { this.last = { point: point.clone(), normal: normal.clone(), part, i: -1 }; return; }
    const dir = point.clone().sub(last.point).normalize(), row = (p, n, w) => { const i = this.n++, s = dir.clone().cross(n).normalize(); this.parts[i] = part; for (let j = 0; j < 3; j++) { const at = p.clone().addScaledVector(s, (j - 1) * w).addScaledVector(n, j === 1 ? .003 : .006); at.toArray(this.still, (i * 3 + j) * 3); n.toArray(this.geometry.attributes.normal.array, (i * 3 + j) * 3); } return i; };
    if (last.i < 0) last.i = row(last.point, last.normal, .003); const i = row(point, normal, any(.007, .013)), a = last.i * 3, b = i * 3; for (let j = 0; j < 2; j++) { this.index.array.set([a + j, b + j, b + j + 1, a + j, b + j + 1, a + j + 1], this.drawn); this.drawn += 6; }
    this.geometry.setDrawRange(0, this.drawn); this.index.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true; this.follow(car); this.last = { point: point.clone(), normal: normal.clone(), part, i };
  }

  /** Bend them with the car. */
  follow(car) { const p = this.geometry.attributes.position.array, s = this.still, o = [0, 0, 0]; for (let i = 0; i < this.n * 3; i++) { const k = i * 3, m = [0, 0, 0]; if (car.gone.has(this.parts[Math.floor(i / 3)])) { p[k] = p[k + 1] = p[k + 2] = 0; continue; } for (const d of car.dents) if (bend(d, s[k], s[k + 1], s[k + 2], o)) for (let j = 0; j < 3; j++) m[j] += o[j]; const l = Math.hypot(...m), f = l > DEEP ? DEEP / l : 1; for (let j = 0; j < 3; j++) p[k + j] = s[k + j] + m[j] * f; } this.geometry.attributes.position.needsUpdate = true; }
  lose(part) { if (this.last?.part === part) this.last = null; const p = this.geometry.attributes.position.array; for (let i = 0; i < this.n; i++) if (this.parts[i] === part) p.fill(0, i * 9, i * 9 + 9); this.geometry.attributes.position.needsUpdate = true; }
}

/** The cars of the scene, at their places on the ground. */
export function findCars(all, model, spots, map, field) {
  return spots.map(({ x, z, yaw }) => {
    const e = 1.2, up = V(field.at(x - e, z) - field.at(x + e, z), 2 * e, field.at(x, z - e) - field.at(x, z + e)).normalize(), f = V(Math.cos(yaw), 0, -Math.sin(yaw)), root = new THREE.Group(); f.addScaledVector(up, -f.dot(up)).normalize(); const road = map.road.some(([a, , b], i) => { const [c, , d] = map.road[i + 1] || [a, 0, b], l = (c - a) ** 2 + (d - b) ** 2 || 1, t = clamp(((x - a) * (c - a) + (z - b) * (d - b)) / l, 0, 1); return Math.hypot(x - a - (c - a) * t, z - b - (d - b) * t) < 3.4; });
    root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, up, f.clone().cross(up))); root.position.set(x, field.at(x, z) + (road ? .045 : .01), z); root.updateMatrixWorld(true); return new Car(all, model, root);
  });
}
