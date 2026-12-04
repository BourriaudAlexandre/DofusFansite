#!/usr/bin/env python3
"""Télécharge les fichiers de cartes officiels de Dofus Retro.

La liste des cartes est lue dans le manifeste du client Retro publié sur le CDN
du launcher Ankama (cytrus), puis chaque carte est récupérée sur le CDN Retro.
Quelques cartes récentes n'existent que dans le client et ne sont pas servies
par le CDN : elles sont ignorées.

Usage : python3 tools/fetch_maps.py raw/maps
"""
import json, os, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

CYTRUS = "https://cytrus.cdn.ankama.com"
CDN = "https://dofusretro.cdn.ankama.com/maps"


def map_list():
    meta = json.load(urllib.request.urlopen(f"{CYTRUS}/cytrus.json"))
    ver = meta["games"]["retro"]["platforms"]["linux"]["main"]
    manifest = urllib.request.urlopen(f"{CYTRUS}/retro/releases/main/linux/{ver}.manifest").read()
    return sorted(set(m.decode() for m in re.findall(rb"data/maps/(\d+_\w+\.swf)", manifest)))


def fetch(name, out):
    dest = os.path.join(out, name)
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return "cached"
    try:
        data = urllib.request.urlopen(f"{CDN}/{name}", timeout=30).read()
    except Exception:
        return "missing"
    with open(dest, "wb") as f:
        f.write(data)
    return "ok"


def main(out):
    os.makedirs(out, exist_ok=True)
    names = map_list()
    print(f"{len(names)} cartes dans le client Retro")
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(lambda n: fetch(n, out), names))
    for k in ("ok", "cached", "missing"):
        print(f"  {k}: {res.count(k)}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "raw/maps")
