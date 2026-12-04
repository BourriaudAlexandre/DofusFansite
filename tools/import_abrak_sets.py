#!/usr/bin/env python3
"""Importe les panoplies listées sur le wiki d'abrak.fr (https://wiki.abrak.fr).

Le wiki est un site Docusaurus : le serveur renvoie toujours la même page HTML et
le contenu de chaque page est dans des fichiers JavaScript (« chunks »). Ce script
lit la table des chunks dans le runtime webpack, les télécharge, et garde ceux qui
contiennent les pages de panoplies.

wiki.abrak.fr refuse les serveurs cloud : lancez ce script depuis chez vous (Pi).

Étape 1 — télécharger les chunks du wiki et repérer ceux des panoplies :
    python3 tools/import_abrak_sets.py fetch
Étape 2 — afficher un extrait (à envoyer pour finaliser l'analyse) :
    python3 tools/import_abrak_sets.py show
"""
import glob, os, re, sys, time, urllib.request

BASE = "https://wiki.abrak.fr"
ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "raw", "abrak", "wiki")
HEADERS = {"User-Agent": "Mozilla/5.0 (X11; Linux aarch64) GrimoireRetro/1.0"}


def get(path):
    req = urllib.request.Request(BASE + path, headers=HEADERS)
    return urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")


def js_object(src, start):
    """Renvoie le littéral objet {...} qui commence à src[start] (accolades équilibrées)."""
    depth = 0
    for i in range(start, len(src)):
        if src[i] == "{":
            depth += 1
        elif src[i] == "}":
            depth -= 1
            if depth == 0:
                return src[start:i + 1]
    return ""


def pairs(obj):
    return {k.strip('"'): v for k, v in re.findall(r'("[^"]+"|\w+):"([^"]*)"', obj)}


def chunk_files(runtime):
    """Liste des fichiers de chunks déclarés dans runtime~main.js."""
    i = runtime.find('"assets/js/"+')
    if i < 0:
        sys.exit("Table des chunks introuvable dans le runtime webpack.")
    rest = runtime[i:i + 400000]
    objs = []
    p = 0
    while len(objs) < 2:
        j = rest.find("{", p)
        if j < 0 or j > 200000:
            break
        o = js_object(rest, j)
        objs.append(o)
        p = j + len(o)
    if len(objs) == 2 and "||" in rest[:rest.find(objs[1])]:
        names, hashes = pairs(objs[0]), pairs(objs[1])
    else:
        names, hashes = {}, pairs(objs[0])
    return [f"/assets/js/{names.get(cid, cid)}.{h}.js" for cid, h in hashes.items()]


def fetch():
    os.makedirs(RAW, exist_ok=True)
    html = get("/")
    runtime_path = re.search(r'src="(/assets/js/runtime~main\.[^"]+\.js)"', html).group(1)
    main_path = re.search(r'src="(/assets/js/main\.[^"]+\.js)"', html).group(1)
    runtime = get(runtime_path)
    files = chunk_files(runtime) + [main_path]
    print(f"{len(files)} fichiers JS déclarés par le wiki")
    kept = 0
    for n, path in enumerate(files, 1):
        try:
            js = get(path)
        except Exception as ex:
            print("  échec", path, ex)
            continue
        score = js.count("anoplie")
        if score >= 3 or "panoplies-1-50" in js:
            with open(os.path.join(RAW, os.path.basename(path)), "w", encoding="utf-8") as f:
                f.write(js)
            kept += 1
            print(f"  gardé {path} ({score} × « panoplie », {len(js)} octets)")
        if n % 50 == 0:
            print(f"  {n}/{len(files)}")
        time.sleep(0.1)
    print(f"{kept} fichiers gardés dans", os.path.normpath(RAW))


def show():
    files = glob.glob(os.path.join(RAW, "*.js"))
    if not files:
        sys.exit("Rien dans raw/abrak/wiki : lancez d'abord « fetch ».")
    for f in sorted(files):
        js = open(f, encoding="utf-8").read()
        print(f"{os.path.basename(f)} : {len(js)} octets, {js.count('anoplie')} × « panoplie », "
              f"{'contient' if 'panoplies-1-50' in js else 'sans'} « panoplies-1-50 »")
    # Extrait du fichier le plus riche en panoplies
    best = max(files, key=lambda f: open(f, encoding="utf-8").read().count("anoplie"))
    js = open(best, encoding="utf-8").read()
    i = js.find("anoplie")
    print(f"\n===== extrait de {os.path.basename(best)} =====")
    print(js[max(0, i - 300):i + 3500])


if __name__ == "__main__":
    {"fetch": fetch, "show": show}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: print(__doc__))()
