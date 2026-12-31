import * as THREE from 'three';
import * as S from './shaders.js';
import { LOOKS } from './device.js';

// Smoke and dust: soft puffs that face the camera, all in one draw. The sun lights them from its side; they fade towards the ground instead of being cut by it.
const MOST = Math.round(110 * LOOKS.some), WIND = [.38, .16];      // puffs at once; metres per second along x and z
const any = (a, b) => a + Math.random() * (b - a);
/** tone: colour; size: metres at first and at the end; life: seconds; rise: upward pull; thick: how much it hides. */
export const PUFFS = {
  dust: { tone: [.47, .40, .31], size: [.45, 2.1], life: 2.3, rise: .14, thick: .95, drag: 2.6 },
  burst: { tone: [.44, .37, .29], size: [.9, 3.8], life: 3.8, rise: .28, thick: 1.1, drag: 2.0 },
  steam: { tone: [.72, .74, .76], size: [.18, 1.3], life: 2.3, rise: .9, thick: .55, drag: .9 },
  smoke: { tone: [.075, .072, .07], size: [.34, 2.3], life: 3.6, rise: 1.0, thick: 1.0, drag: .7 },
  // Colours above 1.5 burn: they shine by themselves
  fire: { tone: [3, 1, .2], size: [.75, 1.5], life: .8, rise: 2.6, thick: 1.6, drag: 1.4 },
  ball: { tone: [3, 1, .2], size: [1.7, 5.2], life: 1.25, rise: 1.6, thick: 2, drag: 2.8 },
  soot: { tone: [.05, .047, .045], size: [1.0, 4.6], life: 5.2, rise: 1.5, thick: 1.15, drag: 1.1 },
};

export class Smoke {
  constructor(parent, mat, noise, ground) {
    this.ground = ground; this.puffs = []; const g = this.geometry = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const k of ['iPlace', 'iLook', 'iTone']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.instanceCount = 0;
    const m = this.mesh = new THREE.Mesh(g, mat(S.smoke, { uNoise: noise }, { transparent: true, depthWrite: false })); m.frustumCulled = false; m.renderOrder = 13; m.visible = false; parent.add(m);
  }

  /** One puff of a kind at pos, moving with vel; scale: times its usual size. */
  puff(kind, pos, vel, scale = 1, thick = 1) {
    const k = PUFFS[kind]; if (this.puffs.length >= MOST) this.puffs.shift();
    this.puffs.push({ k, pos: pos.clone(), vel: vel.clone(), age: 0, life: k.life * any(.8, 1.25), size: scale * any(.8, 1.25), turn: any(0, 6.28), rate: any(-.5, .5), seed: Math.random(), thick: k.thick * thick, tone: any(.85, 1.15), floor: this.ground.at(pos.x, pos.z, pos.y + .1) });
  }

  /** n puffs that roll outwards along the ground. */
  ring(kind, pos, n, speed, scale = 1) { const v = new THREE.Vector3(), p = new THREE.Vector3(); for (let i = 0; i < n; i++) { const a = (i + Math.random()) / n * 6.283, s = any(.5, 1); v.set(Math.cos(a) * speed * s, any(.1, .5), Math.sin(a) * speed * s); p.copy(pos).addScaledVector(v, .08); this.puff(kind, p, v, scale); } }

  update(dt, eye) {
    const { puffs, geometry: g, mesh } = this; for (const p of puffs) { p.age += dt; const d = Math.exp(-dt * p.k.drag); p.vel.multiplyScalar(d); p.vel.y += p.k.rise * dt * (1 + p.k.drag); p.vel.x += WIND[0] * dt * p.k.drag; p.vel.z += WIND[1] * dt * p.k.drag; p.pos.addScaledVector(p.vel, dt); p.turn += p.rate * dt; }
    this.puffs = puffs.filter(p => p.age < p.life); const list = this.puffs; mesh.visible = list.length > 0; g.instanceCount = list.length; if (!list.length) return;
    for (const p of list) p.far = p.pos.distanceToSquared(eye); list.sort((a, b) => b.far - a.far); const { iPlace, iLook, iTone } = g.attributes;
    list.forEach((p, i) => { const t = p.age / p.life, [a, b] = p.k.size, s = (a + (b - a) * (1 - (1 - t) ** 2)) * p.size; iPlace.setXYZW(i, p.pos.x, Math.max(p.pos.y, p.floor + s * .22), p.pos.z, s); iLook.setXYZW(i, p.turn, t, p.seed, p.thick * Math.min(1, p.age * 9) * (1 - t) ** 1.3); iTone.setXYZW(i, ...p.k.tone.map(c => c * p.tone), p.floor); });
    for (const q of [iPlace, iLook, iTone]) q.needsUpdate = true;
    // The oldest go first when there are too many, not the farthest
    list.sort((a, b) => b.age / b.life - a.age / a.life);
  }
}
