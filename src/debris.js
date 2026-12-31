import * as THREE from 'three';
import { LOOKS } from './device.js';

// What comes off a wreck. Panels and shards are rigid bodies that hit the ground with their own corners, so they tumble, slide and come to rest by themselves; chips are too small for that and only bounce.
export const LIMIT = { panels: Math.round(44 * LOOKS.some), shards: 60 * LOOKS.some, chips: 480 * LOOKS.some };
const STEP = 1 / 120, GRAVITY = 9.81, BOUNCE = .22, GRIP = .55, ROAD = .045;      // seconds per step; part of the speed kept in a bounce; friction; how far the asphalt lies over the terrain
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), any = (a, b) => a + Math.random() * (b - a);
const ONE = V(1, 1, 1), HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** Height of what lies under a place: terrain, road, or the top of a box not higher than `top`. */
export class Ground {
  constructor(field, map, col) {
    Object.assign(this, { field, col }); this.road = new Set(); const w = map.roadHalf;
    map.road.forEach(([x, , z], i) => { if (!i) return; const [a, , b] = map.road[i - 1], n = Math.ceil(Math.hypot(x - a, z - b)); for (let k = 0; k <= n; k++) { const px = a + (x - a) * k / n, pz = b + (z - b) * k / n; for (let dx = -Math.floor(w); dx <= w; dx++) for (let dz = -Math.floor(w); dz <= w; dz++) if (Math.hypot(dx, dz) <= w) this.road.add(Math.floor(px + dx) * 4096 + Math.floor(pz + dz)); } });
  }
  at(x, z, top) { const y = this.field.at(x, z) + (this.road.has(Math.floor(x) * 4096 + Math.floor(z)) ? ROAD : 0); return this.col ? Math.max(y, this.col.floor(x, z, .02, top)) : y; }
}

class Body {
  /** points: where it can touch something, from its middle; half: half its size along its own axes. */
  constructor(points, half, show) {
    const [a, b, c] = half.map(v => Math.max(v, .035)); Object.assign(this, { points, half, show, pos: V(), vel: V(), spin: V(), turn: new THREE.Quaternion(), quiet: 0, asleep: false, age: 0, r: Math.max(...half) });
    this.inertia = V(3 / (b * b + c * c), 3 / (a * a + c * c), 3 / (a * a + b * b)); this.thick = Math.min(...half); this.size = Math.cbrt(a * b * c);
  }
}

const q1 = new THREE.Quaternion(), arm = V(), touch = V(), up = V(), side = V(), tmp = V(), spun = V();

export class Debris {
  /** material: for loose things (S.wreck with LOOSE); parent: where everything is shown. */
  constructor(parent, material, ground) {
    Object.assign(this, { parent, material, ground, bodies: [], left: 0, chips: [], next: 0 });
    // Torn sheet metal in three shapes, and one sliver for all the small stuff
    this.torn = [0, 1, 2].map(k => { const g = shard(k), m = new THREE.InstancedMesh(g, material, LIMIT.shards / 3); return this.batch(m, LIMIT.shards / 3, corners(g)); });
    this.bits = this.batch(new THREE.InstancedMesh(sliver(), material, LIMIT.chips), LIMIT.chips);
  }

  batch(mesh, n, points) {
    mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); const paint = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); mesh.geometry.setAttribute('aCol', paint); mesh.geometry.setAttribute('aHurt', new THREE.InstancedBufferAttribute(new Float32Array(n), 1));
    for (let i = 0; i < n; i++) mesh.setMatrixAt(i, HIDDEN); mesh.visible = false; this.parent.add(mesh); return { mesh, paint, points, n, next: 0 };
  }

  /** A part of the car, now on its own: mesh with its middle at the origin. points: see Body. */
  panel(mesh, points, half, pos, turn, vel, spin) {
    const old = this.bodies.filter(b => b.mesh); if (old.length >= LIMIT.panels) this.drop(old[0]); this.parent.add(mesh);
    const b = new Body(points, half, () => { mesh.position.copy(b.pos); mesh.quaternion.copy(b.turn); }); b.mesh = mesh; return this.launch(b, pos, turn, vel, spin);
  }

  /** Torn metal, `size` metres long. */
  shard(pos, vel, size, colour) {
    const t = this.torn[Math.floor(Math.random() * 3)], i = t.next; t.next = (i + 1) % t.n; const old = this.bodies.find(b => b.batch === t && b.slot === i); if (old) this.bodies.splice(this.bodies.indexOf(old), 1);
    const scale = V(size, size, size * any(.6, 1)), points = t.points.map(p => p.clone().multiply(scale)), m = new THREE.Matrix4(); t.paint.setXYZW(i, ...colour); t.paint.needsUpdate = true; t.mesh.geometry.attributes.aHurt.setX(i, any(.2, 1)); t.mesh.geometry.attributes.aHurt.needsUpdate = true; t.mesh.visible = true;
    const b = new Body(points, [size / 2, size * .06, scale.z / 2], () => { t.mesh.setMatrixAt(i, m.compose(b.pos, b.turn, scale)); t.mesh.instanceMatrix.needsUpdate = true; }); b.batch = t; b.slot = i;
    return this.launch(b, pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(any(0, 6), any(0, 6), any(0, 6))), vel, V(any(-14, 14), any(-14, 14), any(-14, 14)));
  }

  launch(b, pos, turn, vel, spin) { b.pos.copy(pos); b.turn.copy(turn); b.vel.copy(vel); b.spin.copy(spin); b.show(); this.bodies.push(b); return b; }
  drop(b) { this.bodies.splice(this.bodies.indexOf(b), 1); b.mesh.removeFromParent(); b.mesh.geometry.dispose(); }

  /** n small bits thrown from a place: size [least, most] in metres, flat: how thin they are. */
  scatter(n, pos, dir, speed, size, colour, { spread = .8, flat = .25, around = .1, life = [9, 18] } = {}) {
    const { bits, chips } = this; bits.mesh.visible = true;
    for (let k = 0; k < n; k++) {
      const i = this.next; this.next = (i + 1) % LIMIT.chips; const s = size[0] + (size[1] - size[0]) * Math.random() ** 2, tone = any(.7, 1.15); bits.paint.setXYZW(i, colour[0] * tone, colour[1] * tone, colour[2] * tone, colour[3]);
      chips[i] = { pos: pos.clone().add(V(any(-1, 1), any(-1, 1), any(-1, 1)).multiplyScalar(around)), vel: dir.clone().add(V(any(-1, 1), any(-.6, 1.1), any(-1, 1)).multiplyScalar(spread)).multiplyScalar(speed * any(.35, 1.1)), scale: V(s, s * flat, s * any(.5, 1)), axis: V(any(-1, 1), any(-1, 1), any(-1, 1)).normalize(), angle: any(0, 6), rate: any(-25, 25), life: any(...life), i };
    }
    bits.paint.needsUpdate = true;
  }

  /** walker: { x, y, z, vx, vz }, somebody who kicks things out of the way. */
  update(dt, walker) {
    this.left = Math.min(this.left + dt, .1); let n = 0; while (this.left >= STEP) { this.left -= STEP; n++; }
    if (walker && n) for (const b of this.bodies) this.kick(b, walker);
    for (let i = 0; i < n; i++) { for (const b of this.bodies) if (!b.asleep) this.step(b); if (i === 0) this.apart(); }
    for (const b of this.bodies) if (!b.asleep || b.moved) { b.show(); b.moved = false; }
    this.fly(dt);
  }

  step(b) {
    const { pos, vel, spin, turn } = b; vel.y -= GRAVITY * STEP; const drag = Math.exp(-STEP * (b.mesh ? .15 : .5)); vel.multiplyScalar(drag); pos.addScaledVector(vel, STEP); b.age += STEP;
    q1.set(spin.x * STEP / 2, spin.y * STEP / 2, spin.z * STEP / 2, 0).multiply(turn); turn.set(turn.x + q1.x, turn.y + q1.y, turn.z + q1.z, turn.w + q1.w).normalize();
    let deep = 0, hits = 0, x0 = 9, x1 = -9, z0 = 9, z1 = -9; const low = pos.y - b.r - .1;
    if (low < this.ground.at(pos.x, pos.z, pos.y + .1)) for (const p of b.points) {
      arm.copy(p).applyQuaternion(turn); touch.copy(pos).add(arm); const h = this.ground.at(touch.x, touch.z, Math.max(touch.y, pos.y) + .06) - touch.y; if (h < -.004) continue;
      hits++; deep = Math.max(deep, h); x0 = Math.min(x0, arm.x); x1 = Math.max(x1, arm.x); z0 = Math.min(z0, arm.z); z1 = Math.max(z1, arm.z); up.set(0, 1, 0); if (h < .3 && !this.flat(touch, h)) { const [gx, gz] = this.ground.field.gradient(touch.x, touch.z); up.set(-gx, 1, -gz).normalize(); }
      tmp.copy(spin).cross(arm).add(vel); const into = tmp.dot(up); if (into >= 0 || h < 0) continue;
      const j = -(1 + (into < -.6 ? BOUNCE : 0)) * into / this.weight(b, arm, up); this.push(b, arm, up, j);
      tmp.copy(spin).cross(arm).add(vel); side.copy(tmp).addScaledVector(up, -tmp.dot(up)); const s = side.length(); if (s > 1e-4) { side.divideScalar(-s); this.push(b, arm, side, Math.min(s / this.weight(b, arm, side), GRIP * j)); }
    }
    if (deep > .003) pos.y += Math.min(deep - .003, .04) * .5;
    const leans = this.walls(b);
    // Only what stands on a broad base may come to rest; a plate on its edge keeps falling
    const firm = hits > 2 && Math.min(x1 - x0, z1 - z0) > b.r * .22 && x0 < .02 && x1 > -.02 && z0 < .02 && z1 > -.02; if (hits && !firm && !leans && !b.rolls && spin.lengthSq() < .3) { spin.x += (Math.random() - .5) * .25; spin.z += (Math.random() - .5) * .25; }
    const calm = Math.exp(-STEP * (hits ? b.rolls ? .8 : firm ? 3 : .4 : .25)); spin.multiplyScalar(calm); if (spin.lengthSq() > 900) spin.setLength(30); if (vel.lengthSq() > 400) vel.setLength(20);
    b.quiet = hits && (firm || leans || b.rolls || b.age > 12) && vel.lengthSq() + spin.lengthSq() * b.r * b.r < .05 ? b.quiet + STEP : Math.max(0, b.quiet - STEP * 2); if (b.quiet > .4) { b.asleep = true; vel.set(0, 0, 0); spin.set(0, 0, 0); }
    if (pos.y < -30 || !Number.isFinite(pos.x + pos.y + pos.z + spin.x)) { pos.y = -40; b.asleep = true; vel.set(0, 0, 0); spin.set(0, 0, 0); if (!Number.isFinite(pos.x + pos.z)) pos.set(0, -40, 0); turn.normalize(); }
  }

  /** Is the place on top of a box, not on the terrain? */
  flat(p, h) { return p.y + h > this.ground.field.at(p.x, p.z) + ROAD + .01; }
  /** How easily a push at r along n moves the body there; and that push. */
  weight(b, r, n) { this.twist(b, spun.copy(r).cross(n)); return 1 + spun.cross(r).dot(n); }
  twist(b, v) { q1.copy(b.turn).invert(); return v.applyQuaternion(q1).multiply(b.inertia).applyQuaternion(b.turn); }
  push(b, r, n, j) { b.vel.addScaledVector(n, j); b.spin.add(this.twist(b, spun.copy(r).cross(n).multiplyScalar(j))); }

  /** Walls, trees and the car itself stop it: gently, since a part starts out inside the box around its own car. */
  walls(b) {
    const { col } = this.ground; if (!col) return false; const p = { x: b.pos.x, z: b.pos.z }; col.resolve(p, clamp(b.thick, .04, .2), b.pos.y - .04, b.pos.y + .04); const dx = p.x - b.pos.x, dz = p.z - b.pos.z, d = Math.hypot(dx, dz); if (d < 1e-5) return false;
    const k = Math.min(d, .025) / d, nx = dx / d, nz = dz / d; b.pos.x += dx * k; b.pos.z += dz * k; const into = b.vel.x * nx + b.vel.z * nz; if (into < 0) { b.vel.x -= nx * into * (1 + BOUNCE); b.vel.z -= nz * into * (1 + BOUNCE); b.spin.y += (Math.random() - .5) * -into * 2; b.spin.multiplyScalar(.9); }
    return true;
  }

  /** Bodies do not lie inside each other. */
  apart() {
    const l = this.bodies; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const a = l[i], b = l[j]; if (a.asleep && b.asleep) continue; const r = (a.size + b.size) * .9; tmp.subVectors(b.pos, a.pos); const d = tmp.length(); if (d >= r || d < 1e-4) continue; tmp.divideScalar(d); const ma = a.size ** 3, mb = b.size ** 3, k = Math.min(r - d, .02) / (ma + mb), v = side.subVectors(b.vel, a.vel).dot(tmp); for (const [o, m, s] of [[a, mb, -1], [b, ma, 1]]) { o.pos.addScaledVector(tmp, s * k * m); if (v < 0) o.vel.addScaledVector(tmp, -s * v * m / (ma + mb)); if (o.asleep && Math.abs(v) > .5) { o.asleep = false; o.quiet = 0; } o.moved = true; } }
  }

  kick(b, w) {
    const dx = b.pos.x - w.x, dz = b.pos.z - w.z, d = Math.hypot(dx, dz), r = .32 + Math.min(b.r, .45) * .7, speed = Math.hypot(w.vx, w.vz); if (d > r || b.pos.y > w.y + 1.7 || b.pos.y < w.y - .5 || speed < .3) return;
    const ahead = (dx * w.vx + dz * w.vz) / (speed * (d || 1)); if (ahead < -.2) return; const heavy = clamp(.12 / b.size, .35, 1), v = Math.min(speed, 5) * heavy, nx = dx / (d || 1), nz = dz / (d || 1); if (b.vel.x * nx + b.vel.z * nz > v * .8) return;
    b.asleep = false; b.quiet = 0; b.vel.set(w.vx * .5 * heavy + nx * v * .7, b.vel.y + v * .28, w.vz * .5 * heavy + nz * v * .7); b.spin.add(V(nz * v, any(-1, 1) * v, -nx * v).multiplyScalar(1.4));
  }

  fly(dt) {
    const { bits, ground, chips } = this, m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(); let some = false; dt = Math.min(dt, .05);
    for (const c of chips) {
      if (!c || c.gone) continue; c.life -= dt; if (c.still && c.life > 1) continue; some = true;
      if (!c.still) {
        c.vel.y -= GRAVITY * dt; c.vel.multiplyScalar(Math.exp(-dt * .9)); c.pos.addScaledVector(c.vel, dt); c.angle += c.rate * dt; const y = ground.at(c.pos.x, c.pos.z, c.pos.y + .25) + c.scale.y * .5 + .003;
        if (c.pos.y < y) { c.pos.y = y; if (c.vel.y < -.7) { c.vel.y *= -.32; c.vel.x *= .6; c.vel.z *= .6; c.rate *= .6; } else { c.vel.y = 0; const k = Math.exp(-dt * 9); c.vel.x *= k; c.vel.z *= k; if (Math.hypot(c.vel.x, c.vel.z) < .08) { c.still = true; c.axis.set(0, 1, 0); } } }
      }
      if (c.life <= 0) { c.gone = true; bits.mesh.setMatrixAt(c.i, HIDDEN); continue; }
      bits.mesh.setMatrixAt(c.i, m.compose(c.pos, q.setFromAxisAngle(c.axis, c.angle), s.copy(c.scale).multiplyScalar(Math.min(1, c.life))));
    }
    if (some) bits.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Points on a wheel (radius r, half width w, axle along z) with which it can roll. */
export const rim = (r, w) => [-w, w].flatMap(z => Array.from({ length: 14 }, (_, i) => V(Math.cos(i * Math.PI / 7) * r, Math.sin(i * Math.PI / 7) * r, z)));

/** The outermost points of a shape: enough to lie on. */
export function corners(g) {
  const p = g.attributes.position, best = new Map(), v = V(); for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) best.set([x, y, z], [-Infinity, null]);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [d, b] of best) { const k = v.x * d[0] + v.y * d[1] + v.z * d[2]; if (k > b[0]) { b[0] = k; b[1] = v.clone(); } } }
  const out = []; for (const [, [, q]] of best) if (q && !out.some(o => o.distanceToSquared(q) < 1e-6)) out.push(q); return out;
}

function solid(points, faces) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(faces.flat().flatMap(i => points[i]), 3)); g.computeVertexNormals(); return g; }
const sliver = () => solid([[-.5, 0, -.3], [.5, .1, -.4], [.15, 0, .5], [0, .5, 0], [.05, -.5, .05]], [[0, 3, 1], [1, 3, 2], [2, 3, 0], [0, 1, 4], [1, 2, 4], [2, 0, 4]]);
/** A bent, ragged plate about 1 long. */
function shard(k) {
  const rnd = i => { const x = Math.sin(i * 12.9898 + k * 78.233 + 4) * 43758.5453; return x - Math.floor(x); }, n = 7, top = [], ring = Array.from({ length: n }, (_, i) => { const a = i / n * 6.283 + rnd(i) * .5, r = .26 + .28 * rnd(i + 20); return [Math.cos(a) * r, (rnd(i + 40) - .5) * .22 + Math.cos(a * 2) * .05, Math.sin(a) * r * .8]; }), mid = [0, .06, 0], down = p => [p[0], p[1] - .02, p[2]];
  const points = [mid, ...ring, down(mid), ...ring.map(down)], o = n + 1; for (let i = 0; i < n; i++) { const a = i + 1, b = (i + 1) % n + 1; top.push([0, b, a], [o, o + a, o + b], [a, b, o + b], [a, o + b, o + a]); } return solid(points, top);
}
