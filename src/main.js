import * as THREE from 'three';
import { loadWorld } from './world.js';
import { Player } from './player.js';
import { Minimap } from './minimap.js';
import { Weapon } from './weapon.js';
import { Hero } from './hero.js';
import { Follow } from './follow.js';
import { Rays } from './rays.js';
import { Arsenal } from './arsenal.js';
import { Touch } from './touch.js';
import { LOOKS } from './device.js';
import './arsenal.css';

const renderer = new THREE.WebGLRenderer({ antialias: !LOOKS.beams, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.35;
document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(73, 1, 0.08, 1200);

// Resolution scales with measured frame time, so integrated GPUs stay smooth
const [minRatio, startRatio, mostRatio] = LOOKS.ratio, maxRatio = Math.min(devicePixelRatio, mostRatio);
let ratio = Math.min(startRatio, maxRatio);
function resize() { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); arsenal?.resize(); }
let weapon, arsenal;
addEventListener('resize', resize); resize();

const world = await loadWorld(renderer);
scene.add(world.root);
const head = camera.clone(), player = new Player(world, head, renderer.domElement);      // head: the figure's own eye; the camera hangs behind it
player.spawn(11, 34, -0.35, -.22);
const minimap = new Minimap(world.map);
world.update(-1, camera);      // builds the reflection's shaders now, not when water first comes into view
weapon = await Weapon.load(renderer, world, player, scene);
const rays = new Rays(renderer, world, camera), draw = () => { rays.render(scene, performance.now() / 1000); };      // edges are smoothed in the picture the beams are added to
world.vehicles.attach(player, weapon); world.people.attach(player, world.vehicles, camera, scene); world.wrecks.attach(player);
const hero = await Hero.load(renderer, world, player), follow = new Follow(camera, head, player, world, weapon, hero); weapon.track = (...a) => hero.sword(...a); weapon.reach = (...a) => hero.reach(...a); weapon.stride = x => hero.moves.path(x) * (hero.body.leg[0] + hero.body.leg[1]); world.mirror.hide.push(hero.floor); world.casting.hide.push(hero.root);
arsenal = new Arsenal(renderer, weapon, player, draw); const touch = new Touch(player, weapon);

const sight = new THREE.Vector3(), figure = dt => { hero.move(dt, weapon); weapon.update(dt); hero.pose(dt, weapon); follow.update(dt); weapon.place(camera); world.wrecks.update(dt, camera.position, camera.getWorldDirection(sight)); world.ripples.gather(dt, player, world.vehicles, weapon); world.ripples.update(dt, player.pos); rays.update(dt, player.col); };
world.wrecks.warm(draw);
let last = performance.now(), sum = 0, frames = 0;
const stats = { ms: 0, get ratio() { return ratio; }, adaptive: true, from: performance.now() + 2500 };      // from: the first moments, with things still loading, say nothing about the speed
renderer.setAnimationLoop(now => {
  const raw = Math.max(.001, (now - last) / 1000); last = now;      // the first frame can carry a time before `last`
  if (arsenal.open) { arsenal.update(Math.min(raw, .1)); rays.open(); arsenal.render(); rays.close(0); sum = frames = 0; return; }      // the game waits
  if (!world.vehicles.riding) player.update(raw); world.vehicles.update(raw); world.people.update(raw); figure(Math.min(raw, .1)); world.update(now / 1000, camera); draw(); minimap.update(player); touch.update();
  if (raw < .25 && now > stats.from) { sum += raw; frames++; }
  if (sum > 1) {
    stats.ms = sum / frames * 1000; sum = frames = 0;
    if (!stats.adaptive) return;
    if (stats.trial) {      // did the last step down help? If not, the limit is elsewhere (display rate, throttling)
      const t = stats.trial; stats.trial = null;
      if (stats.ms > t.ms * .95) { ratio = t.ratio; resize(); stats.adaptive = false; return; }
    }
    if (stats.ms > 21 && ratio > minRatio) { stats.trial = { ms: stats.ms, ratio }; stats.hold = now + 15000; ratio = Math.max(minRatio, ratio - .1); resize(); }
    else if (stats.ms < 17.2 && ratio < maxRatio && now > (stats.hold || 0)) { ratio = Math.min(maxRatio, ratio + .05); resize(); }
  }
});
if (import.meta.env.DEV) window.__game = { player, weapon, arsenal, minimap, world, renderer, scene, camera, stats, hero, follow, figure, rays, draw, touch };
