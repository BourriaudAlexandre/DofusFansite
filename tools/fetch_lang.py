#!/usr/bin/env python3
"""Télécharge les fichiers « lang » officiels de Dofus Retro (client 1.29) depuis
le CDN d'Ankama. Ce sont exactement les fichiers que charge le client Retro.

Usage : python3 tools/fetch_lang.py raw/lang
"""
import os, sys, urllib.request

CDN = "https://dofusretro.cdn.ankama.com/lang"
WANTED = ["items", "itemstats", "itemsets", "crafts", "monsters", "interactiveobjects",
          "jobs", "skills", "maps", "effects"]


def main(out):
    os.makedirs(out, exist_ok=True)
    versions = urllib.request.urlopen(f"{CDN}/versions_fr.txt").read().decode()
    versions = versions.split("=", 1)[1]
    for entry in versions.split("|"):
        if not entry.strip():
            continue
        name, lang, ver = entry.split(",")
        if name not in WANTED:
            continue
        url = f"{CDN}/swf/{name}_{lang}_{ver}.swf"
        dest = os.path.join(out, f"{name}.swf")
        print(f"{name:20s} v{ver}  {url}")
        urllib.request.urlretrieve(url, dest)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "raw/lang")
