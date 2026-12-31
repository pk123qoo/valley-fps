import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HeightField } from './heightfield.js';
import * as S from './shaders.js';
import { Vehicles } from './vehicles.js';
import { People } from './people.js';
import { Mirror } from './mirror.js';
import { Ripples } from './ripples.js';
import { Wrecks } from './wrecks.js';
import { placeCars, Model } from './cars.js';
import { LOOKS } from './device.js';

const A = 'assets/';
const FADE = new THREE.Vector2(...LOOKS.fade);     // metres over which tree meshes cross-fade to impostors
const HORIZON = new THREE.Vector3(0.60, 0.69, 0.78);

export async function loadWorld(renderer) {
  const texLoader = new THREE.TextureLoader(), gltf = new GLTFLoader();
  const aniso = Math.min(LOOKS.sharp, renderer.capabilities.getMaxAnisotropy());
  const tex = async (name, { srgb = true, repeat = false, flip = true, mips = true } = {}) => {
    const t = await texLoader.loadAsync(`${A}${name}.webp`);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = flip; t.anisotropy = aniso;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (!mips) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    return t;
  };
  const tile = (n, o) => tex(n, { repeat: true, ...o });
  const get = async (u, kind) => { const r = await fetch(A + u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r[kind](); };

  const parked = Vehicles.fetch(gltf); parked.catch(() => {}); const [map, heights, veg, structures, car, T] = await Promise.all([
    get('map.json', 'json'), get('height.bin', 'arrayBuffer'), gltf.loadAsync(A + 'vegetation.glb'), gltf.loadAsync(A + 'structures.glb'), gltf.loadAsync(A + 'car.glb'),
    (async () => {
      const jobs = {
        macro: tex('macro'), light: tex('light_terrain'), splat: tex('splat', { srgb: false }), sky: tex('sky', { mips: false }), lightS: tex('light_structures', { flip: false }), leaf2: tex('c_leaf2', { flip: false }),
        grass: tile('t_grass'), forest: tile('t_forest'), rock: tile('t_rock'), dirt: tile('t_dirt'), noise: tile('m_noise', { srgb: false }), bark: tile('m_bark'),
        pine: tex('c_pine', { flip: false }), leaf: tex('c_leaf', { flip: false }), cGrass: tex('c_grass'), impostors: tex('c_impostors'),
        ...Object.fromEntries(['concrete', 'asphalt', 'plaster', 'brick', 'metal', 'steel', 'wood', 'cloth'].map(n => ['m_' + n, tile('m_' + n)])),
      };
      const out = {}; await Promise.all(Object.entries(jobs).map(async ([k, p]) => { out[k] = await p; })); return out;
    })(),
  ]);

  const spots = placeCars(map), field = new HeightField(new Float32Array(heights), map.n, map.size);
  const heightTex = new THREE.DataTexture(field.data, map.n, map.n, THREE.RedFormat, THREE.FloatType); heightTex.needsUpdate = true;
  const sun = new THREE.Vector3(...map.sun);
  const U = {
    uFogColor: { value: HORIZON }, uFog: { value: 0.0019 }, uTime: { value: 0 }, uEye: { value: new THREE.Vector3() }, uSize: { value: map.size }, uSun: { value: sun },
    uHeight: { value: heightTex }, uLight: { value: T.light }, uSplat: { value: T.splat }, uNoise: { value: T.noise }, uSky: { value: T.sky },
    // Same energies as the Blender bake, as outgoing radiance for a white surface
    uSunColor: { value: new THREE.Vector3(1, .93, .80).multiplyScalar(3.5 / Math.PI) }, uSkyColor: { value: new THREE.Vector3(.30, .37, .46) }, uGroundColor: { value: new THREE.Vector3(.13, .13, .09) },
  };
  const ripples = new Ripples(renderer, map, U); Object.assign(U, ripples.uniforms);
  const mat = (def, extra = {}, opts = {}) => new THREE.ShaderMaterial({ ...def, uniforms: { ...U, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }])) }, ...opts });

  const root = new THREE.Group(), updaters = [];
  root.add(buildTerrain(field, mat(S.terrain, { uMacro: T.macro, uGrass: T.grass, uForest: T.forest, uRock: T.rock, uDirt: T.dirt }), updaters));
  root.add(buildRoad(map, mat(S.road, { uAsphalt: T.m_asphalt, uHalf: map.roadHalf }, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  root.add(buildStructures(structures.scene, map, T, mat));
  const vehicles = new Vehicles(renderer, gltf, field, map, mat, ...await parked); root.add(vehicles.group);
  const people = new People(renderer, gltf, vehicles.ktx, field, map, mat); root.add(people.group);
  root.add(buildPlants(veg.scene, map, T, mat, updaters));
  const mirror = new Mirror(renderer, root, map, FADE, updaters), grass = buildGrass(map, T, mat), water = buildWater(map, mat(S.water, {}, { transparent: true, depthWrite: false })); Object.assign(water.material.uniforms, mirror.uniforms); root.add(grass, water);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat(S.sky, {}, { side: THREE.BackSide, depthWrite: false })); dome.frustumCulled = false; dome.renderOrder = 5; root.add(dome); mirror.hide.push(grass, water, dome, people.group); mirror.swap = () => vehicles.reflected();

  const panes = []; structures.scene.traverse(o => { if (o.userData.kind === 'window_glass') panes.push(o); });
  /** For the sun's view: only what throws shade, trees as real trees. Returns a function that puts things back. */
  const casting = cam => {
    const off = [...mirror.hide, ...panes, vehicles.group, ...casting.hide], was = off.map(o => o.visible), keep = FADE.clone(); for (const o of off) o.visible = false; FADE.set(300, 301); for (const f of updaters) f(cam);
    return () => { FADE.copy(keep); off.forEach((o, i) => { o.visible = was[i]; }); };
  }; casting.hide = [];
  const wrecks = new Wrecks({ root, map, field, solids: structures.scene, vehicles, mirror, casting }, mat, new Model(car.scene), spots, T.noise);
  if (!LOOKS.beams) mirror.hide.push(vehicles.group, wrecks.group);      // phones: no cars in the water
  return { root, field, map, dome, wrecks, solids: structures.scene, vehicles, people, mirror, ripples, casting, noise: T.noise, update(t, camera) { U.uTime.value = t; U.uEye.value.copy(camera.position); mirror.update(camera, t < 0); for (const f of updaters) f(camera); } };
}

/** 40 m chunks sharing two index buffers (1 m and 2 m grids) plus skirts that hide LOD cracks. */
function buildTerrain(field, material, updaters) {
  const C = 40, n = C + 1, count = field.size / C, group = new THREE.Group(), chunks = [];
  const ring = []; for (let i = 0; i < C; i++) ring.push([i, 0]); for (let i = 0; i < C; i++) ring.push([C, i]); for (let i = C; i > 0; i--) ring.push([i, C]); for (let i = C; i > 0; i--) ring.push([0, i]);
  const index = step => {
    const o = [], id = (i, j) => j * n + i;
    for (let j = 0; j < C; j += step) for (let i = 0; i < C; i += step) { const a = id(i, j), b = id(i + step, j), c = id(i, j + step), d = id(i + step, j + step); o.push(a, c, d, a, d, b); }
    for (let k = 0; k < ring.length; k += step) { const q = (k + step) % ring.length, a = id(...ring[k]), b = id(...ring[q]), c = n * n + k, d = n * n + q; o.push(a, b, d, a, d, c); }
    return new THREE.BufferAttribute(new Uint16Array(o), 1);
  };
  const near = index(1), far = index(2);
  for (let cj = 0; cj < count; cj++) for (let ci = 0; ci < count; ci++) {
    const p = new Float32Array((n * n + ring.length) * 3), x0 = -field.size / 2 + ci * C, z0 = -field.size / 2 + cj * C; let k = 0;
    const put = (i, j, dy) => { p[k++] = x0 + i; p[k++] = field.data[(cj * C + j) * field.n + ci * C + i] - dy; p[k++] = z0 + j; };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) put(i, j, 0);
    for (const [i, j] of ring) put(i, j, 1.5);
    const pos = new THREE.BufferAttribute(p, 3), make = ix => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setIndex(ix); g.computeBoundingSphere(); return g; };
    const g1 = make(near), g2 = make(far), m = new THREE.Mesh(g2, material); m.matrixAutoUpdate = false; group.add(m); chunks.push({ m, g1, g2, x: x0 + C / 2, z: z0 + C / 2 });
  }
  updaters.push(cam => { for (const c of chunks) c.m.geometry = Math.hypot(c.x - cam.position.x, c.z - cam.position.z) < LOOKS.ground ? c.g1 : c.g2; });
  return group;
}

function ribbon(points, material, extra) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points.pos, 3));
  for (const [k, v] of Object.entries(extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, 2)); g.setIndex(points.idx); return new THREE.Mesh(g, material);
}

function buildRoad(map, material) {
  const pos = [], uv = [], idx = [], r = map.road, w = map.roadHalf; let d = 0;
  r.forEach(([x, y, z], i) => {
    const a = r[Math.max(i - 1, 0)], b = r[Math.min(i + 1, r.length - 1)], tx = b[0] - a[0], tz = b[2] - a[2], l = Math.hypot(tx, tz), nx = -tz / l * w, nz = tx / l * w; if (i) d += Math.hypot(x - r[i - 1][0], z - r[i - 1][2]);
    pos.push(x - nx, y + .04, z - nz, x + nx, y + .04, z + nz); uv.push(-w, d, w, d);
    const off = p => Math.abs(p[2] - map.bridge.z) > map.bridge.half - .4;
    if (i && off(r[i]) && off(r[i - 1])) { const k = i * 2; idx.push(k - 2, k - 1, k + 1, k - 2, k + 1, k); }
  });
  material.side = THREE.DoubleSide; return ribbon({ pos, idx }, material, { uv });
}

function buildWater(map, material) {
  const pos = [], flow = [], idx = [], r = map.river;
  r.forEach(([x, , z, h], i) => { const a = r[Math.max(i - 1, 0)], b = r[Math.min(i + 1, r.length - 1)], tx = b[0] - a[0], tz = b[2] - a[2], l = Math.hypot(tx, tz), w = h + 7; pos.push(x - tz / l * w * -1, map.water, z - tx / l * w, x + tz / l * w * -1, map.water, z + tx / l * w); flow.push(tx / l, tz / l, tx / l, tz / l); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k + 1, k - 2, k + 1, k); } });
  material.side = THREE.DoubleSide; const m = ribbon({ pos, idx }, material, { flow }); m.renderOrder = 10; return m;
}

/** Baked light only: MeshBasicMaterial ignores realtime lights, so the sun is not applied twice. */
function buildStructures(scene, map, T, mat) {
  T.lightS.channel = 1;
  const former = []; scene.traverse(o => { if (o.isMesh && o.material.name.startsWith('car_')) former.push(o); }); for (const o of former) o.removeFromParent();      // the cars are src/cars.js now
  scene.traverse(o => {
    if (!o.isMesh) return; const nm = o.userData.kind = o.material.name; o.matrixAutoUpdate = false;
    if (nm === 'window_glass') { o.material = mat(S.glossy, { uColor: new THREE.Vector3(.03, .04, .04), uF0: .09, uLightMap: null }, { transparent: true, depthWrite: false, side: THREE.DoubleSide, defines: { PANE: 1 } }); o.renderOrder = 11; return; }
    const t = map.tints[o.material.name]; if (!t) throw new Error('unknown material ' + o.material.name);
    const m = new THREE.MeshBasicMaterial({ map: T[t.tex], color: new THREE.Color().setRGB(...t.color), lightMap: T.lightS, lightMapIntensity: 2 * Math.PI, side: THREE.DoubleSide });
    m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse += ${S.AMBIENT} * 1.6;\n#include <aomap_fragment>`); };
    m.name = o.material.name; o.material = m; o.matrixAutoUpdate = false;
  });
  scene.updateMatrixWorld(true); return scene;
}

function buildPlants(scene, map, T, mat, updaters) {
  scene.updateMatrixWorld(true);
  const group = new THREE.Group(), frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const NEVER = new THREE.Vector2(1e5, 1e5 + 1);
  const plantMats = {
    bark: mat(S.plant, { uMap: T.bark, uWrap: .1, uSway: 0, uTrans: 0, uFade: FADE }), pine: mat(S.plant, { uMap: T.pine, uWrap: .3, uSway: 1, uTrans: .25, uFade: FADE }, { side: THREE.DoubleSide, defines: { CUTOUT: 1 } }),
    ...Object.fromEntries(['leaf', 'leaf2'].map(k => [k, mat(S.plant, { uMap: T[k], uWrap: .65, uSway: 1, uTrans: .9, uFade: FADE }, { side: THREE.DoubleSide, defines: { CUTOUT: 1 } })])), rock: mat(S.plant, { uMap: T.rock, uWrap: 0, uSway: 0, uTrans: 0, uFade: NEVER }, { defines: { ROCK: 1 } }),
  };
  const bushMat = mat(S.plant, { uMap: T.leaf, uWrap: .65, uSway: .6, uTrans: .6, uFade: new THREE.Vector2(80, 95) }, { side: THREE.DoubleSide, defines: { CUTOUT: 1 } });

  const pool = (geos, max, second, name) => {   // instance buffers refilled every frame with what is visible
    const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage), b = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    const gs = geos.map(([src, m]) => { const g = new THREE.InstancedBufferGeometry(); g.index = src.index; for (const k in src.attributes) g.setAttribute(k, src.attributes[k]); g.setAttribute('iPos', a); g.setAttribute(second, b); const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.name = name; group.add(me); return [g, me]; });
    return { n: 0, add(p, i, v) { const k = this.n++; a.array.set([p[i], p[i + 1], p[i + 2], p[i + 3]], k * 4); b.array[k] = v; }, flush() { for (const [g, me] of gs) { g.instanceCount = this.n; me.visible = this.n > 0; } for (const [q, s] of [[a, 4], [b, 1]]) { q.clearUpdateRanges(); q.addUpdateRange(0, this.n * s); q.needsUpdate = true; } } };
  };
  const parts = name => { const o = scene.getObjectByName(name), out = []; o.traverse(m => { if (m.isMesh) out.push([m.geometry, name.startsWith('bush') ? bushMat : plantMats[m.material.name]]); }); return out; };
  const sets = [
    { d: map.trees, pools: [0, 1, 2, 3].map(k => pool(parts('tree' + k), 700, 'iYaw', 'tree' + k)), get max() { return FADE.y; }, cy: 7, r: 9.5 },
    { d: map.rocks, pools: [0, 1, 2].map(k => pool(parts('rock' + k), 200, 'iYaw', 'rock' + k)), max: LOOKS.stones, cy: 0, r: 1.5 },
    { d: map.bushes, pools: [pool(parts('bush0'), 400, 'iYaw', 'bush')], max: 95, cy: .5, r: 1.5 },
  ];
  const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  const far = pool([[quad, mat(S.impostor, { uMap: T.impostors, uFade: FADE }, { side: THREE.DoubleSide })]], map.trees.length / 6, 'iKind', 'impostors');
  updaters.push(cam => {
    cam.updateMatrixWorld(); frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const { x, z } = cam.position; far.n = 0;
    sets.forEach((s, si) => {
      for (const p of s.pools) p.n = 0; const d = s.d;
      for (let i = 0; i < d.length; i += 6) {
        const w = d[i + 3], q = Math.hypot(d[i] - x, d[i + 2] - z); if (si && q > s.max) continue;
        sphere.center.set(d[i], d[i + 1] + s.cy * w, d[i + 2]); sphere.radius = s.r * w; if (!frustum.intersectsSphere(sphere)) continue;
        if (q < s.max) s.pools[d[i + 5]].add(d, i, d[i + 4]); if (!si && q > FADE.x - 16) far.add(d, i, d[i + 5]);
      }
      for (const p of s.pools) p.flush();
    }); far.flush();
  });
  return group;
}

function buildGrass(map, T, mat) {
  // Footprints of floors and containers, so grass never grows through them
  const R = 1024, px = new Uint8Array(R * R), k = R / map.size;
  for (const [x, , z, hx, , hz, yaw] of map.boxes) {
    if (hx * hz < .5) continue; const c = Math.cos(yaw), s = Math.sin(yaw), e = Math.hypot(hx, hz) + .5;
    for (let j = Math.floor((z - e + map.size / 2) * k); j <= (z + e + map.size / 2) * k; j++) for (let i = Math.floor((x - e + map.size / 2) * k); i <= (x + e + map.size / 2) * k; i++) {
      const dx = (i + .5) / k - map.size / 2 - x, dz = (j + .5) / k - map.size / 2 - z; if (Math.abs(dx * c - dz * s) < hx + .4 && Math.abs(dx * s + dz * c) < hz + .4 && i >= 0 && j >= 0 && i < R && j < R) px[j * R + i] = 255;
    }
  }
  const mask = new THREE.DataTexture(px, R, R, THREE.RedFormat); mask.unpackAlignment = 1; mask.needsUpdate = true;
  const G = LOOKS.grass, step = .58, cells = new Float32Array(G * G * 2); for (let i = 0; i < G * G; i++) { cells[i * 2] = i % G; cells[i * 2 + 1] = (i / G) | 0; }
  const g = new THREE.InstancedBufferGeometry(), p = [], uv = [], idx = [];
  for (let q = 0; q < 2; q++) { p.push(-.5, 0, q, .5, 0, q, .5, 1, q, -.5, 1, q); uv.push(0, 0, 1, 0, 1, 1, 0, 1); const b = q * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('iCell', new THREE.InstancedBufferAttribute(cells, 2)); g.setIndex(idx); g.instanceCount = G * G;
  const m = new THREE.Mesh(g, mat(S.grass, { uMap: T.cGrass, uMask: mask, uGrid: G, uStep: step, uRadius: G * step / 2 }, { side: THREE.DoubleSide })); m.frustumCulled = false; m.name = 'grass'; return m;
}
