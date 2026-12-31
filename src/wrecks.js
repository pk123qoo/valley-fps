import * as THREE from 'three';
import * as S from './shaders.js';
import { findCars, STAGES, AXLE, PAINT } from './cars.js';
import { Debris, Ground, LIMIT } from './debris.js';
import { Smoke } from './smoke.js';
import { LOOKS } from './device.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), any = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const SMOKING = 2, SEEN = 90, BURNS = 75, FLAMES = 16, BLAST = 7.5;      // wrecks that smoke at once, how far away that is seen (metres), for how long (seconds) before it thins out; seconds of open fire after an explosion, and how far that reaches (metres)
const CLOSE = LOOKS.car;      // metres: cars nearer than this are drawn in full
const PLAIN = { bicycle: [.10, .28, .16, .12], scooter: [.70, .70, .68, .06], forklift: [.42, .06, .03, .06] };      // chips of the other vehicles

/** Everything a weapon can wreck: the cars of the scene, and the parked vehicles, which are knocked over. */
export class Wrecks {
  constructor(world, mat, model, spots, noise) {
    const { map, field, root } = world; Object.assign(this, { map, field, vehicles: world.vehicles }); this.group = new THREE.Group(); this.group.name = 'wrecks'; root.add(this.group);
    // One material each for single meshes and for batches: three.js would otherwise look for the right program again and again
    const skin = loose => mat(S.wreck, { uNoise: noise }, { side: THREE.DoubleSide, defines: loose ? { LOOSE: 1 } : {} }); this.fixed = skin(false); this.loose = skin(true); this.fixedMany = skin(false); this.looseMany = skin(true);
    this.ground = new Ground(field, map, null); this.debris = new Debris(this.group, this.looseMany, this.ground); this.smoke = new Smoke(this.group, mat, noise, this.ground);
    this.cars = findCars(this, model, spots, map, field); for (const c of this.cars) this.group.add(c.root); this.time = 0; this.shake = 0; this.flames = []; this.spots(); this.fleet(model);
    world.mirror.hide.push(this.smoke.mesh, this.debris.bits.mesh, this.dark, this.burnt, this.flash); world.casting.hide.push(this.smoke.mesh, this.debris.bits.mesh, this.dark, this.burnt, this.flash);
  }

  /** All cars nobody has hit yet, in two draws: near ones in full, the others with fewer triangles. */
  fleet(model) {
    const near = new THREE.BufferGeometry(); near.setAttribute('position', new THREE.BufferAttribute(model.place, 3)); near.setAttribute('normal', new THREE.BufferAttribute(model.normal, 3)); near.setAttribute('aCol', new THREE.BufferAttribute(model.paint, 4)); near.setIndex(new THREE.BufferAttribute(model.index, 1));
    this.herd = [near, model.far].map(g => { const m = new THREE.InstancedMesh(g, this.fixedMany, this.cars.length); m.frustumCulled = false; m.count = 0; this.group.add(m); return m; });
  }
  /** Leaves out those far away and those behind the camera. look: where it looks. */
  herdOut(eye, look) { const n = [0, 0], to = V(); for (const c of this.cars) { to.subVectors(c.root.position, eye); const d = to.length(), seen = d < LOOKS.far && (d < 7 || to.x * look.x + to.z * look.z > -4); if (c.awake) { c.root.visible = seen; continue; } if (!seen) continue; const k = d < CLOSE ? 0 : 1; this.herd[k].setMatrixAt(n[k]++, c.root.matrixWorld); } this.herd.forEach((m, k) => { m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true; }); }

  /** Links to the player once there is one. */
  attach(player) {
    this.player = player; this.ground.col = player.col; for (const c of this.cars) c.cabin = player.col.near(c.root.position.x, c.root.position.z).filter(o => Math.hypot(o.x - c.root.position.x, o.z - c.root.position.z) < .5 && Math.abs(o.hx - .82) < .001 && Math.abs(o.hz - .82) < .001);
    const box = this.gauge = Object.assign(document.createElement('div'), { className: 'damage', hidden: true }); this.gaugeText = document.createElement('span'); this.gaugeBar = document.createElement('i'); const track = document.createElement('b'); track.append(this.gaugeBar); box.append(this.gaugeText, track); document.body.append(box); this.gaugeTime = 0;
  }

  /** Draws one of everything, too small to see, so that the first blow does not stall. draw: draws the game's picture. */
  warm(draw) {
    const g = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['normal', 3], ['aCol', 4], ['aHurt', 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(3 * n), n)); const probes = [this.fixed, this.loose].map(m => new THREE.Mesh(g, m)), shown = [this.smoke.mesh, this.debris.bits.mesh, this.dark, this.flash]; for (const m of probes) { m.frustumCulled = false; this.group.add(m); } for (const m of shown) m.visible = true; this.smoke.geometry.instanceCount = 1;
    draw(); for (const m of probes) m.removeFromParent(); for (const m of shown) m.visible = false; this.smoke.geometry.instanceCount = 0;
  }

  /** Soft shade under the loose parts. */
  spots() {
    const n = LIMIT.panels, g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); this.shade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); g.setAttribute('aDark', this.shade);
    const m = this.dark = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ ...S.spot, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n); m.frustumCulled = false; m.renderOrder = 1; m.visible = false; this.group.add(m);
    // Burnt ground, and the flash of an explosion
    this.burnt = new THREE.InstancedMesh(g.clone(), m.material, 7); this.burntDark = new THREE.InstancedBufferAttribute(new Float32Array(7), 1); this.burnt.geometry.setAttribute('aDark', this.burntDark); this.burnt.frustumCulled = false; this.burnt.renderOrder = 1; this.burnt.count = 0; this.group.add(this.burnt);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ ...S.flash, uniforms: { uPower: { value: 0 } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending })); this.flash.frustumCulled = false; this.flash.renderOrder = 14; this.flash.visible = false; this.group.add(this.flash);
  }

  /**
   * The blade meets something. hit: from Hittables; along: the way it moves; power: 1 for an ordinary sword; first: is it the cut's first touch? Only that one does harm, the rest is scratches.
   */
  strike(hit, along, power, first) {
    const o = hit.owner; if (!o) return; if (!o.wake) { if (first) this.knock(o, hit, along, power); return; }
    const back = o.root.matrixWorld.clone().invert(), body = o.awake ? o.body.matrixWorld.clone().invert() : back, p = hit.point.clone().applyMatrix4(body), n = hit.normal.clone().transformDirection(back), part = hit.part;
    if (first) { const way = hit.normal.clone().multiplyScalar(-.8).addScaledVector(along, .65); if (way.lengthSq() < .01) way.copy(hit.normal).negate(); o.strike(p, n, way.normalize().transformDirection(back), power, part); this.tell(o); }
    if (o.awake && !o.broken && !o.gone.has(part)) o.scars.add(o, p, n, part, first);
  }

  /** Shows how far gone a car is. */
  tell(car) { const w = Math.round(car.wear * 100); this.gaugeText.textContent = car.broken ? '車輛炸毀' : `車輛損壞 ${w}%`; this.gaugeBar.style.width = (car.broken ? 100 : w) + '%'; this.gauge.classList.toggle('high', car.broken || car.wear >= STAGES.smoke); this.gauge.hidden = false; this.gaugeTime = 3; }

  /** A car has blown up: fire, smoke, pieces, and a push for everything around. */
  blast(car) {
    const at = car.root.localToWorld(V(0, .5, 0)), { smoke, debris, player: p } = this, up = V(0, 1, 0), v = V(); this.shake = Math.max(this.shake, clamp(1.6 - at.distanceTo(V(p.pos.x, p.pos.y + 1, p.pos.z)) / 22, 0, 1.4)); this.flames.push({ car, left: FLAMES, next: 0 });
    this.flash.position.copy(at); this.flash.position.y += .6; this.flash.scale.setScalar(17); this.flashing = .3;
    smoke.ring('burst', at.clone().setY(at.y - .4), 12, 6.5, 1.25); for (let i = 0; i < 9; i++) smoke.puff('soot', at.clone().add(V(any(-1.2, 1.2), any(0, .8), any(-1.2, 1.2))), V(any(-2, 2), any(1.5, 4.5), any(-2, 2)), any(.7, 1.1)); for (let i = 0; i < 18; i++) smoke.puff('ball', at.clone().add(V(any(-1.4, 1.4), any(-.2, .6), any(-1.4, 1.4))), V(any(-4, 4), any(1, 6), any(-4, 4)), any(.6, 1.15));
    for (let i = 0; i < 30; i++) { v.set(any(-1, 1), any(.35, 1.3), any(-1, 1)).normalize().multiplyScalar(any(5, 13)); debris.shard(at.clone().addScaledVector(v, .05), v, any(.06, .3), Math.random() < .5 ? [.05, .045, .04, .05] : [.45, .12, .01, .12]); } debris.scatter(120, at, up, 9, [.01, .06], [.07, .06, .055, .08], { spread: 1.5, around: .6 }); debris.scatter(50, at, up, 11, [.01, .04], PAINT, { spread: 1.6, around: .6 });
    const i = this.burnt.count; if (i < 7) { const [gx, gz] = this.field.gradient(at.x, at.z), m = new THREE.Matrix4(), n = V(-gx, 1, -gz).normalize(), x = V(1, 0, 0).applyQuaternion(car.root.quaternion); x.addScaledVector(n, -x.dot(n)).normalize(); m.makeBasis(x, n, x.clone().cross(n)); this.burnt.setMatrixAt(i, m.compose(car.root.position.clone().addScaledVector(n, .03), new THREE.Quaternion().setFromRotationMatrix(m), V(8.5, 1, 6.5))); this.burnt.count = i + 1; this.burntDark.setX(i, .8); this.burntDark.needsUpdate = this.burnt.instanceMatrix.needsUpdate = true; }
    for (const o of car.cabin || []) p.col.remove(o);
    // The pressure
    const push = (q, far = BLAST) => { const d = q.distanceTo(at); return d < far ? 1 - d / far : 0; }, me = V(p.pos.x, p.pos.y + .5, p.pos.z), k = push(me); if (k && !this.vehicles.riding) { p.dash(4 + 7 * k, .16 + .16 * k, Math.atan2(-(p.pos.x - at.x), -(p.pos.z - at.z))); if (p.grounded) { p.vel.y = 2 + 3 * k; p.grounded = false; } }
    for (const b of debris.bodies) { const q = b.age > .1 ? push(b.pos) : 0; if (q) { b.asleep = false; b.quiet = 0; b.vel.add(b.pos.clone().sub(at).normalize().multiplyScalar(9 * q)).y += 4 * q; b.spin.add(V(any(-6, 6), any(-6, 6), any(-6, 6))); } }
    for (const o of this.vehicles.list) { const q = push(o.root.position); if (q && o !== this.vehicles.riding) { const side = (o.x - at.x) * Math.sin(o.yaw) + (o.z - at.z) * Math.cos(o.yaw); this.vehicles.knock(o, Math.sign(side || 1) * (1 + 2 * q)); } }
    for (const c of this.cars) { const q = c !== car && !c.broken ? push(c.root.position, BLAST + 1.5) : 0; if (q) { const n = at.clone().sub(c.root.position).normalize().transformDirection(c.root.matrixWorld.clone().invert()); c.strike(V(clamp(n.x * 2, -1.8, 1.8), .55, Math.sign(n.z) * 1.0), n, n.clone().negate(), 5 * q, 'shell'); } }
  }

  /** What is left of it comes down again. */
  land(car, speed) { const at = car.root.localToWorld(V(0, .1, 0)); this.smoke.ring('dust', at, 10, 2.6, 1.3); this.shake = Math.max(this.shake, .5); for (let i = 0; i < 6; i++) this.debris.shard(car.root.localToWorld(V(any(-1.6, 1.6), .3, any(-1, 1))), V(any(-2, 2), any(1, 3), any(-2, 2)), any(.05, .16), [.05, .045, .04, .05]); }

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

  update(dt, eye, look) {
    const { player: p, cars, debris } = this; this.time += dt;
    for (const c of cars) c.update(dt); debris.update(dt, { x: p.pos.x, y: p.pos.y, z: p.pos.z, vx: p.vel.x, vz: p.vel.z });
    for (const b of debris.bodies) if (b.mesh && !b.dusty && !b.asleep && b.age > .05) { const y = this.ground.at(b.pos.x, b.pos.z, b.pos.y + .1); if (b.pos.y - b.r * .8 < y) { b.dusty = true; for (let i = 0; i < 2 + b.r * 2; i++) this.smoke.puff('dust', V(b.pos.x, y + .05, b.pos.z), V(any(-1, 1), any(.1, .5), any(-1, 1)), .5 + b.r * .5); } }
    this.fume(dt, eye); this.burn(dt, eye); this.smoke.update(dt, eye); this.shadows(); this.herdOut(eye, look); this.shake *= Math.exp(-dt * 3.2);
    if (this.flashing > 0) { this.flashing -= dt; this.flash.visible = this.flashing > 0; this.flash.material.uniforms.uPower.value = 1.5 * Math.max(0, this.flashing / .3) ** 2; }
    if (this.gaugeTime > 0 && (this.gaugeTime -= dt) <= 0) this.gauge.hidden = true;
  }

  fume(dt, eye) {
    const list = this.cars.filter(c => c.wear >= STAGES.steam && c.root.position.distanceTo(eye) < SEEN).sort((a, b) => a.root.position.distanceToSquared(eye) - b.root.position.distanceToSquared(eye)).slice(0, SMOKING);
    for (const c of list) {
      const black = c.wear >= STAGES.smoke; c.fuming = (c.fuming || 0) + dt; const weak = clamp(1.25 - c.fuming / BURNS, .25, 1); c.smoke += dt * (black ? c.broken ? 5 : 3.6 : 2.6) * (weak * .6 + .4); if (c.smoke < 1) continue; c.smoke = 0;
      const at = c.body.localToWorld(V(AXLE + any(-.35, .25), .62, any(-.4, .4))); this.smoke.puff(black ? 'smoke' : 'steam', at, V(any(-.15, .15), any(.5, .9), any(-.15, .15)), black ? .7 + .3 * weak : .9, weak);
    }
  }

  /** Open fire on what an explosion left. */
  burn(dt, eye) {
    for (const f of this.flames) { f.left -= dt; f.next -= dt; if (f.next > 0 || f.car.root.position.distanceTo(eye) > SEEN) continue; const k = clamp(f.left / FLAMES, 0, 1); f.next = .045 + .12 * (1 - k); f.spot = ((f.spot || 0) + 1) % 4; const [x, z] = [[1.1, .2], [-.3, -.5], [-1.3, .3], [.2, .5]][f.spot], at = f.car.body.localToWorld(V(x + any(-.3, .3), .28, z + any(-.25, .25))); this.smoke.puff('fire', at, V(any(-.2, .2), any(.4, 1.1), any(-.2, .2)), .55 + .7 * k); if (Math.random() < .12) this.smoke.puff('soot', at.setY(at.y + .7), V(any(-.2, .2), 1.4, any(-.2, .2)), .42, .8); }
    this.flames = this.flames.filter(f => f.left > 0);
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
