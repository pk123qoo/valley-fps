import * as THREE from 'three';
import { PHONE } from './device.js';

// Skill effect: a sheet of pictures made with slashfx (tools/slashfx/make.mjs), seen from behind the figure and above, and also from its right, front and left; the one nearest to the camera is shown.
// It stands around the figure and faces the camera; the half behind the figure is hidden by it. It is shown mirrored: tools/slashfx/spin.toml runs from right to left, the skill from left to right. 
const EDGE = .05, FLASH = .5, LIGHT = 9, SMOKE = .25;      // part of the picture over which its borders fade, seconds and strength of the light it throws on the weapon, and how much of the dark smoke is kept (0 to 1)

const VERTEX = 'varying vec2 vUv; varying vec3 vP; void main() { vUv = uv;\n#ifndef PLAIN\n vUv.x = 1. - uv.x;\n#endif\n vP = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
// The picture holds display colours with light already multiplied in, so it goes to the screen as it is
const FRAGMENT = `uniform vec3 uAt, uUp; uniform sampler2D uSheet; uniform vec2 uGrid; uniform float uFrame; uniform mat4 projectionMatrix; varying vec2 vUv; varying vec3 vP;
  uniform sampler2D uOther;
  vec2 at(float n, float x) { return (vec2(mod(n, uGrid.x), floor(n / uGrid.x)) + vec2(x, 1. - vUv.y)) / uGrid; }
  #ifdef TWIN
    vec4 cell(float n) { vec4 a = texture2D(uSheet, at(n, vUv.x)), b = texture2D(uOther, at(min(n + 1., uGrid.x * uGrid.y - 1.), 1. - vUv.x)); return a + b * (1. - max(a.a, max(a.r, a.b) * .6)); }      // a moment apart, so the two do not flicker alike
  #else
    vec4 cell(float n) { return texture2D(uSheet, at(n, vUv.x)); }
  #endif
  void main() { float n = floor(uFrame), last = uGrid.x * uGrid.y - 1.; gl_FragColor = mix(cell(min(n, last)), cell(min(n + 1., last)), uFrame - n); float shine = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)); if (gl_FragColor.a > shine) gl_FragColor.a = mix(shine, gl_FragColor.a, SMOKE);
    vec2 b = smoothstep(0., EDGE, min(vUv, 1. - vUv)); gl_FragColor *= b.x * b.y;
    // Depth of the plane the ring lies in: nearer than the figure below its middle, farther above
    vec3 ray = vP - cameraPosition; float t = dot(uAt - cameraPosition, uUp) / dot(ray, uUp);
    #ifdef NEAR      // spray above or beside a sloping plane would be put far away or under the ground
      float far = (length(uAt - cameraPosition) + 1.6) / length(ray); if (ray.y < 0.) far = min(far, (uAt.y - .85 - cameraPosition.y) / ray.y); t = t > 0. ? min(t, far) : far;
    #endif
    vec4 c = projectionMatrix * viewMatrix * vec4(cameraPosition + ray * t, 1.); gl_FragDepth = t > 0. ? clamp(c.z / c.w * .5 + .5, 0., .99999) : .99999; }`;

/** The effects: size around the figure against its path in tools/slashfx; twin: the picture and its mirror image together, one for each side; plain: not mirrored; near: keep all of it near the figure; edge, smoke: instead of EDGE, SMOKE; colour, power: of the light. */
export const EFFECTS = { skill: { size: .72 }, dash: { size: 1, twin: true }, water1: { size: .75, plain: true, near: true, edge: .12, smoke: 1, colour: '#5cdfe0', power: 4 }, water2: { size: .75, near: true, edge: .12, smoke: 1, colour: '#5cdfe0', power: 4 }, water3: { size: .75, plain: true, near: true, edge: .08, smoke: 1, colour: '#5cdfe0', power: 4 } };

const sheet = (renderer, image) => { const map = new THREE.Texture(image); map.flipY = false; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter; map.needsUpdate = true; renderer.initTexture(map); return map; };

/** Phones start without these pictures: they come while the game already runs, first those for a camera behind the figure. */
export async function catchUp(skills) { for (const i of [0, 1, 3, 2]) for (const s of skills) if (s.later) { try { await s.later(i); } catch (e) { console.warn('skill picture', e); } await new Promise(r => setTimeout(r, 60)); } }

export class Skill {
  static async load(renderer, scene, name) {
    const loader = new THREE.ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' });      // the browser must not touch the colours of parts that shine without covering
    const [info, ...images] = await Promise.all([fetch(`assets/${name}.json`).then(r => r.json()), ...[0, 1, 2, 3].map(i => !PHONE ? loader.loadAsync(`assets/${name}${i}.png`) : createImageBitmap(new ImageData(1, 1)))]), skill = new Skill(renderer, scene, info, images, EFFECTS[name]);
    if (PHONE && /^water/.test(name)) skill.later = async i => { const old = skill.maps[i], map = skill.maps[i] = sheet(renderer, await loader.loadAsync(`assets/${name}${i}-small.webp`)); for (const k of ['uSheet', 'uOther']) if (skill.uniforms[k].value === old) skill.uniforms[k].value = map; old.dispose(); }; return skill;
  }

  constructor(renderer, scene, info, images, kind) {
    const { size, twin, plain, near, edge = EDGE, smoke = SMOKE, colour = '#8a7cff', power = LIGHT } = kind; Object.assign(this, { plain, power });
    this.info = info; this.size = size; this.shift = new THREE.Vector3();      // shift: moves the picture against the figure
    this.t = Infinity; const { left, right, top, bottom } = info.view; this.maps = images.map(image => sheet(renderer, image));
    const shape = new THREE.PlaneGeometry(right - left, top - bottom).translate((left + right) / 2, (top + bottom) / 2, -1);
    this.uniforms = { uSheet: { value: this.maps[0] }, uOther: { value: this.maps[0] }, uGrid: { value: new THREE.Vector2(info.columns, info.rows) }, uFrame: { value: 0 }, uAt: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) } };
    this.mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { EDGE: edge.toFixed(3), SMOKE: smoke.toFixed(3), ...near && { NEAR: 1 }, ...twin && { TWIN: 1 }, ...plain && { PLAIN: 1 } }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; scene.add(this.mesh); this.mesh.visible = false;
    this.light = new THREE.PointLight(colour, 0, 6); this.light.position.set(0, .25, -1.4);      // in the frame of the figure's eye
  }

  get playing() { return this.t < this.info.seconds; }

  /** Release it around `figure` (its feet); `wait` seconds pass before it shows. pace: its first seconds, and the speed they are played at. turn: quarter turns of the camera from behind the figure, to the right. up: normal of the plane it lies in. */
  start(figure, wait = 0, pace = [0, 1], turn = 0, up) { if (up) this.uniforms.uUp.value.copy(up); const sheet = this.plain ? turn : (4 - turn) % 4; this.wide = this.info.wide?.[sheet] || 1; this.uniforms.uSheet.value = this.maps[sheet]; this.uniforms.uOther.value = this.maps[turn];      // the mirrored picture needs the mirrored viewpoint
    this.t = -wait; this.pace = pace; this.figure = figure; }

  update(dt) {
    if (!this.playing) return; this.t += this.t > 0 && this.t < this.pace[0] ? dt * this.pace[1] : dt; const { mesh, light, info, t } = this; mesh.visible = t >= 0 && this.playing; light.intensity = t < 0 ? 0 : this.power * Math.max(0, 1 - Math.abs(t - info.hit) / (t < info.hit ? info.hit : FLASH)) ** 2; if (t < 0) return;
    this.uniforms.uFrame.value = Math.max(0, t * info.fps - .5);
  }

  /** Once the camera that draws the game stands: put the picture in its place. */
  place(camera) {
    const { mesh, figure: f, info } = this; if (!mesh.visible) return;
    const at = new THREE.Vector3(f.x, f.y + info.eye.up, f.z).add(this.shift), far = info.eye.far * this.size; mesh.up.set(0, 1, 0); mesh.position.copy(at); mesh.lookAt(camera.position); mesh.position.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion), far); mesh.scale.set(far * this.wide, far * this.wide, far); this.uniforms.uAt.value.copy(at);
  }

  stop() { this.t = Infinity; this.mesh.visible = false; this.light.intensity = 0; }
}
