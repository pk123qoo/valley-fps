import * as THREE from 'three';

const CELL = 2, key = (i, j) => i * 4096 + j;
const V = () => new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

/** Triangles sorted into upright columns, for quick tests along short lines. */
export class Triangles {
  constructor(cell = CELL) { this.cell = cell; this.cells = new Map(); this.list = []; this.a = V(); this.b = V(); this.c = V(); this.at = V(); }
  col(v) { return Math.floor(v / this.cell); }

  add(geometry, matrix, kind) {
    const { index, attributes: { position: a } } = geometry, n = index ? index.count : a.count, v = [this.a, this.b, this.c], p = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 3) {
      v.forEach((q, j) => { q.fromBufferAttribute(a, index ? index.getX(i + j) : i + j).applyMatrix4(matrix).toArray(p, (i + j) * 3); }); const xs = v.map(q => q.x), zs = v.map(q => q.z), item = [p, i * 3, kind];
      for (let x = this.col(Math.min(...xs)); x <= this.col(Math.max(...xs)); x++) for (let z = this.col(Math.min(...zs)); z <= this.col(Math.max(...zs)); z++) { const c = key(x, z), l = this.cells.get(c); if (l) l.push(item); else this.cells.set(c, [item]); }
    }
    return this;
  }

  /** Nearest hit closer than `best`: { d, normal, kind }, or null. */
  cast(ray, from, to, best) {
    const { a, b, c, at } = this; let hit = null;
    for (let x = this.col(Math.min(from.x, to.x)); x <= this.col(Math.max(from.x, to.x)); x++) for (let z = this.col(Math.min(from.z, to.z)); z <= this.col(Math.max(from.z, to.z)); z++) for (const [p, i, kind] of this.cells.get(key(x, z)) || []) {
      a.fromArray(p, i); b.fromArray(p, i + 3); c.fromArray(p, i + 6); if (!ray.intersectTriangle(a, b, c, false, at)) continue; const d = at.distanceTo(from); if (d >= best) continue;
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); best = d; hit = { d, normal: n.dot(ray.direction) > 0 ? n.negate() : n, kind };
    }
    return hit;
  }
}

/** What a blade can touch: the visible triangles of buildings and cars, parked vehicles, tree trunks, rocks and the ground. */
export class Hittables {
  constructor(world) {
    this.wrecks = world.wrecks; const cars = world.wrecks?.cars || [];
    this.field = world.field; this.map = world.map; this.movers = [...world.vehicles?.list || [], ...cars]; this.near = []; this.still = new Triangles(); this.ray = new THREE.Ray();
    world.solids.updateMatrixWorld(true); world.solids.traverse(o => { if (o.isMesh && !(cars.length && o.userData.kind?.startsWith('car_'))) this.still.add(o.geometry, o.matrixWorld, o.userData.kind); });
    this.local = { ray: new THREE.Ray(), a: V(), b: V(), m: new THREE.Matrix4() };
  }

  /** Collect trees and rocks around a position; call once before a cut. */
  prepare(x, z, reach = 4) {
    const { trees, rocks } = this.map; this.near.length = 0;
    const add = (d, i, r, y0, y1, kind) => { if (Math.hypot(d[i] - x, d[i + 2] - z) < reach + r) this.near.push({ x: d[i], z: d[i + 2], r, y0, y1, kind }); };
    for (let i = 0; i < trees.length; i += 6) { const s = trees[i + 3]; add(trees, i, [.27, .2, .27, .2][trees[i + 5]] * s, trees[i + 1] - 1, trees[i + 1] + 7 * s, 'tree'); }
    for (let i = 0; i < rocks.length; i += 6) { const s = rocks[i + 3]; add(rocks, i, s * .82, rocks[i + 1] - s, rocks[i + 1] + s * .62, 'rock'); }
  }

  /** First surface on the way from `from` to `to`: { point, normal, kind }, or null. */
  cast(from, to) {
    const { ray, local: L } = this, dir = ray.direction.subVectors(to, from), length = dir.length(); if (length < 1e-6) return null;
    dir.divideScalar(length); ray.origin.copy(from); let best = length, hit = null;
    const take = (d, normal, kind, owner, part) => { best = d; hit = { point: ray.at(d, V()), normal, kind, owner, part }; };

    const s = this.still.cast(ray, from, to, best); if (s) take(s.d, s.normal, s.kind);
    // Vehicles can stand anywhere, so the line is taken into their own axes
    for (const o of this.movers) {
      if (Math.hypot(o.root.position.x - from.x, o.root.position.z - from.z) > length + 3) continue; L.m.copy(o.root.matrixWorld).invert(); L.a.copy(from).applyMatrix4(L.m); L.b.copy(to).applyMatrix4(L.m); L.ray.origin.copy(L.a); L.ray.direction.subVectors(L.b, L.a).normalize();
      const h = o.shape.cast(L.ray, L.a, L.b, best); if (h) take(h.d, h.normal.transformDirection(o.root.matrixWorld), h.kind, o, h.part);
    }

    for (const o of this.near) {
      const ox = from.x - o.x, oz = from.z - o.z, A = dir.x ** 2 + dir.z ** 2, B = ox * dir.x + oz * dir.z, C = ox * ox + oz * oz - o.r ** 2, D = B * B - A * C;
      if (A > 1e-9 && D > 0) { const d = (-B - Math.sqrt(D)) / A, y = from.y + dir.y * d; if (d > 0 && d < best && y > o.y0 && y < o.y1) take(d, new THREE.Vector3(ox + dir.x * d, 0, oz + dir.z * d).normalize(), o.kind); }
      if (dir.y < 0 && from.y > o.y1) { const d = (o.y1 - from.y) / dir.y; if (d < best && Math.hypot(ox + dir.x * d, oz + dir.z * d) < o.r) take(d, up.clone(), o.kind); }
    }

    const over = d => from.y + dir.y * d - this.field.at(from.x + dir.x * d, from.z + dir.z * d);
    if (over(0) > 0 && over(best) < 0) {
      let lo = 0, hi = best; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (over(m) > 0) lo = m; else hi = m; }
      const x = from.x + dir.x * lo, z = from.z + dir.z * lo, [gx, gz] = this.field.gradient(x, z); take(lo, new THREE.Vector3(-gx, 1, -gz).normalize(), this.map.road.some(r => Math.hypot(r[0] - x, r[2] - z) < this.map.roadHalf) ? 'asphalt' : 'ground');
    }
    return hit;
  }
}
