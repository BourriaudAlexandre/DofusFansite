#!/usr/bin/env python3
"""Icônes des objets et des métiers depuis le client officiel Dofus Retro.

1. python3 tools/client/icons.py fetch   : télécharge clips/items/*/*.swf et clips/jobs/*.swf
                                           depuis le CDN du launcher (raw/client/swf/)
2. python3 tools/client/icons.py svg     : convertit chaque SWF en SVG (swf2svg.py) -> raw/client/svg/
3. node tools/client/render_icons.js     : rend les SVG en planches PNG transparentes (raw/client/sheets/)
4. python3 tools/client/icons.py slice   : découpe en site/data/icons/<type>_<gfx>.webp et job_<gfx>.webp
Puis python3 tools/build_data.py raw site/data pour relier les objets à leur icône.
"""
import glob, json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
ROOT = os.path.join(HERE, "..", ".."); RAW = os.path.join(ROOT, "raw", "client")
P = "resources/app/retroclient/clips/"; S, COLS, N = 80, 20, 200

def fetch():
    import cytrus
    meta = json.load(urllib.request.urlopen("https://cytrus.cdn.ankama.com/cytrus.json"))
    ver = meta["games"]["retro"]["platforms"]["linux"]["main"]
    man = urllib.request.urlopen(f"https://cytrus.cdn.ankama.com/retro/releases/main/linux/{ver}.manifest").read()
    files, cl = cytrus.parse(man)
    names = [k for k in files if k.startswith(P + "items/") or k.startswith(P + "jobs/")]
    def go(k):
        out = os.path.join(RAW, "swf", k[len(P):])
        if os.path.exists(out): return
        os.makedirs(os.path.dirname(out), exist_ok=True)
        for _ in range(4):
            try: open(out, "wb").write(cytrus.fetch(files, cl, k)); return
            except Exception as e: err = e
        print("échec", k, err)
    with ThreadPoolExecutor(16) as ex: list(ex.map(go, names))
    print(len(names), "fichiers")

def _svg(fn):
    import swf2svg
    rel = os.path.relpath(fn, os.path.join(RAW, "swf"))[:-4]
    try: s = swf2svg.convert(open(fn, "rb").read())
    except Exception as e: return rel, repr(e)
    if not s: return rel, "vide"
    out = os.path.join(RAW, "svg", rel + ".svg"); os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, "w").write(s); return rel, None

def svg():
    from multiprocessing import Pool
    fs = sorted(glob.glob(os.path.join(RAW, "swf", "items", "*", "*.swf")) + glob.glob(os.path.join(RAW, "swf", "jobs", "*.swf")))
    with Pool() as p: res = p.map(_svg, fs, chunksize=50)
    bad = [r for r in res if r[1]]; print(len(res) - len(bad), "SVG,", len(bad), "ignorés", bad[:5])
    ok = sorted(os.path.join(RAW, "svg", r[0] + ".svg") for r in res if not r[1])
    json.dump(ok, open(os.path.join(RAW, "svg_list.json"), "w"))

def slice_():
    from PIL import Image
    l = json.load(open(os.path.join(RAW, "svg_list.json"))); out = os.path.join(ROOT, "site", "data", "icons")
    os.makedirs(out, exist_ok=True); n = 0
    for k in range(0, len(l), N):
        sh = Image.open(os.path.join(RAW, "sheets", "sheet_%03d.png" % (k // N))).convert("RGBA")
        for i, f in enumerate(l[k:k + N]):
            x, y = (i % COLS) * S, (i // COLS) * S
            im = sh.crop((x, y, x + S, y + S))
            if im.getbbox() is None: continue
            rel = os.path.relpath(f, os.path.join(RAW, "svg"))[:-4].split(os.sep)
            name = f"job_{rel[1]}" if rel[0] == "jobs" else f"{rel[1]}_{rel[2]}"
            im.save(os.path.join(out, name + ".webp"), "WEBP", quality=82, method=4); n += 1
    print(n, "icônes")

if __name__ == "__main__":
    {"fetch": fetch, "svg": svg, "slice": slice_}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: print(__doc__))()
