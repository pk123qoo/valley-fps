import * as THREE from 'three';
import { Triangles } from './hits.js';
import { rim } from './debris.js';

/**
 * The cars that stand in the scene, taken apart when a weapon hits them. Until then a car stays part of the scene's one big mesh, which costs nothing.
 * Everything here is in the frame a car was modelled in (tools/blender/cars.py): x ahead from the middle between the axles, y up from the ground, z to its right; metres.
 * The key is half the length of the car's lower collision box, by which it is told apart.
 * nose, tail, wheels, R: ends of the body, axles, wheel radius; belt: height under the windows; width: half of the body's; sill, doors: lower edge of the doors, and their edges: front, between, rear (above and below the wheel arch);
 * screen: windscreen from top to bottom; back: where the rear window starts; lid, lift: front end and lower edge of the boot lid; bed: a pickup.
 */
const KINDS = {
  2.32: { name: 'sedan', nose: 2.28, tail: -2.41, wheels: [1.4375, -1.4375], R: .337, sill: .28, doors: [.90, -.22, -1.16, -.98], screen: [.30, 1.0], back: -.80, lid: -1.93, lift: .588, belt: [[-2.41, .84], [-2.37, 1], [-2, 1.055], [-1.4, 1.055], [-.8, 1], [0, .955], [.8, .91], [1.44, .85], [1.9, .77], [2.18, .68], [2.28, .58]], width: [[-2.41, .72], [-2.33, .83], [-2, .895], [-1.4, .925], [0, .905], [1.4, .922], [1.85, .885], [2.1, .81], [2.28, .64]] },
  2.27: { name: 'suv', nose: 2.26, tail: -2.34, wheels: [1.345, -1.345], R: .365, sill: .35, doors: [.88, -.24, -1.17, -.86], screen: [.30, .98], back: -2.0, lid: -2.0, lift: .703, belt: [[-2.34, .96], [-2.3, 1.13], [-1.7, 1.165], [-.3, 1.11], [.8, 1.065], [1.5, 1.02], [2, .955], [2.2, .885], [2.26, .79]], width: [[-2.34, .77], [-2.27, .855], [-1.95, .9], [-1.35, .928], [0, .912], [1.35, .925], [1.85, .895], [2.1, .84], [2.26, .7]] },
  2.65: { name: 'pickup', nose: 2.53, tail: -2.83, wheels: [1.635, -1.635], R: .394, sill: .545, doors: [.96, -.17, -1.06, -1.12], screen: [.30, 1.08], back: -1.0, lid: -2.70, lift: .709, bed: true, belt: [[-2.83, 1.1], [-2.8, 1.3], [-1.2, 1.305], [0, 1.255], [1, 1.215], [1.7, 1.185], [2.25, 1.13], [2.46, 1.06], [2.53, .94]], width: [[-2.83, .895], [-2.76, .935], [-1.6, .952], [0, .935], [1.6, .955], [2.15, .935], [2.4, .885], [2.53, .78]] },
};
/** How much each part takes before it comes off, in blows of an ordinary sword. A wheel first loses its air. */
const HOLD = { hood: 1.9, trunk: 2.1, door: 1.8, bumper: 1.6, mirror: .6, lamp: .5, pane: .55, wheel: 2.6 }, FLAT = .9;
/** Blows a car takes before: steam, black smoke, falling to pieces. */
export const STAGES = { steam: 3, smoke: 6, wreck: 10 };
const DEEP = .27, NEAR = 11, SOFT = { damp: 3.2, stiff: 95 };      // deepest dent in metres; distance at which a car is made ready; how its springs settle
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), any = (a, b) => a + Math.random() * (b - a);
const along = (l, x) => { if (x <= l[0][0]) return l[0][1]; for (let i = 1; i < l.length; i++) if (x < l[i][0]) { const [a, p] = l[i - 1], [b, q] = l[i]; return p + (q - p) * (x - a) / (b - a); } return l.at(-1)[1]; };
const GLASS = [.30, .42, .42, .5], SIZE = 8;      // colour of broken glass; numbers per corner while a car is cut up: place, normal, light map

/** Which part of a car a triangle with its middle at x, y, z and normal n belongs to. */
export function partOf(k, mat, x, y, z, n) {
  const side = z < 0 ? 'L' : 'R', half = Math.abs(z), w = along(k.width, x), belt = along(k.belt, x), axle = k.wheels.findIndex(a => Math.hypot(x - a, y - k.R) < k.R + .012);
  if (axle >= 0 && half > .6 && !/paint|glass|lamp|tail|plate/.test(mat)) return 'wheel' + (axle * 2 + (z < 0 ? 0 : 1));
  if (half > w + .004 && y > belt - .03 && x > k.doors[0] - .36 && x < k.doors[0] + .12) return 'mirror' + side;
  if (mat === 'car_glass') { if (Math.abs(n.z) > .55 && half > .4) return 'pane' + (x > k.doors[1] ? 'F' : x > k.doors[2] ? 'M' : 'Q') + side; return x > k.screen[0] - .02 ? 'paneFront' : x < k.back + .03 ? 'paneBack' : 'paneTop'; }
  if (mat === 'car_lamp') return 'lampF' + side; if (mat === 'car_tail' && x < k.tail + .6 && y < belt + .06) return 'lampB' + side;
  const u = (x - k.screen[1] - .08) / (k.nose - .17 - k.screen[1] - .08); if (u > 0 && u < 1 && n.y > .35 && half < (.84 - .13 * u) * along(k.width, 1.2)) return 'hood';
  if (x > k.wheels[0] + k.R + .09) return 'bumperF';
  if (x < k.lid && y > k.lift && half < (k.bed ? .757 : k.name === 'suv' ? .80 : .74) * (k.bed ? 1 : w / .9)) return 'trunk';
  if (x < k.wheels[1] - k.R - .09 && y < k.lift) return 'bumperB';
  if (half > .55 && Math.abs(n.z) > .3 && y > k.sill && y < belt + .012) { const [a, b, c, d] = k.doors; if (x < a && x >= b) return 'doorF' + side; if (x < b && x > (y > .55 ? c : Math.max(c, d))) return 'doorB' + side; }
  return 'shell';
}
const holdOf = part => HOLD[Object.keys(HOLD).find(k => part.startsWith(k))] ?? Infinity;

/** Cut triangles along the plane a x + b y + c z = d; nothing is lost. l: numbers, SIZE per corner. */
export function cut(l, a, b, c, d) {
  const out = []; for (let i = 0; i < l.length; i += SIZE * 3) {
    const p = [0, 1, 2].map(j => l.slice(i + j * SIZE, i + (j + 1) * SIZE)), h = p.map(q => a * q[0] + b * q[1] + c * q[2] - d); if (h.every(v => v >= -1e-4) || h.every(v => v <= 1e-4)) { out.push(...p[0], ...p[1], ...p[2]); continue; }
    const j = h.findIndex((v, m) => v > 0 !== h[(m + 1) % 3] > 0 && v > 0 !== h[(m + 2) % 3] > 0), [A, B, C] = [j, j + 1, j + 2].map(m => p[m % 3]), [ha, hb, hc] = [j, j + 1, j + 2].map(m => h[m % 3]), mid = (q, r, t) => q.map((v, m) => v + (r[m] - v) * t), P = mid(A, B, ha / (ha - hb)), Q = mid(A, C, ha / (ha - hc));
    out.push(...A, ...P, ...Q, ...P, ...B, ...C, ...P, ...C, ...Q);
  } return out;
}

/** Triangles of a car for the blade to hit, by part, so that what has come off can be left out. The shape is that of the whole car: dents are reckoned from there. */
class Skin {
  constructor(p, parts, kinds, gone) {
    this.gone = gone; this.p = p; this.parts = parts; this.kinds = kinds; this.cells = new Map(); this.a = V(); this.b = V(); this.c = V(); this.at = V(); const C = this.cell = .3;
    for (let t = 0; t < parts.length; t++) { const i = t * 9, x = [p[i], p[i + 3], p[i + 6]], z = [p[i + 2], p[i + 5], p[i + 8]]; for (let u = Math.floor(Math.min(...x) / C); u <= Math.floor(Math.max(...x) / C); u++) for (let v = Math.floor(Math.min(...z) / C); v <= Math.floor(Math.max(...z) / C); v++) { const k = u * 4096 + v, l = this.cells.get(k); if (l) l.push(t); else this.cells.set(k, [t]); } }
  }
  cast(ray, from, to, best) {
    const { a, b, c, at, cell: C, p } = this; let hit = null; const seen = this.seen ||= new Uint32Array(this.parts.length), turn = this.turn = (this.turn || 0) + 1;
    for (let u = Math.floor(Math.min(from.x, to.x) / C); u <= Math.floor(Math.max(from.x, to.x) / C); u++) for (let v = Math.floor(Math.min(from.z, to.z) / C); v <= Math.floor(Math.max(from.z, to.z) / C); v++) for (const t of this.cells.get(u * 4096 + v) || []) {
      if (seen[t] === turn) continue; seen[t] = turn; if (this.gone.has(this.parts[t])) continue; const i = t * 9; a.fromArray(p, i); b.fromArray(p, i + 3); c.fromArray(p, i + 6); if (!ray.intersectTriangle(a, b, c, false, at)) continue; const d = at.distanceTo(from); if (d >= best) continue;
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); best = d; hit = { d, normal: n.dot(ray.direction) > 0 ? n.negate() : n, kind: this.kinds[t], part: this.parts[t] };
    } return hit;
  }
}

export class Car {
  /** kind: see KINDS; root: its frame in the world; pieces: [mesh of the scene, numbers of this car's triangles in it]. */
  constructor(all, kind, root) { Object.assign(this, { all, kind, root, pieces: [], harm: 0, gone: new Set(), hold: {}, dents: [], tilt: V(), speed: V(), rest: V(), corners: [0, 0, 0, 0], smoke: 0, ready: false, awake: false }); }

  /** Cut the car up into parts. A generator, so that it can be spread over many frames while the player walks up to it. */
  *prepare() {
    const { kind: k, all } = this, inv = this.root.matrixWorld.clone().invert(), turn = new THREE.Matrix3().setFromMatrix4(inv), v = V(), n = V(), bins = new Map();
    const put = (part, mat, list) => { const key = part + '|' + mat; if (!bins.has(key)) bins.set(key, []); const l = bins.get(key); for (const q of list) l.push(q); };
    const middle = (l, i) => [0, 1, 2].map(j => (l[i + j] + l[i + SIZE + j] + l[i + 2 * SIZE + j]) / 3), facing = (l, i) => n.set(l[i + 3] + l[i + SIZE + 3] + l[i + 2 * SIZE + 3], l[i + 4] + l[i + SIZE + 4] + l[i + 2 * SIZE + 4], l[i + 5] + l[i + SIZE + 5] + l[i + 2 * SIZE + 5]).normalize();
    const glass = new Map(), near = (x, y, z) => Math.round(x / .06) * 1e6 + Math.round(y / .06) * 1e3 + Math.round(z / .06), front = k.wheels[0] + k.R + .09, rear = k.wheels[1] - k.R - .09, [d0, d1, d2, d3] = k.doors;
    const order = [...this.pieces].sort((a, b) => (b[0].material.name === 'car_glass') - (a[0].material.name === 'car_glass'));      // glass first: what lies under it goes with it
    for (const [mesh, tris] of order) {
      const g = mesh.geometry, ix = mesh.userData.index, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv1, mat = mesh.userData.kind; let l = [];
      for (const t of tris) for (let j = 0; j < 3; j++) { const i = ix[t * 3 + j]; v.fromBufferAttribute(P, i).applyMatrix4(inv); n.fromBufferAttribute(N, i).applyMatrix3(turn).normalize(); l.push(v.x, v.y, v.z, n.x, n.y, n.z, U.getX(i), U.getY(i)); }
      yield;
      if (/paint|trim/.test(mat)) {
        // Along the shut lines, so that parts part cleanly
        const far = [], plain = []; for (let i = 0; i < l.length; i += SIZE * 3) { const [, , z] = middle(l, i), f = facing(l, i); (Math.abs(z) > .5 && Math.abs(f.z) > .3 ? far : plain).push(...l.slice(i, i + SIZE * 3)); }
        let a = far, b = plain; for (const x of [d0, d1, d2, d3, front, rear]) a = cut(a, 1, 0, 0, x); for (const y of [k.sill, .55, k.lift]) a = cut(a, 0, 1, 0, y); yield;
        const w = along(k.width, 1.2), x0 = k.screen[1] + .08, x1 = k.nose - .17; for (const x of [x0, x1, front, rear, k.lid, k.screen[0], k.screen[1], k.back]) b = cut(b, 1, 0, 0, x); b = cut(b, 0, 1, 0, k.lift); for (const s of [1, -1]) b = cut(b, .13 * w / (x1 - x0), 0, s, .84 * w + .13 * w / (x1 - x0) * x0); l = a.concat(b); yield;
      }
      for (let i = 0; i < l.length; i += SIZE * 3) {
        const [x, y, z] = middle(l, i); let part = partOf(k, mat, x, y, z, facing(l, i)); const one = l.slice(i, i + SIZE * 3);
        if (part.startsWith('pane')) for (const [p, q, r] of [[x, y, z], ...[0, 1, 2].map(j => l.slice(i + j * SIZE, i + j * SIZE + 3))]) { const g = near(p, q, r); if (!glass.has(g)) glass.set(g, []); glass.get(g).push([p, q, r, part]); }
        else if (/paint|trim/.test(mat) && [0, 1, 2].every(j => l[i + j * SIZE + 1] > along(k.belt, l[i + j * SIZE]) - .012) && !part.startsWith('mirror')) search: for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const q of glass.get(near(x + a * .06, y + b * .06, z + c * .06)) || []) if ((q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2 < .0021) { part = 'under:' + q[3]; break search; }
        put(part, mat, one);
      }
      yield;
    }
    put('inner', 'inner', []); const inside = innards(k); yield;

    let count = inside.length / 12; for (const l of bins.values()) count += l.length / SIZE; const place = new Float32Array(count * 3), normal = new Float32Array(count * 3), light = new Float32Array(count * 2), paint = new Float32Array(count * 4), parts = [], kinds = []; let at = 0; this.ranges = {}; this.boxes = {};
    for (const [key, l] of [...bins].sort(([a], [b]) => a < b ? -1 : 1)) {
      const [part, mat] = key.split('|'), c = all.colours[mat], from = at, box = this.boxes[part] ||= new THREE.Box3(); if (mat === 'inner') for (let i = 0; i < inside.length; i += 12) { place.set(inside.slice(i, i + 3), at * 3); normal.set(inside.slice(i + 3, i + 6), at * 3); light[at * 2] = -2; paint.set(inside.slice(i + 6, i + 10), at * 4); at++; }
      else for (let i = 0; i < l.length; i += SIZE) { place.set(l.slice(i, i + 3), at * 3); normal.set(l.slice(i + 3, i + 6), at * 3); light.set(l.slice(i + 6, i + 8), at * 2); paint.set(c, at * 4); box.expandByPoint(v.set(l[i], l[i + 1], l[i + 2])); at++; }
      (this.ranges[part] ||= []).push([from, at]); for (let i = from; i < at; i += 3) { parts.push(part); kinds.push(mat); }
    }
    yield;
    // Corners that lie in one place and face much the same way are bent as one
    const same = new Int32Array(count), groups = new Map(); let id = 0; for (let i = 0; i < count; i++) {
      const key = Math.round(place[i * 3] * 2000) + ',' + Math.round(place[i * 3 + 1] * 2000) + ',' + Math.round(place[i * 3 + 2] * 2000), l = groups.get(key) || groups.set(key, []).get(key), x = normal[i * 3], y = normal[i * 3 + 1], z = normal[i * 3 + 2]; let g = l.find(q => q[1] * x + q[2] * y + q[3] * z > .72); if (!g) l.push(g = [id++, x, y, z]); same[i] = g[0]; if (i % 6000 === 5999) yield;
    }
    Object.assign(this, { count, place, still: place.slice(), normal, first: normal.slice(), parts, same, bends: id, push: new Float32Array(count * 3), hurt: new Float32Array(count) });
    this.skin = new Skin(this.still, parts, kinds, this.gone); yield;
    const g = this.geometry = new THREE.BufferGeometry(); for (const [name, a, n] of [['position', place, 3], ['normal', normal, 3], ['uv1', light, 2], ['aCol', paint, 4], ['aHurt', this.hurt, 1]]) g.setAttribute(name, new THREE.BufferAttribute(a, n)); g.boundingSphere = new THREE.Sphere(V(0, .8, 0), 3.6);
    this.body = new THREE.Mesh(g, all.fixed); this.root.add(this.body);
    this.wheels = [0, 1, 2, 3].map(i => { const w = new THREE.BufferGeometry(); for (const a in g.attributes) w.setAttribute(a, g.attributes[a]); w.boundingSphere = g.boundingSphere; const m = new THREE.Mesh(w, all.fixed); m.visible = false; this.root.add(m); return m; }); this.list();
    this.scars = new Scars(all.fixed); this.body.add(this.scars.mesh); this.shape = this.skin; g.setDrawRange(0, 0); this.ready = true;      // nothing is drawn yet, but everything goes to the graphics card now
  }

  finish() { this.making ||= this.prepare(); while (!this.ready) if (this.making.next().done) break; }

  /** Tell the meshes which triangles are still there. */
  list() {
    const of = keep => { const l = []; for (const [part, r] of Object.entries(this.ranges)) if (!this.gone.has(part) && keep(part)) for (const [a, b] of r) for (let i = a; i < b; i++) l.push(i); return new THREE.BufferAttribute(new Uint32Array(l), 1); };
    this.geometry.setIndex(of(p => !p.startsWith('wheel'))); this.wheels.forEach((w, i) => { w.geometry.setIndex(of(p => p === 'wheel' + i)); });
  }

  /** From now on it is drawn by itself, not with the scene. */
  wake() { if (this.awake) return; this.finish(); this.awake = true; for (const [mesh, tris] of this.pieces) { const ix = mesh.geometry.index; for (const t of tris) ix.array.fill(0, t * 3, t * 3 + 3); ix.needsUpdate = true; } this.geometry.setDrawRange(0, Infinity); for (const w of this.wheels) w.visible = true; }

  /** A blow at `point` (as on the whole car), pushing towards `dir`. */
  strike(point, normal, dir, power, part) {
    const { all } = this; this.wake(); const out = this.root.localToWorld(point.clone()), away = normal.clone().transformDirection(this.root.matrixWorld), q = part.startsWith('under:') ? part.slice(6) : part, glass = q.startsWith('pane'), wheel = q.startsWith('wheel');
    if (!glass && !wheel) this.dent(point, dir, .30 + .13 * power, .055 + .055 * power);
    this.harm += power; const parts = Object.keys(this.ranges).filter(p => !this.gone.has(p) && holdOf(p) < Infinity);
    for (const p of parts) { const d = this.boxes[p].distanceToPoint(point), share = p === q ? 1 : d < .75 ? (1 - d / .75) * (/pane|lamp/.test(p) ? .45 : .22) : 0; if (share) this.wear(p, share * power, point, dir, power); }
    // Springs: the body gives way to the blow and swings back
    const lever = clamp((point.y - .35) / .8, .15, 1.2); this.speed.x += dir.z * lever * .42 * power; this.speed.z -= dir.x * lever * .26 * power; this.speed.y += dir.y * .30 * power; this.speed.x += dir.y * -point.z * .25 * power; this.speed.z += dir.y * point.x * .12 * power; this.restless = true;
    if (!glass) { all.flakes(out, away, power, wheel ? [.02, .02, .022, .02] : all.colours[this.paint]); if (!wheel) all.dirt(this, power); }
    if (this.harm >= STAGES.wreck && !this.broken) this.collapse();
  }

  wear(part, amount, point, dir, power) {
    const before = this.hold[part] || 0, now = this.hold[part] = before + amount; if (part.startsWith('wheel') && before < FLAT && now >= FLAT) this.flatten(+part[5]); if (now >= holdOf(part)) this.lose(part, point, dir, power);
  }

  flatten(i) { if (this.corners[i]) return; this.corners[i] = -.055; const w = this.wheels[i]; w.scale.set(1, .86, 1); this.settle(); const at = this.root.localToWorld(V(this.kind.wheels[i >> 1], .1, i % 2 ? .85 : -.85)); for (let k = 0; k < 4; k++) this.all.smoke.puff('dust', at, V(any(-1, 1), any(.1, .6), any(-1, 1)), .6); }

  /** Where the body comes to rest on what is left of its wheels: a plane through its four corners. */
  settle() { const [a, b, c, d] = this.corners, l = this.kind.wheels[0] - this.kind.wheels[1]; this.rest.set((a + c - b - d) / 2 / 1.6, (a + b + c + d) / 4, (a + b - c - d) / 2 / l); this.restless = true; }

  /** A part comes off: glass and lamps in splinters, everything else in one piece. */
  lose(part, point, dir, power) {
    if (this.gone.has(part)) return; const { all } = this, box = this.boxes[part], middle = box.getCenter(V()), size = box.getSize(V()), out = V(Math.abs(middle.x) > 1.7 ? Math.sign(middle.x) : 0, .2, Math.abs(middle.x) > 1.7 && size.z > 1 ? 0 : Math.sign(middle.z)); if (/hood|Top|Front|Back/.test(part)) out.set(out.x * .4, 1, 0); out.normalize();
    const world = p => this.body.localToWorld(p.clone()), way = out.clone().multiplyScalar(.75).addScaledVector(dir, .6).transformDirection(this.root.matrixWorld);
    if (/^(pane|lamp)/.test(part)) {
      this.gone.add(part); this.gone.add('under:' + part); const glass = part.startsWith('pane'), n = glass ? clamp(Math.round(size.length() * 42), 24, 70) : 14;
      for (let i = 0; i < n; i += 4) all.debris.scatter(4, world(V(any(box.min.x, box.max.x), any(box.min.y, box.max.y), any(box.min.z, box.max.z))), way, any(.8, 2.6), glass ? [.007, .032] : [.012, .05], glass ? GLASS : /lampB/.test(part) ? all.colours.car_tail : all.colours.car_lamp, { flat: glass ? .22 : .35, spread: .7, around: .06 }); this.list(); return;
    }
    if (part.startsWith('door')) { const p = 'pane' + (part[4] === 'F' ? 'F' : 'M') + part.at(-1); if (this.ranges[p]) this.lose(p, point, dir, power); }
    const wheel = part.startsWith('wheel') ? +part[5] : -1, holder = wheel < 0 ? this.body : this.wheels[wheel]; holder.updateWorldMatrix(true, false); const pos = holder.localToWorld(middle.clone()), turn = holder.getWorldQuaternion(new THREE.Quaternion());
    const mesh = this.piece(part, middle), half = size.toArray().map(v => v / 2), points = wheel < 0 ? mesh.userData.points : rim(this.kind.R, half[2] * .9); this.gone.add(part); this.scars.lose(part); if (wheel >= 0) { this.corners[wheel] = -Math.min(.15, .5 * this.kind.R); this.settle(); this.wheels[wheel].visible = false; }
    const v = way.clone().multiplyScalar(any(1.3, 2.1) + .5 * power); v.y += any(.7, 1.4) + (part === 'hood' ? 1.6 : 0); const spin = V(any(-1, 1), any(-1, 1), any(-1, 1)).multiplyScalar(wheel < 0 ? 2.2 : 1).addScaledVector(point.clone().sub(middle).cross(dir).transformDirection(this.root.matrixWorld), 1.5 + power);
    const b = all.debris.panel(mesh, points, half, pos.addScaledVector(way, .05), turn, v, spin); b.rolls = wheel >= 0; this.list();
    for (let i = 0; i < 3 + power * 2; i++) all.debris.shard(world(V(any(box.min.x, box.max.x), any(box.min.y, box.max.y), any(box.min.z, box.max.z))), way.clone().multiplyScalar(any(1, 3)).add(V(any(-1, 1), any(.5, 2.4), any(-1, 1))), any(.05, .2), wheel < 0 && Math.random() < .6 ? all.colours[this.paint] : [.10, .10, .105, .12]);
    all.debris.scatter(10, pos, way, 2.4, [.008, .04], [.09, .09, .095, .15], { around: .3 });
  }

  /** A part as a mesh of its own, as bent as it is now, with its middle at the origin. */
  piece(part, middle) {
    const n = this.ranges[part].reduce((s, [a, b]) => s + b - a, 0), g = new THREE.BufferGeometry(), src = this.geometry.attributes; for (const k of ['position', 'normal', 'aCol', 'aHurt']) { const q = src[k].itemSize, a = new Float32Array(n * q); let at = 0; for (const [f, t] of this.ranges[part]) { a.set(src[k].array.subarray(f * q, t * q), at); at += (t - f) * q; } g.setAttribute(k, new THREE.BufferAttribute(a, q)); }
    g.translate(-middle.x, -middle.y, -middle.z); g.computeBoundingSphere(); const m = new THREE.Mesh(g, this.all.loose), p = g.attributes.position, best = Array.from({ length: 26 }, () => [-Infinity, 0]), dirs = []; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) dirs.push([x, y, z]);
    for (let i = 0; i < p.count; i++) dirs.forEach(([x, y, z], k) => { const d = p.getX(i) * x + p.getY(i) * y + p.getZ(i) * z; if (d > best[k][0]) best[k] = [d, i]; }); m.userData.points = [...new Set(best.map(b => b[1]))].map(i => V().fromBufferAttribute(p, i)).filter((q, i, l) => l.findIndex(o => o.distanceTo(q) < .03) === i); return m;
  }

  /** Nothing holds any more: what is still on falls off, one after the other. */
  collapse() {
    this.broken = true; const parts = Object.keys(this.ranges).filter(p => /^(hood|trunk|door|bumper|mirror|pane|lamp)/.test(p) && !this.gone.has(p)); this.falling = parts.map(p => [any(0, .7), p]).sort((a, b) => a[0] - b[0]); for (let i = 0; i < 4; i++) if (!this.gone.has('wheel' + i)) this.flatten(i); this.speed.y -= .9;
    const at = this.root.localToWorld(V(0, .15, 0)); this.all.smoke.ring('burst', at, 12, 3.4, 1.15); for (let i = 0; i < 12; i++) this.all.debris.shard(this.root.localToWorld(V(any(-1.8, 1.8), any(.4, 1), any(-.8, .8))), V(any(-3, 3), any(2, 5), any(-3, 3)), any(.08, .26), Math.random() < .6 ? this.all.colours[this.paint] : [.09, .09, .095, .12]);
  }

  /** Bend everything near c towards d: radius r, depth in metres. Works on the shape of the whole car, so what lies on the sheet metal bends with it. */
  dent(c, d, r, depth) {
    const { still, push, place, hurt, count } = this, dent = { c: c.clone(), d: d.clone().normalize(), r, depth, a: any(0, 6), b: any(0, 6) }; this.dents.push(dent); const o = [0, 0, 0], touched = this.touched ||= new Uint8Array(count);
    for (let i = 0; i < count; i++) { const k = i * 3, w = bend(dent, still[k], still[k + 1], still[k + 2], o); if (!w) continue; for (let j = 0; j < 3; j++) push[k + j] += o[j]; const l = Math.hypot(push[k], push[k + 1], push[k + 2]), s = l > DEEP ? DEEP / l : 1; for (let j = 0; j < 3; j++) place[k + j] = still[k + j] + push[k + j] * s; if (s < 1) for (let j = 0; j < 3; j++) push[k + j] *= s; hurt[i] = Math.min(1, hurt[i] + w * w * .75); touched[i] = 1; }
    this.shade(); this.scars.follow(this); for (const k of ['position', 'normal', 'aHurt']) this.geometry.attributes[k].needsUpdate = true;
  }

  /** New normals wherever the metal moved. */
  shade() {
    const { place: p, normal, same, count, touched } = this, sum = this.sums ||= new Float32Array(this.bends * 3); sum.fill(0);
    for (let i = 0; i < count; i += 3) { if (!(touched[i] | touched[i + 1] | touched[i + 2])) { for (let j = i; j < i + 3; j++) { const g = same[j] * 3; for (let m = 0; m < 3; m++) sum[g + m] += this.first[j * 3 + m] * 1e-4; } continue; } const a = i * 3, ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = p[a + 6] - p[a], vy = p[a + 7] - p[a + 1], vz = p[a + 8] - p[a + 2]; let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; if (x * this.first[a] + y * this.first[a + 1] + z * this.first[a + 2] < 0 && Math.hypot(x, y, z) < 2e-6) continue; for (let j = i; j < i + 3; j++) { const g = same[j] * 3; sum[g] += x; sum[g + 1] += y; sum[g + 2] += z; } }
    for (let i = 0; i < count; i++) if (touched[i]) { const g = same[i] * 3, l = Math.hypot(sum[g], sum[g + 1], sum[g + 2]); if (l > 1e-9) for (let m = 0; m < 3; m++) normal[i * 3 + m] = sum[g + m] / l; }
  }

  update(dt) {
    if (!this.awake) return; if (this.falling?.length) { for (const f of this.falling) f[0] -= dt; while (this.falling.length && this.falling[0][0] <= 0) { const p = this.falling.shift()[1], m = this.boxes[p].getCenter(V()); this.lose(p, m, V(Math.sign(m.x) * .3, .2, Math.sign(m.z)).normalize(), 1); } }
    if (this.restless) {
      const n = Math.max(1, Math.ceil(dt / .008)), h = dt / n; for (let i = 0; i < n; i++) for (const k of ['x', 'y', 'z']) { this.speed[k] += ((this.rest[k] - this.tilt[k]) * SOFT.stiff - this.speed[k] * SOFT.damp) * h; this.tilt[k] += this.speed[k] * h; } this.tilt.x = clamp(this.tilt.x, -.16, .16); this.tilt.z = clamp(this.tilt.z, -.10, .10); this.tilt.y = clamp(this.tilt.y, -.2, .08);
      this.body.rotation.set(this.tilt.x, 0, this.tilt.z); this.body.position.y = this.tilt.y; if (this.speed.lengthSq() < 1e-6 && this.tilt.distanceToSquared(this.rest) < 1e-7) this.restless = false;
    }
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
    this.most = most; this.n = 0; this.still = new Float32Array(most * 9); this.parts = []; const g = this.geometry = new THREE.BufferGeometry(), light = new Float32Array(most * 6).fill(-1), paint = new Float32Array(most * 12), ix = [];
    for (let i = 0; i < most; i++) for (let j = 0; j < 3; j++) paint.set(j === 1 ? [.006, .006, .007, .01] : [.42, .42, .43, .34], (i * 3 + j) * 4); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(most * 9), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(most * 9), 3)); g.setAttribute('uv1', new THREE.BufferAttribute(light, 2)); g.setAttribute('aCol', new THREE.BufferAttribute(paint, 4)); g.setAttribute('aHurt', new THREE.BufferAttribute(new Float32Array(most * 3), 1));
    this.index = new THREE.BufferAttribute(new Uint32Array(most * 12), 1); g.setIndex(this.index); g.setDrawRange(0, 0); this.drawn = 0; const m = this.mesh = new THREE.Mesh(g, material); m.frustumCulled = false;
  }

  /** The blade is at `point` now; it goes on from the last place unless that belongs to another cut. */
  add(car, point, normal, part, fresh) {
    if (this.n >= this.most - 1 || /^(pane|under|wheel|inner|lamp)/.test(part)) { this.last = null; return; } const last = !fresh && this.last && this.last.part === part ? this.last : null; if (last && last.point.distanceTo(point) < .02) return; const joined = last && last.point.distanceTo(point) < .30;
    if (!joined) { this.last = { point: point.clone(), normal: normal.clone(), part, i: -1 }; return; }
    const dir = point.clone().sub(last.point).normalize(), row = (p, n, w) => { const i = this.n++, s = dir.clone().cross(n).normalize(); this.parts[i] = part; for (let j = 0; j < 3; j++) { const at = p.clone().addScaledVector(s, (j - 1) * w).addScaledVector(n, j === 1 ? .003 : .006); at.toArray(this.still, (i * 3 + j) * 3); n.toArray(this.geometry.attributes.normal.array, (i * 3 + j) * 3); } return i; };
    if (last.i < 0) last.i = row(last.point, last.normal, .003); const i = row(point, normal, any(.007, .013)), a = last.i * 3, b = i * 3; for (let j = 0; j < 2; j++) { this.index.array.set([a + j, b + j, b + j + 1, a + j, b + j + 1, a + j + 1], this.drawn); this.drawn += 6; }
    this.geometry.setDrawRange(0, this.drawn); this.index.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true; this.follow(car); this.last = { point: point.clone(), normal: normal.clone(), part, i };
  }

  /** Bend them with the car. */
  follow(car) { const p = this.geometry.attributes.position.array, s = this.still, o = [0, 0, 0]; for (let i = 0; i < this.n * 3; i++) { const k = i * 3, m = [0, 0, 0]; if (car.gone.has(this.parts[Math.floor(i / 3)])) { p[k] = p[k + 1] = p[k + 2] = 0; continue; } for (const d of car.dents) if (bend(d, s[k], s[k + 1], s[k + 2], o)) for (let j = 0; j < 3; j++) m[j] += o[j]; const l = Math.hypot(...m), f = l > DEEP ? DEEP / l : 1; for (let j = 0; j < 3; j++) p[k + j] = s[k + j] + m[j] * f; } this.geometry.attributes.position.needsUpdate = true; }
  lose(part) { if (this.last?.part === part) this.last = null; const p = this.geometry.attributes.position.array; for (let i = 0; i < this.n; i++) if (this.parts[i] === part) p.fill(0, i * 9, i * 9 + 9); this.geometry.attributes.position.needsUpdate = true; }
}

/** What shows when the doors are gone and the windows broken: floor, seats, dashboard, engine. Numbers per corner: place, normal, colour, two unused. */
function innards(k) {
  const out = [], [front, rear] = k.wheels, floor = k.sill - .02, belt = along(k.belt, 0), dark = [.045, .045, .048, .02], cloth = [.13, .125, .12, .01], metal = [.24, .24, .25, .16], black = [.03, .03, .032, .04];
  const box = (x0, x1, y0, y1, z0, z1, c, lean = 0) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); if (lean) g.rotateZ(lean); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); const q = g.toNonIndexed(), p = q.attributes.position, n = q.attributes.normal; for (let i = 0; i < p.count; i++) out.push(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), ...c, 0, 0); };
  box(rear + k.R + .1, front - k.R - .1, floor - .04, floor, -.80, .80, dark); box(front - k.R - .14, front - k.R - .10, floor, belt - .10, -.66, .66, dark); box(front - k.R - .34, front - k.R - .14, belt - .28, belt - .05, -.60, .60, cloth);
  for (const z of [-.38, .38]) { box(-.28, .24, floor + .14, floor + .30, z - .25, z + .25, cloth); box(-.42, -.28, floor + .26, belt - .02, z - .24, z + .24, cloth, .18); box(-.50, -.40, belt + .0, belt + .16, z - .12, z + .12, cloth, .1); }
  if (k.doors[2] < -.9) { box(-1.12, -.66, floor + .12, floor + .30, -.62, .62, cloth); box(-1.24, -1.10, floor + .26, belt - .04, -.62, .62, cloth, .2); }
  const y = k.R + .06; box(front - .20, front + .34, y - .10, belt - .20, -.27, .27, metal); box(front - .12, front + .24, belt - .24, belt - .15, -.18, .20, black); box(front - .26, front - .02, y + .12, belt - .16, .34, .52, black); box(front - .20, front + .10, y + .10, belt - .18, -.54, -.36, metal); box(front + k.R + .06, front + k.R + .10, k.sill, belt - .24, -.50, .50, metal); for (const z of [-.5, .5]) box(rear - .3, front + .5, floor - .10, floor - .02, z - .05, z + .05, black);
  return out;
}

/** Finds the cars in the scene: one for each pair of collision boxes (tools/blender/assets.py), with the triangles that belong to it. */
export function findCars(all, scene, map, field) {
  const cars = [], meshes = []; scene.traverse(o => { if (o.isMesh && o.userData.kind?.startsWith('car_')) meshes.push(o); });
  for (const [x, , z, hx, , hz, yaw] of map.boxes) {
    const kind = Object.entries(KINDS).find(([k]) => Math.abs(k - hx) < .012)?.[1]; if (!kind || Math.abs(hz - .93) > .001) continue; const mid = (kind.nose + kind.tail) / 2, ox = x - Math.cos(yaw) * mid, oz = z + Math.sin(yaw) * mid, e = 1.2, up = V(field.at(ox - e, oz) - field.at(ox + e, oz), 2 * e, field.at(ox, oz - e) - field.at(ox, oz + e)).normalize(), f = V(Math.cos(yaw), 0, -Math.sin(yaw)); f.addScaledVector(up, -f.dot(up)).normalize();
    const root = new THREE.Group(); root.matrixAutoUpdate = true; root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, up, f.clone().cross(up))); root.position.set(ox, field.at(ox, oz) + .01, oz); root.updateMatrixWorld(true); cars.push(new Car(all, kind, root));
  }
  const v = V(); for (const m of meshes) {
    const p = m.geometry.attributes.position, ix = m.geometry.index; m.userData.index = ix.array.slice(); const lists = cars.map(() => []);
    for (let t = 0; t < ix.count / 3; t++) { v.fromBufferAttribute(p, ix.getX(t * 3)); let best = 0, d = Infinity; cars.forEach((c, i) => { const q = (c.root.position.x - v.x) ** 2 + (c.root.position.z - v.z) ** 2; if (q < d) { d = q; best = i; } }); lists[best].push(t); }
    lists.forEach((l, i) => { if (!l.length) return; cars[i].pieces.push([m, l]); if (m.userData.kind.startsWith('car_paint')) cars[i].paint = m.userData.kind; });
  }
  for (const c of cars) {
    // The tyres tell how high it stands: on the road a little above the terrain
    const inv = c.root.matrixWorld.clone().invert(); let low = Infinity; for (const [m, l] of c.pieces) if (m.userData.kind === 'car_tire') for (const t of l) for (let j = 0; j < 3; j++) low = Math.min(low, v.fromBufferAttribute(m.geometry.attributes.position, m.userData.index[t * 3 + j]).applyMatrix4(inv).y); c.root.position.addScaledVector(V(0, 1, 0).applyQuaternion(c.root.quaternion), low); c.root.updateMatrixWorld(true);
    // Until it is cut up the blade meets it as one piece
    const at = c.root.matrixWorld.clone().invert(); c.shape = new Triangles(.3); for (const [m, l] of c.pieces) { const g = new THREE.BufferGeometry(); g.setAttribute('position', m.geometry.attributes.position); const ix = new Uint32Array(l.length * 3); l.forEach((t, i) => { for (let j = 0; j < 3; j++) ix[i * 3 + j] = m.userData.index[t * 3 + j]; }); g.setIndex(new THREE.BufferAttribute(ix, 1)); c.shape.add(g, at, m.userData.kind); }
  }
  return cars;
}
export { NEAR, KINDS };
