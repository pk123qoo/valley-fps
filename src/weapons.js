import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCleaver } from './models/cleaver.js';
import { createUmbrella } from './models/umbrella.js';
import { lit } from './models/lit.js';
import { foldable } from './models/fold.js';
import { LOOKS } from './device.js';

/**
 * Every weapon the player can choose; the arsenal lists them in this order.
 * A model uses metres, origin at the grip, blade +Y, cutting edge -Z, and has nodes blade_base and blade_tip.
 * An edge that bulges far ahead of the line between those two also has blade_belly.
 * width: widest part of the blade as shown in the game, centimetres (the arsenal measures the length itself). scale: applied to the model. hand: how far along the hilt the hand moves from where it holds the tachi.
 * skill (optional): 'cut', the lightning cut on Z, or 'dash', the lightning dash on X.
 * force (optional): how hard it hits cars, 1 for the tachi.
 * slash (optional): has the great slash on R; needs `second`.
 * left (optional): between cuts it hangs from the left hand, point to the ground; needs `second`, and guard: how far along the hilt its guard is.
 * second (optional): the same for the left hand, for a hilt held with both.
 */
export const WEAPONS = [
  { id: 'tachi', skill: 'cut', slash: true, left: true, guard: .105, name: '太刀', latin: 'TACHI', text: '細長的彎刀，靠近刀柄處彎得最深。按 Z 放出雷電斬，按 R 使出帶水浪的三連斬，按 V 把刀收到右腰或拔出。', shape: '單刃長刀', material: '鋼、纏繩、鎏金', width: 3, scale: 1, hand: -.130, second: .013, load: async () => (await new GLTFLoader().loadAsync('assets/tachi.glb')).scene },
  { id: 'cleaver', force: 1.7, name: '彎刃大刀', latin: 'CLEAVER', text: '寬厚的弧形刀身，刀根裹著獸毛。', shape: '寬刃重刀', material: '鋼、獸毛、麻繩', width: 24, scale: .85, hand: -.05, load: async () => createCleaver() },
  { id: 'umbrella', force: 1.2, skill: 'dash', name: '傘槍', latin: 'UMBRELLA GUN', text: '鋼骨傘面接在雕花槍身上，傘緣垂著一圈刀片。按 F 撐開、收起；收傘時按 X 雷電衝刺。', shape: '長柄傘形兵器', material: '鋼、青色光條', width: '撐開 93', scale: .85, hand: 0, load: async () => foldable(createUmbrella()) },
  { id: 'umbrella-blender', force: 1.2, skill: 'dash', name: '傘槍（Blender）', latin: 'UMBRELLA GUN / BLENDER', text: '同一把傘槍，用 Blender 重做：雕花更細密，刀片有厚度，鋼面帶磨損。按 F 撐開、收起；收傘時按 X 雷電衝刺。', shape: '長柄傘形兵器', material: '鋼、青色光條', width: '撐開 93', scale: .85, hand: 0, load: async () => foldable(lit((await new GLTFLoader().loadAsync('assets/umbrella.glb')).scene)) },
];

const node = (root, name) => { const o = root.getObjectByName(name); return o && root.worldToLocal(o.getWorldPosition(new THREE.Vector3())); };

/** Loads all weapons as { info, root, base, tip, belly, box, folds }, positions in the frame of root. folds: the meshes that move when it opens and closes, if it can. */
export const loadWeapons = () => Promise.all(WEAPONS.slice(0, LOOKS.arms).map(async info => {
  const model = await info.load(), root = new THREE.Group(); root.name = info.id; model.scale.setScalar(info.scale); root.add(model); root.updateMatrixWorld(true);
  const base = node(root, 'blade_base'), tip = node(root, 'blade_tip'), box = new THREE.Box3().setFromObject(root, true);
  return { info, root, base, tip, belly: node(root, 'blade_belly'), box, folds: model.userData.folds };
}));
