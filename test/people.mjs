// Headless checks of the villagers' rounds against the real map. Run: npm test
import { readFileSync } from 'node:fs';
import { HeightField } from '../src/heightfield.js';
import { Colliders } from '../src/physics.js';
import { Walker } from '../src/walker.js';
import { PEOPLE } from '../src/people.js';
import { PARKED } from '../src/vehicles.js';
const map = JSON.parse(readFileSync('public/assets/map.json')), b = readFileSync('public/assets/height.bin'), field = new HeightField(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), map.n, map.size), col = new Colliders(map);
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'ok  ' : 'FAIL', n, x); if (!ok) bad++; };
for (const v of PARKED) col.add({ x: v.x, z: v.z, y0: field.at(v.x, v.z), y1: field.at(v.x, v.z) + 1, r: 1, e: 1 });      // roomy circles, whatever their heading
const run = (w, s, player, each) => { for (let i = 0; i < s * 60; i++) { w.update(1 / 60, player); each?.(); } };
for (const o of PEOPLE) {
  const w = new Walker(field, o.round, 1.4, () => .5); w.block(col); let hit = 0, jump = 0, slope = 0, turned = 0, seen = new Set(), old = { ...w };
  run(w, 150, null, () => { if (w.blocked(w.x, w.z, .4)) hit++; jump = Math.max(jump, Math.hypot(w.x - old.x, w.z - old.z)); slope = Math.max(slope, Math.hypot(...field.gradient(w.x, w.z))); if (w.step < 0) turned++; seen.add(w.next); old = { x: w.x, z: w.z }; });
  check(`${o.model}: clear of everything`, !hit && !turned, `${hit} ${turned}`); check(`${o.model}: whole round`, seen.size === o.round.length); check(`${o.model}: even steps, flat ground`, jump < .03 && slope < .3, `${jump.toFixed(3)} ${slope.toFixed(2)}`);
  while (!w.moving || w.pace < .95) w.update(1 / 60); const p = { pos: { x: w.x + Math.sin(w.yaw) * 3, y: w.y, z: w.z + Math.cos(w.yaw) * 3 } }; let least = 9; run(w, 8, p, () => { least = Math.min(least, Math.hypot(w.x - p.pos.x, w.z - p.pos.z)); });
  check(`${o.model}: stops for the player`, least > 1.2 && !w.moving, least.toFixed(2)); const x = w.x, z = w.z; run(w, 14, { pos: { x: 0, y: 0, z: 0 } }); check(`${o.model}: goes on`, Math.hypot(w.x - x, w.z - z) > 1 || w.rest > 0);
  while (!w.moving || w.pace < .95) w.update(1 / 60); const wall = col.add({ x: w.x + Math.sin(w.yaw) * 1.5, z: w.z + Math.cos(w.yaw) * 1.5, y0: w.y, y1: w.y + 1, r: .4, e: 1 }); let into = 0; run(w, 20, null, () => { if (col.overlaps(wall, w.x, w.z, .3)) into++; }); check(`${o.model}: turns back at an obstacle`, !into && w.step !== 0, into); col.remove(wall);
}
process.exit(bad ? 1 : 0);
