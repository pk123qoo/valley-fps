// Headless checks of movement and collision against the real map data. Run: npm test
import { readFileSync } from 'node:fs';
import { HeightField } from '../src/heightfield.js';
const L = {}; globalThis.addEventListener = (t, f) => { (L[t] ||= []).push(f); }; globalThis.document = { addEventListener: globalThis.addEventListener, pointerLockElement: null };
const { Player } = await import('../src/player.js');
const map = JSON.parse(readFileSync('public/assets/map.json')), b = readFileSync('public/assets/height.bin');
const field = new HeightField(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), map.n, map.size);
const cam = { rotation: { set() {} }, position: { set() {} }, updateProjectionMatrix() {}, fov: 73 }, p = new Player({ field, map }, cam, { addEventListener() {} });
const keys = (...k) => { p.keys.clear(); k.forEach(c => p.keys.add(c)); }, run = (s, cb) => { for (let i = 0; i < s * 60; i++) { p.update(1 / 60); cb?.(); } };
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? 'ok  ' : 'FAIL', n, x); if (!ok) bad++; }, f = v => v.toFixed(2);
// Directions: yaw 0 looks along -z
for (const [k, ax, s] of [['KeyW', 'z', -1], ['KeyS', 'z', 1], ['KeyA', 'x', -1], ['KeyD', 'x', 1]]) { p.spawn(11, 44); const o = { ...p.pos }; keys(k); run(.5); const d = p.pos[ax] - o[ax]; check(k, d * s > .5, f(d)); }
p.spawn(11, 44); p.rush = 0; delete p.rushX; p.update(-.01); p.update(0); p.update(.01); check('clock stands still or runs back: nothing breaks', Number.isFinite(p.pos.x + p.vel.x)); keys('KeyW'); run(1.5); const v = Math.hypot(p.vel.x, p.vel.z); check('walk speed', Math.abs(v - 1.8) < .1, f(v));
p.spawn(11, 44); keys('Space'); let top = 0; const y0 = p.pos.y; run(.6, () => { top = Math.max(top, p.pos.y - y0); }); check('jump height', top > .8 && top < 1.3, f(top));
p.spawn(10, 40); keys('KeyW', 'ShiftLeft'); let lo = 9; run(6, () => { lo = Math.min(lo, p.pos.y); }); check('crosses bridge', p.pos.z < -2 && lo > 2.7, `z=${f(p.pos.z)} min y=${f(lo)}`);
p.spawn(-28, 0); keys(); { let z = -10; while (field.at(-40, z) > -1.8 && z < 60) z += .5; p.spawn(-40, z); check('swims in deep water', Math.abs(p.pos.y + 1.3) < .01, f(p.pos.y)); p.yaw = 0; keys('KeyW'); run(12); check('climbs out of river', p.pos.y > .3, f(p.pos.y)); }
{ const w = map.boxes.find(q => q[4] > 1.2 && q[3] > 3 && q[5] > 1 && q[5] < 1.3), [x, , z, , , hz, yaw] = w; const nx = Math.sin(yaw), nz = Math.cos(yaw); p.spawn(x + nx * (hz + 1.5), z + nz * (hz + 1.5)); p.yaw = Math.atan2(nx, nz); keys('KeyW', 'ShiftLeft'); run(2); const d = (p.pos.x - x) * nx + (p.pos.z - z) * nz; check('box blocks', d > hz + .3 && d < hz + .5, f(d - hz)); }
{ const i = 6 * 400, [x, , z] = map.trees.slice(i, i + 3); p.spawn(x, z + 1.6); p.yaw = 0; keys('KeyW'); let m = 9; run(1, () => { m = Math.min(m, Math.hypot(p.pos.x - x, p.pos.z - z)); }); check('tree blocks', m > .4, f(m)); }
// Upstairs: house2 at Blender (64, 74), yaw -12 deg
{ const a = -12 * Math.PI / 180, w = (lx, ly) => [64 + lx * Math.cos(a) - ly * Math.sin(a), -(74 + lx * Math.sin(a) + ly * Math.cos(a))], z = map.pads[0].y; const [x, zz] = w(-4.5, 3.3); p.spawn(x, zz); p.pos.y = z + .45; p.yaw = Math.PI + a; keys('KeyW'); run(5.6); check('climbs stairs to 2nd floor', p.pos.y > z + 3.2 && p.pos.y < z + 3.7, f(p.pos.y - z)); }
p.spawn(140, 100); p.yaw = -Math.PI / 2; keys('KeyW', 'ShiftLeft'); run(8); check('stays inside map', p.pos.x <= 150, f(p.pos.x));
// Random walk: never NaN, never under the terrain, never teleports
{ let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647; let ok = true, jump = 0, prev; for (let t = 0; t < 60; t++) { p.spawn((rnd() - .5) * 290, (rnd() - .5) * 290, rnd() * 6.28); prev = { ...p.pos }; keys('KeyW', 'ShiftLeft', ...(rnd() < .5 ? ['Space'] : [])); let first = true; run(5, () => { const { x, y, z } = p.pos; if (![x, y, z].every(Number.isFinite) || y < Math.max(field.at(x, z), -1.31) - .02) ok = false; if (!first) jump = Math.max(jump, Math.hypot(x - prev.x, z - prev.z)); first = false; prev = { x, y, z }; }); } check('random walk stays above ground', ok); check('no teleporting', jump < 1.2, f(jump)); }
// Doors can be walked through, windows cannot, and no crown reaches a structure
{ const a = -12 * Math.PI / 180, z0 = map.pads[0].y, w = (lx, ly) => [64 + lx * Math.cos(a) - ly * Math.sin(a), -(74 + lx * Math.sin(a) + ly * Math.cos(a))], walk = lx => { const [x, z] = w(lx, -6.2); p.spawn(x, z, a); keys('KeyW'); run(4.1); const dx = p.pos.x - 64, dy = -p.pos.z - 74; return -dx * Math.sin(a) + dy * Math.cos(a); }; let q = walk(.1); check('walks in through front door', q > -3.2, f(q)); q = walk(-3.5); check('window blocks', q < -4.4, f(q)); }
{ let worst = 99; const crown = [3.1, 2.55, 4.6, 3.6]; for (let i = 0; i < map.trees.length; i += 6) { const [x, y, z, s, , k] = map.trees.slice(i, i + 6); for (const [bx, by, bz, hx, hy, hz, yaw] of map.boxes) { if (Math.abs(bx - x) > 30 || Math.abs(bz - z) > 30 || by + hy < y + 1.5) continue; const c = Math.cos(yaw), n = Math.sin(yaw), dx = x - bx, dz = z - bz; worst = Math.min(worst, Math.hypot(Math.max(0, Math.abs(dx * c - dz * n) - hx), Math.max(0, Math.abs(dx * n + dz * c) - hz)) - crown[k] * s); } } check('tree crowns clear of buildings', worst > .3, f(worst)); }
L.keydown[0]({ code: 'KeyW', key: 'ㄊ', preventDefault() {} }); check('works with Chinese IME', p.keys.has('KeyW')); L.blur[0](); check('keys released on blur', !p.keys.size);
process.exit(bad ? 1 : 0);
