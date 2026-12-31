import { CREDIT as VEHICLES } from './vehicles.js';
import { CREDIT as CARS } from './cars.js';
import { picture } from './device.js';
const SIZE = 208, RANGE = 62;        // CSS pixels across, metres from the player to the edge
const SPAN = .7;                      // part of the playable area's length that the large map shows along the screen's shorter side
const PX = 5;                         // map pixels per metre in the prerendered sheet

/** Bottom-right radar: a prerendered top view that turns so that "up" is where the player looks. */
export class Minimap {
  constructor(map) {
    this.map = map; this.last = {};
    this.canvas = document.createElement('canvas'); this.canvas.className = 'minimap'; this.canvas.setAttribute('aria-label', '小地圖');
    document.body.append(this.canvas); this.ctx = this.canvas.getContext('2d');
    this.big = document.createElement('canvas'); this.big.className = 'bigmap'; this.big.hidden = true; this.big.setAttribute('aria-label', '大地圖'); document.body.append(this.big); this.bigCtx = this.big.getContext('2d');
    // event.code, so M also works with a Chinese input method active
    addEventListener('keydown', e => { if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); this.toggle(); } });
    this.resize(); addEventListener('resize', () => this.resize());
    const base = new Image(); base.src = picture('assets/macro.webp'); base.decode().then(() => { this.sheet = drawSheet(map, base); this.last = {}; }).catch(e => console.error('minimap', e));
  }

  resize() {
    const css = Math.round(Math.min(SIZE, innerWidth * .32, innerHeight * .32)), dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.style.width = this.canvas.style.height = css + 'px'; this.canvas.width = this.canvas.height = Math.round(css * dpr); this.dpr = dpr; this.css = css; this.last = {};
    this.big.width = Math.round(innerWidth * dpr); this.big.height = Math.round(innerHeight * dpr);
  }

  toggle(open = this.big.hidden) { this.big.hidden = !open; this.canvas.hidden = open; this.last = {}; }

  update({ pos, yaw }) {
    const l = this.last; if (!this.sheet || (Math.abs(l.x - pos.x) < .04 && Math.abs(l.z - pos.z) < .04 && Math.abs(l.yaw - yaw) < .002)) return;
    this.last = { x: pos.x, z: pos.z, yaw };
    if (!this.big.hidden) return this.drawBig(pos, yaw);
    const c = this.ctx, R = this.css / 2, k = R / RANGE, half = this.map.size / 2, r = R - 2;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.css, this.css);
    c.save(); c.beginPath(); c.arc(R, R, r, 0, 7); c.clip(); c.fillStyle = '#10150f'; c.fillRect(0, 0, this.css, this.css);
    c.translate(R, R); c.rotate(yaw); c.scale(k, k); c.translate(-pos.x, -pos.z); c.imageSmoothingQuality = 'medium';
    c.drawImage(this.sheet, -half, -half, this.map.size, this.map.size);
    // Outside the walkable area
    const p = this.map.play; c.fillStyle = 'rgba(8,10,12,.5)'; c.beginPath(); c.rect(-half, -half, half * 2, half * 2); c.rect(-p, -p, p * 2, p * 2); c.fill('evenodd');
    c.strokeStyle = 'rgba(255,120,90,.85)'; c.lineWidth = 1.4 / k; c.strokeRect(-p, -p, p * 2, p * 2); c.restore();

    // Field of view, then the player's arrow, always pointing up
    const g = c.createRadialGradient(R, R, 4, R, R, r * .72); g.addColorStop(0, 'rgba(255,255,255,.34)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(R, R); c.arc(R, R, r * .72, -Math.PI / 2 - .75, -Math.PI / 2 + .75); c.fill();
    c.fillStyle = '#ffd23f'; c.strokeStyle = 'rgba(0,0,0,.8)'; c.lineWidth = 1.5; c.lineJoin = 'round'; c.beginPath(); c.moveTo(R, R - 8.5); c.lineTo(R + 6, R + 6.5); c.lineTo(R, R + 3); c.lineTo(R - 6, R + 6.5); c.closePath(); c.fill(); c.stroke();

    c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 4; c.beginPath(); c.arc(R, R, r - 1, 0, 7); c.stroke(); c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.5; c.beginPath(); c.arc(R, R, r - 1, 0, 7); c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.8)';
    for (const [t, a] of [['北', 0], ['東', Math.PI / 2], ['南', Math.PI], ['西', -Math.PI / 2]]) {
      const q = a + yaw, x = R + Math.sin(q) * (r - 13), y = R - Math.cos(q) * (r - 13); c.font = `${a ? 500 : 700} ${a ? 11 : 13}px system-ui, "Microsoft JhengHei", sans-serif`; c.strokeText(t, x, y); c.fillStyle = a ? 'rgba(255,255,255,.8)' : '#ff6a52'; c.fillText(t, x, y);
    }
  }

  /** Full screen, north up: follows the player, but stops at the edge of the world so the screen stays filled. */
  drawBig(pos, yaw) {
    const c = this.bigCtx, W = innerWidth, H = innerHeight, size = this.map.size, p = this.map.play, k = Math.min(W, H) / (p * 2 * SPAN);
    const centre = (v, L) => { const m = Math.max(0, size / 2 - L / k / 2); return Math.max(-m, Math.min(m, v)); }, cx = centre(pos.x, W), cz = centre(pos.z, H), X = v => W / 2 + (v - cx) * k, Y = v => H / 2 + (v - cz) * k;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.imageSmoothingQuality = 'high';
    c.fillStyle = '#080a0c'; c.fillRect(0, 0, W, H); c.drawImage(this.sheet, X(-size / 2), Y(-size / 2), size * k, size * k);
    // Out of bounds; on screens wider than the world it also fades out
    const shade = col => { c.fillStyle = col; c.beginPath(); c.rect(0, 0, W, H); c.rect(X(-p), Y(-p), p * 2 * k, p * 2 * k); c.fill('evenodd'); };
    const fade = (P, L, x, y) => { const g = c.createLinearGradient(0, 0, x, y); for (const [v, o] of [[-size / 2, 1], [-p, 0], [p, 0], [size / 2, 1]]) g.addColorStop(Math.max(0, Math.min(1, P(v) / L)), `rgba(8,10,12,${o})`); return g; };
    shade('rgba(8,10,12,.5)'); if (W / k > size) shade(fade(X, W, W, 0)); if (H / k > size) shade(fade(Y, H, 0, H));
    c.strokeStyle = 'rgba(255,120,90,.9)'; c.lineWidth = 2; c.strokeRect(X(-p), Y(-p), p * 2 * k, p * 2 * k);

    const text = (t, x, y, px, col = '#fff') => { c.font = `600 ${px}px system-ui, "Microsoft JhengHei", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
    text('北', W / 2, 22, 20, '#ff6a52'); text('南', W / 2, H - 22, 17); text('東', W - 22, H / 2, 17); text('西', 22, H / 2, 17);
    // Licence of the parked vehicles asks for this to be visible
    c.font = '12px system-ui, "Microsoft JhengHei", sans-serif'; c.textAlign = 'left'; c.lineWidth = 3; const CREDIT = [...VEHICLES, ...CARS]; CREDIT.forEach((t, i) => { const y = H - 14 - (CREDIT.length - 1 - i) * 17; c.strokeText(t, 14, y); c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText(t, 14, y); });

    c.save(); c.translate(X(pos.x), Y(pos.z)); c.rotate(-yaw);
    const g = c.createRadialGradient(0, 0, 6, 0, 0, 80); g.addColorStop(0, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 80, -Math.PI / 2 - .75, -Math.PI / 2 + .75); c.fill();
    c.beginPath(); c.arc(0, 0, 19, 0, 7); c.fillStyle = 'rgba(255,210,63,.25)'; c.fill(); c.strokeStyle = '#ffd23f'; c.lineWidth = 2; c.stroke();
    c.beginPath(); c.moveTo(0, -13); c.lineTo(9, 10); c.lineTo(0, 5); c.lineTo(-9, 10); c.closePath(); c.fillStyle = '#ffd23f'; c.fill(); c.strokeStyle = 'rgba(0,0,0,.85)'; c.stroke(); c.restore();
  }
}

/** Baked ground colour with water, woods, road and buildings on top; x east, z south, north up. */
function drawSheet(map, base) {
  const s = document.createElement('canvas'), n = s.width = s.height = map.size * PX, c = s.getContext('2d'), h = map.size / 2;
  c.filter = 'brightness(1.5) saturate(.85)'; c.drawImage(base, 0, 0, n, n); c.filter = 'none'; c.scale(PX, PX); c.translate(h, h); c.lineJoin = 'round';
  const line = (pts, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); pts.forEach(([x, , z], i) => i ? c.lineTo(x, z) : c.moveTo(x, z)); c.stroke(); };

  const river = grow => { const L = [], Rr = [], r = map.river; r.forEach(([x, , z, w], i) => { const a = r[Math.max(i - 1, 0)], b = r[Math.min(i + 1, r.length - 1)], tx = b[0] - a[0], tz = b[2] - a[2], l = Math.hypot(tx, tz), q = (w + grow) / l; L.push([x - tz * q, z + tx * q]); Rr.push([x + tz * q, z - tx * q]); }); c.beginPath(); [...L, ...Rr.reverse()].forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.fill(); };
  c.fillStyle = 'rgba(208,196,160,.55)'; river(1.2); c.fillStyle = '#3f7f9c'; river(0);

  c.fillStyle = 'rgba(28,58,26,.5)'; for (let i = 0; i < map.trees.length; i += 6) { c.beginPath(); c.arc(map.trees[i], map.trees[i + 2], 2.3 * map.trees[i + 3], 0, 7); c.fill(); }
  line(map.road, map.roadHalf * 2 + 1.4, 'rgba(20,20,20,.6)'); line(map.road, map.roadHalf * 2, '#a9aaa6');

  const plan = (o, col, edge) => { c.save(); c.translate(o[0], o[2]); c.rotate(-o[6]); c.fillStyle = col; c.fillRect(-o[3], -o[5], o[3] * 2, o[5] * 2); if (edge) { c.strokeStyle = edge; c.lineWidth = .35; c.strokeRect(-o[3], -o[5], o[3] * 2, o[5] * 2); } c.restore(); };
  // Collision boxes double as floor plans: floors and roofs, containers, and cars (all 1.86 m wide)
  for (const b of map.boxes) {
    const area = b[3] * b[5]; if (area < 1.5 || (Math.abs(b[0] - map.bridge.x) < 5 && Math.abs(b[2] - map.bridge.z) < map.bridge.half + 1)) continue;
    if (b[5] === .93) plan(b, '#58809f', '#1d2226'); else if (area > 10) plan(b, '#e6e2d6', '#26282a'); else plan(b, '#c0b49a', '#2b2c2c');
  }
  return s;
}
