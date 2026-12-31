import * as THREE from 'three';
import { picture } from './device.js';

// What is seen until the game can be played: the bar in index.html. It follows the downloads, then the work that comes after them.
const box = document.getElementById('loading'), bar = box?.querySelector('i'), text = box?.querySelector('span'), manager = THREE.DefaultLoadingManager;
let far = 0; const move = k => { far = Math.max(far, k); if (bar) bar.style.transform = `scaleX(${far})`; };
manager.setURLModifier(picture); manager.onProgress = (_, done, all) => { if (all > 12) move(.04 + .82 * done / all); };

const failed = () => { if (!box?.isConnected || box.classList.contains('failed')) return; box.classList.add('failed'); text.textContent = '載入失敗，請檢查網路後重新整理'; };
addEventListener('error', failed); addEventListener('unhandledrejection', failed);

/** Says what comes next, and lets the page show it before the browser is busy. A page in the background draws nothing, so it does not wait for that. */
export const stage = (say, k) => { if (text && !box.classList.contains('failed')) text.textContent = say; move(k); return new Promise(go => { let on = true; const next = () => { if (on) { on = false; go(); } }; requestAnimationFrame(() => requestAnimationFrame(next)); setTimeout(next, 120); }); };

/** The first picture is there. */
export function ready() { removeEventListener('error', failed); removeEventListener('unhandledrejection', failed); if (!box) return; move(1); box.classList.add('gone'); setTimeout(() => box.remove(), 450); }
