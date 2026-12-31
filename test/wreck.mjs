// Headless checks of cars that are hit: cutting them up, dents, and what falls off. Run: npm test
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readFileSync } from 'node:fs';
import { HeightField } from '../src/heightfield.js';
import { Colliders } from '../src/physics.js';
import { findCars, cut } from '../src/cars.js';
import { Debris, Ground, LIMIT, corners } from '../src/debris.js';
import { Hittables } from '../src/hits.js';
const map = JSON.parse(readFileSync('public/assets/map.json')), b = readFileSync('public/assets/height.bin'), field = new HeightField(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), map.n, map.size), V = (x, y, z) => new THREE.Vector3(x, y, z);
const file = readFileSync('public/assets/structures.glb'), { scene } = await new Promise((ok, no) => new GLTFLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '', ok, no)); scene.updateMatrixWorld(true); scene.traverse(o => { if (o.isMesh) o.userData.kind = o.material.name; });
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'ok  ' : 'FAIL', n, x); if (!ok) bad++; };

const group = new THREE.Group(), plain = new THREE.MeshBasicMaterial(), col = new Colliders(map), ground = new Ground(field, map, col), debris = new Debris(group, plain, ground), puffs = { puff() {}, ring() {} };
const all = { colours: Object.fromEntries(Object.entries(map.carMats).map(([k, c]) => [k, [...c.color, c.f0]])), fixed: plain, loose: plain, debris, smoke: puffs, flakes() {}, dirt() {} }, cars = findCars(all, scene, map, field); all.cars = cars;
check('seven cars, each with its paint', cars.length === 7 && cars.every(c => c.paint), cars.map(c => c.kind.name).join(' '));
let total = 0, shared = 0; scene.traverse(o => { if (o.isMesh && o.userData.kind.startsWith('car_')) total += o.geometry.index.count / 3; }); for (const c of cars) for (const [, l] of c.pieces) shared += l.length; check('every triangle belongs to one car', total === shared, `${shared} of ${total}`);

const area = l => { let s = 0; for (let i = 0; i < l.length; i += 24) s += V(l[i + 8] - l[i], l[i + 9] - l[i + 1], l[i + 10] - l[i + 2]).cross(V(l[i + 16] - l[i], l[i + 17] - l[i + 1], l[i + 18] - l[i + 2])).length() / 2; return s; }, one = [0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 3, 0, 1, 0, 0, 0], two = cut(one, 1, 0, 0, .7);
check('a cut loses nothing', two.length === 72 && Math.abs(area(two) - area(one)) < 1e-9); check('no triangle crosses the cut', [0, 1, 2].every(t => { const x = [0, 8, 16].map(j => two[t * 24 + j]); return x.every(v => v >= .7 - 1e-6) || x.every(v => v <= .7 + 1e-6); }));

for (const kind of ['sedan', 'suv', 'pickup']) {
  const c = cars.find(q => q.kind.name === kind); c.finish(); const parts = Object.keys(c.ranges), need = ['hood', 'trunk', 'bumperF', 'bumperB', 'doorFL', 'doorFR', 'doorBL', 'doorBR', 'mirrorL', 'mirrorR', 'paneFront', 'paneBack', 'wheel0', 'wheel1', 'wheel2', 'wheel3', 'lampFL', 'lampBR', 'shell']; check(kind + ': all parts found', need.every(p => parts.includes(p)), need.filter(p => !parts.includes(p)).join(' '));
  const box = p => c.boxes[p].getCenter(V()), w = [0, 1, 2, 3].map(i => box('wheel' + i)); check(kind + ': stands on its wheels', w.every(p => Math.abs(p.y - c.kind.R) < .03) && w[0].x > 1 && w[2].x < -1 && w[0].z < 0 && w[1].z > 0); check(kind + ': front is ahead', box('lampFL').x > 1.5 && box('lampBL').x < -1.5 && box('hood').x > .8);
}

// Hit it from outside, as the blade does
const car = cars[4]; car.finish(); const h = new Hittables({ field, map, solids: scene, wrecks: { cars } }), a = car.root.localToWorld(V(.3, .7, -2.2)), z = car.root.localToWorld(V(.3, .7, 0)); let r = h.cast(a, z); check('the blade finds the door', r?.owner === car && r.part === 'doorFL', r?.part);
const v = V(0, .7, -.92), n = V(0, 0, -1), into = V(0, 0, 1); for (let i = 0; i < 40; i++) car.dent(V((i % 5) * .1, .7, -.92), into, .45, .12); let deep = 0, finite = true; for (let i = 0; i < car.count; i++) { deep = Math.max(deep, Math.hypot(...[0, 1, 2].map(j => car.place[i * 3 + j] - car.still[i * 3 + j]))); if (!Number.isFinite(car.normal[i * 3] + car.place[i * 3])) finite = false; } check('dents have a limit', deep > .1 && deep < .2701 && finite, deep.toFixed(3));
for (let i = 0; i < 3; i++) car.strike(v, n, into, 1, 'doorFL'); check('a door comes off after a few blows', car.gone.has('doorFL') && debris.bodies.some(q => q.mesh)); r = h.cast(a, z); check('the blade no longer meets it', r?.part !== 'doorFL', r?.part);
for (let i = 0; i < 12; i++) { car.strike(v, n, into, 1, 'shell'); car.update(.1); } const swing = Math.abs(car.tilt.x); for (let i = 0; i < 600; i++) { car.update(1 / 60); debris.update(1 / 60); } check('falls to pieces, then stands still', car.broken && car.gone.has('hood') && !car.restless && swing < .17, 'tilt ' + car.tilt.toArray().map(q => q.toFixed(3)));

debris.scatter(600, V(20, 9, 44), V(0, 1, 0), 3, [.01, .03], [1, 1, 1, .1]); for (let i = 0; i < 90; i++) debris.shard(V(20 + i % 5, 9, 44), V(1, 2, 0), .1, [1, 1, 1, .1]); check('numbers stay within limits', debris.chips.length <= LIMIT.chips && debris.bodies.filter(q => !q.mesh).length <= LIMIT.shards && debris.bodies.filter(q => q.mesh).length <= LIMIT.panels);
for (let i = 0; i < 60 * 14; i++) debris.update(1 / 60); const under = debris.bodies.filter(q => q.pos.y < ground.at(q.pos.x, q.pos.z, q.pos.y + .1) - .06), awake = debris.bodies.filter(q => !q.asleep); check('nothing sinks into the ground', !under.length && debris.bodies.every(q => Number.isFinite(q.pos.y)), under.length); check('everything comes to rest', awake.length <= 2, awake.length + ' of ' + debris.bodies.length + ' still move');
const some = debris.bodies.find(q => q.mesh && q.asleep), from = some.pos.clone(); for (let i = 0; i < 30; i++) debris.update(1 / 60, { x: from.x - .5 + i * .03, y: from.y - .1, z: from.z, vx: 1.8, vz: 0 }); check('a walker pushes parts aside', some.pos.distanceTo(from) > .05, some.pos.distanceTo(from).toFixed(2));
check('a shape has corners to lie on', corners(new THREE.BoxGeometry(1, 1, 1)).length === 8); process.exit(bad ? 1 : 0);
