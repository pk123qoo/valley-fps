import * as THREE from 'three';
import { Body, level, PALM } from './body.js';
import { Moves, blend, HIPS as HIPS_AT, FEET, KNEES, WRIST, ELBOW, PELVIS, CHEST, HEAD, SOLES, TOES } from './moves.js';
import * as S from './shaders.js';
import { STOWED } from './weapon.js';
import { LOOKS } from './device.js';
import { groundPatch, aimSun } from './vehicles.js';

// The player's figure: a Mixamo character (src/body.js). Standing, walking, running, jumping and the great slash come from motion clips (src/moves.js); cuts, skills, crouching and riding from code. Metres; it stands on the origin and faces -Z.
const ANKLE = .158, SHOULDER = [.16, .38], EYE = 1.68;      // height of the ankles over the heels, and from the hips' middle to a shoulder
/** A sword carried in the left hand: where the wrist hangs from the shoulder, how much of the arm's swing is left out running and in the air, which way the blade points, how high its tip stays over the ground. */
const HANG = { arm: [-.10, -.455, -.02], still: .6, blade: [-.16, -1], tip: .10 };
/** Putting that sword away at the right side of the waist. first: the left wrist from the middle of the hips, in the frame of the chest, and the ways of blade and edge there: in front of the belly, point down. Then, in the frame of the hips: the place of the sword's guard, the way of the blade, `edge` as the hand holds it and `lies`, where the cutting edge ends up, so that its flat side is on the hip; it slides in over the last `slide` metres. turn: how far the chest turns for the left hand to get there; aside: how far the right arm keeps from it. */
const STOW = { first: { wrist: [-.06, .16, -.40], blade: [.30, -.90, -.10], edge: [.75, .1, .1] }, guard: [.166, .10, -.20], blade: [.10, -.30, 1], edge: [.85, -.45, 0], lies: [0, 1, 0], slide: .20, turn: .55, aside: .09 };
const PACE = [2.2, 5.2], JUMP = 6.6, HASTE = 1.5, STEADY = .6;      // speeds in m/s at which it walks and at which it runs, a mix in between; upward speed of a jump (src/player.js); how much faster than the clip it gets up after landing; part of the chest's swing left out with both hands on the hilt, all of it standing
/** On a vehicle: hips (forward of the middle, up), lean of the back, feet (forward, up, sideways) where there are no pedals. */
const SEAT = { scooter: { hips: [-.19, .86], lean: .52, feet: [.17, .33, .13] }, bicycle: { hips: [-.15, .98], lean: .92 } };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, smooth = x => x * x * (3 - 2 * x), near = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));

export class Hero {
  /** Downloads the figure; needs nothing else to be there yet. */
  static fetch() { return Promise.all([Body.load(), Moves.load()]); }
  static async load(renderer, world, player, parts = Hero.fetch()) { return new Hero(renderer, world, player, ...await parts); }

  constructor(renderer, world, player, body, moves) {
    const { vehicles: cars, map, field } = world; Object.assign(this, { renderer, player, map, field, cars, moves, guard: 0, landed: Infinity, yaw: player.yaw, phase: 0, gait: 0, air: 0, back: 0, twist: 0, i: 0, r: 1.35, mid: .95, toSun: new THREE.Matrix4(), time: 0 });
    this.eye = new THREE.PerspectiveCamera(); this.eye.rotation.order = 'YXZ'; const root = this.root = new THREE.Group(); root.name = 'hero'; world.root.add(root);
    const target = this.target = new THREE.WebGLRenderTarget(LOOKS.shadow, LOOKS.shadow, { depthTexture: new THREE.DepthTexture(LOOKS.shadow, LOOKS.shadow, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), shade = { uShade: target.depthTexture, uTexel: 1.6 / LOOKS.shadow };
    this.all = { sun: cars.sun, side: cars.side, high: cars.high, cols: 1, shade, mat: cars.mat, group: world.root };
    this.material = cars.mat(S.vehicle, { ...shade, uToSun: this.toSun, uBias: .012, uOpen: 0, ...body.maps }, { side: THREE.DoubleSide });
    this.body = body; body.dress(this.material); root.add(body.root); for (const t of Object.values(body.maps)) renderer.initTexture(t);
    this.floor = groundPatch(this.all, this, .16, .12); this.stage = new THREE.Scene(); this.stage.overrideMaterial = new THREE.ShaderMaterial({ ...S.sunDepth, uniforms: { uToSun: { value: this.toSun } }, side: THREE.DoubleSide }); this.sunEye = new THREE.Camera(); this.sunEye.projectionMatrix.makeScale(1e-4, 1e-4, 1e-4);
  }

  /** Before the weapon moves: where the figure stands and looks. */
  move(dt, weapon) {
    const { player: p, eye } = this, v = p.vel, speed = Math.hypot(v.x, v.z), busy = weapon.t < weapon.cut.back, e = r => 1 - Math.exp(-dt * r); this.busy = busy; this.speed = speed; this.time += dt;
    const goal = busy ? weapon.casting ? this.yaw : p.yaw : speed > .5 ? Math.atan2(-v.x, -v.z) : this.yaw; this.yaw = mix(this.yaw, near(this.yaw, goal), e(busy ? 30 : 11)); this.tilt = mix(this.tilt || 0, busy && !weapon.casting ? clamp(p.pitch + .2, -.65, .4) : 0, e(20));
    this.sink = EYE - p.eye; eye.position.set(p.pos.x, p.pos.y + p.eye + this.sink * .32 + p.lift, p.pos.z); eye.rotation.set(this.tilt, this.yaw, 0); eye.updateMatrixWorld();
  }

  /** Bring a sword at p, turned by q, to where both hands reach its hilt. shoulders: gives their places (right, left). */
  within(p, q, grips, shoulders, spare = .006) {
    const { body } = this, arm = body.arm[0] + body.arm[1] - spare, d = V(), wrists = grips.map((y, i) => V(i ? -PALM[1] : PALM[1], y, PALM[0]).applyQuaternion(q));
    for (let n = 0; n < 24; n++) { let far = 0; const from = shoulders(); wrists.forEach((w, i) => { const l = d.copy(p).add(w).sub(from[i]).length(), over = l - arm; if (over > 0) { p.addScaledVector(d, -over / l); far = Math.max(far, over); } }); if (far < .001) break; }
  }

  /** The same for a cut from code, in the frame of the figure's eye: the chest turns after the sword. */
  reach(p, q, grips) {
    const { eye, body, player } = this, tilt = new THREE.Quaternion().setFromAxisAngle(V(1), eye.rotation.x), turned = tilt.clone().multiply(q), up = V(0, 1, 0), y = ANKLE + (body.leg[0] + body.leg[1]) * 1.046 - .04 - this.sink * .64 + SHOULDER[1] - (eye.position.y - player.pos.y - player.lift); p.applyQuaternion(tilt);
    this.within(p, turned, grips, () => { const a = follow(p.x); return [1, -1].map(k => V(k * SHOULDER[0]).applyAxisAngle(up, a).add(V(0, y, -.02))); }, .04); p.applyQuaternion(tilt.invert());
  }

  /** The sword in the slash at x, 0 to 1, as the clip swings it, in the frame of the figure's eye. grips: heights of the hands on the hilt (right, left). */
  sword(x, p, q, grips) {
    const { moves, body, eye } = this, f = moves.at('slash', x), s = moves.sword(x), leg = body.leg[0] + body.leg[1], arm = body.arm[0] + body.arm[1], turn = o => new THREE.Quaternion(f[o], f[o + 1], f[o + 2], f[o + 3]);
    const from = body.shoulders(V(f[0] * leg, f[1] * leg + ANKLE, f[2] * leg), turn(PELVIS), turn(CHEST)); q.set(s[3], s[4], s[5], s[6]).normalize(); p.copy(from[0]).add(from[1]).multiplyScalar(.5).add(V(s[0], s[1], s[2]).multiplyScalar(arm)).sub(V(0, (grips[0] + grips[1]) / 2, 0).applyQuaternion(q));
    this.within(p, q, grips, () => from);      // the clip was made for another build
    p.y -= eye.position.y - this.player.pos.y - this.player.lift;
  }

  /** After the weapon moved: every limb. */
  pose(dt, weapon) {
    const { root, player: p, cars } = this, ride = cars.riding, e = r => 1 - Math.exp(-dt * r), q = new THREE.Quaternion(), up = V(0, 1, 0), hips = V(), feet = [V(), V()], toes = [0, 0], knees = []; let lean, twist = 0, roll = 0, hold = null, left, clip = null, soles, tips; this.guard = mix(this.guard, this.busy ? 1 : 0, e(14));
    if (ride) {
      const s = SEAT[ride.kind], m = ride.root.matrixWorld; root.position.setFromMatrixPosition(m); root.quaternion.setFromRotationMatrix(m).multiply(q.setFromAxisAngle(up, -Math.PI / 2)); root.updateMatrixWorld(true); this.yaw = ride.yaw - Math.PI / 2; this.phase = this.gait = 0;
      const into = v => root.worldToLocal(v), own = (x, y, z) => V(z, y, -x); hips.copy(own(s.hips[0], s.hips[1], 0)); lean = s.lean; this.back = lean;
      feet.forEach((f, i) => { const k = i ? -1 : 1; if (ride.pedals) { let best = null; for (const o of ride.pedals) { const w = into(o.getWorldPosition(V())); if (!best || w.x * k > best.x * k) best = w; } f.copy(best).add(V(k * .02, ANKLE + .015, .05)); f.x = k * Math.max(.09, Math.abs(f.x)); } else f.set(k * s.feet[2], s.feet[1] + ANKLE, -s.feet[0]); });
      [hold, left] = [1, 0].map(i => into(ride.bars.localToWorld(V(...ride.part.grips[i]).sub(ride.pivot))));
    } else {
      root.position.set(p.pos.x, p.pos.y + p.lift, p.pos.z); root.rotation.set(0, this.yaw, 0); root.updateMatrixWorld(true);
      // Steps follow the ground covered, so the feet stay where they are put down
      const sp = this.speed, { moves, body } = this, leg = body.leg[0] + body.leg[1], w = this.gait = mix(this.gait, p.grounded && !weapon.gliding ? Math.min(1, sp / 1.2) : 0, e(weapon.dashing ? 30 : 12)), air = this.air = mix(this.air, p.grounded ? 0 : 1, e(p.grounded ? 14 : 16)), run = clamp((sp - PACE[0]) / (PACE[1] - PACE[0]), 0, 1); if (p.grounded) this.phase = (this.phase + sp * dt / (mix(moves.stride('walk'), moves.stride('run'), run) * leg)) % 1;
      const f = moves.at('idle', this.time / moves.time('idle')), stand = f[HIPS_AT + 1], a = sp > .3 ? Math.atan2(-p.vel.x, -p.vel.z) - this.yaw : 0, dir = V(-Math.sin(a), 0, -Math.cos(a)), slash = weapon.slashing(), sink = this.sink * (1 - slash), wide = weapon.cut.clip ? 0 : busyWide(weapon) * .1, calm = mix(1 - this.guard, 1, slash);
      // Just landed: the clip's own bend of the knees, for one who stands
      if (!p.grounded) { this.aloft = (this.aloft || 0) + dt; this.landed = this.aloft > .3 ? 0 : Infinity; } else { this.aloft = 0; this.landed += dt; }
      const landing = this.landed / (moves.time('land') / HASTE); if (landing < 1) blend(f, moves.at('land', landing), 1 - smooth(clamp((landing - .6) / .4, 0, 1)));
      const g = blend(moves.at('walk', this.phase), moves.at('run', this.phase), run); [0, 1].forEach(i => { const o = FEET + i * 3, fore = -g[o + 2]; g[o] += dir.x * fore; g[o + 2] = dir.z * fore; }); blend(f, g, w);      // attacking, it may walk sideways or backwards
      if (air > .001) { const u = moves.at('jump', p.grounded ? 1 : (JUMP - p.vel.y) / (2 * JUMP)), d = stand - u[HIPS_AT + 1]; for (const o of [HIPS_AT, FEET, FEET + 3]) u[o + 1] += d; if (p.grounded) for (const o of [FEET, FEET + 3]) u[o + 1] = Math.max(0, u[o + 1]); blend(f, u, air); }      // the game lifts the figure itself
      if (slash) blend(f, moves.at('slash', weapon.beat()), slash);
      const vec = o => V(f[o], f[o + 1], f[o + 2]), way = o => new THREE.Quaternion(f[o], f[o + 1], f[o + 2], f[o + 3]); clip = { vec, way, calm, slash }; soles = [way(SOLES), way(SOLES + 4)]; tips = [way(TOES), way(TOES + 4)]; const level0 = new THREE.Quaternion();
      feet.forEach((v, i) => { const k = i ? -1 : 1; v.copy(vec(FEET + i * 3)).multiplyScalar(leg); v.y += ANKLE; v.x += k * wide; v.z += (i ? -1 : 1) * wide * .9 * (1 - w); for (const t of [soles, tips]) t[i].slerp(level0, (1 + dir.z) / 2 * w * (1 - air) * (1 - slash)); knees.push(vec(KNEES + i * 3).multiplyScalar(4).add(V(k * .12, 0, -1).multiplyScalar(.35))); });
      const reachOut = weapon.lunge(); this.out = weapon.loose(); const step = reachOut * (1 - w);
      feet.forEach((f, i) => { f.lerp(i ? V(-.14, ANKLE, -.52) : V(.17, ANKLE + .05, .64), step); if (i) f.y += .13 * weapon.lift() * (1 - w); soles[i].slerp(level(i ? 0 : -.55, i ? -1 : 1), step); tips[i].slerp(level(0, i ? -1 : 1), step); knees[i].lerp(V((i ? -1 : 1) * .12, 0, -1), step);
        if (air < .5) { const toe = body.toe[i].clone().applyQuaternion(soles[i]).y - body.toe[i].y, heel = V(0, -ANKLE, .05).applyQuaternion(soles[i]).y + ANKLE; f.y += Math.max(0, ANKLE - f.y - Math.min(toe, heel)) * (1 - air); } });      // the skill: a long step, left foot ahead, unless the legs are busy walking
      hips.copy(vec(HIPS_AT)).multiplyScalar(leg).multiply(V(1 - step, 1, 1 - step)); hips.z = mix(Math.min(weapon.both ? -.02 * (1 - w) : 0, hips.z), hips.z, Math.max(slash, 1 - weapon.grasp())); hips.y += ANKLE - .25 * step - sink * .64 - wide * .5; hips.z += sink * .12 - .05 * step; clip.calm = calm * (1 - reachOut);
      this.back = lean = mix(this.back, (.05 + .20 * run) * w * (1 - calm) + sink * .75, e(12)); lean = mix(lean, weapon.cut.view?.side === 0 ? .72 : .85, reachOut); roll = Math.sin(this.phase * 2 * Math.PI) * .04 * w * (1 - calm); twist = Math.sin(this.phase * 2 * Math.PI) * -.13 * w * (1 - calm);
      weapon.mount.updateMatrixWorld(true); hold = weapon.palm(0, root); clip.grasp = weapon.grasp(); clip.free = Math.max(slash, 1 - clip.grasp); const grip = root.worldToLocal(weapon.sword.getWorldPosition(V())); this.twist = mix(this.twist, this.busy && !weapon.cut.clip ? follow(grip.x, weapon.casting ? .4 : .75) : 0, e(25)); { const put = weapon.hangs ? weapon.stow : 0; this.turned = mix(this.turned || 0, put > STOWED ? 1 - smooth((put - STOWED) / (1 - STOWED)) : smooth(put / STOWED), e(25)); } twist += this.twist - STOW.turn * this.turned; roll += .12 * reachOut;
    }
    q.setFromEuler(new THREE.Euler(-lean, twist, roll, 'YXZ')); const pelvis = new THREE.Quaternion().setFromEuler(new THREE.Euler(-lean * .4, twist * -.3, -roll));
    if (clip) { const none = new THREE.Quaternion(), c = clip.way(CHEST); c.x = mix(Math.min(0, c.x), c.x, clip.free); c.normalize(); if (weapon.both && !weapon.sheathed) { const y = 2 * Math.atan2(c.y, c.w); c.premultiply(new THREE.Quaternion().setFromAxisAngle(up, -y * mix(1, STEADY, this.gait) * (1 - clip.free))); } q.multiply(none.clone().slerp(c, clip.calm)); pelvis.multiply(none.slerp(clip.way(PELVIS), clip.calm)); }      // cuts and skills turn the body their own way; both hands on a hilt keep the chest from swinging, and it never leans back, away from the weapon
    const at = (x, y, z) => V(x, y, z).applyQuaternion(q).add(hips);
    const head = new THREE.Quaternion().setFromEuler(new THREE.Euler(clamp((ride ? p.pitch + .2 : p.pitch + .25) * .5, -.4, .4) - .25 * (ride ? 0 : weapon.lunge()), clamp(near(0, p.yaw - this.yaw), -.9, .9) * (this.speed > .5 || ride ? .5 : 1), 0, 'YXZ'));
    if (clip?.slash) { head.slerp(clip.way(HEAD), clip.slash); const y = 2 * Math.atan2(q.y, q.w) * clip.slash, turned = new THREE.Quaternion().setFromAxisAngle(up, y); hold.pole = V(.32, -.7, .65).applyQuaternion(turned); }
    if (ride) [hold, left] = [hold, left].map((at, i) => ({ at, dir: V(0, -.25, -1), thumb: V(i ? 1 : -1, 0, 0) }));
    else {
      const s = Math.sin(this.phase * 2 * Math.PI), w = this.gait, g = this.guard; let pole, lift = 0, away = 0;
      const arm = this.body.arm[0] + this.body.arm[1], dangle = i => at((i ? -1 : 1) * SHOULDER[0], SHOULDER[1], 0).add(clip.vec(WRIST[i]).multiplyScalar(arm)), bent = i => clip.vec(ELBOW[i]).multiplyScalar(4).add(V((i ? -1 : 1) * .1, -.25, .25));
      if (weapon.hangs) {
        // The sword goes where the hanging left arm takes it; the right hand comes to the hilt for a cut and leaves it afterwards
        const { info, tip } = weapon.held, grip = info.second + .05, wrist = dangle(1).lerp(at(-SHOULDER[0], SHOULDER[1], 0).add(V(...HANG.arm)), HANG.still * Math.max(this.air, w * clamp((this.speed - 2) / 3, 0, 1))), long = tip.y - grip, down = clamp((wrist.y - PALM[0] - HANG.tip) / long, .15, .96), ahead = Math.sqrt(1 - down * down), blade = V(HANG.blade[0] * ahead, -down, HANG.blade[1] * ahead).normalize(), edge = V(0, -1, 0).addScaledVector(blade, -down).normalize(), turned = facing(blade, edge);
        const put = weapon.stow, u = smooth(clamp(put / STOWED, 0, 1)); let roll = 0;
        if (u > 0) {
          const back = q.clone().invert(), { first } = STOW, held = facing(V(...STOW.blade), V(...STOW.edge)), way = V(...STOW.blade).normalize(), at0 = V(...STOW.guard).add(V(-PALM[1], grip - info.guard, PALM[0]).applyQuaternion(held)), own = v => v.applyQuaternion(pelvis).applyQuaternion(back);
          const last = back.clone().multiply(pelvis).multiply(held), ways = [back.clone().multiply(turned), facing(V(...first.blade), V(...first.edge)), last, last], places = [wrist.clone().sub(hips).applyQuaternion(back), V(...first.wrist), own(at0.clone().addScaledVector(way, -STOW.slide)), own(at0)], x = u * 3, n = Math.min(2, Math.floor(x));
          wrist.copy(new THREE.CatmullRomCurve3(places).getPoint(u)).applyQuaternion(q).add(hips); turned.copy(q).multiply(ways[n].clone().slerp(ways[n + 1], x - n)); lift = u;
          if (u < 1) { const from = this.body.shoulders(hips, pelvis, q)[1], d = wrist.clone().sub(from), most = arm - .006; if (d.length() > most) wrist.copy(from).add(d.setLength(most)); }
          const z = V(...STOW.lies).negate(); roll = Math.atan2(z.dot(V(1).applyQuaternion(held)), z.dot(V(0, 0, 1).applyQuaternion(held))) * smooth(clamp((u - .15) / .5, 0, 1));
        }
        if (put) weapon.hands[1].hand.rotation.y = roll;      // the hand stays as it is while the sword turns in it
        weapon.hang(wrist.sub(V(-PALM[1], grip, PALM[0]).applyQuaternion(turned)), turned.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1), roll)), root);
        away = weapon.t < weapon.cut.end ? weapon.drew > STOWED ? 1 - clamp(weapon.t / .1, 0, 1) : 0 : smooth(clamp((put - STOWED) / (1 - STOWED), 0, 1)); hold = Object.assign(weapon.palm(0, root), { pole: hold.pole });
        if (clip.grasp < .98) hold = { wrist: dangle(0).add(V(STOW.aside * lift).applyQuaternion(q)).lerp(hold.at, clip.grasp), pole: bent(0) };
      }
      if (weapon.both && !weapon.sheathed && this.out < .02) { left = weapon.palm(1, root); if (weapon.hangs && clip.grasp < 1) left.pole = V(-.32, -.7, .65).lerp(bent(1), 1 - clip.grasp).lerp(V(-.7, -.5, .1).applyQuaternion(q), lift * (1 - away)); if (away) left = { wrist: left.at.clone().lerp(dangle(1), away).add(V(-.04, 0, -.14).applyQuaternion(q).multiplyScalar(Math.sin(Math.PI * away))), pole: left.pole }; if (clip.slash) left.pole = V(-.32, -.7, .65).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(up, 2 * Math.atan2(q.y, q.w) * clip.slash)); }
      else { left = at(-SHOULDER[0] - .10 - .16 * g, SHOULDER[1] - mix(.46, .33, Math.max(w * .8, g)), -.03 - .16 * w * s - .12 * w * clamp(this.speed / 7, 0, 1) + .10 * g).lerp(at(-.42, .32, -.12), this.air * .7); const free = (1 - g) * (1 - this.out); left.lerp(dangle(1), free); pole = V(-.32, -.7, .65).lerp(bent(1), free); if (weapon.both) left.lerp(weapon.palm(1, root).at, 1 - this.out); left = { wrist: left.lerp(hips.clone().add(V(-.32, .20, -.72)), this.out), pole }; }      // the free hand reaches ahead in the skill
    }
    this.body.pose({ hips, pelvis, chest: q, head, feet, toes, soles, tips, knees: clip && knees, hands: [hold, left] });
    root.updateMatrixWorld(true); if (root.visible) this.shadow(ride);
  }

  /** Its own shadow map, and the patch of ground it darkens. */
  shadow(ride) {
    const { renderer: r, map, root, floor } = this, { x, y, z } = root.position, h = ride ? y : this.player.ground(x, z, y + .1), bridge = Math.abs(z - map.bridge.z) < map.bridge.half + .6 && Math.abs(x - map.bridge.x) < 4.4, open = h > this.field.at(x, z) + .2 || bridge ? 1 : 0, u = floor.material.uniforms, clear = r.autoClear;
    this.material.uniforms.uOpen.value = u.uOpen.value = open; u.uFloor.value = open ? h : -999; u.uOrigin.value.set(Math.floor(x), Math.floor(z)); u.uFoot.value.set(x, z, Math.cos(this.yaw), Math.sin(this.yaw)); u.uEdge.value.set(...(bridge ? [map.bridge.x - 4.3, map.bridge.x + 4.3] : [-1e4, 1e4])); aimSun(this.all, this);
    const parent = root.parent; this.stage.add(root); r.autoClear = true; r.setRenderTarget(this.target); r.render(this.stage, this.sunEye); r.setRenderTarget(null); r.autoClear = clear; parent.add(root);
  }

  show(on) { this.root.visible = this.floor.visible = on; }
}
/** Turn of a sword (blade +Y, cutting edge -Z). */
const facing = (blade, edge) => { const y = blade.clone().normalize(), z = edge.clone().negate(); z.addScaledVector(y, -z.dot(y)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)); };
/** How far the chest turns after a grip x metres to the right. */
const follow = (x, most = .75) => clamp((.16 - x) * 1.7, -.2, most);
const busyWide = w => w.t < w.cut.end ? Math.sin(Math.PI * clamp(w.t / w.cut.end, 0, 1)) ** .5 : 0;
