"""Fond noir + fond blanc -> sprite PNG/WebP transparent recadré."""
import json, os, sys, numpy as np
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
gs = sorted({f[:-5] for f in os.listdir(src) if f.endswith('b.png')}, key=int)
ok = 0
for g in gs:
    pb, pw = f'{src}/{g}b.png', f'{src}/{g}w.png'
    if not os.path.exists(pw): continue
    B = np.asarray(Image.open(pb).convert('RGB')).astype(float)
    Wt = np.asarray(Image.open(pw).convert('RGB')).astype(float)
    a = 1 - (Wt - B).mean(axis=2) / 255
    a = np.clip(a, 0, 1)
    rgb = np.where(a[..., None] > 0.01, B / np.maximum(a[..., None], 1e-3), 0)
    rgba = np.dstack([np.clip(rgb, 0, 255), a * 255]).astype(np.uint8)
    ys, xs = np.where(a > 0.05)
    if len(xs) < 20: print('vide', g); continue
    im = Image.fromarray(rgba).crop((xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3))
    im.thumbnail((180, 180), Image.LANCZOS)
    im.save(f'{dst}/{g}.webp', 'WEBP', quality=88, method=6)
    ok += 1
print(ok, 'sprites')
