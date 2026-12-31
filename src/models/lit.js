import * as THREE from 'three';

/** Light strips of a Blender model: full brightness whatever the exposure, as in the models built by code. The glow around them is already in its textures. */
export function lit(scene, color = '#20f2e2') {
  const light = new THREE.MeshBasicMaterial({ name: 'light', color, toneMapped: false });
  scene.traverse(o => { if (o.isMesh && o.material.name === 'light') o.material = light; }); return scene;
}
