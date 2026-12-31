const G = 9.8, STEP = 1 / 120, R = .28, FORD = .4, STEEP = .9;      // R: collision circle at each end; FORD: deepest water that can be ridden through; STEEP: rise per metre that stops a climb
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** How each kind rides. Speeds in m/s, lengths in metres; `grip` is the sideways pull at which it stops turning tighter. */
export const SPECS = {
  scooter: { top: 14, sprint: 14, pull: 4.2, brake: 9, back: 2, drag: .9, base: 1.16, half: .55, lock: .7, grip: 6.5 },
  bicycle: { top: 7, sprint: 10, pull: 2.6, brake: 6.5, back: 1.2, drag: .35, base: 1.04, half: .55, lock: .75, grip: 5 },
};

/** Two wheels on the terrain, without anything visible. yaw: 0 faces +x, counter-clockwise from above; steer and lean are positive to the left. */
export class Ride {
  constructor(spec, field, map, col, pose) { Object.assign(this, { spec, field, map, col, speed: 0, steer: 0, lean: 0, pitch: 0, fall: 0, roll: 0, pedal: 0, bump: 0 }, pose); }

  /** Terrain, or a built floor no more than a kerb above. */
  ground(x, z, y) { return Math.max(this.field.at(x, z), this.col.floor(x, z, .15, y + .32)); }

  /** input: { gas -1..1, turn -1..1 (left positive), brake, sprint } */
  update(dt, input) { const n = Math.max(1, Math.ceil(Math.min(dt, .1) / STEP)); for (let i = 0; i < n; i++) this.step(Math.min(dt, .1) / n, input); }

  step(dt, { gas = 0, turn = 0, brake = false, sprint = false }) {
    const s = this.spec, top = sprint ? s.sprint : s.top, ease = r => 1 - Math.exp(-dt * r); let v = this.speed;
    // Along the road
    if (brake || gas * v < 0 && Math.abs(v) > .3) v -= Math.sign(v) * Math.min(Math.abs(v), s.brake * dt);
    else if (gas > 0 && v < top) v = Math.min(top, v + s.pull * (1 - .75 * Math.max(0, v) / top) * dt * gas);
    else if (gas < 0 && v > -s.back) v = Math.max(-s.back, v - s.pull * .5 * dt);
    else v -= Math.sign(v) * Math.min(Math.abs(v), (s.drag + (Math.abs(v) > top ? 2 : 0)) * dt);
    if (!this.air && (Math.abs(v) > .2 || gas)) v -= G * Math.sin(this.pitch) * .35 * dt;
    // The bars turn less at speed, so it leans into a bend instead of falling over
    const limit = Math.min(s.lock, Math.atan(s.base * s.grip / Math.max(v * v, .01))); this.steer += (turn * limit - this.steer) * ease(7); this.steer = clamp(this.steer, -s.lock, s.lock);
    if (!this.air) this.yaw += v * Math.tan(this.steer) / s.base * dt;
    this.lean += (clamp(Math.atan(v * Math.abs(v) * Math.tan(this.steer) / (s.base * G)), -.6, .6) - this.lean) * ease(8);

    const c = Math.cos(this.yaw), n = -Math.sin(this.yaw), h = s.half - R, lim = this.map.play - .5; let x = this.x + c * v * dt, z = this.z + n * v * dt; const way = Math.sign(v) || 1;
    // Deep water, cliffs and the edge of the map stop it
    const px = x + c * way * s.half, pz = z + n * way * s.half, built = this.col.floor(px, pz, .15, this.y + .32) > this.field.at(px, pz) + .1; let stop = Math.abs(x) > lim && Math.abs(x) > Math.abs(this.x) || Math.abs(z) > lim && Math.abs(z) > Math.abs(this.z);
    if (!built && v) { const [gx, gz] = this.field.gradient(px, pz); if ((gx * c + gz * n) * way > STEEP || this.map.water - this.field.at(px, pz) > FORD && this.field.at(px, pz) < this.field.at(this.x, this.z)) stop = true; }
    if (stop) { x = this.x; z = this.z; this.bump = Math.max(this.bump, Math.abs(v)); v = 0; }

    // Push both ends out of walls; what is left of the push turns the vehicle along them
    const f = { x: x + c * h, z: z + n * h }, b = { x: x - c * h, z: z - n * h }, y0 = this.y + .34, y1 = this.y + 1.7;
    this.col.resolve(f, R, y0, y1); this.col.resolve(b, R, y0, y1); const nx = (f.x + b.x) / 2, nz = (f.z + b.z) / 2, along = (nx - x) * c + (nz - z) * n;
    if (along * v < 0) { const lost = Math.min(Math.abs(v), Math.abs(along) / dt); this.bump = Math.max(this.bump, lost); v -= Math.sign(v) * lost; }
    if (Math.hypot(nx - x, nz - z) > 1e-6) { this.yaw = turned(this.yaw, Math.atan2(-(f.z - b.z), f.x - b.x)); v -= v * ease(1.5); }
    this.x = clamp(nx, -lim, lim); this.z = clamp(nz, -lim, lim);

    const C = Math.cos(this.yaw), N = -Math.sin(this.yaw), w = s.base / 2, yf = this.ground(this.x + C * w, this.z + N * w, this.y), yb = this.ground(this.x - C * w, this.z - N * w, this.y), floor = Math.max((yf + yb) / 2, this.ground(this.x, this.z, this.y) - .12);
    this.fall -= 20 * dt; const y = this.y + this.fall * dt; this.air = y > floor + .03; if (y <= floor || !this.air && this.fall < 0) { this.y = this.y < floor ? this.y + (floor - this.y) * ease(40) : floor; if (this.y < floor - .12) this.y = floor - .12; this.fall = 0; } else this.y = y;
    if (!this.air) this.pitch += (Math.atan2(yf - yb, s.base) - this.pitch) * ease(14);
    this.speed = v; this.roll += v * dt; if (gas > 0 && v > 0) this.pedal += Math.min(v, 7) * 1.35 * dt;
  }
}
const turned = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** A free place to stand next to it: left, right, behind, ahead. Null when there is none. */
export function besideOf(r, ground, rad = .35) {
  const c = Math.cos(r.yaw), n = -Math.sin(r.yaw);
  for (const [a, l] of [[0, .85], [0, -.85], [-1.35, 0], [1.35, 0], [-.6, 1.1], [-.6, -1.1]]) {
    let ok = true; const at = k => ({ x: r.x + (c * a + n * l) * k, z: r.z + (n * a - c * l) * k });
    for (const k of [.4, .7, 1]) { const p = at(k), q = { ...p }; r.col.resolve(q, k === 1 ? rad : .1, r.y + .42, r.y + 1.8); if (Math.hypot(q.x - p.x, q.z - p.z) > 1e-4) ok = false; }
    const p = at(1), y = ground(p.x, p.z, r.y + .42); if (ok && Math.abs(y - r.y) < .7 && Math.abs(p.x) < r.map.play && Math.abs(p.z) < r.map.play && y > r.map.water - .6) return { ...p, y };
  }
  return null;
}
