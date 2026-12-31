import * as THREE from 'three';
import { LOOKS } from './device.js';

const SPAN = 76, CELLS = 2048, MOVE = 6, FAR = 44, STEPS = 11, SCALE = .36;      // metres around the camera in which the sun's shadows are known, and their grid; metres walked before they are drawn again; metres to the last beam; samples per line of sight; resolution against the screen
const BRIGHT = 1.1, INDOORS = 3.6, THIN = 20;      // strength of the beams, and how much stronger under a roof, where only short stretches are seen; metres over which they fade to a third
const COLOR = 'vec3(1., .90, .66)', SCREEN = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/**
 * Beams of sunlight in the air. The sun's view of buildings and trees tells which places in the air are lit; along every line of sight those are added up that
 * lie next to shade, so light through gaps shows and open country stays clear. The world is drawn to a texture first, because the beams must stop at what stands in front.
 */
export class Rays {
  constructor(renderer, world, camera) {
    Object.assign(this, { renderer, world, camera, on: LOOKS.beams, plain: !LOOKS.beams, at: new THREE.Vector3(1e5, 0, 0), centre: new THREE.Vector3(), look: new THREE.Vector3(), size: new THREE.Vector2() }); const sun = this.sun = new THREE.Vector3(...world.map.sun).normalize(), plain = { depthTest: false, depthWrite: false, toneMapped: false, vertexShader: SCREEN };
    this.shade = new THREE.WebGLRenderTarget(CELLS, CELLS, { depthTexture: new THREE.DepthTexture(CELLS, CELLS, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); const h = SPAN / 2; this.eye = new THREE.OrthographicCamera(-h, h, h, -h, -95, 95);
    this.view = new THREE.WebGLRenderTarget(4, 4, { samples: 4, colorSpace: THREE.SRGBColorSpace, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }); this.view.isXRRenderTarget = true; this.view.texture.internalFormat = 'RGBA8';      // tells three to finish colours here just as it does on the screen, and to keep them as they are
    this.beams = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); this.soft = this.beams.clone();
    this.march = new THREE.ShaderMaterial({ ...plain, uniforms: { uDepth: { value: this.view.depthTexture }, uShade: { value: this.shade.depthTexture }, uToSun: { value: new THREE.Matrix4() }, uBack: { value: new THREE.Matrix4() }, uEye: { value: camera.position }, uSun: { value: sun }, uTime: { value: 0 }, uNoise: { value: world.noise }, uBright: { value: BRIGHT } },
      fragmentShader: `uniform highp sampler2D uDepth, uShade; uniform sampler2D uNoise; uniform mat4 uToSun, uBack; uniform vec3 uEye, uSun; uniform float uTime, uBright; varying vec2 vUv;
        float lit(vec3 s) { return any(greaterThan(abs(s.xy - .5), vec2(.49))) ? 1. : step(s.z - .0008, texture2D(uShade, s.xy).r); }
        void main() {
          vec4 q = uBack * vec4(vec3(vUv, texture2D(uDepth, vUv).r) * 2. - 1., 1.); vec3 way = q.xyz / q.w - uEye; float far = length(way), end = min(far, ${FAR.toFixed(1)}), sum = 0.; way /= far;
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), before = 0.;
          for (int i = 0; i < ${STEPS}; i++) {
            float k = (float(i) + grain) / ${STEPS.toFixed(1)}, t = end * k * sqrt(k), next = (float(i) + 1.) / ${STEPS.toFixed(1)}, edge = end * next * sqrt(next), step_ = edge - before; before = edge; vec3 p = uEye + way * t, s = (uToSun * vec4(p, 1.)).xyz;
            if (lit(s) < .5) continue;
            float a = 6.2831853 * fract(grain * 7. + float(i) * .618), r = mix(.5, 3.2, fract(grain * 13. + float(i) * .414)) / ${SPAN.toFixed(1)}; vec2 d = vec2(cos(a), sin(a)) * r; float gap = 1. - .5 * (lit(vec3(s.xy + d, s.z)) + lit(vec3(s.xy - d, s.z)));      // light with shade beside it
            if (gap == 0.) continue;
            float dust = .45 + 1.1 * texture2D(uNoise, p.xz * .045 + vec2(p.y * .06, uTime * .006)).r * texture2D(uNoise, p.zy * .11 - uTime * .011).g * 2.;
            sum += gap * dust * step_ * exp(-t / ${THIN.toFixed(1)}) * exp(-max(p.y - uEye.y - 5., 0.) * .12) * (1. - smoothstep(${(FAR * .7).toFixed(1)}, ${FAR.toFixed(1)}, t));
          }
          float c = dot(way, uSun), g = .55, phase = .45 + (1. - g * g) / pow(1. + g * g - 2. * g * c, 1.5) * .42;      // brightest towards the sun
          gl_FragColor = vec4(1. - exp(-sum * phase * .06 * uBright), 0., 0., 1.); }` });
    // Metres to what is seen, from the depth of a camera whose near plane is .08 m away
    const away = 'uniform highp sampler2D uDepth; float away(vec2 p) { return .08 / (1.00007 - texture2D(uDepth, p).r); }', cell = { value: new THREE.Vector2() }; this.cell = cell.value;
    this.blur = new THREE.ShaderMaterial({ ...plain, uniforms: { uDepth: { value: this.view.depthTexture }, uBeams: { value: this.beams.texture }, uCell: cell },
      fragmentShader: `uniform sampler2D uBeams; uniform vec2 uCell; varying vec2 vUv; ${away}
        void main() { float d = away(vUv), sum = 0., all = 1e-4; for (int i = -1; i <= 2; i++) for (int j = -1; j <= 2; j++) { vec2 p = vUv + vec2(float(i), float(j)) * uCell; float w = 1. / (.05 + abs(away(p) - d) / d); sum += texture2D(uBeams, p).r * w; all += w; } gl_FragColor = vec4(sum / all, 0., 0., 1.); }` });
    this.finish = new THREE.ShaderMaterial({ ...plain, uniforms: { uView: { value: this.view.texture }, uDepth: { value: this.view.depthTexture }, uBeams: { value: this.soft.texture }, uCell: cell, uAmount: { value: 1 } },
      fragmentShader: `uniform float uAmount; uniform sampler2D uView, uBeams; uniform vec2 uCell; varying vec2 vUv; ${away}
        void main() {
          float d = away(vUv), sum = 0., all = 1e-4; vec2 at = vUv / uCell - .5, part = fract(at); for (int i = 0; i < 2; i++) for (int j = 0; j < 2; j++) { vec2 p = (floor(at) + .5 + vec2(float(i), float(j))) * uCell; float w = (.02 + abs(1. - float(i) - part.x) * abs(1. - float(j) - part.y)) / (.05 + abs(away(p) - d) / d); sum += texture2D(uBeams, p).r * w; all += w; }
          vec3 c = texture2D(uView, vUv).rgb; gl_FragColor = vec4(1. - (1. - c) * (1. - sum / all * uAmount * ${COLOR}), 1.); }` });
    this.scene = new THREE.Scene(); const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); f.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)); this.sheet = new THREE.Mesh(f, this.march); this.sheet.frustumCulled = false; this.scene.add(this.sheet); this.flat = new THREE.Camera();
  }

  /** Draw what the sun sees around the camera, when the camera has moved on. Call before the world is prepared for the camera's own view. */
  update(dt, col) {
    const p = this.camera.position, u = this.march.uniforms.uBright, roof = col.ceiling(p.x, p.z, .2, p.y) < p.y + 6; u.value += (BRIGHT * (roof ? INDOORS : 1) - u.value) * (1 - Math.exp(-dt * 3));
    const { camera, eye, at, world, renderer: r, shade } = this, c = this.centre.copy(camera.position); if (!this.on || Math.hypot(c.x - at.x, c.z - at.z) < MOVE && Math.abs(c.y - at.y) < MOVE) return; at.copy(c);
    camera.getWorldDirection(this.look); eye.position.copy(c); eye.up.set(0, 1, 0); eye.lookAt(this.look.copy(c).sub(this.sun)); eye.updateMatrixWorld(); eye.updateProjectionMatrix(); this.march.uniforms.uToSun.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    const back = world.casting(eye), auto = r.autoClear, old = r.getRenderTarget(); r.autoClear = true; r.setRenderTarget(shade); r.render(world.root, eye); r.setRenderTarget(old); r.autoClear = auto; back();
  }

  pass(material, target) { const r = this.renderer; this.sheet.material = material; r.setRenderTarget(target); r.render(this.scene, this.flat); }

  /** The smooth-edged picture everything is drawn in, as large as the screen. */
  open() {
    const { renderer: r, view, beams, size } = this; r.getDrawingBufferSize(size); if (view.width !== size.x || view.height !== size.y) { view.setSize(size.x, size.y); beams.setSize(Math.ceil(size.x * SCALE), Math.ceil(size.y * SCALE)); this.soft.setSize(beams.width, beams.height); this.cell.set(1 / beams.width, 1 / beams.height); }
    r.setRenderTarget(view);
  }

  /** Bring it to the screen, with so much of the beams. */
  close(amount) { this.finish.uniforms.uAmount.value = amount; this.pass(this.finish, null); }

  /** Draw the scene with its beams on the screen. plain: straight to the screen, whose own smoothing costs phones next to nothing. */
  render(scene, time) {
    const { renderer: r, camera, beams } = this; if (this.plain) { r.setRenderTarget(null); r.render(scene, camera); return; } this.open(); r.render(scene, camera); if (!this.on) { this.close(0); return; }
    const u = this.march.uniforms; u.uBack.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert(); u.uTime.value = time; this.pass(this.march, beams); this.pass(this.blur, this.soft); this.close(1);
  }
}
