import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { lit } from './lit.js';
import { foldable, setFold, gentle, DRAWN } from './fold.js';
import { createUmbrella, pictureView, PICTURE, UNIT, VIEW, FAR } from './umbrella.js';

// Turntable for both umbrella guns: built by code, and made in Blender (#blender). Opens on the side the reference picture shows.
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: import.meta.env.DEV }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(VIEW, 1, .05, 30), controls = new OrbitControls(camera, renderer.domElement);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15; document.body.prepend(renderer.domElement);
const models = [], tabs = ['code', 'blender'].map(id => document.getElementById(id)); let model;

// Studio: dark room, cool panels left and above, thin ones behind, teal floor
const room = new THREE.Scene(), panel = (color, power, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
room.background = new THREE.Color('#05090e'); panel('#bcd3ea', 6, 2, 7, -5, 1.5, 2.2); panel('#cfdde6', .75, 7, 8, .5, 0, 6); panel('#d8e6f0', 3, .8, 6, -1.4, .5, 5.5); panel('#86b4e8', 3.5, 1.5, 6, 5.5, 1, -1); panel('#7fa9d8', 2, 5, 2, 0, 6, 1); panel('#1c7f82', 1.2, 9, 9, 0, -5, 0);
const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(room, .02).texture; pmrem.dispose(); const key = new THREE.DirectionalLight('#d5e4f4', 2.2); key.position.set(-2.4, 1.2, 4); scene.add(key);

const draw = () => renderer.render(scene, camera); let fitted = true;
function front() { fitted = true; const need = PICTURE[0] / PICTURE[1], d = FAR * UNIT * Math.max(1, need / camera.aspect); controls.target.set(0, 0, 0); camera.position.set(0, 0, d); controls.update(); draw(); }
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (fitted) front(); else draw(); }
controls.addEventListener('change', draw); controls.addEventListener('start', () => { fitted = false; }); addEventListener('resize', resize); resize(); 

// Open and close
let fold = DRAWN, want = DRAWN, last = 0; const button = document.getElementById('fold');
function step(now) { const d = Math.min(.05, (now - last) / 1000) / .5; last = now; fold = want > fold ? Math.min(want, fold + d) : Math.max(want, fold - d); if (model) setFold(model.userData.folds, gentle(fold)); draw(); if (fold !== want) requestAnimationFrame(step); }
function go(to) { const still = fold === want; want = to; button.textContent = want === 1 ? '收傘' : '開傘'; if (still && fold !== want) { last = performance.now(); requestAnimationFrame(step); } }
const toggle = () => go(want === 1 ? 0 : 1); button.onclick = toggle; document.getElementById('front').onclick = () => { go(DRAWN); front(); }; addEventListener('keydown', e => { if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggle(); });

/** Show one of the two; each is made the first time it is asked for. */
async function show(i) {
  tabs.forEach((b, k) => b.setAttribute('aria-pressed', k === i)); show.last = i;
  if (!models[i]) { const m = foldable(i ? lit((await new GLTFLoader().loadAsync('assets/umbrella.glb')).scene) : createUmbrella()); models[i] ||= { m, view: pictureView(m) }; scene.add(models[i].view); }
  if (show.last !== i) { models[i].view.visible = false; return; }
  models.forEach((o, k) => { o.view.visible = k === i; }); model = models[i].m; setFold(model.userData.folds, gentle(fold)); draw(); if (import.meta.env.DEV) window.__view = { THREE, renderer, scene, camera, controls, model, draw, front };
}
tabs.forEach((b, i) => { b.onclick = () => { history.replaceState(null, '', i ? '#blender' : '#'); show(i); }; }); show(location.hash === '#blender' ? 1 : 0);
