// Motion clips as plain numbers (public/assets/moves.json, made by tools/moves.py): where hips, feet and free hands go, and how pelvis, chest, head and feet are turned. src/hero.js mixes them.
const TURNS = 27, WIDTH = 55;      // from TURNS on: quaternions
export const HIPS = 0, FEET = 3, KNEES = 9, WRIST = [21, 15], ELBOW = [24, 18], PELVIS = 27, CHEST = 31, HEAD = 35, SOLES = 39, TOES = 47;      // WRIST, ELBOW: right, left

/** Mix frame b into frame a, t from 0 to 1. */
export function blend(a, b, t) {
  if (!(t > 0)) return a; for (let i = 0; i < TURNS; i++) a[i] += (b[i] - a[i]) * t;
  for (let i = TURNS; i < WIDTH; i += 4) { const s = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -t : t; let n = 0; for (let j = i; j < i + 4; j++) { a[j] = a[j] * (1 - t) + b[j] * s; n += a[j] * a[j]; } n = 1 / Math.sqrt(n || 1); for (let j = i; j < i + 4; j++) a[j] *= n; }
  return a;
}

export class Moves {
  static async load() { const r = await fetch('assets/moves.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('moves.json: ' + r.status); return new Moves(await r.json()); }      // no-cache: ask whether it changed; an old copy does not fit a new program
  constructor(clips) { this.clips = clips; }
  /** Length of a cycle over the ground, in lengths of a leg. */
  stride(name) { return this.clips[name].stride; }
  /** Seconds a clip takes. */
  time(name) { const { frames, fps, loop } = this.clips[name]; return (frames.length - (loop ? 0 : 1)) / fps; }
  /** Place ahead along the slash at x, 0 to 1, in lengths of a leg; and the sword there: [x, y, z, quaternion]. */
  path(x) { const p = this.clips.slash.path, f = Math.max(0, Math.min(1, x)) * (p.length - 1), i = Math.min(p.length - 2, Math.floor(f)); return p[i] + (p[i + 1] - p[i]) * (f - i); }
  sword(x) {
    const { sword } = this.clips.slash, f = Math.max(0, Math.min(1, x)) * (sword.length - 1), i = Math.min(sword.length - 2, Math.floor(f)), a = sword[i], b = sword[i + 1], t = f - i, s = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1; return a.map((v, j) => v + (b[j] * (j > 2 ? s : 1) - v) * t);
  }
  /** A clip's pose at x, from 0 (start) to 1 (end); one that repeats goes on from there. */
  at(name, x) { const { frames, loop } = this.clips[name], n = frames.length, f = loop ? (x - Math.floor(x)) * n : Math.max(0, Math.min(1, x)) * (n - 1), i = Math.min(n - 1, Math.floor(f)); return blend(frames[i].slice(), frames[loop ? (i + 1) % n : Math.min(n - 1, i + 1)], f - i); }
}
