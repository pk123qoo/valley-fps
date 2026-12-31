// A villager's way through the world, without anything drawn: follows a round of points, stops at some, and waits for the player.
const RADIUS = .3, HEIGHT = 1.8, AHEAD = .75, TURN = 2.6, LOOK = 2.6;      // metres; metres looked ahead; turning, radians per second; how near the player is looked at
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), wrap = a => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

export class Walker {
  /** round: [x, z, seconds to stay, [x, z] to look at there]; the last two are optional. speed: metres per second. */
  constructor(field, round, speed, random = Math.random) { Object.assign(this, { field, round, speed, random, next: 1, step: 1, rest: 0, stuck: 0, pace: 0, moving: false }); [this.x, this.z] = round[0]; this.y = field.at(this.x, this.z); this.yaw = this.toward(this.goal); }
  get goal() { const [x, z] = this.round[this.next]; return { x, z }; }
  /** Heading, 0 along +z. */
  toward(p) { return Math.atan2(p.x - this.x, p.z - this.z); }
  advance() { const n = this.round.length; this.next = (this.next + this.step + n) % n; }

  /** Take up room, so nobody walks through. Registered for the whole round, then only moved. */
  block(col) { this.col = col; const far = Math.max(...this.round.map(([x, z]) => near(this, { x, z }))) + 2; this.solid = col.add({ x: this.x, z: this.z, y0: this.y - .2, y1: this.y + HEIGHT, r: RADIUS, e: far }); }
  /** Is something in the way at a place? */
  blocked(x, z, r = RADIUS + .05) { return !!this.col && this.col.near(x, z).some(o => o !== this.solid && o.y1 > this.y + .3 && o.y0 < this.y + HEIGHT && this.col.overlaps(o, x, z, r)); }

  /** player: { pos, riding }. */
  update(dt, player) {
    const gap = player && Math.abs(player.pos.y - this.y) < 2.5 ? near(this, player.pos) : Infinity, meet = player?.riding ? 4.5 : 1.7; this.met = gap < (this.met ? meet + .6 : meet); this.watch = gap < LOOK && !player.riding;
    let go = !this.met && this.rest <= 0; this.rest = Math.max(0, this.rest - (this.met ? 0 : dt));
    if (go) {
      const want = wrap(this.toward(this.goal) - this.yaw); this.yaw += Math.max(-TURN * dt, Math.min(TURN * dt, want));
      if (Math.abs(want) > 1.2) go = false;      // turns on the spot before setting off
      else if (this.blocked(this.x + Math.sin(this.yaw) * AHEAD, this.z + Math.cos(this.yaw) * AHEAD)) { go = false; this.stuck += dt; if (this.stuck > 1.5) { this.stuck = 0; this.step = -this.step; this.advance(); } }      // a parked scooter, say: goes back
      else this.stuck = 0;
    } else { const at = this.watch ? player.pos : this.rest > 0 && this.view; if (at) this.yaw += Math.max(-TURN * dt, Math.min(TURN * dt, wrap(this.toward(at) - this.yaw))); }
    this.moving = go; this.pace += ((go ? 1 : 0) - this.pace) * (1 - Math.exp(-dt * 9)); if (!go && this.pace < .02) this.pace = 0;
    const d = this.pace * this.speed * dt, x = this.x + Math.sin(this.yaw) * d, z = this.z + Math.cos(this.yaw) * d; if (d && (go || !this.blocked(x, z)) && gap > .7) { this.x = x; this.z = z; }
    this.y = this.field.at(this.x, this.z); if (this.solid) Object.assign(this.solid, { x: this.x, z: this.z, y0: this.y - .2, y1: this.y + HEIGHT });
    if (go && near(this, this.goal) < .45) { const [, , stay = 0, view] = this.round[this.next]; this.rest = stay * (.7 + .6 * this.random()); this.view = view && { x: view[0], z: view[1] }; this.advance(); }
  }
}
