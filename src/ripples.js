import * as THREE from 'three';

const SPAN = 26, CELLS = 256, STEP = 1 / 60, SPEED = 1.5, CALM = 9, MAX = 6;      // metres of water around the player that can ripple; grid; seconds per step; speed of the rings, m/s; seconds it goes on after the last touch; bodies per step
const V4 = () => new THREE.Vector4(), cell = SPAN / CELLS;

/** Water that is moved by what passes through it. A small height map around the player: red is the height now, green a step ago (metres), blue the churned trail left behind. */
export class Ripples {
  constructor(renderer, map, shared) {
    const make = () => new THREE.WebGLRenderTarget(CELLS, CELLS, { type: THREE.HalfFloatType, depthBuffer: false }); Object.assign(this, { renderer, level: map.water, now: make(), last: make(), at: new THREE.Vector2(1e5, 1e5), rest: Infinity, time: 0, bodies: [], old: new Map() });
    this.uniforms = { uRipple: { value: this.now.texture }, uRippleAt: { value: new THREE.Vector3(1e5, 1e5, SPAN) } };      // what the water and the river bed read
    this.material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { uHeight: shared.uHeight, uSize: shared.uSize, uFrom: { value: null }, uShift: { value: new THREE.Vector2() }, uAt: { value: this.at }, uWay: { value: Array.from({ length: MAX }, V4) }, uBody: { value: Array.from({ length: MAX }, V4) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `uniform sampler2D uFrom; uniform highp sampler2D uHeight; uniform float uSize; uniform vec2 uShift, uAt; uniform vec4 uWay[${MAX}], uBody[${MAX}]; varying vec2 vUv;
        float land(vec2 p) { return texelFetch(uHeight, ivec2(clamp(p + uSize * .5 + .5, 0., uSize)), 0).r; }
        float lump(vec2 p, vec2 c, float r) { vec2 d = (p - c) / r; return exp(-dot(d, d) * 2.); }
        void main() {
          vec2 uv = vUv + uShift, p = (vUv - .5) * ${SPAN.toFixed(1)} + uAt; float e = 1. / ${CELLS.toFixed(1)}, m = ${cell}; vec4 c = texture2D(uFrom, uv); if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) c = vec4(0.);
          float sum = 0., foam = 0.; for (int i = 0; i < 4; i++) { vec2 d = i == 0 ? vec2(1., 0.) : i == 1 ? vec2(-1., 0.) : i == 2 ? vec2(0., 1.) : vec2(0., -1.); vec4 q = texture2D(uFrom, uv + d * e); sum += land(p + d * m) > 0. ? c.r : q.r; foam += q.b; }      // rings bounce off the banks
          float h = c.r + (c.r - c.g) * .992 + ${((SPEED * STEP / cell) ** 2).toFixed(5)} * (sum - 4. * c.r); h *= .998; float b = mix(c.b, foam * .25, .025) * .9955;      // the trail widens and thins out
          for (int i = 0; i < ${MAX}; i++) { vec4 w = uWay[i], k = uBody[i]; if (k.x <= 0.) continue; float to = lump(p, w.zw, k.x), from = lump(p, w.xy, k.x); h += k.y * (to - from) - k.z * to; b = max(b, min(1., k.w * lump(p, w.zw, k.x * 1.5))); }
          vec2 s = smoothstep(0., .08, min(vUv, 1. - vUv)); gl_FragColor = vec4(clamp(h, -.25, .25) * s.x * s.y, c.r * s.x * s.y, b * s.x * s.y, 1.); }` });
    this.scene = new THREE.Scene(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)); const mesh = new THREE.Mesh(g, this.material); mesh.frustumCulled = false; this.scene.add(mesh); this.camera = new THREE.Camera();
  }

  /** Something is in the water at x, z this frame. It is followed by `name`; radius in metres; sink: how hard it is pressed down now, 0 to 1. */
  touch(name, x, z, radius, sink = 0) { const o = this.old.get(name); this.bodies.push({ name, x, z, radius, sink, from: o && Math.hypot(o.x - x, o.z - z) < 1.5 ? o : { x, z } }); }

  update(dt, focus) {
    const { bodies: list, old, material: { uniforms: u } } = this; old.clear(); for (const b of list) old.set(b.name, { x: b.x, z: b.z });
    const stir = list.some(b => b.sink || Math.hypot(b.x - b.from.x, b.z - b.from.z) > .002); if (stir) this.rest = 0; else this.rest += dt; if (this.rest > CALM) { list.length = 0; this.uniforms.uRippleAt.value.x = 1e5; this.at.set(1e5, 1e5); return; }
    // The map moves along in whole cells, so nothing in it blurs
    const x = Math.round(focus.x / cell) * cell, z = Math.round(focus.z / cell) * cell; u.uShift.value.set((x - this.at.x) / SPAN, (z - this.at.y) / SPAN); this.at.set(x, z); this.time = Math.min(this.time + dt, STEP * 4); const r = this.renderer, back = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; let first = true;
    if (this.time < STEP) { this.at.x -= u.uShift.value.x * SPAN; this.at.y -= u.uShift.value.y * SPAN; for (const b of list) old.set(b.name, b.from); list.length = 0; r.autoClear = auto; return; }      // faster screens than the steps: wait for the next frame
    while (this.time >= STEP) {
      this.time -= STEP; for (let i = 0; i < MAX; i++) { const b = first && list[i]; if (!b) { u.uBody.value[i].set(0, 0, 0, 0); continue; } const d = Math.hypot(b.x - b.from.x, b.z - b.from.z); u.uWay.value[i].set(b.from.x, b.from.z, b.x, b.z); u.uBody.value[i].set(b.radius, .20 * Math.min(1, b.radius / .3), b.sink * .16, Math.min(1, d / Math.max(dt, .001) * .55 + b.sink)); }
      [this.now, this.last] = [this.last, this.now]; u.uFrom.value = this.last.texture; r.setRenderTarget(this.now); r.render(this.scene, this.camera); u.uShift.value.set(0, 0); first = false;
    }
    r.setRenderTarget(back); r.autoClear = auto; list.length = 0; this.uniforms.uRipple.value = this.now.texture; this.uniforms.uRippleAt.value.set(this.at.x, this.at.y, SPAN);
  }

  /** All that can touch the water: the player, a vehicle's wheels, a blade that cuts through the surface. */
  gather(dt, player, vehicles, weapon) {
    const { level } = this, p = player.pos, v = vehicles.riding; this.beat = (this.beat || 0) + dt;
    if (v) { const c = Math.cos(v.yaw) * .55, s = -Math.sin(v.yaw) * .55; for (const k of [1, -1]) if (v.y < level - .02) this.touch('wheel' + k, v.x + c * k, v.z + s * k, .18); this.wet = false; return; }
    const wet = p.y < level - .05 && p.y + 1.75 > level; if (wet) { const fall = !this.wet && player.dive < -1 ? Math.min(1, -player.dive / 6) : 0, sway = this.beat > 1.3 ? .06 : 0; if (sway) this.beat = 0; this.touch('player', p.x, p.z, .32, fall || sway); } this.wet = wet; player.dive = player.vel.y;
    if (weapon.t > weapon.cut.strike && weapon.t < weapon.cut.hold && !weapon.sheathed) { const [a, b] = weapon.blade(weapon.t); if ((a.y - level) * (b.y - level) < 0) { const k = (a.y - level) / (a.y - b.y), x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k; this.touch('blade', x, z, .14, .25); } }
  }
}
