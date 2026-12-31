import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createCleaver, pictureView, GRIP, UNIT } from './cleaver.js';

// Turntable for the cleaver. Opens on the side the reference picture shows.
const FOV = 12, W = 597, H = 335, at = (x, y) => new THREE.Vector3((x - GRIP.x) * UNIT, (GRIP.y - y) * UNIT, 0);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: import.meta.env.DEV }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, .1, 60), controls = new OrbitControls(camera, renderer.domElement);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); document.body.prepend(renderer.domElement); scene.background = new THREE.Color('#fff');
const model = createCleaver(); scene.add(pictureView(model));
// Mostly even light, as in the drawing, with a key from the upper left for form; it follows the camera
scene.add(new THREE.AmbientLight('#fff', 2.2)); const key = new THREE.DirectionalLight('#fff', 1.25); key.position.set(-.45, .7, 1); camera.add(key, key.target); scene.add(camera); key.target.position.set(0, 0, 0);

const draw = () => renderer.render(scene, camera);
// Framings in reference pixels: the whole sword, and exactly what the picture shows
const WHOLE = [350, 167, 800, 400], PICTURE = [W / 2, H / 2, W, H]; let framing = WHOLE;
function show([x, y, w, h]) { const c = at(x, y), d = Math.max(h, w / camera.aspect) * UNIT / 2 / Math.tan(FOV * Math.PI / 360); controls.target.copy(c); camera.position.set(c.x, c.y, d); controls.update(); draw(); }
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (framing) show(framing); else draw(); }
const setInk = on => { model.traverse(o => { if (o.userData.ink) o.visible = on; }); draw(); };
controls.addEventListener('change', draw); controls.addEventListener('start', () => { framing = null; }); addEventListener('resize', resize); resize();
document.getElementById('front').onclick = () => show(framing = PICTURE);
document.getElementById('ink').onclick = e => { const b = e.currentTarget, on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); b.textContent = on ? '關閉黑色描邊' : '開啟黑色描邊'; setInk(on); };
if (import.meta.env.DEV) window.__view = { THREE, renderer, scene, camera, controls, model, key, draw, setInk, at };
