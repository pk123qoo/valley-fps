/** Terrain heights. Row 0 is north (z = -size/2); same triangle split as the mesh. */
export class HeightField {
  constructor(data, n, size) { this.data = data; this.n = n; this.size = size; this.cell = size / (n - 1); }

  at(x, z) {
    const { data: d, n, size, cell } = this, lim = n - 1.0001;
    const fx = Math.min(Math.max((x + size / 2) / cell, 0), lim), fz = Math.min(Math.max((z + size / 2) / cell, 0), lim);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * n + i;
    const tl = d[k], tr = d[k + 1], bl = d[k + n], br = d[k + n + 1];
    return u >= v ? tl + (tr - tl) * u + (br - tr) * v : tl + (br - bl) * u + (bl - tl) * v;
  }

  /** Uphill gradient, averaged over about a metre. */
  gradient(x, z, e = 0.5) {
    return [(this.at(x + e, z) - this.at(x - e, z)) / (2 * e), (this.at(x, z + e) - this.at(x, z - e)) / (2 * e)];
  }
}
