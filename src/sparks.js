import * as THREE from 'three';
import { createParticles } from './vfx/particles.mjs';

// What each surface throws off. Particles comes with the img2threejs effect library.
const METAL = { count: 240, speed: 5.5, size: .011, color: '#ff9a3c', dustColor: '#8a8078' }, STONE = { count: 170, speed: 4.6, size: .011, color: '#ffb060', dustColor: '#b5aea2' };
const WOOD = { count: 110, speed: 3.4, size: .012, color: '#ff8a34', dustColor: '#a8794a' }, SOFT = { count: 70, speed: 2.4, size: .014, color: '#c98a4a', dustColor: '#8d7a5c' };
const styleOf = kind => /sandbag|tire|ground/.test(kind) ? SOFT : /wood|tree/.test(kind) ? WOOD : /concrete|asphalt|brick|plaster|rock|glass/.test(kind) ? STONE : METAL;

/** A few reusable spark bursts, each turned to face away from the surface it came from. */
export class Sparks {
  constructor(scene, size = 7) {
    this.time = 0; this.next = 0;
    this.pool = Array.from({ length: size }, (_, i) => {
      const group = new THREE.Group(); scene.add(group); const fx = createParticles(THREE, group, { quality: 'mobile', seed: 31 + i, maxActive: 1 });
      group.children.forEach(m => { m.renderOrder = 12; });      // after water and window glass, which would paint over them
      return { group, fx, cues: [], end: 0 };
    });
  }

  /** `along` is the direction the blade moves; `strength` 0..1 scales the number of sparks. */
  burst({ point, normal, kind }, along, strength = 1) {
    const s = this.pool[this.next]; this.next = (this.next + 1) % this.pool.length; const style = styleOf(kind), duration = .35 + .3 * strength;
    const y = normal.clone().addScaledVector(along, .55); y.y += .35; if (y.dot(normal) < .3) y.copy(normal);
    s.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), y.normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28));
    s.group.position.copy(point).addScaledVector(normal, .015); s.end = this.time + duration;
    s.cues = [{ at: this.time, anchor: s.group, vfx: { particles: { ...style, count: Math.max(18, Math.round(style.count * strength)), duration, spread: .7, gravity: 7, drag: 2.2 } } }];
  }

  update(dt) { this.time += dt; for (const s of this.pool) if (s.cues.length) { if (this.time >= s.end) { s.cues = []; s.fx.clear(); } else s.fx.draw(s.cues, this.time); } }

  /** Build the shader up front, so the first hit does not stall. */
  compile(renderer, scene, camera) { const m = this.pool[0].group.children[0]; m.visible = true; renderer.compile(this.pool[0].group, camera, scene); m.visible = false; }
}
