// Headless checks of cars that are hit: cutting them up, dents, and what falls off. Run: npm test
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readFileSync } from 'node:fs';
import { HeightField } from '../src/heightfield.js';
import { Colliders } from '../src/physics.js';
import { findCars, placeCars, Model, FULL, STAGES } from '../src/cars.js';
import { Debris, Ground, LIMIT, corners } from '../src/debris.js';
import { Hittables } from '../src/hits.js';
const map = JSON.parse(readFileSync('public/assets/map.json')), b = readFileSync('public/assets/height.bin'), field = new HeightField(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), map.n, map.size), V = (x, y, z) => new THREE.Vector3(x, y, z);
const file = readFileSync('public/assets/car.glb'), { scene } = await new Promise((ok, no) => new GLTFLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '', ok, no)), many = map.boxes.length, spots = placeCars(map), model = new Model(scene);
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'ok  ' : 'FAIL', n, x); if (!ok) bad++; };

const group = new THREE.Group(), plain = new THREE.MeshBasicMaterial(), col = new Colliders(map), ground = new Ground(field, map, col), debris = new Debris(group, plain, ground), puffs = { puff() {}, ring() {} };
const blasts = [], all = { fixed: plain, loose: plain, debris, smoke: puffs, flakes() {}, dirt() {}, land() {}, blast(c) { blasts.push(c); } }, cars = findCars(all, model, spots, map, field);
check('seven cars, no box lost', cars.length === 7 && map.boxes.length === many); const parts = Object.keys(model.parts), need = ['shell', 'hood', 'trunk', 'roof', 'bumperF', 'bumperB', 'doorL', 'doorR', 'mirrorL', 'mirrorR', 'seatL', 'seatR', 'lampFL', 'lampBR', 'wheel0', 'wheel1', 'wheel2', 'wheel3']; check('all parts are there', need.every(p => parts.includes(p)), need.filter(p => !parts.includes(p)).join(' '));
check('every triangle belongs to a part', Object.values(model.parts).reduce((s, p) => s + p.last - p.first, 0) === model.index.length && model.owner.length === model.index.length / 3, model.owner.length); const mid = p => model.parts[p].box.getCenter(V());
check('front is ahead, left is left', mid('hood').x > .5 && mid('trunk').x < -.8 && mid('lampFL').x > 1.3 && mid('doorL').z < 0 && mid('wheel0').z < 0 && mid('wheel0').x > 1 && mid('wheel3').z > 0 && mid('wheel3').x < -1); let low = 9; for (let i = 1; i < model.place.length; i += 3) low = Math.min(low, model.place[i]); check('stands on the ground', Math.abs(low) < .02, low.toFixed(3));
check('one stands in every pair of boxes', cars.every(c => col.near(c.root.position.x, c.root.position.z).filter(o => Math.hypot(o.x - c.root.position.x, o.z - c.root.position.z) < .5).length >= 2));

// Hit it from outside, as the blade does
const car = cars[4], h = new Hittables({ field, map, solids: new THREE.Group(), wrecks: { cars } }), a = car.root.localToWorld(V(-.1, .25, -2.4)), z = car.root.localToWorld(V(-.1, .25, 0)); let r = h.cast(a, z); check('the blade finds the door', r?.owner === car && r.part === 'doorL', r?.part); car.wake();
const v = V(-.1, .4, -1.1), n = V(0, 0, -1), into = V(0, 0, 1); for (let i = 0; i < 40; i++) car.dent(V((i % 5) * .1, .4, -1.1), into, .45, .12); let deep = 0, finite = true; for (let i = 0; i < model.count; i++) { deep = Math.max(deep, Math.hypot(...[0, 1, 2].map(j => car.place[i * 3 + j] - model.place[i * 3 + j]))); if (!Number.isFinite(car.normal[i * 3] + car.place[i * 3])) finite = false; } check('dents have a limit', deep > .1 && deep < .2701 && finite, deep.toFixed(3));
for (let i = 0; i < 2; i++) car.strike(v, n, into, 1, 'doorL'); check('a door comes off after a few blows', car.gone.has('doorL') && debris.bodies.some(q => q.mesh)); r = h.cast(a, z); check('the blade no longer meets it', r?.part !== 'doorL', r?.part);
while (car.harm + 1 < FULL * STAGES.blast) car.strike(v, n, into, 1, 'shell'); check('below 80 % it holds', !car.broken && blasts.length === 0, car.wear); car.strike(v, n, into, 1, 'shell'); check('at 80 % it blows up, once', car.broken && blasts.length === 1 && car.wear >= .8, car.wear); check('nothing but the frame is left', parts.every(p => p === 'shell' || car.gone.has(p))); car.strike(v, n, into, 3, 'shell');
let high = 0; for (let i = 0; i < 700; i++) { car.update(1 / 60); debris.update(1 / 60); high = Math.max(high, car.body.position.y); } check('the wreck is thrown up, falls and lies still', high > .5 && !car.hop && !car.restless && car.body.position.y < 0 && blasts.length === 1, high.toFixed(2)); check('its paint is burnt', car.paint.filter((_, i) => i % 4 < 3).every(q => q < .2));

debris.scatter(600, V(20, 9, 44), V(0, 1, 0), 3, [.01, .03], [1, 1, 1, .1]); for (let i = 0; i < 90; i++) debris.shard(V(20 + i % 5, 9, 44), V(1, 2, 0), .1, [1, 1, 1, .1]); check('numbers stay within limits', debris.chips.length <= LIMIT.chips && debris.bodies.filter(q => !q.mesh).length <= LIMIT.shards && debris.bodies.filter(q => q.mesh).length <= LIMIT.panels);
for (let i = 0; i < 60 * 14; i++) debris.update(1 / 60); const under = debris.bodies.filter(q => q.pos.y < ground.at(q.pos.x, q.pos.z, q.pos.y + .1) - .06), awake = debris.bodies.filter(q => !q.asleep); check('nothing sinks into the ground', !under.length && debris.bodies.every(q => Number.isFinite(q.pos.y)), under.length); check('everything comes to rest', awake.length <= 2, awake.length + ' of ' + debris.bodies.length + ' still move');
const some = debris.bodies.find(q => q.mesh && q.asleep), from = some.pos.clone(); for (let i = 0; i < 30; i++) debris.update(1 / 60, { x: from.x - .5 + i * .03, y: from.y - .1, z: from.z, vx: 1.8, vz: 0 }); check('a walker pushes parts aside', some.pos.distanceTo(from) > .05, some.pos.distanceTo(from).toFixed(2));
check('a shape has corners to lie on', corners(new THREE.BoxGeometry(1, 1, 1)).length === 8); process.exit(bad ? 1 : 0);
