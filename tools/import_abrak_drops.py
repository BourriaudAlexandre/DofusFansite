#!/usr/bin/env python3
"""Importe les taux de drop affichés par abrak.fr (encyclopédie > drop).

Les fichiers du client Dofus Retro ne contiennent pas les drops (c'est le serveur
qui les gère) : on s'appuie donc sur les chiffres d'abrak.fr.

abrak.fr refuse les requêtes venant de serveurs cloud / VPN : lancez ce script
depuis votre connexion à la maison (par exemple sur le Raspberry Pi).

Étape 1 — sonder l'API et garder les réponses brutes :
    python3 tools/import_abrak_drops.py probe
  -> écrit raw/abrak/*.json. Si la conversion ci-dessous ne reconnaît pas le
     format, envoyez un de ces fichiers pour adapter le script.

Étape 2 — convertir en site/data/drops.json :
    python3 tools/import_abrak_drops.py convert

Format produit (lu par le site) :
    {"source": "abrak.fr", "monsters": {"<idMonstre>": [{"i": idObjet, "p": pourcentage, "pp": seuilProspection}]}}
"""
import glob, json, os, sys, time, urllib.request

API = "https://backend.abrak.fr/api/pages/encyclopedia"
HEADERS = {"Accept": "application/json", "Origin": "https://abrak.fr", "Referer": "https://abrak.fr/",
           "User-Agent": "Mozilla/5.0 (X11; Linux aarch64) GrimoireRetro/1.0"}
ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "raw", "abrak")


def get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def probe():
    os.makedirs(RAW, exist_ok=True)
    # Point d'entrée appelé par la page https://abrak.fr/encyclopedie/drop
    url = f"{API}/5/drop"
    print("GET", url)
    data = get(url)
    with open(os.path.join(RAW, "drop_index.json"), "w") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print("  ->", os.path.join(RAW, "drop_index.json"))
    # Si l'index liste des monstres, on récupère la fiche de chacun.
    ids = sorted(set(find_ids(data, ("monster_id", "monsterId", "mob_id"))))
    print(f"  {len(ids)} identifiants de monstres repérés")
    for n, mid in enumerate(ids, 1):
        dest = os.path.join(RAW, f"monster_{mid}.json")
        if os.path.exists(dest):
            continue
        for path in (f"{API}/5/drop/monster/{mid}", f"{API}/5/drop/{mid}"):
            try:
                d = get(path)
            except Exception:
                continue
            with open(dest, "w") as f:
                json.dump(d, f, ensure_ascii=False)
            break
        if n % 25 == 0:
            print(f"  {n}/{len(ids)}")
        time.sleep(0.3)  # rester poli avec leur serveur


def find_ids(o, keys):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in keys and isinstance(v, (int, str)) and str(v).isdigit():
                yield int(v)
            else:
                yield from find_ids(v, keys)
    elif isinstance(o, list):
        for v in o:
            yield from find_ids(v, keys)


MONSTER_KEYS = ("monster_id", "monsterId", "mob_id", "monster")
ITEM_KEYS = ("item_id", "itemId", "template_id", "objet_id", "item")
RATE_KEYS = ("percent", "rate", "chance", "taux", "drop_rate", "pourcentage", "pct")
PP_KEYS = ("prospecting", "prospection", "pp", "threshold", "seuil")


def pick(d, keys):
    for k in keys:
        v = d.get(k)
        if isinstance(v, dict):
            v = v.get("id")
        if v is not None:
            return v
    return None


def walk(o, parent_monster=None):
    """Parcourt une réponse JSON et en extrait (monstre, objet, taux, pp)."""
    if isinstance(o, dict):
        m = pick(o, MONSTER_KEYS) or parent_monster
        i, p = pick(o, ITEM_KEYS), pick(o, RATE_KEYS)
        if m is not None and i is not None and p is not None:
            yield int(m), int(i), float(p), pick(o, PP_KEYS)
        for v in o.values():
            yield from walk(v, m)
    elif isinstance(o, list):
        for v in o:
            yield from walk(v, parent_monster)


def convert():
    out = {}
    for path in sorted(glob.glob(os.path.join(RAW, "*.json"))):
        data = json.load(open(path))
        default_m = None
        base = os.path.basename(path)
        if base.startswith("monster_"):
            default_m = int(base[8:-5])
        for m, i, p, pp in walk(data, default_m):
            lst = out.setdefault(str(m), [])
            if not any(d["i"] == i for d in lst):
                e = {"i": i, "p": round(p, 3)}
                if pp:
                    e["pp"] = int(pp)
                lst.append(e)
    if not out:
        sys.exit("Aucun drop reconnu dans raw/abrak/*.json : le format de l'API a dû changer. "
                 "Envoyez un fichier de raw/abrak pour adapter le script.")
    dest = os.path.join(ROOT, "site", "data", "drops.json")
    with open(dest, "w") as f:
        json.dump({"source": "abrak.fr", "imported": time.strftime("%Y-%m-%d"), "monsters": out},
                  f, ensure_ascii=False, separators=(",", ":"))
    print(f"{sum(len(v) for v in out.values())} drops pour {len(out)} monstres -> {dest}")
    print("Relancez ensuite : sudo ./install.sh  (pour reconstruire le conteneur)")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "probe":
        probe()
    elif cmd == "convert":
        convert()
    else:
        print(__doc__)
