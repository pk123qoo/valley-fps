"""Half-size copies of the water pictures for phones: public/assets/water1..3, seen from behind the figure, as -small.webp. Needs Pillow. Usage: python tools/slashfx/small.py"""
import glob, os
from PIL import Image
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'assets'); total = 0
for f in sorted(glob.glob(os.path.join(here, 'water[123]0.png'))):
    i = Image.open(f); bands = [b.resize((i.width // 2, i.height // 2), Image.BOX) for b in i.convert('RGBA').split()]      # each channel by itself: the colours already hold their light, also where nothing is covered
    out = f[:-4] + '-small.webp'; Image.merge('RGBA', bands).save(out, 'WEBP', quality=74, alpha_quality=85, method=6, exact=True); total += os.path.getsize(out)
print(total // 1024, 'KB')
