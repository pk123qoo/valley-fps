// Headless checks of riding against the real map data. Run: npm test
import { readFileSync } from 'node:fs';
import { HeightField } from '../src/heightfield.js';
import { Colliders } from '../src/physics.js';
import { Ride, SPECS, besideOf } from '../src/ride.js';
const map = JSON.parse(readFileSync('public/assets/map.json')), b = readFileSync('public/assets/height.bin'), field = new HeightField(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), map.n, map.size), col = new Colliders(map);
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'ok  ' : 'FAIL', n, x); if (!ok) bad++; }, f = v => v.toFixed(2);
const make = (kind, x, z, yaw) => { const r = new Ride(SPECS[kind], field, map, col, { x, z, yaw, y: Math.max(field.at(x, z), col.floor(x, z, .15, 1e3)) }); return r; }, run = (r, s, input, cb) => { for (let i = 0; i < s * 60; i++) { r.update(1 / 60, input); cb?.(r); } return r; };
const N = Math.PI / 2;
for (const kind of ['scooter', 'bicycle']) {
  let r = run(make(kind, 10, 42, N), .8, { gas: 1 }); check(kind + ' goes forward', r.z < 41.5 && Math.abs(r.x - 10) < .05, f(r.z)); r = run(r, 3, { brake: true }); check(kind + ' brakes to a stop', Math.abs(r.speed) < .01);
  r = run(r, 1.5, { gas: -1 }); check(kind + ' backs up', r.speed < -.5 && r.speed >= -SPECS[kind].back - .01, f(r.speed));
  let low = 9; r = run(make(kind, 10, 31, N), 7, { gas: 1 }, q => { low = Math.min(low, q.y); }); check(kind + ' crosses the bridge', low > 2.7, `z=${f(r.z)} lowest=${f(low)}`);
  r = make(kind, 10, 28, N); r.speed = 4; const y0 = r.yaw; run(r, .4, { gas: 1, turn: 1 }); check(kind + ' turns and leans left', r.yaw > y0 + .05 && r.lean > .05 && r.x < 10, `yaw+${f(r.yaw - y0)} lean ${f(r.lean)}`);
  r = make(kind, 10, 20, 0); run(r, 4, { gas: 1 }); check(kind + ' stopped by the railing', r.x < 14.1 && Math.abs(r.y - 3) < .5, `x=${f(r.x)} y=${f(r.y)}`);
  let z = -10; while (field.at(-40, z) > .6 && z < 60) z += .5; r = run(make(kind, -40, z - 6, -N), 8, { gas: 1 }); check(kind + ' stops at the river', map.water - field.at(r.x, r.z) < .75, `depth ${f(map.water - field.at(r.x, r.z))}`);
  r = run(make(kind, 140, 100, 0), 12, { gas: 1 }); check(kind + ' stays on the map', r.x <= map.play);
}
{ const r = make('scooter', 10, 25, N), s = besideOf(r, (x, z, y) => Math.max(field.at(x, z), col.floor(x, z, .25, y))); check('gets off on the bridge deck', s && s.y > 2.8 && Math.abs(s.x - 10) < 4); const e = make('scooter', 13.3, 25, N), t = besideOf(e, (x, z, y) => Math.max(field.at(x, z), col.floor(x, z, .25, y))); check('gets off away from the railing', t && t.x < 13.3 && t.y > 2.8, t && f(t.x)); }
{ const o = col.add({ x: 10, z: 20, y0: 3, y1: 4, hx: 1, hz: 1, c: 1, s: 0, e: 1.5 }); const p = { x: 10, z: 20.5 }; col.resolve(p, .3, 3.4, 4.5); col.remove(o); const q = { x: 10, z: 20.5 }; col.resolve(q, .3, 3.4, 4.5); check('colliders can be taken away', p.z !== 20.5 && q.z === 20.5); }
{ let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; let ok = true, sunk = 0, jump = 0; for (let k = 0; k < 80; k++) { const x = (rnd() - .5) * 280, z = (rnd() - .5) * 280; if (map.water - field.at(x, z) > .2) continue; const p = { x, z }; col.resolve(p, .6, field.at(x, z) + .3, field.at(x, z) + 1.7); if (p.x !== x) continue;
  const r = make(k % 2 ? 'scooter' : 'bicycle', x, z, rnd() * 6.28); let prev = { x, z }; const turn = rnd() * 2 - 1; run(r, 5, { gas: 1, turn, sprint: true }, q => { if (![q.x, q.y, q.z, q.yaw, q.pitch, q.speed].every(Number.isFinite)) ok = false; sunk = Math.max(sunk, field.at(q.x, q.z) - q.y); jump = Math.max(jump, Math.hypot(q.x - prev.x, q.z - prev.z)); prev = { x: q.x, z: q.z }; }); }
  check('random riding: numbers stay sane', ok); check('random riding: never sinks', sunk < .25, f(sunk)); check('random riding: no jumps', jump < .8, f(jump)); }
process.exit(bad ? 1 : 0);
