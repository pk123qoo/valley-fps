import { Colliders } from './physics.js';

const R = 0.35, STEP = 0.42, GRAVITY = 20, JUMP = 6.6, WALK = 1.8, RUN = 7.6, CROUCH = 1.4, SWIM_DEPTH = 1.3, MAX_SLOPE = 1.0;
const EYE = 1.68, EYE_LOW = 1.05;

export class Player {
  constructor(world, camera, dom) {
    this.field = world.field; this.map = world.map; this.col = new Colliders(world.map); this.cam = camera; this.dom = dom;
    this.pos = { x: 0, y: 0, z: 0 }; this.vel = { x: 0, y: 0, z: 0 }; this.yaw = 0; this.pitch = 0; this.eye = EYE; this.grounded = false; this.lift = 0; this.bob = 0; this.keys = new Set(); this.sensitivity = 0.0021; this.rush = 0; this.rushing = 0; this.rooted = false; this.stick = null; this.armed = false;      // armed: a sword has to be put away before it runs
    camera.rotation.order = 'YXZ'; this.bind();
  }

  bind() {
    const used = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyC']);
    // event.code, not event.key: an active Chinese IME changes key but not code
    addEventListener('keydown', e => { if (used.has(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) { this.keys.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    // Embedded browsers may refuse pointer lock; then the view turns while a button is held
    let drag = false; const locked = () => document.pointerLockElement === this.dom;
    this.dom.addEventListener('click', async () => { if (locked() || this.dragLook) return; try { await this.dom.requestPointerLock(); } catch (e) { this.dragLook = e.name === 'WrongDocumentError' || e.name === 'NotSupportedError'; } });
    this.dom.addEventListener('mousedown', () => { drag = true; }); addEventListener('mouseup', () => { drag = false; });
    document.addEventListener('pointerlockchange', () => this.keys.clear());
    document.addEventListener('mousemove', e => {
      if (!(locked() || (this.dragLook && drag)) || Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      const k = this.sensitivity * (locked() ? 1 : 2);
      this.yaw -= e.movementX * k; this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch - e.movementY * k));
    });
  }

  spawn(x, z, yaw = 0, pitch = 0) { Object.assign(this.pos, { x, z, y: this.ground(x, z, 1e3) }); Object.assign(this.vel, { x: 0, y: 0, z: 0 }); this.yaw = yaw; this.pitch = pitch; this.sync(0); }

  /** Dash towards yaw: speed in m/s, for so many seconds. */
  dash(speed, time, yaw = this.yaw) { this.rush = time; this.rushing = speed; this.rushX = -Math.sin(yaw); this.rushZ = -Math.cos(yaw); }

  /** Terrain (or swimming level in deep water), or a box top reachable from maxY. */
  ground(x, z, maxY) { return Math.max(this.field.at(x, z), this.map.water - SWIM_DEPTH, this.col.floor(x, z, R * .7, maxY)); }

  update(dt) {
    if (!(dt > 0)) return; dt = Math.min(dt, .1); const n = Math.max(1, Math.ceil(dt / (1 / 120))); for (let i = 0; i < n; i++) this.step(dt / n); this.sync(dt);
  }

  step(dt) {
    const k = this.keys, p = this.pos, v = this.vel, stick = this.stick; let f = stick ? stick.y : k.has('KeyW') - k.has('KeyS'), s = stick ? stick.x : k.has('KeyD') - k.has('KeyA'); const l = Math.hypot(f, s) || 1; f /= l; s /= l;
    const low = k.has('KeyC') || this.col.ceiling(p.x, p.z, R * .8, p.y + .9) < p.y + 1.8; this.low = low; const height = low ? 1.2 : 1.8;
    const depth = this.map.water - p.y, wade = 1 - .55 * Math.max(0, Math.min(1, depth / 1.1)); const running = (stick ? stick.run : k.has('ShiftLeft') || k.has('ShiftRight')) && (f || s) && !low; this.running = running;
    const speed = (low ? CROUCH : running && !(this.armed && Math.hypot(v.x, v.z) < WALK + 1) ? RUN : WALK * (stick ? stick.far : 1)) * wade, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), rush = this.rush > 0, fast = this.rushing * wade, tx = rush ? this.rushX * fast : (-sy * f + cy * s) * speed, tz = rush ? this.rushZ * fast : (-cy * f - sy * s) * speed; this.rush -= dt;
    const a = this.rooted && rush ? 1 : 1 - Math.exp(-dt * (rush ? 40 : this.grounded ? 12 : 2.5)); v.x += (tx - v.x) * a; v.z += (tz - v.z) * a;
    if (k.has('Space') && this.grounded && !low && !this.rooted) { v.y = JUMP * (depth > .6 ? .6 : 1); this.grounded = false; }

    const onTerrain = this.grounded && Math.abs(p.y - this.field.at(p.x, p.z)) < .15; let mx = v.x * dt, mz = v.z * dt;
    if (onTerrain || !this.grounded) {
      // On slopes that are too steep, cancel the uphill part of the motion and slide down
      const [gx, gz] = this.field.gradient(p.x, p.z), g = Math.hypot(gx, gz);
      if (g > MAX_SLOPE && p.y - this.field.at(p.x, p.z) < .3 && depth < .2) { const ux = gx / g, uz = gz / g, up = mx * ux + mz * uz; if (up > 0) { mx -= ux * up; mz -= uz * up; } const sl = Math.min(3.5, (g - MAX_SLOPE) * 7) * dt; mx -= ux * sl; mz -= uz * sl; }
    }
    const lim = this.map.play, q = { x: Math.max(-lim, Math.min(lim, p.x + mx)), z: Math.max(-lim, Math.min(lim, p.z + mz)) };
    this.col.resolve(q, R, p.y + (this.grounded ? STEP : .05), p.y + height);
    // Speed kept is what was actually achieved, so walls stop you instead of storing momentum
    const ax = (q.x - p.x) / dt, az = (q.z - p.z) / dt; if (Math.hypot(ax, az) < Math.hypot(v.x, v.z)) { v.x = ax; v.z = az; } p.x = q.x; p.z = q.z;

    const g = this.ground(p.x, p.z, p.y + (this.grounded ? STEP : .05));
    if (this.grounded && p.y - g < .45) { const d = g - p.y; if (Math.abs(d) > .06) this.lift -= d; p.y = g; v.y = 0; }
    else {
      v.y -= GRAVITY * dt; const top = this.col.ceiling(p.x, p.z, R * .7, p.y + height - .1); p.y += v.y * dt; if (v.y > 0 && p.y + height > top) { p.y = top - height; v.y = 0; }
      this.grounded = false; if (p.y <= g) { if (v.y < -4) this.lift -= Math.min(.25, -v.y * .018); p.y = g; v.y = 0; this.grounded = true; }
    }
  }

  sync(dt) {
    const p = this.pos, sp = Math.hypot(this.vel.x, this.vel.z), e = (a, r) => 1 - Math.exp(-dt * r); this.eye += ((this.low ? EYE_LOW : EYE) - this.eye) * e(0, 11); this.lift = Math.max(-.5, Math.min(.5, this.lift)) * (1 - e(0, 14));
    if (this.grounded) this.bob += sp * dt * 1.75; const amp = Math.min(1, sp / WALK) * (this.grounded ? 1 : 0) * .028;
    this.cam.position.set(p.x + Math.cos(this.yaw) * Math.cos(this.bob) * amp * .6, p.y + this.eye + this.lift + Math.sin(this.bob * 2) * amp, p.z - Math.sin(this.yaw) * Math.cos(this.bob) * amp * .6); this.cam.rotation.set(this.pitch, this.yaw, 0);
    const fov = this.running && sp > WALK + .5 ? 79 : 73; if (Math.abs(this.cam.fov - fov) > .05) { this.cam.fov += (fov - this.cam.fov) * e(0, 8); this.cam.updateProjectionMatrix(); }
  }
}
