import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as S from './shaders.js';
import { Ride, SPECS, besideOf } from './ride.js';
import { Triangles } from './hits.js';
import { LOOKS } from './device.js';

const DIR = 'assets/vehicles/';
/** Shown on the large map (M); the licence requires it. */
export const CREDIT = ['速克達、腳踏車、堆高機:NVIDIA SimReady Assets,CC BY 4.0,已轉檔並分出可動零件;遠處顯示減面版', 'huggingface.co/datasets/nvidia/simready-assets'];

/**
 * Where everything is parked: model, x, z, heading (radians, 0 = facing +x, counter-clockwise from above).
 * lean: tilt to the vehicle's own right, for bicycles that rest on something. deck: height of a built floor to stand on, instead of the terrain.
 */
export const PARKED = [
  // Next to the starting point
  { model: 'vehicle_scooter_white_a01', x: 12.75, z: 30.6, yaw: 1.85, deck: 3.02 },
  { model: 'vehicle_bicycle_green_a01', x: 13.45, z: 27.1, yaw: 1.571, deck: 3.02 },
  // Village
  { model: 'vehicle_scooter_white_a01', x: 46.6, z: -72.4, yaw: -.9 },
  { model: 'vehicle_scooter_white_a01', x: 62.6, z: -53, yaw: .35 },
  { model: 'vehicle_bicycle_pink_a01', x: 47, z: -48.36, yaw: -.03, lean: .06 },
  { model: 'vehicle_bicycle_green_a01', x: 65.9, z: -68.75, yaw: -.21, lean: -.06 },
  { model: 'vehicle_bicycle_damagedBlue_a01', x: 59.8, z: -65.4, yaw: .8 },
  // Depot
  { model: 'vehicle_forklift_red_c01', x: -36.2, z: 76.6, yaw: 2.6 },
  { model: 'vehicle_forklift_orange_a01', x: -44, z: 69.4, yaw: -.6 },
  { model: 'vehicle_forklift_red_b01', x: -47.6, z: 76.6, yaw: -.4 },
];

/** Collision boxes per model: centre and half length along the vehicle, half width, height. */
const SOLID = {
  scooter: [[0, .8, .3, .97]], bicycle: [[0, .82, .2, .94]], damaged: [[0, .8, .45, .25]],
  forklift_orange: [[-.6, .33, .41, 1.96], [.33, .6, .28, .12]], forklift_red_b: [[-.58, .93, .56, 2.93], [.93, .58, .35, .12]], forklift_red_c: [[-.65, 1.22, .68, 2.16], [1.2, .65, .4, .12]],      // body, forks
};
const solidOf = name => SOLID[Object.keys(SOLID).filter(k => name.includes(k)).pop()];

/** Names on screen, and where the rider's eyes are: forward of the middle, and up. */
const RIDER = { scooter: { name: '速克達', eye: [-.30, 1.46] }, bicycle: { name: '腳踏車', eye: [-.26, 1.50] } };
const FULL = LOOKS.originals;      // metres: original models are drawn inside the first distance and dropped beyond the second
const REACH = 2.1, TILE = 512, SOFT = 1.6;      // how close to get on; shadow map pixels per vehicle, blur in those pixels
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
const group = (p, ...kids) => { const g = new THREE.Group(); if (p) g.position.copy(p); if (kids.length) g.add(...kids); return g; };

/** Mesh that darkens the ground: big enough for a thing (radius r, middle at height mid, number i of the shadow map) and its shadow wherever it stands within a 1 m cell. */
export function groundPatch(all, { r, mid, i, toSun }, halfX, halfZ) {
  const reach = mid + r, sx = -all.sun.x / all.sun.y * reach, sz = -all.sun.z / all.sun.y * reach, x0 = Math.floor(Math.min(0, sx) - r), x1 = Math.ceil(Math.max(0, sx) + r) + 1, z0 = Math.floor(Math.min(0, sz) - r), z1 = Math.ceil(Math.max(0, sz) + r) + 1, n = x1 - x0 + 1, pos = [], idx = [];
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { pos.push(x, 0, z); if (x < x1 && z < z1) { const a = (z - z0) * n + x - x0; idx.push(a, a + n, a + n + 1, a, a + n + 1, a + 1); } }
  const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); f.setIndex(idx);
  const m = new THREE.Mesh(f, all.mat(S.vehicleShadow, { ...all.shade, uToSun: toSun, uOrigin: new THREE.Vector2(), uFloor: -999, uFoot: new THREE.Vector4(), uTile: V(i % all.cols / all.cols, Math.floor(i / all.cols) / all.cols, 1 / all.cols), uHalf: new THREE.Vector2(halfX, halfZ), uEdge: new THREE.Vector2(-1e4, 1e4), uOpen: 0 }, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.frustumCulled = false; m.renderOrder = 1; all.group.add(m); return m;
}

/** World to a thing's own tile of the shadow map. */
export function aimSun(all, { r, mid, i, root, toSun }) {
  const { side: a, high: b, sun: s, cols: n } = all, k = .48 / r, c = V(0, mid, 0).applyMatrix4(root.matrixWorld), tx = i % n + .5, ty = Math.floor(i / n) + .5;
  toSun.set(a.x * k / n, a.y * k / n, a.z * k / n, (tx - c.dot(a) * k) / n, b.x * k / n, b.y * k / n, b.z * k / n, (ty - c.dot(b) * k) / n, -s.x * k / 2, -s.y * k / 2, -s.z * k / 2, .5 + c.dot(s) * k / 2, 0, 0, 0, 1);
}

/** All parked vehicles. Each has a light stand-in, drawn far away and until the original model has loaded. */
export class Vehicles {
  static async load(renderer, gltf, field, map, mat) {
    const get = async n => { const r = await fetch(DIR + n); if (!r.ok) throw new Error(`${n}: ${r.status}`); return r.json(); };
    const [info, kit, parts] = await Promise.all([get('kit.json'), gltf.loadAsync(DIR + 'kit.gltf'), get('parts.json')]);
    return new Vehicles(renderer, gltf, field, map, mat, info, kit, parts);
  }

  constructor(renderer, gltf, field, map, mat, info, kit, parts) {
    Object.assign(this, { renderer, gltf, field, map, mat, parts, riding: null, near: null, models: {}, textures: {} }); this.group = new THREE.Group(); this.group.name = 'vehicles';
    gltf.setMeshoptDecoder(MeshoptDecoder); this.ktx = new KTX2Loader().setTranscoderPath('assets/basis/').detectSupport(renderer);
    const meshes = {}; kit.scene.updateMatrixWorld(true); kit.scene.traverse(o => { if (o.isMesh) meshes[o.name] = o; });
    const skin = Object.values(meshes)[0].material; this.plain = { uMap: skin.map, uNormal: skin.normalMap, uOrm: skin.roughnessMap }; for (const t of Object.values(this.plain)) t.anisotropy = 4;
    this.sun = V(...map.sun); this.side = UP.clone().cross(this.sun).normalize(); this.high = this.sun.clone().cross(this.side);
    this.cols = Math.ceil(Math.sqrt(PARKED.length)); const size = this.cols * TILE;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.target.scissorTest = true; this.shade = { uShade: this.target.depthTexture, uTexel: SOFT / size };
    this.list = PARKED.map((o, i) => new Vehicle(this, o, i, info.items.find(q => q.name === o.model), meshes[THREE.PropertyBinding.sanitizeNodeName(o.model)])); for (const v of this.list) this.drawShadow(v);
    this.hint = Object.assign(document.createElement('div'), { className: 'ride-hint', hidden: true }); document.body.append(this.hint);
  }

  /** Links to the player once there is one; from here on the vehicles block the way and can be ridden. */
  attach(player, weapon) {
    this.player = player; this.weapon = weapon; for (const v of this.list) v.block(player.col);
    addEventListener('keydown', e => { if (e.code !== 'KeyE' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); if (this.riding) this.leaving = true; else if (this.near) this.mount(this.near); });      // event.code works with a Chinese input method active
  }

  /** Original model of one kind: loaded once, when the player first comes near. */
  model(name) {
    return this.models[name] ||= (async () => {
      const p = this.parts[name], set = new Set(), scene = (await this.gltf.loadAsync(DIR + (p.shape || name) + '.glb')).scene; scene.traverse(o => { if (o.isMesh) set.add(o.material.name); });
      const skins = {}; for (const k of set) {
        if (k === 'glass') { skins[k] = {}; continue; }
        const flat = p.plain?.[k]; if (flat) { const dot = c => { const t = new THREE.DataTexture(new Uint8Array([...c.map(x => Math.round(x * 255)), 255]), 1, 1); t.needsUpdate = true; return t; }; skins[k] = { uMap: dot(flat.color), uNormal: dot([.5, .5, 1]), uOrm: dot([1, flat.rough, flat.metal]) }; continue; }
        const [uMap, uNormal, uOrm] = await Promise.all(['color', 'normal', 'orm'].map(async n => { const t = await this.ktx.loadAsync(`${DIR}${name}-${k}-${n}.ktx2`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = n === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; }));
        for (const t of [uMap, uNormal, uOrm]) { this.renderer.initTexture(t); await new Promise(requestAnimationFrame); } skins[k] = { uMap, uNormal, uOrm };      // one upload per frame, so loading does not stall the game
      }
      return { scene, skins };
    })();
  }

  /** Redraw one tile: everything the sun sees of this vehicle. */
  drawShadow(v) {
    const { renderer: r, target: t } = this, clear = r.autoClear; v.aim(); this.stage ||= new THREE.Scene(); if (!this.eye) { this.eye = new THREE.Camera(); this.eye.projectionMatrix.makeScale(1e-4, 1e-4, 1e-4); }      // sees the whole map: the shader aims by itself, but three leaves out what the camera cannot see
    this.caster ||= new THREE.ShaderMaterial({ ...S.sunDepth, uniforms: { uToSun: { value: null } }, side: THREE.DoubleSide });
    t.scissor.set(v.i % this.cols * TILE, Math.floor(v.i / this.cols) * TILE, TILE, TILE); this.caster.uniforms.uToSun.value = v.toSun; const parent = v.root.parent, kept = v.hidden();
    this.stage.overrideMaterial = this.caster; this.stage.add(v.root); r.autoClear = true; r.setRenderTarget(t); r.render(this.stage, this.eye); r.setRenderTarget(null); r.autoClear = clear; kept(); if (parent) parent.add(v.root); else this.group.add(v.root);
  }

  mount(v) {
    const { player, weapon } = this; this.riding = v; this.near = null; this.leaving = false; v.stand(); v.unblock(player.col); v.ride = new Ride(SPECS[v.kind], this.field, this.map, player.col, { x: v.x, y: v.y, z: v.z, yaw: v.yaw, lean: -v.lean, pitch: v.pitch, steer: v.steer });
    player.keys.clear(); Object.assign(player.vel, { x: 0, y: 0, z: 0 }); player.yaw = v.yaw - Math.PI / 2; player.pitch = -.2; weapon.sheathed = true; weapon.t = Infinity; weapon.queued = false; this.wait(v); this.blend = 0; this.from = player.cam.position.clone();
  }

  dismount() {
    const v = this.riding, { player, weapon } = this, spot = besideOf(v.ride, (x, z, y) => player.ground(x, z, y)); this.leaving = false; if (!spot) { this.say('這裡太窄,換個地方下車', 1.6); return; }
    v.lean = v.kind === 'bicycle' ? .09 : 0; v.steer = v.part.turned; v.ride = null; this.riding = null; v.pose(); this.drawShadow(v); v.block(player.col);
    Object.assign(player.pos, spot); Object.assign(player.vel, { x: 0, y: 0, z: 0 }); player.keys.clear(); player.lift = 0; player.grounded = true; player.cam.rotation.z = 0; player.sync(0); weapon.sheathed = false; weapon.drawn = 0;
  }

  /** A blow from the side, + towards its right: it rocks, or falls over. */
  knock(v, push) { v.swing += push * (v.kind || v.o.model.includes('bicycle') ? 2.3 : .5); v.rocking = true; }

  wait(v) { v.want = true; v.dress(); }
  say(text, time = 0) { if (time) this.held = time; else if (this.held > 0) return; if (this.hint.textContent !== text) this.hint.textContent = text; this.hint.hidden = !text; this.hint.classList.toggle('riding', !!this.riding); }

  update(dt) {
    const { player, riding: v } = this, k = player.keys; this.held = Math.max(0, (this.held || 0) - dt); dt = Math.min(dt, .1);
    if (v) {
      const r = v.ride, before = r.yaw; r.update(dt, this.leaving ? { brake: true } : { gas: k.has('KeyW') - k.has('KeyS'), turn: k.has('KeyA') - k.has('KeyD'), brake: k.has('Space'), sprint: k.has('ShiftLeft') || k.has('ShiftRight') });
      Object.assign(v, { x: r.x, y: r.y, z: r.z, yaw: r.yaw, lean: -r.lean, pitch: r.pitch, steer: r.steer, roll: r.roll, pedal: r.pedal }); v.pose(); this.drawShadow(v); player.yaw += r.yaw - before;
      Object.assign(player.pos, { x: r.x, y: r.y, z: r.z }); const e = RIDER[v.kind].eye, at = V(e[0], e[1], 0).applyMatrix4(v.root.matrixWorld), cam = player.cam; this.blend = Math.min(1, this.blend + dt / .3); const s = this.blend * this.blend * (3 - 2 * this.blend);
      cam.position.lerpVectors(this.from, at, s); cam.rotation.set(player.pitch, player.yaw, r.lean * .3 * s); const fov = 76 + 8 * Math.min(1, Math.abs(r.speed) / 14); if (Math.abs(cam.fov - fov) > .05) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 6)); cam.updateProjectionMatrix(); }
      this.say(`${RIDER[v.kind].name}  ${Math.round(Math.abs(r.speed) * 3.6)} km/h　E 下車`); if (this.leaving && Math.abs(r.speed) < .15 && !r.air) this.dismount();
    } else {
      let best = REACH, near = null; for (const q of this.list) { const d = Math.hypot(q.x - player.pos.x, q.z - player.pos.z); if (d < best && Math.abs(q.y - player.pos.y) < 1.2) { best = d; near = q; } } this.near = near?.kind ? near : null;
      this.say(!near ? '' : near.kind ? `按 E 騎${RIDER[near.kind].name}` : near.o.model.includes('damaged') ? '這台腳踏車壞了,不能騎' : '');
    }
    for (const q of this.list) if (q.rocking && q !== v) { q.rock(dt); q.pose(); this.drawShadow(q); }
    const c = player.cam.position; for (const q of this.list) { const d = Math.hypot(q.x - c.x, q.z - c.z); if (q !== v) q.want = d < (q.want ? FULL[1] : FULL[0]); q.dress(); q.root.visible = q === v || d < LOOKS.far; q.floor.visible = d < Math.min(160, LOOKS.far); }
  }

  /** For the reflection in the water: stand-ins. Returns a function that puts things back. */
  reflected() {
    const list = this.list.flatMap(v => [...v.low.map(m => [m, true]), ...(v.full || []).map(m => [m, false]), [v.floor, false]]), was = list.map(([m]) => m.visible); for (const [m, on] of list) m.visible = on;
    return () => list.forEach(([m], i) => { m.visible = was[i]; });
  }

}

class Vehicle {
  constructor(all, o, i, item, source) {
    const lift = o.model.includes('forklift'), part = all.parts[o.model]; Object.assign(this, { all, o, i, x: o.x, z: o.z, yaw: o.yaw, lean: o.lean || 0, pitch: 0, part, roll: 0, pedal: 0, want: false, tip: 0, swing: 0, rocking: false }); this.y = o.deck ?? all.field.at(o.x, o.z);
    this.kind = o.model.includes('damaged') ? null : Object.keys(SPECS).find(k => o.model.includes(k)) || null; this.steer = part.turned || 0;
    // Models stand with the middle of their footprint on the origin, facing +x (the forklifts come facing +z)
    this.shift = V(-(item.lo[0] + item.size[0] / 2), -item.lo[1], -(item.lo[2] + item.size[2] / 2)); const long = lift ? item.size[2] : item.size[0], wide = lift ? item.size[0] : item.size[2];
    this.root = new THREE.Group(); this.root.rotation.order = 'YZX'; const face = group(null); if (lift) face.rotation.y = Math.PI / 2; this.root.add(face); this.frame = group(this.shift); face.add(this.frame); all.group.add(this.root);
    this.r = Math.hypot(...item.size) / 2 + .04; this.mid = item.size[1] / 2; this.toSun = new THREE.Matrix4(); this.uniforms = [];
    this.floor = groundPatch(all, this, long / 2, o.model.includes('bicycle') ? .04 : wide / 2);

    // Moving parts, for the stand-in and the original alike. The factory pose has the bars turned, so they are first turned back
    if (part.pivot) { this.pivot = V(...part.pivot); this.axis = V(...part.axis); this.bars = group(this.pivot); this.frame.add(this.bars); this.wheels = ['front', 'rear'].map(k => group(V(...part[k]))); this.wheels[0].position.sub(this.pivot); this.bars.add(this.wheels[0]); this.frame.add(this.wheels[1]); }
    if (part.crank) { this.crank = group(V(...part.crank)); this.frame.add(this.crank); this.pedals = ['pedalL', 'pedalR'].map(k => group(V(...part[k]).sub(this.crank.position))); this.crank.add(...this.pedals); }
    const skin = this.paint(all.plain, .004), low = source.geometry.clone().applyMatrix4(source.matrixWorld), halves = part.pivot ? this.split(low) : [low, null]; this.low = []; this.full = null;
    halves.forEach((g, k) => { if (!g) return; const m = new THREE.Mesh(g, skin); this.place(m, k ? 'steer' : 'body'); this.low.push(m); });
    this.pose(); this.root.updateMatrixWorld(true); this.shape = new Triangles(.25); const inv = this.root.matrixWorld.clone().invert(); for (const m of this.low) this.shape.add(m.geometry, inv.clone().multiply(m.matrixWorld), 'metal');
  }

  paint(skin, bias, glass) { const m = this.all.mat(S.vehicle, { ...this.all.shade, uToSun: this.toSun, uBias: bias, uOpen: this.open || 0, uMap: null, uNormal: null, uOrm: null, ...skin }, glass ? { transparent: true, depthWrite: false, side: THREE.DoubleSide, defines: { GLASS: 1 } } : { side: THREE.DoubleSide }); this.uniforms.push(m.uniforms); return m; }

  /** Stand-in only: everything ahead of the steering axis, and the bars, turns. */
  split(g) {
    const p = g.attributes.position, ix = g.index, u = V(this.axis.y, -this.axis.x, 0), q = V(), a = [], b = [], scooter = this.kind === 'scooter';
    for (let i = 0; i < ix.count; i += 3) { q.set(0, 0, 0); for (let j = 0; j < 3; j++) q.add(V().fromBufferAttribute(p, ix.getX(i + j))); q.divideScalar(3); const ahead = q.clone().sub(this.pivot).dot(u), turns = scooter ? q.y > .8 && q.x > .08 || q.x > .43 && q.y < .5 && ahead > -.1 : q.x > .24 && ahead > -.05; (turns ? b : a).push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)); }
    return [a, b].map(l => { const h = g.clone(); h.setIndex(l); return h; });
  }

  /** Hang a mesh, given in model coordinates, on the part it belongs to. */
  place(mesh, part) {
    const back = V(), hold = group(null, mesh);
    if (part === 'steer' || part === 'front') { const un = group(null, group(this.pivot.clone().negate(), mesh)); un.quaternion.setFromAxisAngle(this.axis, -this.part.turned); if (part === 'steer') this.bars.add(un); else this.wheels[0].add(group(this.wheels[0].position.clone().negate(), un)); return un; }
    const to = { body: this.frame, rear: this.wheels?.[1], crank: this.crank, pedalL: this.pedals?.[0], pedalR: this.pedals?.[1] }[part]; if (part === 'rear' || part === 'crank') back.copy(to.position).negate(); if (part.startsWith('pedal')) back.copy(to.position).add(this.crank.position).negate(); hold.position.copy(back); to.add(hold); return hold;
  }

  /** Show the original model when close, the stand-in otherwise. */
  dress() {
    if (this.want && !this.full && !this.asked) {
      this.asked = true; this.all.model(this.o.model).then(({ scene, skins }) => {
        const mats = {}, full = []; scene.updateMatrixWorld(true); scene.traverse(o => { if (!o.isMesh) return; const k = o.material.name, m = new THREE.Mesh(o.geometry, mats[k] ||= this.paint(skins[k], .005, k === 'glass')); m.glass = k === 'glass'; if (m.glass) m.renderOrder = 11; o.matrixWorld.decompose(m.position, m.quaternion, m.scale); const name = (o.name.includes('-') ? o.name : o.parent.name).split('-')[0]; m.visible = false; this.place(m, name); full.push(m); });
        this.full = full; this.pose(); this.all.drawShadow(this); this.dress();
      }).catch(e => console.error('vehicle', this.o.model, e));
    }
    const near = this.want && !!this.full; if (near === this.close) return; this.close = near; for (const m of this.low) m.visible = !near; for (const m of this.full || []) m.visible = near;
  }

  /** For the shadow: the original while it stands still, the stand-in while it moves; never glass. Returns a function that puts things back. */
  hidden() {
    const full = this.full && !this.ride, list = [...this.low, ...(this.full || [])], was = list.map(m => m.visible); for (const m of this.low) m.visible = !full; for (const m of this.full || []) m.visible = full && !m.glass;
    return () => { list.forEach((m, i) => { m.visible = was[i]; }); };
  }

  /** Put the parts where the numbers say. */
  pose() {
    const { root, all } = this, map = all.map, h = this.y - all.field.at(this.x, this.z), bridge = Math.abs(this.z - map.bridge.z) < map.bridge.half + .6 && Math.abs(this.x - map.bridge.x) < 4.4; this.open = h > .25 || bridge ? 1 : 0;
    if (!this.ride && !this.open && this.o.deck === undefined) { const e = .5, c = Math.cos(this.yaw) * e, s = -Math.sin(this.yaw) * e; this.pitch = Math.atan2(all.field.at(this.x + c, this.z + s) - all.field.at(this.x - c, this.z - s), 2 * e); }
    root.position.set(this.x, this.y + this.rise(), this.z); root.rotation.set(this.lean + this.tip, this.yaw, this.pitch);
    if (this.bars) { this.bars.quaternion.setFromAxisAngle(this.axis, this.steer); for (const w of this.wheels) w.rotation.z = -this.roll / this.part.radius; }
    if (this.crank) { this.crank.rotation.z = -this.pedal; for (const p of this.pedals) p.rotation.z = this.pedal; }
    root.updateMatrixWorld(true); const u = this.floor.material.uniforms; u.uOrigin.value.set(Math.floor(this.x), Math.floor(this.z)); u.uFloor.value = this.open ? this.y : -999; u.uFoot.value.set(this.x, this.z, Math.cos(this.yaw), Math.sin(this.yaw)); u.uEdge.value.set(...(bridge ? [map.bridge.x - 4.3, map.bridge.x + 4.3] : [-1e4, 1e4])); u.uOpen.value = this.open; for (const q of this.uniforms) q.uOpen.value = this.open;
  }

  /** Rocks on its wheels like on a spring; tipped too far it falls, bounces and lies still. */
  rock(dt) {
    const light = this.kind || this.o.model.includes('bicycle'), n = Math.max(1, Math.ceil(dt / .008)), h = dt / n; for (let i = 0; i < n; i++) {
      const a = this.tip, far = Math.abs(a) > .16; this.swing += (light && far ? 9.5 * Math.sin(a + this.lean) - this.swing * .4 : -a * (light ? 60 : 160) - this.swing * 3.5) * h; this.tip += this.swing * h; const most = 1.36; if (Math.abs(this.tip) > most) { this.tip = Math.sign(this.tip) * most; this.swing *= -.28; if (Math.abs(this.swing) < .5) { this.swing = 0; this.rocking = false; return; } }
    }
    if (Math.abs(this.tip) < .002 && Math.abs(this.swing) < .01) { this.tip = this.swing = 0; this.rocking = false; }
  }
  stand() { this.tip = this.swing = 0; this.rocking = false; }

  /** How far it has to be lifted so that nothing of it is under the ground when it is tipped. */
  rise() {
    if (!this.tip) return 0; if (!this.hull) { this.hull = []; const v = V(), inv = this.root.matrixWorld.clone().invert(); for (const m of this.low) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 5) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv); this.hull.push(v.y, v.z); } } }
    const c = Math.cos(this.tip), s = Math.sin(this.tip); let low = 0; for (let i = 0; i < this.hull.length; i += 2) low = Math.min(low, this.hull[i] * c - this.hull[i + 1] * s); return -low;
  }

  /** World to this vehicle's tile of the shadow map. */
  aim() {
    aimSun(this.all, this);
  }

  block(col) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw); this.solids = solidOf(this.o.model).map(([cx, hx, hz, h]) => col.add({ x: this.x + cx * c, z: this.z - cx * s, y0: this.y, y1: this.y + h, hx, hz, c, s, e: Math.hypot(hx, hz) })); }
  unblock(col) { for (const o of this.solids) col.remove(o); this.solids = []; }
}
