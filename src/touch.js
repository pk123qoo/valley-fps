import './touch.css';
import { PHONE } from './device.js';

// Play by touch: a stick at the bottom left to walk and run, a cut and the R skill at the bottom right, and a finger anywhere else turns the view. It shows on phones and tablets, and on other machines as soon as the screen is touched.
const LOOK = .0052, REST = .14, RUN = .86;      // radians per pixel a finger moves; parts of the stick's way: where walking begins, and where it turns into running

export class Touch {
  constructor(player, weapon) {
    Object.assign(this, { player, weapon, stickId: null, lookId: null, cutId: null });
    const el = (tag, name, parent) => { const e = document.createElement(tag); e.className = name; parent.append(e); return e; };
    const root = this.root = el('div', 'touch', document.body), pad = this.pad = el('div', 'stick', root); this.knob = el('i', '', pad); pad.setAttribute('aria-label', '移動搖桿'); const r = this.button = el('button', 'skill', root); r.type = 'button'; r.textContent = 'R'; r.setAttribute('aria-label', '大劍三連斬');
    const cut = this.cut = el('button', 'cut', root); cut.type = 'button'; cut.setAttribute('aria-label', '攻擊'); cut.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M41 5c-9 3-19 11-26 21l5 5C31 24 39 14 42 6z" fill="currentColor"/><path d="M10 23l13 13M16 31L7 40" stroke="currentColor" stroke-width="4" stroke-linecap="round" fill="none"/></svg>';
    root.addEventListener('contextmenu', e => e.preventDefault());

    // Pointer events carry a number per finger, so stick, button and view work at the same time
    pad.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (this.stickId !== null) return; this.stickId = e.pointerId; pad.setPointerCapture(e.pointerId); this.push(e); });
    pad.addEventListener('pointermove', e => { if (e.pointerId === this.stickId) this.push(e); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(n, e => { if (e.pointerId === this.stickId) this.release(); });
    r.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); weapon.slash(); }); r.addEventListener('click', e => { if (!e.detail) weapon.slash(); });      // the click without a pointer: keyboard or screen reader
    // Held down it goes on cutting
    cut.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.cutId = e.pointerId; cut.setPointerCapture(e.pointerId); weapon.attack(); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) cut.addEventListener(n, e => { if (e.pointerId === this.cutId) this.cutId = null; }); cut.addEventListener('click', e => { if (!e.detail) weapon.attack(); });
    root.addEventListener('pointerdown', e => { if (this.lookId !== null || e.target !== root) return; e.preventDefault(); this.lookId = e.pointerId; this.x = e.clientX; this.y = e.clientY; root.setPointerCapture(e.pointerId); });
    root.addEventListener('pointermove', e => { if (e.pointerId !== this.lookId) return; player.yaw -= (e.clientX - this.x) * LOOK; player.pitch = Math.max(-1.54, Math.min(1.54, player.pitch - (e.clientY - this.y) * LOOK)); this.x = e.clientX; this.y = e.clientY; });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(n, e => { if (e.pointerId === this.lookId) this.lookId = null; });
    addEventListener('blur', () => this.release()); document.addEventListener('visibilitychange', () => this.release());
    addEventListener('pointerdown', e => this.show(e.pointerType !== 'mouse'), true); this.show(PHONE);
  }

  show(on) { if (on === this.on) return; this.on = on; this.root.hidden = !on; document.body.classList.toggle('by-touch', on); if (!on) this.release(); }

  push(e) {
    const b = this.pad.getBoundingClientRect(), way = b.width * .36; let x = (e.clientX - b.left - b.width / 2) / way, y = (e.clientY - b.top - b.height / 2) / way; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    this.knob.style.transform = `translate(${x * way}px, ${y * way}px)`; const far = Math.min(1, l), run = far > RUN; this.pad.classList.toggle('run', run); this.player.stick = far < REST ? null : { x, y: -y, run, far: run ? 1 : Math.min(1, .35 + .65 * (far - REST) / (.7 - REST)) };
  }

  release() { this.stickId = null; if (!this.on) this.cutId = null; this.player.stick = null; this.knob.style.transform = ''; this.pad.classList.remove('run'); }

  /** Dims the button while the skill cannot be used. */
  update() { if (!this.on) return; if (this.cutId !== null && this.weapon.t > .2) this.weapon.attack(); const { weapon: w, player: p } = this, off = !w.held.info.slash || !p.grounded || w.t < w.cut.back; if (off !== this.off) { this.off = off; this.button.classList.toggle('off', off); } }
}
