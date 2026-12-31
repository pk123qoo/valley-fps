import * as THREE from 'three';

const FAR = 3, NEAR = 1, SIDE = .42, UP = 1.52, GAP = .22;      // distance behind the figure; closer than NEAR it is hidden; shift to the right, height looked at, and room kept to walls
/** While a skill plays: the view its picture was made for (tools/slashfx/make.mjs): height looked at, angle down, distance; side: how far round to the figure's right it goes, so the lunge is seen along its length. That is for a camera behind the figure; from elsewhere it goes to the same place a quarter, half or three quarters of a turn further, whichever is nearest. */
export const SKILL_VIEW = { up: 1.1, down: .5, far: 3.6, side: .6 }, DASH_VIEW = { up: 1.1, down: .42, far: 5.4, side: 0 }, SLASH_VIEW = { up: 1.1, down: .42, far: 3.75, side: 0 };
const SIDES = .92;      // radians: least angle of view from left to right
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), mix = (a, b, t) => a + (b - a) * t;

/** Angle of view from top to bottom: larger on a screen held upright, which would otherwise show too little to the sides. */
const wide = (fov, aspect) => aspect >= 1 ? fov : Math.max(fov, Math.min(92, 2 * Math.atan(Math.tan(SIDES / 2) / aspect) * 180 / Math.PI));

/** The camera that draws the game: it hangs behind the figure. `head` is the player's own eye, which gives the direction and the field of view. */
export class Follow {
  constructor(camera, head, player, world, weapon, hero) { Object.assign(this, { camera, head, player, world, weapon, hero, far: .8, cast: 0, slip: V(), last: V() }); camera.rotation.order = 'YXZ'; this.box = V(NaN); weapon.eye = hero.eye; }

  update(dt) {
    const { camera: c, head, player: p, world, weapon, hero } = this, e = r => 1 - Math.exp(-dt * r); const fov = wide(head.fov, c.aspect); if (Math.abs(c.fov - fov) > .01) { c.fov = fov; c.updateProjectionMatrix(); }
    const ride = world.vehicles.riding, skill = weapon.casting && weapon.cut.view && weapon.t < weapon.cut.end - .1; if (skill) this.seen = weapon.cut.view; const view = this.seen || SKILL_VIEW; this.cast = mix(this.cast, skill ? 1 : 0, e(skill ? 16 : 6)); const k = this.cast;
    // Getting on and off moves the figure at once; the camera catches up
    const at = V(p.pos.x, p.pos.y + (ride ? 0 : p.lift), p.pos.z), hop = at.distanceTo(this.last); if (hop > .5 && hop < 4) this.slip.add(this.last).sub(at); this.last.copy(at); this.slip.multiplyScalar(1 - e(9)); at.add(this.slip);
    const low = 1.68 - p.eye, pitch = mix(p.pitch, -view.down, k); const round = weapon.cut.view ? weapon.round : this.round; this.round = round; const swing = round === undefined ? 0 : Math.atan2(Math.sin(round - p.yaw), Math.cos(round - p.yaw)); c.rotation.set(pitch, p.yaw + swing * k, 0); const look = V(0, 0, -1).applyQuaternion(c.quaternion), right = V(1, 0, 0).applyQuaternion(c.quaternion), from = at.clone(); from.y += mix(UP - low * .7, view.up, k);
    if (Math.hypot(at.x - this.box.x, at.z - this.box.z) > .5 || Number.isNaN(this.box.x)) { this.box.copy(at); weapon.targets.prepare(at.x, at.z, 6); }
    const clear = (a, b) => { const h = weapon.targets.cast(a, b); return h ? h.point.distanceTo(a) : Infinity; }, head0 = from.clone(), want = SIDE * (1 - k), side = Math.min(want, Math.max(0, clear(head0, from.clone().addScaledVector(right, want + GAP)) - GAP)); from.addScaledVector(right, side);
    // Nothing may stand between the figure and the camera, nor cut its near edge
    const far = mix(ride ? FAR + .6 : FAR, view.far, k), up = right.clone().cross(look); let room = far; for (const [x, y] of [[0, 0], [1, .6], [-1, .6], [1, -.6], [-1, -.6]]) { const o = V().addScaledVector(right, x * .16).addScaledVector(up, y * .16), b = from.clone().addScaledVector(look, -far - GAP).add(o), a = from.clone().addScaledVector(o, .5); room = Math.min(room, clear(a, b) - GAP); }
    room = Math.max(.05, room); this.far = room < this.far ? room : mix(this.far, room, e(5)); c.position.copy(from).addScaledVector(look, -this.far);
    const { x, z } = c.position, floor = world.field.at(x, z) + .2, water = world.map.water; c.position.y = Math.max(c.position.y, floor, p.pos.y + p.eye > water ? water + .2 : -1e3); c.updateMatrixWorld();
    const shake = world.wrecks?.shake || 0; if (shake > .01) { const t = performance.now() / 1000; c.rotation.x += Math.sin(t * 61) * shake * .02; c.rotation.z += Math.sin(t * 47 + 1) * shake * .025; c.position.y += Math.sin(t * 53 + 2) * shake * .05; c.updateMatrixWorld(); }
    const seen = c.position.distanceTo(head0) > NEAR; hero.show(seen); weapon.mount.visible = seen && !weapon.sheathed;
  }
}
