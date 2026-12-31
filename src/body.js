import * as THREE from 'three';
import { LOOKS } from './device.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// A Mixamo character driven by code instead of clips: every frame it is told where hips, hands and feet have to be, and bends its joints to get there. Metres, in the frame of the figure: right +X, up +Y, ahead -Z.
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const X = V(1), AHEAD = V(0, 0, -1), BACK = V(0, 0, 1), SPINE = [.35, .7];
export const PALM = [.092, .034];      // from the wrist to what the hand holds: along the hand, and out of the palm
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'], FIST = [1.15, 2.45, 3.35], LOOSE = [.25, .55, .8];      // how far the three joints of a finger are bent in all, closed and hanging, radians

/** Rotation that takes direction a, seen with b beside it, to c with d beside it. */
const turn = (a, b, c, d) => { const basis = (p, q) => { const x = p.clone().normalize(), z = q.clone().addScaledVector(x, -x.dot(q)).normalize(); return new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z); }; return Q().setFromRotationMatrix(basis(c, d).multiply(basis(a, b).transpose())); };

/** A foot flat on the ground or pitched, pointing a little outwards; k: 1 right, -1 left. */
export const level = (pitch, k) => Q().setFromEuler(new THREE.Euler(pitch, -k * .12, 0, 'YXZ'));

/** Two bones from a to b with the joint towards `pole`: returns the joint, and moves b within reach. */
export function bend(a, b, l1, l2, pole) {
  const d = b.clone().sub(a), l = clamp(d.length(), Math.abs(l1 - l2) + .02, l1 + l2 - .002); d.normalize(); b.copy(a).addScaledVector(d, l); const x = (l1 * l1 - l2 * l2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), side = pole.clone().addScaledVector(d, -d.dot(pole)).normalize(); return a.clone().addScaledVector(d, x).addScaledVector(side, h);
}

export class Body {
  static async load() {
    const maps = new THREE.TextureLoader(), [gltf, ...tex] = await Promise.all([new GLTFLoader().loadAsync('assets/hero.glb'), ...['color', 'normal', 'orm'].map(async (n, i) => { const t = await maps.loadAsync(`assets/hero-${n}.webp`); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = LOOKS.sharp * 2; t.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace; return t; })]); return new Body(gltf.scene, tex);
  }

  constructor(scene, [uMap, uNormal, uOrm]) {
    this.maps = { uMap, uNormal, uOrm }; const root = this.root = new THREE.Group(); scene.rotation.y = Math.PI; root.add(scene); root.updateMatrixWorld(true);      // the model comes facing +Z
    this.meshes = []; this.bones = {}; scene.traverse(o => { if (o.isMesh) { o.frustumCulled = false; this.meshes.push(o); } if (o.isBone) { o.rest = o.getWorldQuaternion(Q()); o.from = o.getWorldPosition(V()); this.bones[o.name.replace(/^mixamorig:?/, '')] = o; } });
    const b = this.bones, gap = (p, q) => b[p].from.distanceTo(b[q].from); this.arm = [gap('RightArm', 'RightForeArm'), gap('RightForeArm', 'RightHand')]; this.leg = [gap('RightUpLeg', 'RightLeg'), gap('RightLeg', 'RightFoot')]; this.hip = b.Hips.from.y; this.ankle = b.RightFoot.from.y; this.toe = ['Right', 'Left'].map(s => b[s + 'ToeBase'].from.clone().sub(b[s + 'Foot'].from));
  }

  dress(material) { for (const m of this.meshes) m.material = material; }

  /** Where pose() will put the bone of the chest. */
  chest(hips, pelvis, chest) {
    const { bones: b } = this, p = hips.clone(), step = (from, to, q) => p.add(b[to].from.clone().sub(b[from].from).applyQuaternion(q)); step('Hips', 'Spine', pelvis); step('Spine', 'Spine1', pelvis.clone().slerp(chest, SPINE[0])); step('Spine1', 'Spine2', pelvis.clone().slerp(chest, SPINE[1])); return p;
  }

  /** Where it will put the shoulders (right, left). */
  shoulders(hips, pelvis, chest) {
    const { bones: b } = this, p = this.chest(hips, pelvis, chest); return ['RightArm', 'LeftArm'].map(n => b[n].from.clone().sub(b.Spine2.from).applyQuaternion(chest).add(p));
  }

  /** Orientation of a bone in the figure's frame as posed so far. */
  now(o) { return o.isBone ? o.way || this.now(o.parent).clone().multiply(o.quaternion) : o.getWorldQuaternion(Q()).premultiply(this.root.getWorldQuaternion(Q()).invert()); }
  /** Turn a bone away from how it is at rest. */
  set(name, delta) { const o = this.bones[name]; o.way = delta.clone().multiply(o.rest); o.quaternion.copy(this.now(o.parent).clone().invert().multiply(o.way)); return o; }
  place(name) { const o = this.bones[name]; o.updateWorldMatrix(true, false); return this.root.worldToLocal(o.getWorldPosition(V())); }
  aim(name, next, dir, side, restSide) { return this.set(name, turn(this.bones[next].from.clone().sub(this.bones[name].from), restSide, dir, side)); }

  /** hips: place; pelvis, chest, head: orientations; feet: places of the ankles, toes: their pitch; hands (right, left): { at, dir, thumb } to hold something, or { wrist } to hang free, with `pole` where the elbow points. From a clip (src/moves.js), instead of toes: soles, tips: how the feet and their toes are turned, knees: where the knees point. */
  pose({ hips, pelvis, chest, head, feet, toes, soles, tips, knees, hands }) {
    const { bones: b } = this; for (const o of Object.values(b)) o.way = null; this.set('Hips', pelvis); const o = b.Hips; o.position.copy(o.parent.worldToLocal(this.root.localToWorld(hips.clone())));
    for (const [n, k] of [['Spine', SPINE[0]], ['Spine1', SPINE[1]], ['Spine2', 1]]) this.set(n, pelvis.clone().slerp(chest, k)); this.set('Neck', chest.clone().slerp(head, .5)); this.set('Head', head);
    hands.forEach((h, i) => {
      const s = i ? 'Left' : 'Right', k = i ? -1 : 1, out = V(k), a = this.place(s + 'Arm'), pole = h.pole || V(k * .32, -.7, .65); let hold = null, wrist = h.wrist?.clone();
      if (h.at) { hold = turn(out, AHEAD, h.dir, h.thumb); wrist = h.at.clone().sub(V(k * PALM[0], -PALM[1], 0).applyQuaternion(hold)); }
      const elbow = bend(a, wrist, ...this.arm, pole), fore = wrist.clone().sub(elbow); this.aim(s + 'Arm', s + 'ForeArm', elbow.clone().sub(a), pole, BACK); const free = this.aim(s + 'ForeArm', s + 'Hand', fore, pole, BACK).way.clone().multiply(b[s + 'ForeArm'].rest.clone().invert());
      if (hold) { const half = free.clone().slerp(hold, .35), d = X.clone().multiplyScalar(k).applyQuaternion(half); this.set(s + 'ForeArm', Q().setFromUnitVectors(d.normalize(), fore.normalize()).multiply(half)); }      // the forearm takes up part of the hand's turn
      const q = hold || free, bent = hold ? FIST : LOOSE, axis = V(0, 0, -k); this.set(s + 'Hand', q); for (const f of FINGERS) bent.forEach((t, j) => this.set(`${s}Hand${f}${j + 1}`, q.clone().multiply(Q().setFromAxisAngle(axis, t))));
      const across = Q().setFromAxisAngle(X, hold ? -.75 : -.2); [0, hold ? .55 : .1, hold ? 1.2 : .2].forEach((t, j) => this.set(`${s}HandThumb${j + 1}`, q.clone().multiply(Q().setFromAxisAngle(axis, t)).multiply(across)));
      const hip = this.place(s + 'UpLeg'), f = feet[i].clone(), front = knees?.[i] || V(k * .12, 0, -1), knee = bend(hip, f, ...this.leg, front); this.aim(s + 'UpLeg', s + 'Leg', knee.clone().sub(hip), front, AHEAD); this.aim(s + 'Leg', s + 'Foot', f.sub(knee), front, AHEAD); this.set(s + 'Foot', soles?.[i] || level(toes[i], k)); if (tips) this.set(s + 'ToeBase', tips[i]);
    });
  }
}
