/** Static colliders: yawed boxes and vertical cylinders in a uniform grid. */
export class Colliders {
  constructor(map) {
    this.cell = 8; this.grid = new Map();
    for (const [x, y, z, hx, hy, hz, yaw] of map.boxes) this.add({ x, z, y0: y - hy, y1: y + hy, hx, hz, c: Math.cos(yaw), s: Math.sin(yaw), e: Math.hypot(hx, hz) });
    for (const [x, z, r, y0, y1] of map.cylinders) this.add({ x, z, y0, y1, r, e: r });
    for (let i = 0; i < map.trees.length; i += 6) { const [x, y, z, s, , k] = map.trees.slice(i, i + 6); this.add({ x, z, y0: y - 1, y1: y + 12 * s, r: [.27, .2, .27, .2][k] * s, e: .4 }); }
    for (let i = 0; i < map.rocks.length; i += 6) { const [x, y, z, s] = map.rocks.slice(i, i + 4); if (s > .45) this.add({ x, z, y0: y - s, y1: y + s * .62, r: s * .82, e: s }); }
  }

  add(o) {
    const c = this.cell; for (let i = Math.floor((o.x - o.e - 1) / c); i <= Math.floor((o.x + o.e + 1) / c); i++) for (let j = Math.floor((o.z - o.e - 1) / c); j <= Math.floor((o.z + o.e + 1) / c); j++) { const k = i * 4096 + j; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(o); }
    return o;
  }

  /** For things that move: take them out, then add them again where they stop. */
  remove(o) { for (const l of this.grid.values()) { const i = l.indexOf(o); if (i >= 0) l.splice(i, 1); } }

  near(x, z) { return this.grid.get(Math.floor(x / this.cell) * 4096 + Math.floor(z / this.cell)) || []; }

  /** Push a circle out of anything overlapping the vertical span y0..y1. Mutates p. */
  resolve(p, r, y0, y1) {
    for (let it = 0; it < 3; it++) {
      let hit = false;
      for (const o of this.near(p.x, p.z)) {
        if (o.y1 <= y0 || o.y0 >= y1) continue; const dx = p.x - o.x, dz = p.z - o.z;
        if (o.r !== undefined) { const d = Math.hypot(dx, dz), m = o.r + r; if (d < m) { const k = d > 1e-5 ? m / d : 0; p.x = o.x + (k ? dx * k : m); p.z = o.z + dz * k; hit = true; } continue; }
        let lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c; const qx = Math.max(-o.hx, Math.min(o.hx, lx)), qz = Math.max(-o.hz, Math.min(o.hz, lz)), ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
        if (d >= r) continue;
        if (d > 1e-5) { lx = qx + ex / d * r; lz = qz + ez / d * r; }
        else if (o.hx - Math.abs(lx) < o.hz - Math.abs(lz)) lx = Math.sign(lx || 1) * (o.hx + r); else lz = Math.sign(lz || 1) * (o.hz + r);
        p.x = o.x + lx * o.c + lz * o.s; p.z = o.z - lx * o.s + lz * o.c; hit = true;
      }
      if (!hit) return;
    }
  }

  overlaps(o, x, z, r) {
    const dx = x - o.x, dz = z - o.z; if (o.r !== undefined) return Math.hypot(dx, dz) < o.r + r;
    return Math.hypot(Math.max(0, Math.abs(dx * o.c - dz * o.s) - o.hx), Math.max(0, Math.abs(dx * o.s + dz * o.c) - o.hz)) < r;
  }

  /** Highest surface at or below maxY. */
  floor(x, z, r, maxY) { let y = -Infinity; for (const o of this.near(x, z)) if (o.y1 <= maxY && o.y1 > y && this.overlaps(o, x, z, r)) y = o.y1; return y; }
  /** Lowest underside at or above minY. */
  ceiling(x, z, r, minY) { let y = Infinity; for (const o of this.near(x, z)) if (o.y0 >= minY && o.y0 < y && this.overlaps(o, x, z, r)) y = o.y0; return y; }
}
