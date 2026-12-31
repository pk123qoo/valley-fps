import * as THREE from 'three';
import * as S from './shaders.js';
import { Walker } from './walker.js';
import { LOOKS } from './device.js';
import { groundPatch, aimSun } from './vehicles.js';

const DIR = 'assets/people/', SEEN = LOOKS.people, TILE = 512, SOFT = 1.6;      // metres: loaded and drawn inside the first, dropped beyond the second; shadow map pixels per person, blur in those pixels

/** Who is about. round: points x, z, how long to stay there (seconds) and what to look at meanwhile (x, z). Clips come from clips.json. */
export const PEOPLE = [
  { model: 'Male_Adult_14', walk: 'm_walk_neutral', stand: ['m_idle_neutral_01', 'm_idle_look_around_01'], round: [[9.4, -35, 6], [10.2, -38, 14, [12.9, -38]], [11, -41, 6], [10.2, -38.4]] },      // roadside by the red car across the bridge
];

/** The people: animated models under the world's baked light, each with its own shadow. */
export class People {
  constructor(renderer, gltf, ktx, field, map, mat) {
    Object.assign(this, { renderer, gltf, ktx, field, map, mat }); this.group = new THREE.Group(); this.group.name = 'people';
    this.sun = new THREE.Vector3(...map.sun); this.side = new THREE.Vector3(0, 1, 0).cross(this.sun).normalize(); this.high = this.sun.clone().cross(this.side); this.cols = Math.ceil(Math.sqrt(PEOPLE.length)); const size = this.cols * TILE;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.target.scissorTest = true; this.shade = { uShade: this.target.depthTexture, uTexel: SOFT / size };
    this.stage = new THREE.Scene(); this.stage.overrideMaterial = new THREE.ShaderMaterial({ ...S.sunDepth, uniforms: { uToSun: { value: null } }, side: THREE.DoubleSide }); this.eye = new THREE.Camera();
    this.list = PEOPLE.map((o, i) => new Person(this, o, i));
  }

  attach(player, vehicles, camera, scene) { Object.assign(this, { player, vehicles, camera, scene }); for (const p of this.list) p.way.block(player.col); }

  /** The clips, read once: rotations of every bone, small shifts for the face, and the root. */
  clips() {
    return this.reading ||= (async () => {
      const [info, bin] = await Promise.all(['clips.json', 'clips.bin'].map(async (n, i) => { const r = await fetch(DIR + n); if (!r.ok) throw new Error(`${n}: ${r.status}`); return i ? r.arrayBuffer() : r.json(); })), n = info.bones.length, { clips } = info;
      for (const c of Object.values(clips)) { const q = c.frames * n * 4, w = c.frames * 4; c.turn = new Int16Array(bin, c.at, q); c.rootTurn = new Int16Array(bin, c.at + q * 2, w); let at = c.at + (q + w) * 2; at += -at & 3; c.move = new Float32Array(bin, at, c.frames * n * 3); c.way = new Float32Array(bin, at + c.move.byteLength, c.frames * 3); }
      return info;
    })();
  }

  update(dt) {
    const { player, camera } = this, seen = { pos: player.pos, riding: !!this.vehicles.riding };
    for (const p of this.list) { p.way.update(Math.min(dt, .1), seen); const d = Math.hypot(p.way.x - camera.position.x, p.way.z - camera.position.z); p.want = d < SEEN[p.want ? 1 : 0]; p.update(dt); }
  }
}

class Person {
  constructor(all, o, i) { Object.assign(this, { all, o, i, r: 1.05, mid: .92, toSun: new THREE.Matrix4(), root: new THREE.Group(), want: false }); this.way = new Walker(all.field, o.round, 1.3); this.root.visible = false; all.group.add(this.root); }

  async load() {
    const { all, o } = this, [scene, info] = await Promise.all([all.gltf.loadAsync(`${DIR}${o.model}.glb`).then(g => g.scene), all.clips()]), mats = {}, parts = []; scene.traverse(q => { if (q.isMesh) parts.push(q); });
    for (const k of new Set(parts.map(q => q.material.name))) {
      const names = k === 'hair' ? ['color'] : ['color', 'normal', 'orm'], maps = await Promise.all(names.map(async n => { const t = await all.ktx.loadAsync(`${DIR}${o.model}-${k}-${n}.ktx2`); t.anisotropy = 8; t.colorSpace = n === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; }));
      const dot = (...c) => { const t = new THREE.DataTexture(new Uint8Array(c), 1, 1); t.needsUpdate = true; return t; }, [uMap, uNormal = dot(128, 128, 255, 255), uOrm = dot(255, 170, 0, 255)] = maps;
      for (const t of maps) { all.renderer.initTexture(t); await new Promise(requestAnimationFrame); }      // one upload per frame, so loading does not stall the game
      mats[k] = all.mat(S.vehicle, { ...all.shade, uToSun: this.toSun, uBias: .006, uOpen: 0, uMap, uNormal, uOrm }, { side: k === 'hair' ? THREE.DoubleSide : THREE.FrontSide, defines: k === 'hair' ? { CUTOUT: 1 } : {} });
    }
    for (const q of parts) { q.material = mats[q.material.name]; q.frustumCulled = false; }
    this.root.add(scene); const mixer = this.mixer = new THREE.AnimationMixer(scene), make = n => { const a = mixer.clipAction(clipFor(scene, info, n)); a.play().setEffectiveWeight(0); return a; }; this.walk = make(o.walk); this.stand = o.stand.map(make); this.now = 0; this.stand[0].setEffectiveWeight(1); this.stand[0].time = Math.random() * 5;
    this.size = scene.getObjectByName('Bip01').userData.rise; this.way.speed = info.clips[o.walk].speed * this.size;
    this.floor = groundPatch(all, this, .14, .14); this.floor.material.uniforms.uFoot.value.set(0, 0, 1, 0); this.place(); mixer.update(0);
    await all.renderer.compileAsync(this.root, all.camera, all.scene); this.ready = true;
  }

  place() { const { way, root, floor } = this; root.position.set(way.x, way.y, way.z); root.rotation.y = way.yaw; root.updateMatrixWorld(true); const u = floor.material.uniforms; u.uOrigin.value.set(Math.floor(way.x), Math.floor(way.z)); u.uFoot.value.set(way.x, way.z, 1, 0); }

  update(dt) {
    if (this.want && !this.asked) { this.asked = true; this.load().catch(e => console.error('person', this.o.model, e)); }
    const on = this.want && !!this.ready; this.root.visible = on; if (this.floor) this.floor.visible = on; if (!on) return;
    // Steps follow the pace, so the feet stay where they are put down
    const w = this.way.pace, s = this.stand[this.now], k = 1 - Math.exp(-dt * 6); this.walk.setEffectiveWeight(w); this.stand.forEach((a, i) => { a.blend = (a.blend ?? +(i === this.now)) + ((i === this.now ? 1 : 0) - (a.blend ?? +(i === this.now))) * k; a.setEffectiveWeight((1 - w) * a.blend); });
    if (s.time + dt >= s.getClip().duration) { this.now = (this.now + 1) % this.stand.length; this.stand[this.now].time = 0; }
    this.mixer.update(dt); this.place(); this.shadow();
  }

  shadow() {
    const { all } = this, { renderer: r, target: t } = all, clear = r.autoClear, x = this.i % all.cols, y = Math.floor(this.i / all.cols); aimSun(all, this); t.scissor.set(x * TILE, y * TILE, TILE, TILE); all.stage.overrideMaterial.uniforms.uToSun.value = this.toSun;
    all.stage.add(this.root); r.autoClear = true; r.setRenderTarget(t); r.render(all.stage, all.eye); r.setRenderTarget(null); r.autoClear = clear; all.group.add(this.root);
  }
}

/** One clip fitted to one skeleton: body bones take the clip's rotations, bones of the face are moved from where this face has them, and the hips are raised or lowered to the length of these legs. */
function clipFor(scene, info, name) {
  const c = info.clips[name], n = info.bones.length, times = Float32Array.from({ length: c.frames }, (_, i) => i / info.fps), tracks = [], q = new THREE.Quaternion(), v = new THREE.Vector3(), root = scene.getObjectByName('Bip01'), rise = root.userData.rise ??= root.position.y / c.way[1];
  const unit = a => Float32Array.from(a, x => x / 32767);
  tracks.push(new THREE.QuaternionKeyframeTrack('Bip01.quaternion', times, unit(c.rootTurn)), new THREE.VectorKeyframeTrack('Bip01.position', times, Float32Array.from(c.way, x => x * rise)));
  info.bones.forEach((bone, b) => {
    const o = scene.getObjectByName(bone); if (!o) return; const face = /^Bip01_[MLR][A-Z]/.test(bone), turn = new Float32Array(c.frames * 4), move = face && new Float32Array(c.frames * 3), rest = o.quaternion.clone(), home = o.position.clone(); let moved = 0;
    for (let f = 0; f < c.frames; f++) {
      const i = (f * n + b) * 4; q.set(c.turn[i], c.turn[i + 1], c.turn[i + 2], c.turn[i + 3]).normalize(); if (face) q.premultiply(rest); q.toArray(turn, f * 4);
      if (face) { v.fromArray(c.move, (f * n + b) * 3); moved = Math.max(moved, v.length()); v.applyQuaternion(rest).add(home).toArray(move, f * 3); }
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, turn)); if (moved > .005) tracks.push(new THREE.VectorKeyframeTrack(`${bone}.position`, times, move));
  });
  return new THREE.AnimationClip(name, (c.frames - 1) / info.fps, tracks);
}
