// Makes the skill effects with slashfx: public/assets/skill0..3.png and skill.json (Z), dash0..3.png and dash.json (X), water1 to water3 (R). 0 is seen from behind the figure, then each a quarter turn further: right, front, left.
// Usage: node tools/slashfx/make.mjs skill|dash|water1|water2|water3 [output folder] [draft]
// slashfx.wasm is the generator of https://moonswork.stream/slash-lab/ (github.com/KanghyuckMoon/slashfx, MIT); no Rust needed.
// The picture is drawn from where the game's third-person camera stands during the skill, behind the figure and above. Change the blade's way in spin.toml and dash.toml, the matter in lightning.toml; both have the form the web page shows.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const WORK = {
  skill: { path: 'spin.toml', VIEW: { left: -1.1, right: 1.1, top: .42 }, SEEN: { up: 1.1, down: .5, far: 5 }, cell: [840, 384, 5, 6] },
  dash: { path: 'dash.toml', VIEW: { left: -1.2, right: 1.2, top: .46 }, SEEN: { up: 1.1, down: .42, far: 5.4 }, cell: [720, 336, 5, 6], extra: '[layers]\nflash = 0.35\nstar = 0.45\n' },      // extra: a smaller burst at the tip
  water1: { path: 'water1.toml', matter: 'water.toml', VIEW: { left: -.74, right: .74, top: .44 }, SEEN: { up: 1.1, down: .42, far: 5 }, cell: [600, 360, 5, 6], fade: .12, wide: [1, 1.4, 1.3, 1.4] },
  water2: { path: 'water2.toml', matter: 'water.toml', VIEW: { left: -.74, right: .74, top: .44 }, SEEN: { up: 1.1, down: .42, far: 5 }, cell: [600, 360, 5, 6], fade: .12, wide: [1, 1.4, 1.3, 1.4] },
  water3: { path: 'water3.toml', matter: 'water.toml', VIEW: { left: -.74, right: .74, top: .66 }, SEEN: { up: 1.1, down: .42, far: 5 }, cell: [600, 440, 5, 6], fade: .12, wide: [1, 1.5, 1.4, 1.3] },
};
const name = isMainThread ? process.argv[2] : workerData.name, turn = isMainThread ? process.argv.slice(3).find(a => /^[0-3]$/.test(a)) : workerData.turn; if (!WORK[name]) throw new Error('which effect? ' + Object.keys(WORK).join(', '));
if (turn === undefined) { for (const t of '0123') execFileSync(process.execPath, [fileURLToPath(import.meta.url), name, t, ...process.argv.slice(3)], { stdio: 'inherit' }); process.exit(); }      // one view after the other
const here = new URL('./', import.meta.url), { SEEN, wide = [1, 1, 1, 1] } = WORK[name], VIEW = Object.fromEntries(Object.entries(WORK[name].VIEW).map(([k, v]) => [k, v * wide[turn]]));      // wide: how much more each of the four pictures takes in. VIEW: what the picture covers, as tangents from the middle of the view; the bottom follows from the shape of a cell. SEEN: the camera: height it looks at in the figure's middle, angle down, distance (SKILL_VIEW and DASH_VIEW in src/follow.js, whose distance is this one times SIZE in src/skill.js)
const spin = readFileSync(new URL(WORK[name].path, here), 'utf8'), LIFE = +/^life\s*=\s*([\d.]+)/m.exec(spin)[1], round = turn * Math.PI / 2, eye = d => [Math.sin(round) * Math.cos(SEEN.down) * d, SEEN.up + Math.sin(SEEN.down) * d, .6 + Math.cos(round) * Math.cos(SEEN.down) * d].map(v => v.toFixed(5)), PATH = `${spin}\n[camera]\neye = [${eye(SEEN.far)}]\nlook_at = [${eye(SEEN.far - .05)}]\n`;

// The generator looks for the effect in a 512 x 384 view whose middle 180 lines are 30 degrees high, and draws at twice the size
const LENS = 90 / Math.tan(Math.PI / 12);
const x = (await WebAssembly.instantiate(readFileSync(new URL('slashfx.wasm', here)), {})).instance.exports;
const put = b => { const at = x.room(b.length); new Uint8Array(x.memory.buffer).set(b, at); }, take = n => Buffer.from(new Uint8Array(x.memory.buffer, x.out(), n));
const path = Buffer.from(PATH), bad = (put(Buffer.concat([path, readFileSync(new URL(WORK[name].matter || 'lightning.toml', here)), Buffer.from('\n' + (WORK[name].extra || ''))])), x.load(path.length)); if (bad) throw new Error(take(bad).toString());

if (!isMainThread) { const { cell, f } = workerData; parentPort.on('message', n => { const p = take(x.cell(...cell, false, false, ...f, n)); parentPort.postMessage([n, p]); }); }
else {
  const draft = process.argv.includes('draft'), out = process.argv.slice(3).find(a => a !== 'draft' && !/^[0-3]$/.test(a)) || fileURLToPath(new URL('../../public/assets', here)), cell = draft ? [320, Math.round(320 * WORK[name].cell[1] / WORK[name].cell[0]), 4, 4] : WORK[name].cell, [w, h, nx, ny] = cell, total = nx * ny;
  const k = 2 * w / (VIEW.right - VIEW.left) / LENS, f = [k, (256 + VIEW.left * LENS) * k, (192 - VIEW.top * LENS) * k], view = { ...VIEW, bottom: VIEW.top - (VIEW.right - VIEW.left) * h / w }, info = JSON.parse(take(x.info(...cell, false, false, ...f)).toString());
  const sheet = Buffer.alloc(w * h * total * 4); let next = 0, done = 0;
  await new Promise((ok, fail) => { for (let i = Math.min(total, Math.max(1, availableParallelism() - 2)); i--;) { const k = new Worker(fileURLToPath(import.meta.url), { workerData: { name, turn, cell, f } }), more = () => next < total ? k.postMessage(next++) : k.terminate(); k.on('error', fail); k.on('message', ([n, p]) => { for (let y = 0; y < h; y++) Buffer.from(p.buffer, p.byteOffset, p.length).copy(sheet, ((Math.floor(n / nx) * h + y) * w * nx + n % nx * w) * 4, y * w * 4, (y + 1) * w * 4); if (++done === total) ok(); more(); }); more(); } });
  // From the side the sweep's ends, beside the figure, would be cut off in a straight line: fade them
  if (WORK[name].fade && turn % 2) for (let c = 0; c < w * nx; c++) { const u = (c % w + .5) / w - .5, v = Math.min(1, Math.abs((turn === '1' ? u : -u) + .01) / WORK[name].fade), k = v * v * (3 - 2 * v); if (v < 1) for (let y = 0; y < h * ny; y++) { const at = (y * w * nx + c) * 4; for (let j = 0; j < 4; j++) sheet[at + j] *= k; } }
  put(sheet); mkdirSync(out, { recursive: true }); const png = take(x.png(w * nx, h * ny)); writeFileSync(`${out}/${name}${turn}.png`, png);
  writeFileSync(`${out}/${name}.json`, JSON.stringify({ columns: nx, rows: ny, fps: info.fps, seconds: LIFE, hit: info.hit_seconds, view: Object.fromEntries(Object.entries(view).map(([k, v]) => [k, +(v / wide[turn]).toFixed(4)])), wide, eye: SEEN }, null, 1) + '\n'); console.log(out, (png.length / 1e6).toFixed(1) + ' MB', JSON.stringify(view), info.fps, 'fps, hit', info.hit_seconds);
}
