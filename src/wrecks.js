import * as THREE from 'three';
import * as S from './shaders.js';
import { findCars, STAGES, NEAR } from './cars.js';
import { Debris, Ground, LIMIT } from './debris.js';
import { Smoke } from './smoke.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), any = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const SMOKING = 2, SEEN = 90, BURNS = 75;      // wrecks that smoke at once, how far away that is seen (metres), and for how long (seconds) before it thins out
const PLAIN = { bicycle: [.10, .28, .16, .12], scooter: [.70, .70, .68, .06], forklift: [.42, .06, .03, .06] };      // chips of the other vehicles

/** Everything a weapon can wreck: the cars of the scene, and the parked vehicles, which are knocked over. */
export class Wrecks {
  constructor(world, mat, light, noise) {
    const { map, field, root } = world; Object.assign(this, { map, field, vehicles: world.vehicles }); this.group = new THREE.Group(); this.group.name = 'wrecks'; root.add(this.group);
    this.fixed = mat(S.wreck, { uLightMap: light, uNoise: noise }, { side: THREE.DoubleSide }); this.loose = mat(S.wreck, { uLightMap: light, uNoise: noise }, { side: THREE.DoubleSide, defines: { LOOSE: 1 } });
    this.colours = Object.fromEntries(Object.entries(map.carMats).map(([k, c]) => [k, [...c.color, c.f0]])); this.ground = new Ground(field, map, null); this.debris = new Debris(this.group, this.loose, this.ground); this.smoke = new Smoke(this.group, mat, noise, this.ground);
    this.cars = findCars(this, world.solids, map, field); for (const c of this.cars) this.group.add(c.root); this.time = 0; this.spots();
    world.mirror.hide.push(this.smoke.mesh, this.debris.bits.mesh, this.dark); world.casting.hide.push(this.smoke.mesh, this.debris.bits.mesh, this.dark);
  }

  /** Links to the player once there is one. */
  attach(player) { this.player = player; this.ground.col = player.col; }

  /** Draws one of everything, too small to see, so that the first blow does not stall. draw: draws the game's picture. */
  warm(draw) {
    const g = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['normal', 3], ['uv1', 2], ['aCol', 4], ['aHurt', 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(3 * n), n)); const probes = [this.fixed, this.loose].map(m => new THREE.Mesh(g, m)), shown = [this.smoke.mesh, this.debris.bits.mesh, this.dark]; for (const m of probes) { m.frustumCulled = false; this.group.add(m); } for (const m of shown) m.visible = true; this.smoke.geometry.instanceCount = 1;
    draw(); for (const m of probes) m.removeFromParent(); for (const m of shown) m.visible = false; this.smoke.geometry.instanceCount = 0;
  }

  /** Soft shade under the loose parts. */
  spots() {
    const n = LIMIT.panels, g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); this.shade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); g.setAttribute('aDark', this.shade);
    const m = this.dark = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ ...S.spot, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n); m.frustumCulled = false; m.renderOrder = 1; m.visible = false; this.group.add(m);
  }

  /**
   * The blade meets something. hit: from Hittables; along: the way it moves; power: 1 for an ordinary sword; first: is it the cut's first touch? Only that one does harm, the rest is scratches.
   */
  strike(hit, along, power, first) {
    const o = hit.owner; if (!o) return; if (!o.wake) { if (first) this.knock(o, hit, along, power); return; }
    if (!o.ready) o.finish(); const back = o.root.matrixWorld.clone().invert(), body = o.awake ? o.body.matrixWorld.clone().invert() : back, p = hit.point.clone().applyMatrix4(body), n = hit.normal.clone().transformDirection(back);
    const part = hit.part || o.skin.cast(new THREE.Ray(p.clone().addScaledVector(n, .05), n.clone().negate()), p.clone().addScaledVector(n, .05), p.clone().addScaledVector(n, -.08), .2)?.part || 'shell';
    if (first) { const way = hit.normal.clone().multiplyScalar(-.8).addScaledVector(along, .65); if (way.lengthSq() < .01) way.copy(hit.normal).negate(); o.strike(p, n, way.normalize().transformDirection(back), power, part); }
    if (o.awake && !o.gone.has(part)) o.scars.add(o, p, n, part, first);
  }

  /** After a skill's blow a scratch must not go on from there. */
  lift(hit) { if (hit.owner?.scars) hit.owner.scars.last = null; }

  /** Scooters and bicycles fall over, a forklift only shakes. */
  knock(v, hit, along, power) {
    const kind = Object.keys(PLAIN).find(k => v.o.model.includes(k)), way = hit.normal.clone().negate().multiplyScalar(.6).add(along), side = -way.x * Math.sin(v.yaw) * -1 + way.z * Math.cos(v.yaw); this.vehicles.knock(v, Math.sign(side || 1) * clamp(Math.abs(side), .8, 1.3) * power);
    this.debris.scatter(Math.round(9 + 7 * power), hit.point, hit.normal, 2.6, [.006, .03], PLAIN[kind], { around: .04 }); for (let i = 0; i < 1 + power; i++) this.debris.shard(hit.point.clone().addScaledVector(hit.normal, .05), hit.normal.clone().multiplyScalar(any(1, 2.6)).add(V(any(-1, 1), any(.8, 2.2), any(-1, 1))), any(.03, .09), Math.random() < .5 ? PLAIN[kind] : [.10, .10, .105, .12]);
    const at = V(v.x, v.y + .05, v.z); for (let i = 0; i < 2 + power; i++) this.smoke.puff('dust', at, V(any(-.8, .8), any(.1, .5), any(-.8, .8)), .6, .8);
  }

  /** Paint and metal that a blow throws off. */
  flakes(point, away, power, paint) {
    const { debris } = this; debris.scatter(Math.round(14 + 16 * power), point, away, 2.4 + power * .8, [.006, .036], paint, { flat: .15, around: .06 }); debris.scatter(Math.round(5 + 5 * power), point, away, 3 + power, [.006, .03], [.22, .22, .23, .3], { around: .05 });
    for (let i = 0; i < Math.round(1 + 2.2 * power); i++) debris.shard(point.clone().addScaledVector(away, .06), away.clone().multiplyScalar(any(1, 2.4 + power)).add(V(any(-1, 1), any(.6, 2.6), any(-1, 1))), any(.035, .07 + .06 * power), Math.random() < .65 ? paint : [.12, .12, .125, .16]);
    this.smoke.puff('dust', point, away.clone().multiplyScalar(.9), .5 + .2 * power, .7);
  }

  /** Dust that a shaken car lets fall. */
  dirt(car, power) { for (let i = 0; i < Math.round(4 + 3 * power); i++) this.smoke.puff('dust', car.root.localToWorld(V(any(-2, 2), .1, any(-1, 1))), V(any(-.9, .9), any(.05, .35), any(-.9, .9)), .85 + .2 * power, .9); }

  update(dt, eye) {
    const { player: p, cars, debris } = this; this.time += dt;
    // A car is made ready for the blade while the player walks up to it, a few milliseconds per frame
    for (const c of cars) if (!c.ready && Math.hypot(c.root.position.x - p.pos.x, c.root.position.z - p.pos.z) < NEAR) { c.making ||= c.prepare(); const end = performance.now() + 2.5; while (performance.now() < end) if (c.making.next().done) break; break; }
    for (const c of cars) c.update(dt); debris.update(dt, { x: p.pos.x, y: p.pos.y, z: p.pos.z, vx: p.vel.x, vz: p.vel.z });
    for (const b of debris.bodies) if (b.mesh && !b.dusty && !b.asleep && b.age > .05) { const y = this.ground.at(b.pos.x, b.pos.z, b.pos.y + .1); if (b.pos.y - b.r * .8 < y) { b.dusty = true; for (let i = 0; i < 2 + b.r * 2; i++) this.smoke.puff('dust', V(b.pos.x, y + .05, b.pos.z), V(any(-1, 1), any(.1, .5), any(-1, 1)), .5 + b.r * .5); } }
    this.fume(dt, eye); this.smoke.update(dt, eye); this.shadows();
  }

  fume(dt, eye) {
    const list = this.cars.filter(c => c.harm >= STAGES.steam && c.root.position.distanceTo(eye) < SEEN).sort((a, b) => a.root.position.distanceToSquared(eye) - b.root.position.distanceToSquared(eye)).slice(0, SMOKING);
    for (const c of list) {
      const black = c.harm >= STAGES.smoke; c.fuming = (c.fuming || 0) + dt; const weak = clamp(1.25 - c.fuming / BURNS, .25, 1); c.smoke += dt * (black ? c.broken ? 5 : 3.6 : 2.6) * (weak * .6 + .4); if (c.smoke < 1) continue; c.smoke = 0;
      const open = c.gone.has('hood'), at = c.body.localToWorld(V(c.kind.wheels[0] + any(-.25, .35), open ? .72 : .92, open ? any(-.3, .3) : any(-.6, .6))); this.smoke.puff(black ? 'smoke' : 'steam', at, V(any(-.15, .15), any(.5, .9), any(-.15, .15)), black ? .7 + .3 * weak : .9, weak);
    }
  }

  shadows() {
    const { dark, debris, shade } = this, list = debris.bodies.filter(b => b.mesh); dark.visible = list.length > 0; dark.count = list.length; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(), x = V(), z = V(), up = V(), at = V();
    list.forEach((b, i) => {
      const y = this.ground.at(b.pos.x, b.pos.z, b.pos.y + .1), high = Math.max(0, b.pos.y - y), [gx, gz] = this.field.gradient(b.pos.x, b.pos.z); up.set(-gx, 1, -gz).normalize(); const ex = [0, 0]; [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((a, k) => { x.set(...a).applyQuaternion(b.turn); ex[0] = Math.max(ex[0], Math.hypot(x.x, x.z) * b.half[k]); });
      // Turned with the part's longer side
      x.set(1, 0, 0).applyQuaternion(b.turn); if (Math.hypot(x.x, x.z) < .5) x.set(0, 0, 1).applyQuaternion(b.turn); x.addScaledVector(up, -x.dot(up)).normalize(); z.crossVectors(x, up); let w = 0, l = 0; [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((a, k) => { at.set(...a).applyQuaternion(b.turn); w += Math.abs(at.dot(x)) * b.half[k]; l += Math.abs(at.dot(z)) * b.half[k]; });
      m.makeBasis(x, up, z); q.setFromRotationMatrix(m); dark.setMatrixAt(i, m.compose(at.set(b.pos.x, y + .012, b.pos.z), q, s.set(w * 2.3 + high * .4, 1, l * 2.3 + high * .4))); shade.setX(i, .55 * clamp(1 - high / 1.6, 0, 1));
    }); if (list.length) { dark.instanceMatrix.needsUpdate = true; shade.needsUpdate = true; }
  }
}
