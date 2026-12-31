// Headless checks of what the blade can touch. Run: npm test
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { HeightField } from '../src/heightfield.js';
import { Hittables } from '../src/hits.js';
const map = JSON.parse(readFileSync('public/assets/map.json')), b = readFileSync('public/assets/height.bin'), field = new HeightField(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), map.n, map.size);
const wall = new THREE.Mesh(new THREE.BoxGeometry(6, 4, .2)); wall.position.set(0, 50, -20); wall.userData.kind = 'steel'; const solids = new THREE.Group(); solids.add(wall);
const h = new Hittables({ field, map, solids }), P = (x, y, z) => new THREE.Vector3(x, y, z);
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'ok  ' : 'FAIL', n, x); if (!ok) bad++; };
let r = h.cast(P(1, 50, -19), P(1, 50, -21)); check('wall front', r?.kind === 'steel' && Math.abs(r.point.z + 19.9) < 1e-3 && r.normal.z > .99);
r = h.cast(P(1, 50, -21), P(1, 50, -19)); check('wall back faces the blade', r?.normal.z < -.99);
check('short of the wall', !h.cast(P(1, 50, -18), P(1, 50, -19.8))); check('over the wall', !h.cast(P(1, 52.1, -19), P(1, 52.1, -21)));
const i = map.trees.findIndex((_, k) => k % 6 === 0 && Math.abs(map.trees[k]) < 100), [x, y, z] = map.trees.slice(i); h.prepare(x + 1, z);
r = h.cast(P(x + 1.2, y + 1.5, z), P(x, y + 1.5, z)); check('tree trunk', r?.kind === 'tree' && r.normal.x > .99, r && (r.point.x - x).toFixed(2));
h.prepare(x + 50, z); check('far trees ignored', h.near.every(o => Math.hypot(o.x - x, o.z - z) > 1));
h.near.length = 0; const g = field.at(60, 100); r = h.cast(P(60, g + 1, 100), P(60, g - 1, 100)); check('ground', r && Math.abs(r.point.y - g) < .01 && r.normal.y > .5, r?.kind);
process.exit(bad ? 1 : 0);
