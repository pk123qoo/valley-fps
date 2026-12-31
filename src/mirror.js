import * as THREE from 'three';
import { LOOKS } from './device.js';

const [SCALE, EVERY] = LOOKS.mirror, GUARD = 1.12, FAR = 150, SINK = .06;      // resolution against the screen, and drawn every so many frames; extra field of view for ripples; metres to the last reflection; metres the cut lies below the surface
/** Metres over which trees in the reflection turn into flat pictures: sooner than in the main view, as ripples hide it. */
const TREES = [26, 34];

/** Planar reflection: everything above the water, drawn again from a camera mirrored in the surface. Alpha is 0 where only sky is seen. */
export class Mirror {
  constructor(renderer, root, map, fade, updaters) {
    Object.assign(this, { renderer, root, level: map.water, fade, updaters }); this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); this.cam = new THREE.PerspectiveCamera(); this.uniforms = { uMirror: { value: this.target.texture }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorFar: { value: FAR } };
    this.reach = map.river.map(([x, , z, half]) => new THREE.Sphere(new THREE.Vector3(x, map.water, z), half + 8)); this.hide = []; this.swap = () => () => {};
    this.size = new THREE.Vector2(); this.frustum = new THREE.Frustum(); this.m = new THREE.Matrix4(); this.plane = new THREE.Plane(); this.clip = new THREE.Vector4(); this.q = new THREE.Vector4(); this.look = new THREE.Vector3(); this.color = new THREE.Color();
  }

  /** Is there water in view, near enough to show a reflection? */
  seen(camera) {
    if (camera.position.y < this.level + .1) return false; this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return this.reach.some(s => s.center.distanceTo(camera.position) - s.radius < FAR && this.frustum.intersectsSphere(s));
  }

  update(camera, force) {
    camera.updateMatrixWorld(); this.drawn = force || this.seen(camera); this.uniforms.uMirrorFar.value = this.drawn ? FAR : .01; if (!this.drawn) { this.count = 0; return; } if (!force && (this.count = (this.count || 0) + 1) % EVERY) return;      // from under water: no mirror image, rather than an old one
    const { renderer: r, cam, target, level, size } = this; r.getDrawingBufferSize(size).multiplyScalar(SCALE).round(); if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    // Mirrored position, line of sight and up; a real camera again, so faces keep their winding
    const flip = v => { v.y = -v.y; return v; }; cam.position.copy(camera.position); cam.position.y = 2 * level - cam.position.y;
    flip(cam.up.set(0, 1, 0).transformDirection(camera.matrixWorld)); flip(camera.getWorldDirection(this.look)).add(cam.position); cam.lookAt(this.look);
    const p = cam.projectionMatrix.copy(camera.projectionMatrix), e = p.elements; e[0] /= GUARD; e[5] /= GUARD; cam.updateMatrixWorld();
    this.uniforms.uMirrorMatrix.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(p).multiply(cam.matrixWorldInverse);

    const keep = this.fade.clone(), back = this.swap(), was = this.hide.map(o => o.visible); for (const o of this.hide) o.visible = false; this.fade.set(...TREES);
    for (const f of this.updaters) f(cam);
    // Near plane laid along the water (Lengyel's oblique clipping), after the plants were culled with the plain one
    this.plane.set(this.look.set(0, 1, 0), SINK - level).applyMatrix4(cam.matrixWorldInverse); const c = this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const q = this.q.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w;

    const alpha = r.getClearAlpha(), auto = r.autoClear, old = r.getRenderTarget(); r.getClearColor(this.color); r.setClearColor(0, 0); r.autoClear = true; r.setRenderTarget(target); r.render(this.root, cam);
    r.setRenderTarget(old); r.setClearColor(this.color, alpha); r.autoClear = auto; this.fade.copy(keep); this.hide.forEach((o, i) => { o.visible = was[i]; }); back();
  }
}
