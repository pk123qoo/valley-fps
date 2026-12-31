import * as THREE from 'three';

// Umbrella gun, rebuilt from one picture with the img2threejs procedural route. No mesh or image file is loaded.
// Every number below is a pixel of the 928 x 1664 reference (x right, y down), so a shape can be corrected against the picture.
// Seen in the picture: outlines, ribs, blades under the rim, shaft rings, one side of the gun. Assumed: size, the far side of the canopy (the near side repeated), the other side of the gun (mirrored), the struts inside.

export const UNIT = .001, PICTURE = [928, 1664], TURN = .35;      // metres per pixel (assumed: 1.66 m long), picture size, and how far the gun is turned in the picture
export const VIEW = 40, FAR = PICTURE[1] / 2 / Math.tan(VIEW * Math.PI / 360);      // field of view that fits the rim seen from below, and its distance in pixels
export const GRIP = { x: 9, y: 1412 };      // where the hand holds it, x from the axis
const AXIS = 461, T = 30, GLOW = '#1df2dc', STEEL = '#8495a2';      // the shaft's x, thickness of the gun, colours

const RIBS = 16, FIRST = .15 - TURN, STEP = Math.PI * 2 / RIBS;      // ribs around the canopy and the angle of the first
export const CANOPY = [[136, 8], [200, 38], [300, 87], [400, 134], [500, 181], [560, 209], [590, 226], [612, 244], [634, 271]];      // y, radius
const HEM = { tip: 633, arch: 30, sag: .012 };      // y where the ribs end, how far the hem rises between them, how far cloth of steel sinks between them
const BLADE = [[580, 212], [612, 230], [648, 252], [686, 277]];      // the leaf-shaped blades below the rim: y, radius
const SHAFT = [[560, 9], [640, 9], [641, 12], [667, 12], [668, 10.5], [671, 10.5], ...[0, 1, 2, 3, 4].flatMap(i => [[671.5 + i * 7.2, 13.5], [676.5 + i * 7.2, 13.5], [677 + i * 7.2, 11], [678.3 + i * 7.2, 11]]), [708, 13], [724, 13], [725.5, 11.5], [726, 8.6], [789, 8.6], [790, 11], [792, 12], [811, 12], [813, 10], [815, 10], [816, 12], [819, 12], [820, 9.6], [850, 9.6], [851, 11.4], [855, 11.4], [856, 9.6], [891, 9.6], [892, 11.4], [896, 11.4], [897, 9.6], [974, 9.6], [975, 10], [1040, 10]];

// The gun, on the side facing the viewer
const BODY = [[436, 1031], [484, 1031], [483.5, 1225], [486, 1241], [503, 1279], [502, 1345], [492, 1379], [493, 1418], [503, 1529], [514, 1630], [481, 1623], [447, 1626], [398, 1631], [394, 1612], [443, 1414], [457.5, 1379], [457, 1289], [431.5, 1231]];
const LEFT = [[443, 1036], [441, 1100], [438, 1231], [463.5, 1289], [463.5, 1381], [450, 1416], [402, 1604]], RIGHT = [[480.6, 1036], [480.4, 1226], [483, 1242], [497, 1273]];      // light strips
const UPPER = [[452, 1040], [473, 1040], [473.5, 1180], [474, 1236], [481, 1258], [494, 1284], [493, 1342], [482, 1370], [470, 1398], [472, 1290], [446, 1228]], LOWER = [[461.5, 1412], [470, 1420], [478, 1530], [481, 1608], [440, 1618], [411, 1611], [430, 1530]];      // engraved fields

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
/** Value of a [position, value] list, smoothly joined. */
export const along = (list, y) => { let i = 1; while (i < list.length - 1 && y > list[i][0]) i++; const p = k => list[clamp(k, 0, list.length - 1)], [a, b, c, d] = [p(i - 2), p(i - 1), p(i), p(i + 1)], t = (y - b[0]) / (c[0] - b[0]), w = c[0] - b[0], m = (p, q) => (q[1] - p[1]) / ((q[0] - p[0]) || 1) * w, m0 = m(a, c), m1 = m(b, d); return b[1] + t * (m0 + t * ((-2 * m0 - m1 + 3 * (c[1] - b[1])) + t * (m0 + m1 - 2 * (c[1] - b[1])))); };
/** Picture point on the gun's near face, or on any plane z of the turned gun, to model x and y (undoes turn and perspective). */
const face = ([x, y], z = T / 2) => { const c = Math.cos(TURN), s = Math.sin(TURN); let X = 0, f = 1; for (let i = 0; i < 4; i++) { f = FAR / (FAR - (z * c - X * s)); X = ((x - PICTURE[0] / 2) / f + PICTURE[0] / 2 - AXIS - z * s) / c; } return [X, -(PICTURE[1] / 2 + (y - PICTURE[1] / 2) / f)]; };

function geometry(pos, idx, uv) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; }
/** Grid of (n + 1) x (m + 1) points; at(u, v) gives position and texture place. */
function sheet(n, m, at) { const pos = [], uv = [], idx = []; for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const [p, t] = at(i / n, j / m); pos.push(...p); uv.push(...t); if (i < n && j < m) { const a = j * (n + 1) + i, b = a + n + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } } return geometry(pos, idx, uv); }
/** Round rod along points, each with its own radius. */
function rod(points, radii, sides = 8) {
  const pos = [], idx = [], n = V(), b = V(), t = V(); let up = V(0, 0, 1);
  points.forEach((p, i) => { t.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]).normalize(); if (!i && Math.abs(t.z) > .9) up = V(1, 0, 0); n.copy(up).addScaledVector(t, -up.dot(t)).normalize(); up.copy(n); b.crossVectors(t, n); const r = radii[i] ?? radii.at(-1);
    for (let k = 0; k < sides; k++) { const a = k / sides * Math.PI * 2; pos.push(p.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * r, p.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * r, p.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * r); if (i) { const q = i * sides, o = q - sides, l = (k + 1) % sides; idx.push(o + k, o + l, q + k, o + l, q + l, q + k); } } });
  for (const [o, flip] of [[0, 0], [(points.length - 1) * sides, 1]]) for (let k = 1; k < sides - 1; k++) idx.push(o, flip ? o + k : o + k + 1, flip ? o + k + 1 : o + k); return geometry(pos, idx);
}
const lathe = (list, n = 28) => new THREE.LatheGeometry([...list].reverse().map(([y, r]) => new THREE.Vector2(r, -y)), n);
function join(list) { const pos = [], nor = [], uv = [], idx = []; for (const g of list) { const o = pos.length / 3, p = g.attributes.position.array, t = g.attributes.uv?.array; for (const v of p) pos.push(v); for (const v of g.attributes.normal.array) nor.push(v); for (let i = 0; i < p.length / 3; i++) uv.push(t ? t[i * 2] : 0, t ? t[i * 2 + 1] : 0); const ix = g.index ? g.index.array : [...Array(p.length / 3).keys()]; for (const v of ix) idx.push(v + o); } const g = geometry(pos, idx, uv); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g; }
/** Flat band of a given width along points of the gun's side; sits on plane z. */
function strip(points, width, z, taper) {
  const pos = [], idx = []; points.forEach((p, i) => { const a = points[Math.max(i - 1, 0)], b = points[Math.min(i + 1, points.length - 1)], d1 = V(p[0] - a[0], p[1] - a[1], 0).normalize(), d2 = V(b[0] - p[0], b[1] - p[1], 0).normalize(), d = d1.clone().add(d2).normalize(), k = width / 2 * (taper && (!i || i === points.length - 1) ? .3 : 1) / Math.max(.6, d.dot(d1.lengthSq() ? d1 : d2)); pos.push(p[0] + d.y * k, p[1] - d.x * k, z, p[0] - d.y * k, p[1] + d.x * k, z); if (i) { const q = i * 2; idx.push(q - 2, q, q - 1, q - 1, q, q + 1); } });
  if (z < 0) for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; const g = geometry(pos, idx), n = g.attributes.normal; if (n.getZ(0) * z < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.computeVertexNormals(); } return g;
}

function canvas(w, h, paint, srgb) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.lineCap = g.lineJoin = 'round'; paint(g); const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 16; return t; }
/** Cloudy wear: soft patches in clusters, then fine scratches and pits. */
function wear(g, w, h, rnd, light, dark, amount = 1) {
  for (let i = 0; i < 90 * amount; i++) { const x = rnd() * w, y = rnd() * h, big = 20 + rnd() * 90, tone = rnd() < .5 ? light : dark; for (let k = 0; k < 14; k++) { const a = rnd() * 7, d = big * rnd() ** .5, r = 2 + rnd() * big * .22, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 1.6; for (const o of [-w, 0, w]) { if (px + o < -r || px + o > w + r) continue; const s = g.createRadialGradient(px + o, py, 0, px + o, py, r); s.addColorStop(0, `rgba(${tone},.13)`); s.addColorStop(1, `rgba(${tone},0)`); g.fillStyle = s; g.fillRect(px + o - r, py - r, r * 2, r * 2); } } }
  for (let i = 0; i < 1500 * amount; i++) { g.fillStyle = `rgba(${rnd() < .6 ? light : dark},${.05 + rnd() * .2})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
  for (let i = 0; i < 90 * amount; i++) { const x = rnd() * w, y = rnd() * h; g.strokeStyle = `rgba(${light},${.05 + rnd() * .12})`; g.lineWidth = .6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - .5) * 26, y + (rnd() - .5) * 60); g.stroke(); }
}

// Gun texture: a window on model x and y
const WIN = { x: -80, y: 1020, w: 144, h: 624, res: 3.5 }, gunUv = (x, y) => [(x - WIN.x) / WIN.w, 1 - (-y - WIN.y) / WIN.h];
// Scrollwork traced from the picture: stems that end in a curl. Points on a 2.6 times enlarged cut-out that starts at (370, 1010)
const STEMS = [
  [[212, 392], [214, 355], [232, 326], [256, 326], [266, 350], [254, 376], [236, 374], [234, 356], [246, 350]], [[222, 326], [240, 310], [262, 306]], [[262, 380], [240, 398], [216, 402], [208, 424]],
  [[204, 566], [222, 536], [252, 506], [266, 462], [256, 424], [230, 412], [210, 430], [210, 458], [228, 470], [242, 456], [234, 440]], [[204, 540], [208, 508], [226, 490], [240, 498], [236, 516], [222, 514]], [[266, 480], [262, 520], [240, 552], [226, 590]], [[268, 520], [266, 556], [250, 576]],
  [[232, 602], [244, 640], [262, 664], [282, 652], [284, 622], [266, 600], [244, 606], [240, 628], [256, 638], [268, 626]], [[262, 584], [284, 600], [292, 630], [300, 660]], [[254, 670], [276, 690], [304, 684]],
  [[262, 860], [262, 822], [284, 796], [308, 772], [314, 730], [296, 700], [272, 704], [262, 730], [276, 752], [294, 742], [288, 724]], [[262, 784], [274, 766], [262, 746]], [[326, 700], [330, 750], [318, 800], [296, 840]], [[330, 780], [326, 830], [304, 856]],
  [[262, 990], [272, 950], [296, 924], [304, 892], [290, 866], [268, 872], [264, 898], [278, 912], [290, 898]], [[322, 846], [318, 896], [300, 938], [274, 978]], [[262, 938], [268, 918], [262, 906]],
  [[212, 1190], [222, 1166], [244, 1150], [250, 1126], [238, 1112], [226, 1126], [234, 1140]], [[238, 1056], [232, 1086], [220, 1110]], [[252, 1080], [256, 1130], [246, 1172], [222, 1196]],
  [[180, 1290], [184, 1244], [204, 1212], [232, 1206], [246, 1226], [236, 1248], [214, 1246], [212, 1230], [226, 1224]], [[250, 1190], [262, 1222], [254, 1262], [226, 1284], [198, 1286], [184, 1268], [194, 1252], [208, 1260]],
  [[150, 1400], [158, 1350], [186, 1318], [222, 1310], [244, 1330], [238, 1360], [212, 1368], [200, 1350], [214, 1336], [226, 1346]], [[262, 1262], [270, 1310], [268, 1366], [244, 1398], [210, 1404], [186, 1390], [190, 1372]], [[276, 1330], [280, 1384], [256, 1420], [214, 1428], [176, 1420]],
  [[142, 1392], [136, 1430], [150, 1456], [176, 1456], [186, 1436], [172, 1422], [158, 1434]], [[204, 1500], [212, 1458], [236, 1436], [262, 1440], [270, 1464], [254, 1482], [236, 1474], [240, 1458]], [[284, 1420], [286, 1470], [266, 1502], [236, 1510]],
  [[112, 1560], [110, 1518], [130, 1488], [164, 1484], [188, 1504], [188, 1538], [164, 1556], [140, 1544], [138, 1522], [156, 1514], [168, 1526]], [[172, 1470], [204, 1488], [214, 1526], [200, 1562]], [[288, 1550], [262, 1564], [226, 1552], [218, 1524], [236, 1506], [262, 1512], [268, 1532], [250, 1540], [240, 1528]], [[128, 1470], [116, 1496], [108, 1520]]];
/** Every stem as three lines that run side by side and close up in the curl; [points, weight]. */
const scrolls = () => STEMS.flatMap(s => { const c = new THREE.CatmullRomCurve3(s.map(([x, y]) => V(370 + x / 2.6, 1010 + y / 2.6, 0)), false, 'centripetal'), n = s.length * 6; return [0, 1.7, 3.2].map((o, k) => [Array.from({ length: Math.round(n * (1 - k * .22)) + 1 }, (_, i) => { const p = c.getPoint(i / n), t = c.getTangent(i / n), d = o * Math.sin(Math.min(1, i / n * 1.25 + .12) * Math.PI) ** .7 || 0; return [p.x + t.y * d, p.y - t.x * d]; }), k ? .7 : 1]); });
function gunTextures() {
  const { x: X, y: Y, w, h, res } = WIN, size = [Math.round(w * res), Math.round(h * res)], rnd = random(5), lines = scrolls().map(([l, k]) => [l.map(p => face(p)), k]), trace = (g, pts, close) => { g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, -y)); if (close) g.closePath(); }, fields = [UPPER, LOWER].map(f => f.map(p => face(p))), rough = fields.map(f => f.flatMap((p, i) => { const q = f[(i + 1) % f.length], n = Math.max(2, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 5)); return Array.from({ length: n }, (_, k) => [p[0] + (q[0] - p[0]) * k / n + (rnd() - .5) * 1.1, p[1] + (q[1] - p[1]) * k / n]); }));
  const frame = (g, paint) => { g.save(); g.scale(res, res); g.translate(-X, -Y); paint(); g.restore(); }, engraved = (g, paint) => { g.save(); g.beginPath(); for (const f of fields) f.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, -y)); g.clip(); paint(); g.restore(); };
  const map = canvas(...size, g => {
    g.fillStyle = '#7d8482'; g.fillRect(0, 0, ...size); wear(g, ...size, rnd, '186,192,188', '46,52,54', 1.3);
    frame(g, () => { trace(g, [[495, 1420], [505, 1530], [515, 1632], [500, 1632], [492, 1530], [487, 1425]].map(p => face(p)), true); g.fillStyle = 'rgba(176,186,186,.5)'; g.fill(); for (const f of rough) { trace(g, f, true); const deep = g.createLinearGradient(0, 1100, 0, 1150); deep.addColorStop(0, 'rgba(48,55,56,.1)'); deep.addColorStop(1, 'rgba(48,55,56,.5)'); g.fillStyle = deep; g.fill(); g.strokeStyle = '#c3cdcf'; g.lineWidth = 1; g.stroke(); } engraved(g, () => { for (const [c, lw, o] of [['rgba(18,24,26,.6)', 1.7, .45], ['#b4bdbc', .75, 0]]) for (const [l, k] of lines) { trace(g, l.map(([x, y]) => [x + o, y - o])); g.strokeStyle = c; g.lineWidth = lw * k; g.stroke(); } }); });
  }, true);
  const bump = canvas(...size, g => { g.fillStyle = '#909090'; g.fillRect(0, 0, ...size); wear(g, ...size, random(9), '190,190,190', '90,90,90', .5); frame(g, () => { for (const f of rough) { trace(g, f, true); g.fillStyle = '#5c5c5c'; g.fill(); g.strokeStyle = '#e0e0e0'; g.lineWidth = 1.3; g.stroke(); } engraved(g, () => { for (const [c, lw] of [['#383838', 2], ['#e8e8e8', .9]]) for (const [l, k] of lines) { trace(g, l); g.strokeStyle = c; g.lineWidth = lw * k; g.stroke(); } }); }); });
  return { map, bump };
}

/**
 * Sword axes, as for the tachi: metres, origin where the hand holds it, spike +Y, trigger -Z. The side in the picture faces -X.
 */
export function createUmbrella() {
  const root = new THREE.Group(), body = new THREE.Group(); root.name = 'umbrella'; body.name = 'picture-frame'; root.add(body);
  const group = name => { const g = new THREE.Group(); g.name = name; body.add(g); return g; }, part = (name, g, material, parent) => { const m = new THREE.Mesh(g, material); m.name = name; parent.add(m); return m; };
  const steelMap = canvas(1024, 512, g => { g.fillStyle = '#55616b'; g.fillRect(0, 0, 1024, 512); wear(g, 1024, 512, random(3), '172,186,196', '24,29,36', 2); }, true), steelRough = canvas(512, 256, g => { g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 256); wear(g, 512, 256, random(8), '205,205,205', '60,60,60', .7); });
  const leafMap = canvas(512, 256, g => { g.fillStyle = '#7f8a8e'; g.fillRect(0, 0, 512, 256); wear(g, 512, 256, random(14), '214,222,222', '24,32,38', 2.4); }, true); for (const t of [steelMap, steelRough, leafMap]) t.wrapS = THREE.RepeatWrapping; const thread = canvas(4, 64, g => { for (let i = 0; i < 64; i++) { g.fillStyle = `hsl(0 0% ${50 + 35 * Math.sin(i / 64 * Math.PI * 16)}%)`; g.fillRect(0, i, 4, 1); } }); thread.wrapS = thread.wrapT = THREE.RepeatWrapping; thread.repeat.set(1, 14);
  const metal = (name, color, roughness, extra) => new THREE.MeshStandardMaterial({ name, color, metalness: .85, roughness, ...extra }), gunTex = gunTextures();
  const cloth = metal('canopy-steel', '#ffffff', .62, { metalness: .7, map: steelMap, roughnessMap: steelRough }), under = metal('canopy-inside', '#141b24', .7, { side: THREE.BackSide }), blade = metal('blade-steel', '#ffffff', .5, { metalness: .4, map: leafMap, roughnessMap: steelRough, side: THREE.DoubleSide }), bright = metal('bright-steel', STEEL, .36, { metalness: .6 }), dark = metal('dark-steel', '#27323f', .42), tube = metal('shaft-steel', '#9fb2c1', .3, { bumpMap: thread, bumpScale: .6 });
  const plate = metal('gun-steel', '#ffffff', .5, { metalness: .5, map: gunTex.map, bumpMap: gunTex.bump, bumpScale: 1.2 }), light = new THREE.MeshBasicMaterial({ name: 'light', color: GLOW, toneMapped: false, side: THREE.DoubleSide }), halo = new THREE.MeshBasicMaterial({ name: 'halo', color: GLOW, transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

  // Canopy
  const canopy = group('canopy'), at = (a, y, r) => V(Math.sin(a) * r, -y, Math.cos(a) * r), rib = i => FIRST + i * STEP, rise = u => HEM.tip - HEM.arch * (1 - Math.abs(2 * u - 1) ** 2.3), sunk = (u, r) => r * Math.cos(STEP / 2) / Math.cos((u - .5) * STEP) * (1 - HEM.sag * Math.sin(u * Math.PI));
  const place = (i, u, y) => at(rib(i) + u * STEP, y, sunk(u, along(CANOPY, y)));
  const panels = [], trims = [], ribs = [], blades = [], lights = [], halos = [], pins = [], rnd = random(21);
  for (let i = 0; i < RIBS; i++) {
    panels.push(sheet(12, 34, (u, v) => { const y = 196 + (rise(u) - 196) * v; return [place(i, u, y).toArray(), [(i + u) / RIBS * 2, 1 - v]]; }));
    trims.push(rod(Array.from({ length: 21 }, (_, k) => place(i, k / 20, rise(k / 20))), [.9], 5));
    const line = Array.from({ length: 40 }, (_, k) => 138 + (HEM.tip + 1 - 138) * k / 39); ribs.push(rod(line.map(y => at(rib(i), y, along(CANOPY, y) + 1)), line.map(y => y > 594 ? 3.1 * (1 - (y - 594) / 42) + .25 : 1.5 + 1.6 * clamp((y - 138) / 250)), 6));
    // Blade under each rib: a cupped leaf with a crease, no two hung quite alike
    const sway = (rnd() - .5) * .09, drop = (rnd() - .5) * 9, twist = (rnd() - .5) * .5, a = rib(i) + sway; blades.push(sheet(8, 16, (u, v) => { const s = u * 2 - 1, w = 31 * (v < .4 ? .55 + .45 * Math.sin(v / .4 * Math.PI / 2) : Math.cos((v - .4) / .6 * Math.PI / 2) ** 1.15), y = 580 + (104 + drop) * v, r = along(BLADE, Math.min(684, y)) - Math.abs(s) * w * .22 + s * w * twist * .5, c = at(a, y - Math.abs(s) * 2, r), d = V(Math.cos(a), 0, -Math.sin(a)); return [[c.x + d.x * s * w, c.y, c.z + d.z * s * w], [i * .37 + u * .16, .1 + v * .5]]; }));
    if (![1, 7, 9, 15].includes(i)) continue;      // two in the picture, two more assumed on the far side
    const y = k => 424 + 174 * k, ray = (width, lift) => sheet(2, 14, (u, v) => { const p = place(i, .5, y(v)), w = width * Math.min(1, v * 1.9) * (v > .93 ? .7 : 1), d = rib(i) + STEP / 2, q = (u * 2 - 1) * w; return [[p.x + Math.sin(d) * lift + Math.cos(d) * q, p.y + lift * .5, p.z + Math.cos(d) * lift - Math.sin(d) * q], [0, 0]]; });
    lights.push(ray(1.7, 1.6)); halos.push(ray(6, 1.2)); pins.push(rod([596, 604, 605, 640].map(q => { const p = place(i, .5, Math.min(q, 604)); return q > 604 ? at(rib(i) + STEP / 2, q, along(CANOPY, q) - 6) : p; }), [2.2, 2.6, 1.6, 1.4], 7));
  }
  part('panels', join(panels), cloth, canopy); part('inside', join(panels), under, canopy); part('hem', join(trims), bright, canopy); part('ribs', join(ribs), metal('rib-steel', '#5d6b78', .38), canopy); part('rim-blades', join(blades), blade, canopy); part('canopy-lights', join(lights), light, canopy); part('canopy-halo', join(halos), halo, canopy).renderOrder = 2; part('light-pins', join(pins), dark, canopy);
  part('cap', sheet(96, 10, (u, v) => { const a = u * Math.PI * 2, f = Math.abs(((a - FIRST) / STEP % 1 + 1) % 1 * 2 - 1), y = 137 + (65 - 5 * (1 - f * f)) * v, r = along(CANOPY, y) + 2.4 - .9 * (1 - f ** 3) * v; return [at(a, y, r).toArray(), [u * 2, 1 - v * .2]]; }), cloth, canopy);
  for (const n of ['panels', 'inside', 'cap', 'ribs', 'canopy-halo']) canopy.getObjectByName(n).userData.dense = true;      // too fine a mesh for the arsenal's wire picture: it would fill in white
  const struts = []; for (let i = 0; i < RIBS; i += 2) struts.push(rod([at(rib(i), 646, 10), at(rib(i), 622, 178), at(rib(i), 572, 208)], [2.6, 2.6, 1.6], 6)); struts.push(new THREE.TorusGeometry(176, 3.4, 6, 64).rotateX(Math.PI / 2).translate(0, -623, 0)); part('struts', join(struts), dark, canopy);

  // Spike: four flat sides, one edge to the viewer
  const spike = group('spike'), steps = [[2, .2], [112, 18.5], [131, 7]], tri = []; for (let k = 0; k < 2; k++) for (let j = 0; j < 4; j++) { const p = (q, s) => at(j * Math.PI / 2 + s * Math.PI / 2 - TURN + .12, ...steps[q]).toArray(), a = p(k, 0), b = p(k, 1), c = p(k + 1, 0), d = p(k + 1, 1); tri.push(...a, ...c, ...b, ...b, ...c, ...d); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3)); sg.computeVertexNormals(); part('spike-head', sg, metal('spike-steel', '#7f9db3', .36), spike); part('spike-collar', lathe([[128, 6], [131, 8], [132, 10.8], [136, 10.8], [138, 8]]), bright, spike);

  // Shaft
  const shaft = group('shaft'); part('shaft-tube', lathe(SHAFT), tube, shaft); part('shaft-core', lathe([[190, 5], [560, 8]], 12), dark, shaft);
  const bx = 17; part('side-rod', rod([V(bx, -979, 0), V(bx, -1040, 0)], [3.6], 12), tube, shaft); part('bracket', join([rod([V(8, -977, 0), V(13, -977, 0), V(16, -978.5, 0), V(17.5, -983, 0)], [4, 4.2, 4.2, 4], 10), lathe([[973, 10], [974, 13], [976, 14], [979, 14], [981, 13], [982, 10]])]), metal('bracket-steel', '#5d6d7a', .4), shaft);

  // Gun
  const gun = group('gun'), bevel = 3.5, points = BODY.map(p => face(p)), shape = new THREE.Shape(points.map(p => new THREE.Vector2(...p)));
  const slab = (s, depth, b) => { const g = new THREE.ExtrudeGeometry(s, { depth: depth - b * 2, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, b - depth / 2), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, ...gunUv(p.getX(i), p.getY(i))); return g; };
  const whole = slab(shape, T, bevel), cut = i => { const { start, count } = whole.groups[i], g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const q = whole.attributes[k]; g.setAttribute(k, new THREE.BufferAttribute(q.array.slice(start * q.itemSize, (start + count) * q.itemSize), q.itemSize)); } return g; };
  part('gun-faces', cut(0), plate, gun); part('gun-edge', cut(1), metal('gun-edge', '#6d8190', .33), gun);
  const mid = p => face(p, 7), guard = new THREE.Shape(), box = (s, x0, y0, x1, y1, r) => { s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r); s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1); s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r); s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0); return s; };
  const [gx0, gy1] = mid([400, 1289]), [gx1, gy0] = mid([466, 1358]), [hx0, hy1] = mid([410, 1296]), [hx1, hy0] = mid([450, 1351]); box(guard, gx0, gy0, gx1, gy1, 11); guard.holes.push(box(new THREE.Path(), hx0, hy0, hx1, hy1, 7)); part('trigger-guard', slab(guard, 15, 1.6), bright, gun);
  const hook = new THREE.QuadraticBezierCurve3(V(...mid([452, 1312]), 0), V(...mid([441, 1349]), 0), V(...mid([415, 1330]), 0)).getPoints(14); part('trigger', rod(hook, hook.map((_, i) => 3.2 * (1 - i / 14) + .7), 8).scale(1, 1, 1.5), bright, gun);
  const poly = (list, z) => new THREE.Shape(list.map(p => new THREE.Vector2(...face(p, z)))); part('lip', slab(poly([[424, 1227], [440, 1227], [441, 1234], [426, 1233]], T / 2), T + 3, 1), bright, gun); part('butt', slab(poly([[395, 1627], [447, 1622.5], [481, 1619.5], [513.5, 1626], [515, 1631], [481, 1624], [447, 1627], [397, 1632]]), T + 2, 1.2), dark, gun);
  const strips = [], soft = [], beads = []; for (const z of [T / 2, -T / 2]) for (const [list, w] of [[LEFT, 4], [RIGHT, 1.9]]) { const p = list.map(q => face(q)), n = Math.sign(z), side = o => p.map((q, i) => { const a = p[Math.max(i - 1, 0)], b = p[Math.min(i + 1, p.length - 1)], d = V(b[0] - a[0], b[1] - a[1], 0).normalize(); return V(q[0] + d.y * o, q[1] - d.x * o, z); }); strips.push(strip(p, w, z + n * .5, true)); soft.push(strip(p, w * 2.3, z + n * 1.9)); for (const o of [-1, 1]) beads.push(rod(side(o * (w / 2 + .9)), [1.15], 6)); }
  part('gun-lights', join(strips), light, gun); part('gun-halo', join(soft), halo, gun).renderOrder = 2; part('light-frames', join(beads), bright, gun);

  const mark = (name, x, y) => { const o = new THREE.Object3D(); o.name = name; o.position.set(x, -y, 0); body.add(o); }; mark('blade_base', 0, 690); mark('blade_tip', 0, 2); mark('blade_belly', -262, 640);      // the rim strikes first
  // Picture frame (x right, y up, z to the viewer) to sword axes
  body.applyMatrix4(new THREE.Matrix4().makeTranslation(-GRIP.x, GRIP.y, 0)); body.applyMatrix4(new THREE.Matrix4().makeScale(UNIT, UNIT, UNIT)); body.applyMatrix4(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0))); return root;
}

/** Turns the finished model back to how the picture shows it; the shaft stands on x = 0 and the picture's middle at y = 0. */
export function pictureView(model) { const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0))).invert(), hold = new THREE.Group(), turn = new THREE.Group(); hold.quaternion.copy(q); hold.position.set(GRIP.x * UNIT, (PICTURE[1] / 2 - GRIP.y) * UNIT, 0); hold.add(model); turn.rotation.y = TURN; turn.position.x = (AXIS - PICTURE[0] / 2) * UNIT; turn.add(hold); return turn; }
