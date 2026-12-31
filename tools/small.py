"""Smaller copies of the game's pictures for phones: public/assets/small/. src/device.js decides who gets them. Needs Pillow. Usage: python tools/small.py"""
import glob, os
from PIL import Image
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); src = os.path.join(root, 'public', 'assets'); out = os.path.join(src, 'small'); os.makedirs(out, exist_ok=True); names = []; before = after = 0
QUARTER = {'diff', 'nor', 'arm'}      # the parked vehicles' stand-ins
for f in sorted(glob.glob(os.path.join(src, '*.webp')) + glob.glob(os.path.join(src, 'vehicles', '*.jpg'))):
    n, ext = os.path.splitext(os.path.basename(f))
    if n.startswith('water') or n.startswith(('skill', 'dash')): continue
    i = Image.open(f); k = 4 if n in QUARTER else 2; size = (i.width // k, i.height // k)
    # Channels apart, so that colour under clear pixels does not bleed; normals and masks keep more detail
    small = Image.merge(i.mode, [b.resize(size, Image.LANCZOS if i.mode == 'RGB' else Image.BOX) for b in i.split()]) if i.mode in ('RGB', 'RGBA') else i.resize(size, Image.LANCZOS)
    small.save(os.path.join(out, n + '.webp'), 'WEBP', quality=88 if n.startswith(('light', 'hero-normal', 'nor')) else 80, alpha_quality=95, method=6, exact=True); before += os.path.getsize(f); after += os.path.getsize(os.path.join(out, n + '.webp')); names.append(n)
print(len(names), 'pictures', before // 1024, '->', after // 1024, 'KB'); print(' '.join(names))
