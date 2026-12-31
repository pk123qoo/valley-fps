import * as THREE from 'three';

// Broad curved cleaver, rebuilt from one drawing with the img2threejs procedural route. No mesh or image file is loaded.
// Every point below is a pixel of the 597 x 335 reference (x right, y down), so a shape can be corrected against the picture.
// Seen in the picture: front outline, ridge, streaks, fur, start of the grip. Assumed: size, thickness, back, edge left of x = 0, grip right of x = 597.

export const UNIT = .0018;      // metres per reference pixel (assumed: blade about 0.9 m)
export const GRIP = { x: 632, y: 178.5, slope: -.227 };      // grip centre and the lean of its axis
const T = { ridge: 7.5, spine: 2.2 };      // half thickness of the blade, px
const FUR = { depth: 39, round: 44, recess: 4, step: 1.25 };      // half depth of the fur, distance over which it swells, depth of the shaded folds, grid, px
const CORD = { from: 520, to: 705, core: 7.4, radius: 8.2, thick: 3.5, pitch: 8.5, strands: 3 };
const INK = '#1d1815', SIZE = [720, 350], OFFSET = [20, 5], RES = 3;      // texture canvas: size and origin in px, pixels per px

// Tip to guard
const SPINE = [[0, 0], [10, 24], [25, 50], [50, 81], [75, 106], [100, 126], [125, 143], [150, 156], [175, 166], [200, 173.5], [225, 179], [260, 184.5], [300, 188.5], [350, 192], [400, 193.5], [450, 191.5], [475, 189.5], [494, 187], [530, 183]];
const RIDGE = [[0, 0], [4, 22], [10, 46], [25, 89], [37.5, 120], [50, 144], [62, 162], [75, 176], [100, 200], [125, 219], [150, 234], [175, 245], [200, 251], [225, 253], [255, 251.5], [300, 247], [340, 242.5], [375, 237], [425, 227], [475, 217.5], [507, 212], [530, 207]];
const EDGE = [[0, 0], [-6, 32], [-9, 65], [-9, 100], [-5, 131], [0, 150], [10, 176], [20, 200], [37.5, 232], [50, 250], [75, 276], [100, 297.5], [125, 314], [150, 326], [175, 333.5], [190, 334.3], [212, 330.5], [237, 324.5], [275, 314.5], [300, 308], [325, 300.5], [350, 293], [375, 284], [400, 275], [425, 265.5], [450, 255], [475, 245], [503, 234], [530, 224]];

const FUR_OUTLINE = [[471.7, 189], [470.8, 186], [466, 185], [465, 175], [463, 165], [466, 159], [471.7, 153], [475.8, 141.7], [479, 140], [477, 145], [480.3, 152], [477.5, 158], [489, 151], [488.7, 140], [492.5, 131], [500, 127], [520, 125], [524.5, 119], [525.8, 123.7], [528, 123.7], [532.5, 116.7], [531, 111], [526, 105], [528, 101.7], [533, 96], [542.5, 93.7], [544.7, 92.5], [543, 98], [547.5, 103], [549.7, 108.7], [563, 116], [574, 111.7], [576, 106.7], [582.5, 106], [584.7, 98.7], [593, 100], [597, 102], [588, 111.7], [586, 119], [588.7, 119], [589, 125], [586.7, 133], [578, 142.5], [568.7, 146.7], [562.5, 161.7], [556.7, 170], [560, 185], [562, 195], [571.7, 203], [577.5, 198], [581, 203], [576.7, 211.7], [567.5, 218], [560, 216], [552.5, 221.7], [550, 230], [553, 231], [556, 238], [551.7, 240], [556, 245], [561.7, 244.7], [562, 249], [568, 251], [566, 255], [559, 253.7], [552.5, 257.5], [546.7, 255], [543, 260], [545, 264], [541.7, 267], [536.7, 263], [529, 266.7], [529, 274], [533, 282.5], [530, 288], [524, 288], [523, 292.5], [528, 295], [523, 297], [509, 293.7], [497.5, 282.5], [499, 281], [487.5, 268], [484, 268], [484, 273], [487.5, 276.7], [486, 281], [480, 276.7], [476, 265], [477.5, 256], [484, 254], [482, 247.5], [484.5, 241], [500, 235], [504, 231], [503.7, 225], [507.5, 215], [506, 208], [500, 198], [493.7, 187]];
// Shaded folds: painted grey-mauve and pressed into the surface
const FUR_SHADE = [
  [[477, 163], [473, 176], [479, 189], [493.7, 187], [498, 173], [498.5, 180], [503, 179.7], [514, 196], [518, 189], [516.7, 183], [519, 173], [523, 167.5], [514, 166], [515, 152], [519, 143], [509, 144], [501.7, 148], [497.5, 155], [490, 163], [484, 175], [482, 168], [480.5, 176]],
  [[516.7, 167], [518, 160], [530, 150], [543, 144], [551.7, 134], [556.7, 126], [568, 124], [556.7, 135], [545, 149], [533, 152.5], [525, 156.7], [521, 163], [519, 177]],
  [[504, 226.5], [515, 229], [510, 240], [509.7, 248], [516.7, 243], [516, 248], [523, 241], [527.5, 230], [526, 216.7], [528, 208.7], [533, 218], [534, 213], [540, 228], [541.7, 241.7], [547.5, 249], [560, 252.5], [570, 250], [570, 260], [545, 270], [535, 300], [470, 300], [470, 252], [484, 240], [502, 235]],
  [[551.7, 210], [555, 208.7], [563, 212.5], [573, 208], [582, 200], [582, 214], [567, 221], [549, 224]]];
const FUR_LINES = [[[518, 133], [525, 129.5], [530, 123]], [[492, 139], [496, 135], [502, 134]], [[491, 142], [492, 136], [495, 133.5]], [[513, 163], [516, 152], [523, 143]], [[514, 166], [516, 158]], [[545, 166], [545, 160], [551, 152]], [[551, 159], [555, 150], [561, 145]], [[556, 159], [560, 151], [568, 147], [572, 141]], [[494, 167], [498, 173], [497, 180]], [[490, 254], [491, 245], [494, 236]], [[495, 255], [495, 246], [498, 236]], [[509, 246], [508, 255], [511, 266]], [[512, 255], [513, 247], [517, 243]], [[522, 274], [524, 265], [528, 261]], [[523, 275], [525, 268]], [[539, 230], [539, 243], [543, 250]], [[494, 192], [498, 193], [501, 197]], [[482, 262], [482, 257], [484, 254]], [[497, 277], [503, 284]], [[577, 204], [571, 209], [562, 212]]];

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** Colour along a list of [position, colour] stops. */
const ramp = (stops, x) => { let i = 1; while (i < stops.length - 1 && x > stops[i][0]) i++; const [a, ca] = stops[i - 1], [b, cb] = stops[i], k = Math.max(0, Math.min(1, (x - a) / (b - a))), p = hex(ca), q = hex(cb); return p.map((v, j) => v + (q[j] - v) * k); };
const curve = pts => new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], 0)), false, 'centripetal');
/** The same points with their corners rounded off. */
const soft = (pts, close, n = 5) => { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], 0)), !!close, 'centripetal'), m = (close ? pts.length : pts.length - 1) * n; return Array.from({ length: close ? m : m + 1 }, (_, i) => { const p = c.getPoint(i / m); return [p.x, p.y]; }); };
const smoothstep = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

function canvas(paint) {
  const c = document.createElement('canvas'); c.width = SIZE[0] * RES; c.height = SIZE[1] * RES; const g = c.getContext('2d', { willReadFrequently: true }); g.scale(RES, RES);      // painted by the processor: thousands of small shapes stall the graphics card for seconds
  g.translate(...OFFSET); g.lineCap = g.lineJoin = 'round'; paint(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const uv = (x, y) => [(x + OFFSET[0]) / SIZE[0], 1 - (y + OFFSET[1]) / SIZE[1]];
const trace = (g, pts, close) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); if (close) g.closePath(); };
const fill = (g, pts, color) => { trace(g, pts, true); g.fillStyle = color; g.fill(); };
const line = (g, pts, width = 1, color = INK) => { trace(g, pts); g.strokeStyle = color; g.lineWidth = width; g.stroke(); };
/** Band across a facet with soft sides: two points on one side, two on the other. */
function band(g, [a, b, c, d], color, blur) { g.save(); g.filter = `blur(${blur * RES}px)`; fill(g, [a, b, c, d], color); g.restore(); }

/** Blade cross-sections, tip to guard: matching points on spine, ridge and edge. */
function stations(n = 180) { const [s, r, e] = [SPINE, RIDGE, EDGE].map(p => curve(p).getSpacedPoints(n)); return s.map((p, i) => ({ s: [p.x, p.y], r: [r[i].x, r[i].y], e: [e[i].x, e[i].y], k: i / n })); }

function bladeTexture(st) {
  const upper = [[15, '#efefee'], [36, '#e6e6e4'], [48, '#c8c7c3'], [75, '#b8b6ae'], [97, '#a6a39a'], [100, '#c8c8c1'], [178, '#c4c4bc'], [185, '#a7a396'], [205, '#a7a396'], [206, '#bfc0b8'], [330, '#bcbdb4'], [331, '#a7a396'], [345, '#b0aea8'], [370, '#adaaa1'], [400, '#a5a194'], [530, '#a7a396']];
  const dark = [[100, '#7f7a73'], [330, '#827d75'], [350, '#6f6a63'], [460, '#69645d'], [485, '#4f4844'], [530, '#4a4340']], light = [[100, '#a6a295'], [330, '#a5a194'], [400, '#9b978d'], [455, '#918c83'], [480, '#5c5450'], [530, '#524a47']];
  const css = c => `rgb(${c.map(Math.round)})`, at = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const facet = (g, near, far, clip) => { g.save(); trace(g, [...st.map(q => q[near]), ...st.map(q => q[far]).reverse()], true); g.clip(); clip(); g.restore(); };
  return canvas(g => {
    g.fillStyle = '#a7a396'; g.fillRect(-20, -5, ...SIZE);
    facet(g, 's', 'r', () => {
      const grad = g.createLinearGradient(0, 0, 530, 0); upper.forEach(([x, c]) => grad.addColorStop(x / 530, c)); g.fillStyle = grad; g.fillRect(-20, -5, ...SIZE);
      band(g, [[92, 122], [117, 138], [131, 224], [102, 204]], '#e6e9e2', .8); line(g, [[116, 137], [121, 175], [131, 223]], 2, '#c9cbc5'); band(g, [[122, 140], [127, 142], [143, 230], [131, 224]], '#f0f3ee', .7);
      fill(g, [[151, 155], [157, 158], [193, 252], [188, 249]], '#8d8980'); fill(g, [[157, 158], [183, 169], [206, 254], [193, 252]], '#a7a396');
      band(g, [[184, 168], [195, 171], [212, 225], [228, 256]], '#d5d7cf', .8); fill(g, [[187, 170], [193, 171], [207, 220], [226, 256], [206, 256], [197, 215]], '#eef1eb');
      line(g, [[141, 153], [181, 243]], 1.5); line(g, [[151, 156], [193, 250]], 1.5); fill(g, [[201, 172], [234, 254], [335, 246], [335, 188]], '#a7a396'); line(g, [[201, 173], [234, 253]]);
      fill(g, [[307, 188], [311, 188], [337, 245], [326, 246]], '#827d76'); fill(g, [[317, 189], [320, 189], [344, 243], [338, 244]], '#827d76'); line(g, [[307, 188], [331, 233]], 1.3); line(g, [[316, 189], [337, 235]], 1.3);
      band(g, [[332, 190], [341, 190], [368, 240], [346, 243]], '#e4e5dd', 1.2); fill(g, [[344, 215], [353, 222], [368, 240], [348, 243]], '#edf0ea'); band(g, [[350, 190], [357, 190], [376, 238], [369, 240]], '#dddfd4', .8);
      fill(g, [[404, 192], [407, 192], [424, 230], [418, 230]], '#7b766d'); fill(g, [[424, 192], [428, 192], [444, 226], [437, 227]], '#827d74'); line(g, [[404, 192], [417, 222]], 1.2); line(g, [[420, 192], [431, 217]], 1.2);
      fill(g, [[482, 188], [530, 180], [530, 210], [505, 214], [495, 205], [492, 196]], '#8c847b');
    });
    facet(g, 'r', 'e', () => {
      for (let i = 1; i < st.length; i++) { const a = st[i - 1], b = st[i]; for (let j = 0; j < 48; j++) { const p = at(a.r, a.e, j / 48), c = ramp(dark, b.r[0]), d = ramp(light, b.r[0]), k = smoothstep((j / 48) / .55); g.fillStyle = g.strokeStyle = css(c.map((v, m) => v + (d[m] - v) * k)); g.lineWidth = .6; trace(g, [p, at(b.r, b.e, j / 48), at(b.r, b.e, (j + 1) / 48), at(a.r, a.e, (j + 1) / 48)], true); g.fill(); g.stroke(); } }
      fill(g, [[-20, -5], [6, 0], [62, 158], [62, 167], [40, 235], [30, 260], [-20, 200]], '#d4d5c1'); fill(g, [[-20, -5], [5, 0], [15, 60], [7, 45], [2, 41], [-20, 50]], '#77736a');
      fill(g, [[57, 154], [77, 178], [50, 251], [39, 237], [62, 167]], '#857f75'); fill(g, [[76, 176], [98, 198], [71, 274], [50, 251]], '#d4d5c1'); line(g, [[76, 176], [62, 212], [50, 251]], 1.4, '#57514b'); fill(g, [[97, 197], [104, 202], [86, 240], [76, 278], [70, 273], [83, 230]], '#6d6860');
      line(g, [[173, 245], [139, 306]], 1.3); line(g, [[186, 249], [149, 303]], 1.3); line(g, [[139, 307], [136, 320]], .8, '#6d6860'); line(g, [[180, 262], [160, 296], [150, 328]], .9, '#6d6860');
      line(g, [[233, 253], [187, 331]], 1.3); line(g, [[242, 254], [197, 331]], 1.3); fill(g, [[242, 252], [257, 251], [226, 329], [217, 331], [244, 262]], '#dadbcb');
      fill(g, [[301, 246], [307, 246], [280, 315], [275, 316]], '#d9dacb'); fill(g, [[313, 245], [318, 244], [293, 312], [288, 313]], '#d9dacb');
      line(g, [[343, 242], [319, 299]], 1.2); line(g, [[348, 244], [325, 295]], 1.2); line(g, [[353, 243], [341, 268]], 1.2);
      fill(g, [[449, 221], [457, 220], [440, 262], [434, 264]], '#57524c'); fill(g, [[467, 218], [477, 216], [461, 255], [451, 258]], '#5c5650'); line(g, [[444, 223], [429, 260]], 1.2); line(g, [[461, 220], [444, 257]], 1.2); line(g, [[467, 221], [457, 242]], 1.4);
    });
    line(g, st.map(q => q.r), 1.4);
  });
}

const furTexture = () => canvas(g => {
  g.fillStyle = '#f0ecd9'; g.fillRect(-20, -5, ...SIZE); const grad = g.createLinearGradient(0, 200, 0, 290); grad.addColorStop(0, '#7d7473'); grad.addColorStop(1, '#a09492');
  FUR_SHADE.forEach((p, i) => fill(g, soft(p, true), i === 2 ? grad : '#8e8584')); FUR_LINES.forEach(p => line(g, soft(p), 1.1));
});

/** Two flat facets a side, meeting in a hard ridge. */
function bladeGeometry(st) {
  const pos = [], tex = [], keys = [], p = (q, k, side) => { const [x, y] = q[k], grow = smoothstep(q.k / .3), z = (k === 'r' ? T.ridge : k === 's' ? T.spine : .15) * grow; return [x, -y, z * side]; };
  const tri = (face, ...v) => v.forEach(([q, k, side]) => { keys.push(face + q.k + k + side); pos.push(...p(q, k, side)); tex.push(...uv(...q[k])); });
  const quad = (a, b, k1, s1, k2, s2) => { const face = k1 + s1 + k2 + s2; tri(face, [a, k1, s1], [a, k2, s2], [b, k2, s2]); tri(face, [a, k1, s1], [b, k2, s2], [b, k1, s1]); };
  for (let i = 1; i < st.length; i++) { const a = st[i - 1], b = st[i]; quad(a, b, 's', 1, 'r', 1); quad(a, b, 'r', 1, 'e', 1); quad(a, b, 'e', 1, 'e', -1); quad(a, b, 'e', -1, 'r', -1); quad(a, b, 'r', -1, 's', -1); quad(a, b, 's', -1, 's', 1); }
  const z = st.at(-1); tri('end', [z, 's', 1], [z, 'r', 1], [z, 'r', -1]); tri('end', [z, 's', 1], [z, 'r', -1], [z, 's', -1]); tri('end', [z, 'r', 1], [z, 'e', 1], [z, 'e', -1]); tri('end', [z, 'r', 1], [z, 'e', -1], [z, 'r', -1]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2)); g.computeVertexNormals();
  // Smooth along each facet, hard between facets
  const n = g.attributes.normal, sum = new Map(), v = new THREE.Vector3(); keys.forEach((k, i) => { if (!sum.has(k)) sum.set(k, new THREE.Vector3()); sum.get(k).add(v.fromBufferAttribute(n, i)); }); keys.forEach((k, i) => { v.copy(sum.get(k)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }); return g;
}

/** Signed distance to a closed outline, positive inside. */
function inside(poly, x, y) {
  let d = Infinity, s = -1;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [ax, ay] = poly[j], [bx, by] = poly[i], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay, k = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))); d = Math.min(d, (wx - ex * k) ** 2 + (wy - ey * k) ** 2); if ((ay > y) !== (by > y) && x < ax + (y - ay) / ey * ex) s = -s; }
  return s * Math.sqrt(d);
}

/** Closed soft volume with exactly this outline: a front and a back sheet that meet on it. height(x, y, distance) is the half depth. */
function pillow(poly, height, step) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]), x0 = Math.min(...xs) - step * 1.37, y0 = Math.min(...ys) - step * 1.37, nx = Math.ceil((Math.max(...xs) - x0) / step) + 2, ny = Math.ceil((Math.max(...ys) - y0) / step) + 2;
  const f = new Float32Array(nx * ny), pos = [], tex = [], idx = [], ids = new Map(); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f[j * nx + i] = inside(poly, x0 + i * step, y0 + j * step) || 1e-4;
  const add = (key, x, y, h) => { let v = ids.get(key); if (v === undefined) { v = pos.length / 3; pos.push(x, -y, h); tex.push(...uv(x, y)); ids.set(key, v); } return v; };
  const corner = (i, j, s) => { const n = j * nx + i, x = x0 + i * step, y = y0 + j * step; return add(`${n}/${s}`, x, y, s * height(x, y, f[n])); };
  const cross = (i, j, k, l) => { const a = j * nx + i, b = l * nx + k, t = Math.max(.02, Math.min(.98, f[a] / (f[a] - f[b]))); return a < b ? add(`${a}-${b}`, x0 + (i + (k - i) * t) * step, y0 + (j + (l - j) * t) * step, 0) : cross(k, l, i, j); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]], on = c.map(([a, b]) => f[b * nx + a] > 0); if (!on.some(Boolean)) continue;
    // Two opposite corners inside are cut into two separate triangles
    const parts = on[0] === on[2] && on[1] === on[3] && on[0] !== on[1] ? [0, 1, 2, 3].filter(k => on[k]).map(k => [[...c[(k + 3) % 4], ...c[k]], c[k], [...c[k], ...c[(k + 1) % 4]]]) : [c.flatMap((p, k) => { const q = c[(k + 1) % 4]; return [...(on[k] ? [p] : []), ...(on[k] !== on[(k + 1) % 4] ? [[...p, ...q]] : [])]; })];
    for (const part of parts) for (const s of [1, -1]) { const v = part.map(p => p.length === 2 ? corner(...p, s) : cross(...p)); for (let k = 2; k < v.length; k++) idx.push(...(s > 0 ? [v[0], v[k - 1], v[k]] : [v[0], v[k], v[k - 1]])); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

const furHeight = (x, y, d) => {
  if (d <= 0) return 0; const k = Math.min(1, d / FUR.round), swell = FUR.depth * (1 - (1 - k) ** 1.7), fold = Math.max(...FUR_SHADE.map(p => inside(p, x, y)));
  const flow = x + 9 * Math.sin(y * .045 + 1) + 2 * Math.sin(y * .13), hair = (1.3 * Math.sin(flow * .42) + .6 * Math.sin(flow * 1.05 + y * .05)) * Math.min(1, d / 9);      // locks running down the fur
  return Math.max(.2, swell + hair - FUR.recess * smoothstep((fold + 1.5) / 4) * Math.min(1, d / 6));
};
/** Rod along the grip axis, x running from guard to pommel. */
function cordGeometry(strand) {
  class Helix extends THREE.Curve { getPoint(k, v = new THREE.Vector3()) { const x = (CORD.to - CORD.from) * k, a = x / (CORD.pitch * CORD.strands) * Math.PI * 2 + strand / CORD.strands * Math.PI * 2; const rough = CORD.radius + .5 * Math.sin(x * 2.1 + strand * 2) + .35 * Math.sin(x * .7); return v.set(x, Math.cos(a) * rough, -Math.sin(a) * rough); } }
  return new THREE.TubeGeometry(new Helix(), 260, CORD.thick, 7);
}

/** Dark shell just outside a mesh, drawn from behind: the inked outline. */
function outline(mesh, width) {
  const g = mesh.geometry.clone(), p = g.attributes.position, sum = new Map(), key = i => `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { const v = sum.get(key(i)) || sum.set(key(i), new THREE.Vector3()).get(key(i)); v.add(new THREE.Vector3().fromBufferAttribute(n, i)); }
  for (let i = 0; i < p.count; i++) { const v = sum.get(key(i)).clone().normalize(); p.setXYZ(i, p.getX(i) + v.x * width, p.getY(i) + v.y * width, p.getZ(i) + v.z * width); }
  const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide })); o.name = mesh.name + '-ink'; o.userData.ink = true; return o;
}

/**
 * Sword axes, as for the tachi: metres, origin at the grip centre, blade +Y, cutting edge -Z. The side drawn in the picture faces -X.
 * `ink: false` leaves out the drawn outlines.
 */
export function createCleaver({ ink = true } = {}) {
  const root = new THREE.Group(), body = new THREE.Group(), st = stations(); root.name = 'cleaver'; body.name = 'picture-frame'; root.add(body);
  const part = (name, geometry, material, parent = body) => { const m = new THREE.Mesh(geometry, material); m.name = name; parent.add(m); return m; };
  const steel = new THREE.MeshStandardMaterial({ name: 'blade-steel', map: bladeTexture(st), metalness: .3, roughness: .42 }), fur = new THREE.MeshStandardMaterial({ name: 'fur', map: furTexture(), roughness: 1 });
  const cord = ['#86705f', '#76614f', '#665246'].map((color, i) => new THREE.MeshStandardMaterial({ name: `cord-${i + 1}`, color, roughness: 1 })), core = new THREE.MeshStandardMaterial({ name: 'cord-shadow', color: '#3d302a', roughness: 1 });

  const blade = part('blade', bladeGeometry(st), steel), guard = part('fur-guard', pillow(soft(FUR_OUTLINE, true, 3), furHeight, FUR.step), fur);
  const axisY = x => -(GRIP.y + (x - GRIP.x) * GRIP.slope), lean = Math.atan(-GRIP.slope);

  const grip = new THREE.Group(); grip.name = 'grip'; grip.position.set(CORD.from, axisY(CORD.from), 0); grip.rotation.z = lean; body.add(grip); const length = CORD.to - CORD.from;
  part('grip-core', new THREE.CylinderGeometry(CORD.core, CORD.core, length, 20).rotateZ(Math.PI / 2).translate(length / 2, 0, 0), core, grip);
  const wrap = new THREE.Group(); wrap.name = 'cord-wrap'; grip.add(wrap); for (let i = 0; i < CORD.strands; i++) part(`cord-${i + 1}`, cordGeometry(i), cord[i], wrap);
  part('pommel', new THREE.SphereGeometry(13, 20, 14).scale(.55, 1, 1).translate(length, 0, 0), cord[1], grip);
  const end = part('cord-end', pillow([[579, 187], [581, 179], [579, 174.5], [583, 173], [585, 167.5], [588.5, 167], [586.5, 171], [587, 176], [585.5, 188]], (x, y, d) => d <= 0 ? 0 : Math.min(2.4, d + .4), .8), cord[0]);

  if (ink) for (const [m, w] of [[blade, 1.1], [guard, .9], [end, .7], ...wrap.children.map(c => [c, .6])]) m.add(outline(m, w));
  const mark = (name, [x, y]) => { const o = new THREE.Object3D(); o.name = name; o.position.set(x, -y, 0); body.add(o); }; mark('blade_base', [500, 222]); mark('blade_tip', [26, 190]); mark('blade_belly', [205, 318]);      // the line that cuts: the point itself curves back behind it

  // Picture frame (x right, y up, z to the viewer) to sword axes
  const c = Math.cos(lean), s = Math.sin(lean), toSword = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -c, -s), new THREE.Vector3(0, -s, c), new THREE.Vector3(-1, 0, 0));
  body.applyMatrix4(new THREE.Matrix4().makeTranslation(-GRIP.x, GRIP.y, 0)); body.applyMatrix4(new THREE.Matrix4().makeScale(UNIT, UNIT, UNIT)); body.applyMatrix4(toSword);
  root.userData.sculptRuntime = { nodes: Object.fromEntries(['blade', 'fur-guard', 'grip', 'grip-core', 'cord-wrap', 'cord-end', 'pommel', 'blade_base', 'blade_tip', 'blade_belly'].map(n => [n, body.getObjectByName(n)])) };
  return root;
}

/** Turns the finished model back to how the picture shows it. */
export function pictureView(model) { const body = model.getObjectByName('picture-frame'), q = body.quaternion.clone().invert(), holder = new THREE.Group(); holder.quaternion.copy(q); holder.add(model); return holder; }
