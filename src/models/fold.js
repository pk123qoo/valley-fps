import * as THREE from 'three';
import { UNIT, GRIP, CANOPY, along } from './umbrella.js';

// Opening and closing of the umbrella guns. Works on the finished model, so the code-built one and the Blender one share it.
// Lengths are pixels of the reference picture (1 = 1 mm): y down from the top, r from the shaft, a angle around it.
// In the rules below t is 0 as in the picture and as the model is built, 1 spread out completely, and SHUT closed: hanging loose, narrower than in the picture.
// The functions at the end take 0 for closed and 1 for spread out.
const N = 16, STEP = Math.PI * 2 / N, FIRST = .15 - .35, TOP = 136, HEM = 634, SHUT = -.25, STAGES = [SHUT, .25, .5, .75, 1];      // ribs, angle of the first, where the ribs turn, their end, how far it closes beyond the picture (further below 0 is narrower), and the stages of opening
const STRETCHER = { blender: [[9, 598], [120, 584], [206, 572]], code: [[10, 646], [178, 622], [208, 572]] };      // closed: r, y
const SPREAD = [1.45, .98], HUB = 470;      // spread out: the ribs' angle from the shaft at the top and at the rim (radians), and where the stretchers' ring then sits

const { sin, cos, abs, hypot, atan2, max, min, PI } = Math, clamp = (x, a = 0, b = 1) => max(a, min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const read = (list, x) => { let i = 1; while (i < list.length - 1 && x > list[i][0]) i++; const [a, b] = [list[i - 1], list[i]]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); };
const wrap = a => a - Math.round(a / (PI * 2)) * PI * 2, radius = y => max(4, along(CANOPY, min(y, HEM)));
/** Swing from one place to another around the ribs' joint, so nothing gets shorter on the way. */
function swing(r0, y0, r1, y1, t) { const a = atan2(r0, y0 - TOP), b = atan2(r1, y1 - TOP), d = mix(hypot(r0, y0 - TOP), hypot(r1, y1 - TOP), t), k = mix(a, b, t); return [d * sin(k), TOP + d * cos(k)]; }
/** Spread out: [y in the picture, radius, y, how far the canopy has turned there]. */
const DOME = (() => { const out = []; let r = 8, y = TOP; for (let p = TOP, s = 0; p <= HEM; p += 2) { const slope = atan2(radius(p + 1) - radius(p - 1), 2), step = 2 / cos(slope), a = mix(...SPREAD, s / 580); out.push([p, r, y, a - slope]); r += sin(a) * step; y += cos(a) * step; s += step; } return out; })();
/** Moves a point that stands (dr, dy) off the canopy at height y to where it is with the umbrella spread by k: the canopy point, and the offset turned with it. */
function spread(y, dr, dy, k, turned) { const i = clamp(Math.round((y - TOP) / 2), 0, DOME.length - 1), [, r1, y1, a] = DOME[i], [r, h] = swing(radius(y), y, r1, y1, k), d = (turned ?? a) * k, c = cos(d), s = sin(d); return [r, h, dr * c + dy * s, dy * c - dr * s]; }
/** How far the steel between two ribs (u from 0 to 1) lies inside the circle through them. */
const dip = (y, u) => radius(y) * (cos(STEP / 2) / cos((u - .5) * STEP) * (1 - .012 * sin(u * PI)) - 1);

/** A point of the canopy's steel. */
function steel(p, t) { const s = (p.a - FIRST) / STEP, sag = dip(p.y, s - Math.floor(s)), [R, h, dr, dy] = spread(p.y, p.r - radius(p.y) - sag, 0, t); return [p.a, h + dy, R * (1 + sag / radius(p.y)) + dr]; }
/** A part that sits halfway between two ribs. */
function between(p, t) { const m = FIRST + (Math.floor((p.mid - FIRST) / STEP) + .5) * STEP, hem = min(p.y, 603), flat = dip(hem, .5), [q, h, dr, dy] = spread(hem, p.r - radius(hem) - flat, p.y - hem, t), R = q * (1 + flat / radius(hem)) + dr; return [m + wrap(p.a - m) * p.r / R, h + dy, R]; }
/** A part that moves with a rib and keeps its width. y: where on the rib it is fixed; turned: how far it turns, if not as the canopy there. */
function onRib(p, t, y, turned) { const [q, h, dr, dy] = spread(y, p.r - radius(y), p.y - y, t, turned), R = q + dr; return [p.mid + wrap(p.a - p.mid) * p.r / R, h + dy, R]; }
const rib = (p, t) => onRib(p, t, min(p.y, HEM)), blade = (p, t) => onRib(p, t, 590, .42);
function cap(p, t) { const [q, h, dr, dy] = spread(p.y, p.r - radius(p.y), 0, t); return [p.a, h + dy, q + dr]; }
/** Stretchers between a ring that slides on the shaft and the ribs; they lengthen as it opens. */
function stretcher(line) {
  const [r0, y0] = line[0], [r1, y1] = line.at(-1);
  return (p, t) => {
    const ya = mix(y0, HUB, t); if (p.far < 26) return [p.a, p.y + ya - y0, p.r];
    const [q, h, dr, dy] = spread(y1, r1 - radius(y1), 0, t), rb = q + dr, yb = h + dy, w = clamp((p.r - r0) / (r1 - r0)), off = p.y - read(line, p.r), l = hypot(rb - r0, yb - ya), r = mix(r0, rb, w) + off * (ya - yb) / l, y = mix(ya, yb, w) + off * (rb - r0) / l + (read(line, p.r) - mix(y0, y1, w)) * (1 - t);
    return [p.ring ? p.a : p.mid + wrap(p.a - p.mid) * p.r / max(r, 6), y, r];
  };
}

/** Which vertices hang together: number of the piece each belongs to. */
function pieces(pos, index) {
  const top = Int32Array.from({ length: pos.length / 3 }, (_, i) => i), find = i => { while (top[i] !== i) i = top[i] = top[top[i]]; return i; }, join = (a, b) => { top[find(a)] = find(b); }, seen = new Map();
  for (let i = 0; i < top.length; i++) { const k = `${Math.round(pos[i * 3] * 50)},${Math.round(pos[i * 3 + 1] * 50)},${Math.round(pos[i * 3 + 2] * 50)}`; if (seen.has(k)) join(i, seen.get(k)); else seen.set(k, i); }
  for (let i = 0; i < index.length; i += 3) { join(index[i], index[i + 1]); join(index[i], index[i + 2]); } return top.map((_, i) => find(i));
}

/** Adds the stages of closing and opening to one mesh as morph targets. frame: mesh to picture. */
function addStages(geometry, frame, rule) {
  const P = geometry.attributes.position, O = geometry.attributes.normal, n = P.count, v = new THREE.Vector3(), index = geometry.index?.array ?? Uint32Array.from({ length: n }, (_, i) => i), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), turn = new THREE.Matrix3().getNormalMatrix(frame), back = frame.clone().invert(), unturn = new THREE.Matrix3().getNormalMatrix(back);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(frame).toArray(pos, i * 3); v.fromBufferAttribute(O, i).applyMatrix3(turn).normalize().toArray(nor, i * 3); }
  const piece = pieces(pos, index), about = new Map(), points = [];
  for (let i = 0; i < n; i++) { const x = pos[i * 3], z = pos[i * 3 + 2], r = hypot(x, z) || 1e-6, a = about.get(piece[i]) ?? { x: 0, z: 0, n: 0, far: 0, near: 1e9 }; a.x += x / r; a.z += z / r; a.n++; a.far = max(a.far, r); a.near = min(a.near, r); about.set(piece[i], a); }
  for (let i = 0; i < n; i++) { const x = pos[i * 3], z = pos[i * 3 + 2], q = about.get(piece[i]), a = atan2(x, z); points.push({ a, r: hypot(x, z), y: pos[i * 3 + 1], mid: atan2(q.x, q.z), ring: hypot(q.x, q.z) / q.n < .3, far: q.far, near: q.near }); }
  // Vertices split only for the texture keep one normal; those split for a sharp edge keep two
  const same = new Map(), group = points.map((_, i) => { const k = [0, 1, 2].map(j => `${Math.round(pos[i * 3 + j] * 50)},${Math.round(nor[i * 3 + j] * 8)}`).join(); if (!same.has(k)) same.set(k, same.size); return same.get(k); });
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), at = new Float32Array(n * 3), out = { position: [], normal: [] };
  const normals = p => { const s = new Float32Array(same.size * 3); for (let i = 0; i < index.length; i += 3) { const [a, b, c] = [index[i], index[i + 1], index[i + 2]].map(k => k * 3); e1.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]); e2.set(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]); e1.cross(e2); for (const k of [a, b, c]) { const g = group[k / 3] * 3; s[g] += e1.x; s[g + 1] += e1.y; s[g + 2] += e1.z; } } return s; };
  for (const stage of STAGES) {
    points.forEach((p, i) => { const [a, y, r] = rule(p, stage); at[i * 3] = sin(a) * r; at[i * 3 + 1] = y; at[i * 3 + 2] = cos(a) * r; });
    const s = normals(at), dp = new Float32Array(n * 3), dn = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      v.fromArray(at, i * 3).applyMatrix4(back); dp[i * 3] = v.x - P.getX(i); dp[i * 3 + 1] = v.y - P.getY(i); dp[i * 3 + 2] = v.z - P.getZ(i);
      v.fromArray(s, group[i] * 3); if (v.lengthSq() < 1e-10) continue; v.applyMatrix3(unturn).normalize().multiplyScalar(MIRROR); dn[i * 3] = v.x - O.getX(i); dn[i * 3 + 1] = v.y - O.getY(i); dn[i * 3 + 2] = v.z - O.getZ(i);
    }
    out.position.push(new THREE.BufferAttribute(dp, 3)); out.normal.push(new THREE.BufferAttribute(dn, 3));
  }
  geometry.morphAttributes = out; geometry.morphTargetsRelative = true; geometry.computeBoundingSphere(); geometry.computeBoundingBox();
}
const MIRROR = -1;      // the picture's y runs down, which turns every triangle around

/** Prepares an umbrella gun for folding; it stays as in the picture until setFold(). The meshes that move are listed in userData.folds. */
export function foldable(model) {
  model.updateMatrixWorld(true); const out = model.matrixWorld.clone().invert(), mm = 1 / UNIT, picture = new THREE.Matrix4().set(0, 0, mm, GRIP.x, 0, -mm, 0, GRIP.y, -mm, 0, 0, 0, 0, 0, 0, 1);      // sword axes to picture
  const line = STRETCHER[model.getObjectByName('light-pins') ? 'code' : 'blender'], strut = stretcher(line), stay = p => [p.a, p.y, p.r];
  const rules = { panels: steel, inside: steel, hem: steel, cap, ribs: rib, 'inner-ribs': (p, t) => (p.far < 13 ? stay : rib)(p, t), 'rim-blades': blade, 'canopy-lights': between, 'canopy-halo': between, 'light-pins': between, struts: (p, t) => (p.near > 211 ? between : strut)(p, t) }, folds = [];
  model.traverse(o => { const rule = o.isMesh && rules[o.name]; if (!rule) return; addStages(o.geometry, picture.clone().multiply(out).multiply(o.matrixWorld), rule); o.updateMorphTargets(); folds.push(o); });
  const top = model.getObjectByName('cap'); top.material = top.material.clone(); top.material.side = THREE.DoubleSide;      // seen from below when spread out
  model.userData.folds = folds; return model;
}

/** Shows meshes prepared by foldable() at t: 0 closed, 1 spread out. */
export function setFold(meshes, t) { const s = mix(SHUT, 1, clamp(t)), k = s * (STAGES.length - 1), i = Math.floor(k), f = k - i; for (const { morphTargetInfluences: m } of meshes) { m.fill(0); if (s < 0) { m[0] = s / SHUT; continue; } if (i) m[i] = 1 - f; if (f) m[i + 1] = f; } }
/** Makes an even movement from 0 to 1 gentle at both ends. */
export const gentle = x => x * x * (3 - 2 * x);
/** The even movement's value at which the umbrella looks as in the picture. */
export const DRAWN = (() => { let a = 0, b = 1; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (mix(SHUT, 1, gentle(m)) < 0) a = m; else b = m; } return b; })();

/** Where a mark on the rim, given in sword axes (metres), is at t. */
export function foldMark(v, t, scale = 1) { const x = v.z / UNIT / scale + GRIP.x, y = GRIP.y - v.y / UNIT / scale, z = -v.x / UNIT / scale, a = atan2(x, z), p = { a, r: hypot(x, z), y, mid: a }, [b, h, r] = rib(p, mix(SHUT, 1, t)); return new THREE.Vector3(-cos(b) * r, GRIP.y - h, sin(b) * r - GRIP.x).multiplyScalar(UNIT * scale); }
