import * as THREE from 'three';
import { createWeaponTrail } from './vfx/weapon-trail.mjs';
import { Hittables } from './hits.js';
import { Sparks } from './sparks.js';
import { loadWeapons } from './weapons.js';
import { setFold, foldMark, gentle } from './models/fold.js';
import { Skill } from './skill.js';
import { PHONE } from './device.js';
import { SKILL_VIEW, DASH_VIEW, SLASH_VIEW } from './follow.js';

// One cut, in seconds: raise, strike, hold, return to rest
const STRIKE = .11, HOLD = .29, RETURN = .44, END = .80, PAUSE = 1;      // PAUSE: idle time after a cut that starts the order over
const PROBE = .003, SCRAPE = .032, STOP_TIME = .055, DRAW = .38, GRAB = .10, STOW = .80, UNSTOW = .65, FOLD = .4, REACH = 1.25;      // spacing of contact tests and of repeated sparks, the short freeze on impact, time to raise a newly chosen weapon, time the right hand takes to the hilt of a sword that hangs from the left, time to put that sword to the waist before running and to take it out again, time an umbrella takes between closed and open, and blade length that counts (a little generous, so low things can be hit)
const TRAIL = { duration: .62, history: .24, width: 1.35, referenceSpeed: 6, tear: .55, glow: 1.6, taper: .35, color: '#1f8cff' };

const V = (x, y, z) => new THREE.Vector3(x, y, z), smooth = x => x * x * (3 - 2 * x), clamp = x => Math.max(0, Math.min(1, x));
/** Sword axes: blade +Y, cutting edge -Z. */
const facing = (blade, edge) => { const y = blade.clone().normalize(), z = edge.clone().negate(); z.addScaledVector(y, -z.dot(y)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)); };

// In the frame of the figure's eye, metres: right +X, up +Y, ahead -Z.
/** Blade direction at the start, a later direction it passes through, angle swept, grip position at start and end. The edge always leads. */
const cut = (from, through, arc, start, stop) => { const axis = from.normalize().clone().cross(through).normalize(); return { axis, arc, p: start, q: facing(from, axis.clone().cross(from)), stop, strike: STRIKE, hold: HOLD, back: RETURN, end: END }; };
const CUTS = [      // played in this order, then from the top again
  cut(V(.62, .74, -.26), V(-.55, .10, -.83), 2.65, V(.26, -.27, -.50), V(-.06, -.42, -.52)),      // upper right to lower left
  cut(V(-.62, .74, -.26), V(.55, .10, -.83), 2.65, V(-.22, -.27, -.50), V(.10, -.42, -.52)),      // upper left to lower right
  cut(V(-.95, .16, -.22), V(0, .16, -1), 2.70, V(-.16, -.30, -.50), V(.16, -.32, -.50)),          // level, left to right
];
/** The cut on Z, of the weapons marked `skill` in weapons.js. RAISE, SPIN: seconds to draw back and to swing; SWING: `swing` in tools/slashfx/spin.toml, the effect is slowed down to match. */
const SKILL_COLOR = '#8a7cff', RAISE = .20, SPIN = .62, SWING = .36;
const SKILL = { view: SKILL_VIEW, strike: RAISE, hold: RAISE + SPIN, back: RAISE + SPIN + .12, end: RAISE + SPIN + .56, pose(x, p, q) {
  const w = SWEEP, run = w.from + w.turn * eased(x), knee = w.stop + w.soft, a = x < MEET ? w.start * towards(x / MEET) : run > knee ? run : w.stop + w.soft * Math.exp((run - knee) / w.soft), k = (a - w.start) / (w.stop - w.start), d = V(-Math.sin(a), w.rise[0] + (w.rise[1] - w.rise[0]) * k, -Math.cos(a));
  p.set(w.x + d.x * w.wide, w.low + (w.high - w.low) * k, d.z * w.deep); q.copy(facing(d, V(Math.cos(a), -.25, -Math.sin(a))));      // the edge leads
} };
// Between cuts the weapon is carried low; the tachi hangs from the left hand, its point to the ground (HANG in src/hero.js); an open umbrella goes over the head
const CARRY = { p: V(.29, -.66, -.24), q: facing(V(.50, -.36, -.78), V(.1, -.9, -.3)) }, SHADE = { p: V(.24, -.42, -.30), q: facing(V(-.12, .98, .10), V(0, -.2, -1)) }, JOINT = V(.155, -.25, 0), ARM = .54;      // JOINT, ARM: the shoulder seen from the eye, and how far the hand gets from it
/** The cut on Z: the figure leans ahead without turning, the arm swings the weapon from its left across the front to its right. It sets off at once, meets the lightning straight ahead and keeps up with it until SOFT before the end of its reach, where it stops; the lightning runs on around the back by itself. Angles from straight ahead, positive to the left; from and turn are those of tools/slashfx/spin.toml, mirrored as the picture is, seen from the skill's camera. */
const SWEEP = { from: SKILL_VIEW.side + 2.18, turn: -6.02, start: 1.40, stop: -1.90, soft: .45, x: .10, wide: .42, deep: .48, low: -.40, high: -.28, rise: [-.05, .22] };
/** The dash (X): first a run-up of 3 m (RUNUP: seconds, speed in m/s), then the weapon points straight ahead while the figure shoots forward; the lightning starts at its tip (TIP: how far ahead of the figure and above its feet the picture has it) and spreads back on both sides. RUSH: speed in m/s; seconds, the `swing` in tools/slashfx/dash.toml. */
const RUNUP = { time: .42, speed: 7.6 }, TIP = { ahead: 1.62, up: 1.12 }, RUSH = { speed: 10, time: .30 }, THRUST = { p: V(.03, -.36, -.44), q: facing(V(0, .02, -1), V(0, -1, 0)) };
const DASH = { view: DASH_VIEW, strike: RUNUP.time, hold: RUNUP.time + RUSH.time, back: RUNUP.time + RUSH.time + .12, end: RUNUP.time + RUSH.time + .55, pose(x, p, q) { p.copy(THRUST.p); q.copy(THRUST.q); } };
/** How hard the skills hit against an ordinary cut; what the weapon itself adds is `force` in weapons.js. */
const BLOW = new Map([[SKILL, 2.2], [DASH, 2.6]]), GREAT = 1.5;
/** In the skill the figure lunges where it stands. The step begins together with the swing. Seconds to lean out and to draw back; how far down and ahead that brings the weapon hand. */
const LUNGE = { out: .26, back: .38, down: .22, fore: .38 };
/** The great slash (R), three cuts from a motion clip that moves the whole figure (src/hero.js). RATE: how much faster than the clip it plays; HITS: when the blade cuts, in frames of the clip; it ends early, at frame 100 of 107, and goes over into the next pose. */
const RATE = 1.3, FRAMES = 106, HITS = [[22, 31], [49, 61], [73, 86]].map(h => h.map(f => (f - 1) / 30 / RATE)), SLASH = { clip: true, view: SLASH_VIEW, strike: HITS[0][0], hold: HITS[2][1], back: 99 / 30 / RATE, end: 99 / 30 / RATE + .3, into: .16 };
/** The water of its three cuts: when each wave sets off, so that it is straight ahead together with the blade, its size, and the slope of its plane, up to the right; the third is the rising one. */
const WAVES = [{ at: .50, size: .75, slope: .29 }, { at: 1.20, size: .75, slope: .29 }, { at: 1.91, size: .75, slope: .65 }], CARRIED = .32;      // CARRIED: seconds a wave goes along with the figure, then it stays where it is
/** Part of putting the sword away after which it is at the waist; in the rest the hand lets go. */
export const STOWED = .8;
const eased = x => x + .7 * (smooth(x) - x), ELBOW = V(.56, -.56, -.14);      // a hand turns around the hilt until its forearm would point here
/** Part of the swing at which the lightning is straight ahead; and the blade's way there, 1 to 0: it starts gently and arrives at the lightning's own speed. */
const MEET = (() => { let a = 0, b = 1; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (SWEEP.from + SWEEP.turn * eased(m) > 0) a = m; else b = m; } return a; })(), PULL = -SWEEP.turn * (eased(MEET + 1e-3) - eased(MEET - 1e-3)) / 2e-3 * MEET / SWEEP.start;
const towards = s => 1 - (.5 * (s ** 3 - 2 * s * s + s) + 3 * s * s - 2 * s ** 3 + PULL * (s ** 3 - s * s));
const turn = new THREE.Quaternion(), WRIST = V(.031, .029, .082), ROLL = 1.3, FIRM = .15;      // WRIST: where the wrist is from the middle of the hand on the hilt; ROLL, FIRM: how far a hand may turn around the hilt, and how far when both hold it: then the backs of the hands face outwards, left and right, with the thumbs on top

/** Sword pose t seconds into cut c, which began from pose `from`. */
function poseAt(t, c, from, p, q, rest) {
  if (c.pose) {
    c.pose(clamp((t - c.strike) / (c.hold - c.strike)), p, q); if (t < c.strike) { const k = smooth(clamp(t / c.strike)); p.lerp(from.p, 1 - k); p.z -= .2 * Math.sin(Math.PI * k); q.slerp(from.q, 1 - k); }      // the hand goes around the chest
    if (t > c.back) { const b = smooth(clamp((t - c.back) / (c.end - c.back))); p.lerp(rest.p, b); q.slerp(rest.q, b); } return;
  }
  if (t < STRIKE) { const k = smooth(clamp(t / STRIKE)); p.lerpVectors(from.p, c.p, k); q.slerpQuaternions(from.q, c.q, k); return; }
  const x = clamp((t - STRIKE) / (HOLD - STRIKE)), k = 1 - (1 - x) ** 2 * (1 + .6 * x), after = clamp((t - HOLD) / (RETURN - HOLD));
  p.lerpVectors(c.p, c.stop, k); q.copy(c.q).premultiply(turn.setFromAxisAngle(c.axis, c.arc * k + .06 * smooth(after)));
  if (t > RETURN) { const b = smooth(clamp((t - RETURN) / (END - RETURN))); p.lerp(rest.p, b); p.y -= .13 * Math.sin(Math.PI * b); q.slerp(rest.q, b); }
}

/** The weapon in the figure's hand. `eye` is where the figure looks from; the weapon is posed in its frame. */
export class Weapon {
  static async load(renderer, world, player, worldScene, ready = loadWeapons()) { const [arms, ...skills] = await Promise.all([ready, Skill.load(renderer, worldScene, 'skill'), Skill.load(renderer, worldScene, 'dash'), Skill.load(renderer, worldScene, 'water1'), Skill.load(renderer, worldScene, 'water2'), Skill.load(renderer, worldScene, 'water3')]); return new Weapon(renderer, world, player, worldScene, arms, skills); }

  constructor(renderer, world, player, worldScene, arms, skills) {
    this.renderer = renderer; this.player = player; this.t = Infinity; this.queued = false; this.next = 0; this.cut = CUTS[0]; this.from = { p: CARRY.p.clone(), q: CARRY.q.clone() };
    const rig = this.rig = new THREE.Group(); this.mount = new THREE.Group(); this.mount.add(rig); worldScene.add(this.mount); this.eye = player.cam; this.arms = arms; for (const a of arms) rig.add(a.root);
    // Places of the hands on the hilt: right, and left as its mirror image, which holds a two-handed hilt in front of the right one
    this.hands = [1, -1].map(side => { const hold = new THREE.Group(), hand = new THREE.Object3D(); hold.scale.x = side; hold.add(hand); return { side, hold, hand }; });
    // Same sun and sky as the baked world
    const pmrem = new THREE.PMREMGenerator(renderer), env = new THREE.Scene(), dome = new THREE.Mesh(world.dome.geometry, world.dome.material); dome.frustumCulled = false; env.add(dome); this.environment = worldScene.environment = pmrem.fromScene(env, 0, .1, 10).texture; pmrem.dispose();
    const sun = new THREE.DirectionalLight(0xffedcc, 2.2); sun.position.set(...world.map.sun); worldScene.add(sun);      // in the world these reach only the weapon: everything else there has its light baked
    this.skills = skills; [this.skill, this.gust, ...this.waves] = skills; this.mount.add(...skills.map(s => s.light)); world.mirror.hide.push(...skills.map(s => s.mesh), this.mount);      // not in the river's mirror image: the picture is only right from the camera

    this.equip(arms[0].info.id); this.drawn = DRAW; const p = V(), q = new THREE.Quaternion();
    this.trail = createWeaponTrail(THREE, rig, { quality: 'desktop', seed: 7, maxActive: 1 });
    // Times past the strike repeat its last pose, otherwise the return to rest would leave a trail too
    this.cues = [{ at: STRIKE, vfx: { 'weapon-trail': TRAIL }, sampleBlade: (t, a, b) => { this.at(Math.min(t, this.cut.hold), p, q); a.copy(this.base).applyQuaternion(q).add(p).applyMatrix4(rig.matrixWorld); b.copy(this.tip).applyQuaternion(q).add(p).applyMatrix4(rig.matrixWorld); } }];
    this.skillCues = this.cues.map(c => ({ ...c, at: RAISE, vfx: { 'weapon-trail': { ...TRAIL, duration: .95, history: .40, referenceSpeed: 4, glow: .8, color: SKILL_COLOR } } }));
    this.slashCues = HITS.map(([at, stop]) => ({ at, vfx: { 'weapon-trail': { ...TRAIL, duration: .3, history: .12, glow: .7, color: '#5cdfe0' } }, sampleBlade: (t, a, b) => { this.at(Math.max(at, Math.min(t, stop)), p, q); a.copy(this.base).applyQuaternion(q).add(p).applyMatrix4(rig.matrixWorld); b.copy(this.tip).applyQuaternion(q).add(p).applyMatrix4(rig.matrixWorld); } }));
    this.targets = new Hittables(world); this.sparks = new Sparks(worldScene); this.sparks.compile(renderer, worldScene, player.cam); this.freeze = 0; this.hit = null;      // hit: first thing touched by the current cut
    this.update(0); renderer.compile(worldScene, player.cam);
    rig.traverse(o => { for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (o.material?.[k]) renderer.initTexture(o.material[k]); if (o.isMesh && !o.visible) { o.visible = true; renderer.compile(worldScene, player.cam); o.visible = false; } });      // no stall on the first cut
    for (const { mesh } of skills) { mesh.visible = true; renderer.compile(mesh, player.cam, worldScene); mesh.visible = false; }
    this.bind(player.dom);
  }

  /** Put another weapon in the hand; it comes up from below and the order of cuts starts over. */
  equip(id) {
    const arm = this.arms.find(a => a.info.id === id); if (!arm || arm === this.held) return; this.calm();
    this.held = arm; for (const a of this.arms) a.root.visible = a === arm; const { root, base, tip } = arm; Object.assign(this, { sword: root, base, tip }); arm.opened = arm.goal = 0; this.both = arm.info.second !== undefined; this.carry();
    root.position.copy(this.rest.p); root.quaternion.copy(this.rest.q); this.hands.forEach(({ hold }, i) => { const y = i ? arm.info.second : arm.info.hand; if (y === undefined) hold.removeFromParent(); else { root.add(hold); hold.position.y = y; } }); this.t = Infinity; this.next = 0; this.queued = false; this.freeze = 0; this.drawn = 0;
  }

  /** Sword in the hanging left hand: its place and turn in the frame of `root`. Between cuts it is there, and a cut returns to it. */
  hang(p, q, root) {
    const { rest, rig, sword } = this; rest.p.copy(rig.worldToLocal(root.localToWorld(p))); rest.q.copy(rig.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(root.getWorldQuaternion(new THREE.Quaternion())).multiply(q)); if (this.t < this.cut.end) return;
    sword.position.copy(rest.p); sword.quaternion.copy(rest.q); sword.updateMatrixWorld(true);
  }

  /** How firmly the right hand has the hilt, 0 to 1: always, unless the sword hangs from the left hand. */
  grasp() { const { t, cut } = this; return !this.hangs ? 1 : t < cut.end ? smooth(clamp(t / GRAB)) * (1 - smooth(clamp((t - cut.end + .2) / .2))) : 0; }

  /** End every effect. */
  calm() { for (const s of this.skills) s.stop(); this.player.rush = 0; this.player.rooted = false; }

  /** How the held weapon rests between cuts. */
  carry() { this.hangs = !!this.held.info.left; this.stow = this.drew = 0; this.kept = false; this.shut = this.rest = this.hangs ? { p: V(-.30, -.90, -.10), q: facing(V(-.1, -.72, -.68), V(0, -.7, .7)) } : CARRY; this.wide = this.held.folds && SHADE; this.fold(); }

  /** Weapon pose t seconds into the current cut. */
  at(t, p, q) {
    if (this.cut.clip) {
      const { info } = this.held, k = smooth(clamp(t / SLASH.into)), b = smooth(clamp((t - SLASH.back) / (SLASH.end - SLASH.back))); this.track(this.beat(t), p, q, [info.hand + .05, info.second + .05]);
      if (k < 1) { p.lerp(this.from.p, 1 - k); q.slerp(this.from.q, 1 - k); } if (b) { p.lerp(this.rest.p, b); q.slerp(this.rest.q, b); } return;
    }
    poseAt(t, this.cut, this.from, p, q, this.rest); if (!this.cut.pose) { p.z *= .9; if (this.both) p.x *= .55; const l = p.sub(JOINT).length(); if (l > ARM) p.multiplyScalar(ARM / l); p.add(JOINT); if (this.both && this.reach) this.reach(p, q, [this.held.info.hand + .05, this.held.info.second + .05]); } else { const l = this.lunge(t); p.y -= LUNGE.down * l; p.z -= LUNGE.fore * l; }
  }

  /** The great slash: how far through its clip, 0 to 1, and how much of the figure's pose it takes. */
  beat(t = this.t) { return t * RATE * 30 / FRAMES; }
  slashing() { const t = this.t; return this.cut.clip && t < SLASH.end ? smooth(clamp(t / SLASH.into)) * (1 - smooth(clamp((t - SLASH.back) / (SLASH.end - SLASH.back)))) : 0; }

  /** How high the stepping foot is on its way out, 0 to 1. */
  lift() { const s = (this.t - this.cut.strike) / LUNGE.out; return this.cut.pose && s > 0 && s < 1 ? Math.sin(Math.PI * s) : 0; }

  /** How far the figure leans out in the skill, 0 to 1. */
  lunge(t = this.t) { return this.cut.pose && t < this.cut.end ? smooth(clamp((t - (this.dashing ? RUNUP.time - .05 : this.cut.strike)) / (this.dashing ? .12 : LUNGE.out))) * (1 - smooth(clamp((t - this.cut.hold - .03) / LUNGE.back))) : 0; }

  /** What the figure's right (0) or left (1) hand holds, in the frame of `root`: the place, the way the hand points and the side of the thumb. */
  palm(i, root) {
    const m = this.hands[i].hand.matrixWorld, back = root.getWorldQuaternion(new THREE.Quaternion()).invert(), way = v => v.transformDirection(m).applyQuaternion(back); return { at: root.worldToLocal(V(0, .05, 0).applyMatrix4(m)), dir: way(V(0, 0, -1)), thumb: way(V(0, 1, 0)) };
  }

  /** Moves an umbrella towards its goal: 0 closed or 1 open. The rim that strikes first moves with it. */
  fold(dt) {
    const a = this.held; if (!a.folds) { this.belly = a.belly; return; }
    if (dt !== undefined) { if (a.opened === a.goal) return; const d = dt / FOLD; a.opened = a.opened < a.goal ? Math.min(a.goal, a.opened + d) : Math.max(a.goal, a.opened - d); }
    const t = gentle(a.opened); setFold(a.folds, t); this.belly = foldMark(a.belly, t, a.info.scale); if (this.wide) this.rest = { p: this.shut.p.clone().lerp(this.wide.p, t), q: this.shut.q.clone().slerp(this.wide.q, t) };      // spread out it is held over the head
  }

  bind(dom) {
    addEventListener('keydown', e => { if (e.code !== 'KeyF' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || this.sheathed || !this.held.folds) return; e.preventDefault(); this.held.goal = 1 - this.held.goal; });      // event.code works with a Chinese input method active
    addEventListener('keydown', e => { if (e.code !== 'KeyZ' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); this.cast(); });
    addEventListener('keydown', e => { if (e.code !== 'KeyX' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); this.cast(true); });
    addEventListener('keydown', e => { if (e.code !== 'KeyR' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); this.slash(); });
    addEventListener('keydown', e => { if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || this.sheathed || !this.hangs) return; e.preventDefault(); this.kept = !this.kept; });
    // The click that captures the mouse is not a cut. Without capture, a click that did not turn the view is.
    const locked = () => document.pointerLockElement === dom; let moved = Infinity;
    dom.addEventListener('mousedown', e => { if (e.button) return; moved = 0; if (locked()) this.attack(); });
    document.addEventListener('mousemove', e => { moved += Math.abs(e.movementX) + Math.abs(e.movementY); });
    dom.addEventListener('mouseup', e => { if (!e.button && !locked() && this.player.dragLook && moved < 6) this.attack(); });
  }

  /** Begins the great slash, for a weapon that has it: on the ground, the way the figure faces. */
  slash() {
    const { player: p } = this; if (this.sheathed || !this.held.info.slash || !p.grounded || p.low || this.skills.some(s => s.playing) || this.t < this.cut.back || this.drawn < DRAW) return; this.next = 0; this.begin(SLASH, true); p.rooted = true; this.wave = 0; this.turns = this.aim(SLASH_VIEW);
  }

  attack() {
    if (this.sheathed) return;      // both hands are on the bars
    if (this.t < this.cut.back) { this.queued = this.t > STRIKE; return; }      // a click during the cut starts the next one
    if (this.t > this.cut.end + PAUSE) this.next = 0;
    this.begin(CUTS[this.next]); this.next = (this.next + 1) % CUTS.length;
  }

  /** Is it the dash, not the cut? And how far the left hand has let go of the hilt, which it does only for the cut. */
  get dashing() { return this.cut === DASH && this.t < DASH.end; }
  get gliding() { return this.dashing && this.t > RUNUP.time - .03; }
  /** Heading of the figure. */
  get facing() { return this.eye.rotation.y; }
  loose() { return this.cut === DASH ? 0 : this.lunge(); }

  /** Where the camera goes for a skill: the nearest of the four places its picture was made for; on phones always behind the figure, the only picture they have. Returns the quarter turns from behind the figure. */
  aim({ side }) { const quarter = PHONE ? 0 : Math.round((this.player.yaw - this.facing - side) / (Math.PI / 2)); this.round = this.facing + side + quarter * Math.PI / 2; return (quarter % 4 + 4) % 4; }

  /** A skill, for a weapon that has it; an umbrella would have to be closed. */
  cast(dash = false) {
    const a = this.held; if (this.sheathed || a.info.skill !== (dash ? 'dash' : 'cut') || a.opened || a.goal || this.skills.some(s => s.playing) || this.t < this.cut.back || this.drawn < DRAW) return;
    if (this.t > this.cut.end + PAUSE) this.next = 0;
    // Let loose the way the figure faces, from wherever it is looked at
    const turns = this.aim((dash ? DASH : SKILL).view);
    if (dash) { this.begin(DASH, true); this.gust.start(this.player.pos, DASH.strike, undefined, turns); this.gust.shift.set(0, 0, 0); this.gone = false; this.player.dash(RUNUP.speed, RUNUP.time + .05, this.facing); return; }
    this.begin(SKILL, true); this.skill.start(this.player.pos, RAISE, [SWING, SWING / SPIN], turns);
  }

  begin(cut, skill = false) {
    this.drew = this.stow; this.stow = 0; this.kept = false; this.from.p.copy(this.sword.position); this.from.q.copy(this.sword.quaternion); this.t = 0; this.queued = false; this.cut = cut; this.casting = skill;
    this.hit = null; this.lastSpark = -1; this.lastTip = null; this.blow = -1; this.splashed = this.struck = 0; this.player.rooted = false; this.targets.prepare(this.player.pos.x, this.player.pos.z);
  }

  /** Blade base, tip and foremost edge (if it has one) in the world at cut time t. */
  blade(t) {
    const { rig, eye } = this, p = V(), q = new THREE.Quaternion(); this.at(t, p, q);
    return [this.base, this.tip, this.belly].map(e => e && e.clone().applyQuaternion(q).add(p).add(rig.position).applyQuaternion(eye.quaternion).add(eye.position));
  }

  /** Test the stretch of the cut between two moments; returns the time to show, which is the contact itself on first impact. */
  contact(t0, t1) {
    const eye = this.eye.position;
    for (let t = Math.max(t0, this.cut.strike), end = Math.min(t1, this.cut.hold); t < end; t += PROBE) {
      if (this.cut.clip) { const n = HITS.findIndex(h => t >= h[0] && t < h[1]); if (n < 0) { this.lastTip = null; continue; } if (n !== this.blow) { this.blow = n; this.hit = null; this.lastSpark = -1; } }      // each of the three cuts strikes anew
      const [a, b, m] = this.blade(t); b.sub(a).multiplyScalar(REACH).add(a); const along = this.lastTip ? b.clone().sub(this.lastTip).normalize() : V(); this.lastTip = b;
      const scrape = this.hit && t - this.lastSpark < SCRAPE; if (scrape && !this.hit.owner?.wake) continue;      // cars keep every scratch
      const hit = this.targets.cast(eye, a) || (m ? this.targets.cast(a, m) || this.targets.cast(m, b) : this.targets.cast(a, b)); if (!hit) continue;
      const first = !this.hit; this.targets.wrecks?.strike(hit, along, (this.held.info.force || 1) * (this.cut.clip ? GREAT : BLOW.get(this.cut) || 1), first); if (first && hit.owner) this.struck = this.splashed + 1; if (scrape) continue; this.lastSpark = t; this.sparks.burst(hit, along, first ? 1 : .35);
      if (first) { this.hit = hit; this.freeze = STOP_TIME; return t; }
    }
    return t1;
  }

  /** The water and the lightning of a skill hit a vehicle too where the blade itself passed over it, and so does an ordinary cut when it stands low right in front: looks for one ahead, within `reach` metres. */
  splash(power, reach) {
    const { player: { pos: p }, facing } = this, from = V(p.x, p.y + 1.05, p.z); let best = null, d = Infinity; for (const a of [0, .2, -.2, .42, -.42, .65, -.65]) for (const [y, far] of [[1, 1], [.75, 1], [.5, 1], [.45, .7], [.2, .7]]) { const to = V(p.x - Math.sin(facing + a) * reach * far, p.y + y, p.z - Math.cos(facing + a) * reach * far), h = this.targets.cast(from, to); if (h?.owner && h.point.distanceTo(from) < d) { d = h.point.distanceTo(from); best = h; } }
    if (!best) return; const way = best.point.clone().sub(from).normalize(); this.targets.wrecks.strike(best, way, power * (this.held.info.force || 1), true); this.targets.wrecks.lift(best); this.sparks.burst(best, way, 1);
  }

  update(dt) {
    this.sparks.update(dt); for (const s of this.skills) s.update(dt); this.fold(dt); const wait = Math.min(this.freeze, dt); this.freeze -= wait; const whole = dt; dt -= wait;
    if (this.t < this.cut.hold) this.t = this.contact(this.t, this.t + dt); else this.t += dt;
    if (this.t < this.cut.end) { const ends = this.cut.clip ? HITS.map(h => h[1]) : [this.casting ? this.cut.hold : .22]; if (this.splashed < ends.length && this.t >= ends[this.splashed]) { const n = this.splashed++; if (!(this.struck > n)) this.splash(this.cut.clip ? GREAT : BLOW.get(this.cut) || 1, this.casting ? 2.2 : 1.5); this.struck = Math.max(this.struck, n + 1); } }
    if (this.queued && this.t >= this.cut.back) { this.at(this.cut.back, this.sword.position, this.sword.quaternion); this.attack(); }
    if (this.cut === DASH && !this.gone && this.t >= DASH.strike) { this.gone = true; this.player.dash(RUSH.speed, RUSH.time, this.facing); }
    const { player, rig, sword } = this;
    // Running, or when V was pressed (kept), the sword is at the waist; a cut takes it straight from there
    if (this.hangs && this.t >= this.cut.end) this.stow = (player.running || this.kept) && !this.sheathed ? Math.min(1, this.stow + whole / STOW) : Math.max(0, this.stow - whole / UNSTOW);
    player.armed = this.hangs && !this.sheathed && this.stow < STOWED && this.t >= this.cut.end;
    if (this.cut.clip && this.wave < WAVES.length && this.t >= WAVES[this.wave].at && this.t < SLASH.end) { const w = this.waves[this.wave], a = this.facing, { size, slope } = WAVES[this.wave++]; w.size = size; w.start(player.pos, 0, undefined, this.turns, V(-slope * Math.cos(a), 1, slope * Math.sin(a)).normalize()); }
    for (const w of this.waves) if (w.playing && w.t > CARRIED && w.figure === player.pos) w.figure = { ...player.pos };
    if (player.rooted) { if (this.cut.clip && this.t < SLASH.back) { if (whole > 0) player.dash((this.freeze > 0 ? 0 : this.stride(this.beat(this.t + whole)) - this.stride(this.beat())) / whole, .1, this.facing); this.targets.prepare(player.pos.x, player.pos.z); } else { player.rooted = false; player.rush = 0; } }      // the ground its steps cover by the next frame
    if (this.t < this.cut.end) this.at(this.t, sword.position, sword.quaternion); else { this.drawn = Math.min(DRAW, this.drawn + dt); sword.position.copy(this.rest.p); sword.position.y -= .5 * (1 - this.drawn / DRAW) ** 3; sword.quaternion.copy(this.rest.q); }
    for (const h of this.both ? this.hands : [this.hands[0]]) this.wield(h, dt);
    const amp = Math.min(1, Math.hypot(player.vel.x, player.vel.z) / 4.6) * (player.grounded ? .011 : 0);
    rig.position.set(Math.cos(player.bob) * amp, Math.sin(player.bob * 2) * amp * .6, 0);
    this.mount.position.copy(this.eye.position); this.mount.quaternion.copy(this.eye.quaternion); this.mount.updateMatrixWorld(true);
    this.trail.draw(this.cut.clip ? this.slashCues : this.casting ? this.skillCues : this.cues, this.t);
  }

  /** Once the camera that draws the game stands. */
  place(camera) {
    if (this.gliding && this.t < DASH.hold) { const p = this.player.pos, t = this.sword.localToWorld(this.tip.clone()), s = Math.sin(this.facing), c = Math.cos(this.facing), far = -(t.x - p.x) * s - (t.z - p.z) * c - TIP.ahead; this.gust.shift.set(-s * far, t.y - p.y - TIP.up, -c * far); }      // weapons differ in length
    for (const s of this.skills) s.place(camera); }

  /** Turn a hand around the hilt towards its elbow. */
  wield({ side, hold, hand }, dt) {
    const e = ELBOW.clone(); e.x *= side; e.sub(this.sword.position).applyQuaternion(turn.copy(this.sword.quaternion).invert()).sub(hold.position); e.x *= side; const most = this.cut.clip && this.t < SLASH.end || this.hangs && this.t >= this.cut.end ? 0 : this.both ? FIRM + (ROLL - FIRM) * this.loose() : ROLL, aim = Math.max(-most, Math.min(most, Math.atan2(e.x - WRIST.x, e.z - WRIST.z)));
    hand.rotation.y += (aim - hand.rotation.y) * (1 - Math.exp(-dt * 22));
  }
}
