// Compress the images written by vehicles.py to KTX2 (UASTC), at full size.
// Usage: node vehicles-ktx2.mjs <folder with node_modules/ktx2-encoder> <out folder> <image without .rgba>...
// The encoder takes at most 12 megapixels, so taller images are done in two halves and joined block by block.
import { readFile, writeFile } from 'node:fs/promises'; import { pathToFileURL } from 'node:url'; import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'; import path from 'node:path';
const [home, out, ...list] = process.argv.slice(2), lib = p => import(pathToFileURL(path.resolve(home, 'node_modules', p)).href);
const { encodeToKTX2 } = await lib('ktx2-encoder/dist/node/index.js'), { read, write } = await lib('ktx-parse/dist/ktx-parse.modern.js').catch(() => lib('ktx-parse/dist/ktx-parse.esm.js'));
const say = console.log; console.log = () => {};      // the encoder is chatty
for (const f of list) {
  const { w, h, kind } = JSON.parse(await readFile(f + '.json', 'utf8')), color = kind === 'color', raw = new Uint8Array(await readFile(f + '.rgba')), t = Date.now();
  const encode = (data, height) => encodeToKTX2(data, { imageDecoder: async d => ({ data: d, width: w, height }), isUASTC: true, uastcLDRQualityLevel: 2, needSupercompression: true, enableRDO: true, rdoQualityLevel: 1, generateMipmap: true, isNormalMap: kind === 'normal', isPerceptual: color, isSetKTX2SRGBTransferFunc: color });
  let data;
  if (w * h <= 12e6) data = await encode(raw, h);
  else {
    const half = raw.length / 2, [a, b] = await Promise.all([await encode(raw.slice(0, half), h / 2), await encode(raw.slice(half), h / 2)].map(async d => read(await d))), open = l => zstdDecompressSync(l.levelData);
    a.pixelHeight = h; const levels = Math.log2(Math.max(w, h)) + 1; a.levels = Array.from({ length: levels }, (_, k) => {
      const A = open(a.levels[k]), whole = (h / 2 >> k) >= 4 ? Buffer.concat([A, open(b.levels[k])]) : A.subarray(0, Math.max(1, w >> k + 2) * Math.max(1, h >> k + 2) * 16); return { levelData: new Uint8Array(zstdCompressSync(whole, { params: {} })), uncompressedByteLength: whole.length };
    }); data = write(a);
  }
  await writeFile(path.join(out, path.basename(f) + '.ktx2'), data); say(path.basename(f), w, h, (data.length / 1e6).toFixed(1) + ' MB', ((Date.now() - t) / 1000).toFixed(0) + ' s');
}
