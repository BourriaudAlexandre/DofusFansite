#!/usr/bin/env python3
"""Importe les taux de drop affichés par abrak.fr (encyclopédie > drop).

Les fichiers du client Dofus Retro ne contiennent pas les drops (c'est le serveur
qui les gère) : on s'appuie donc sur les chiffres d'abrak.fr.

abrak.fr refuse les requêtes venant de serveurs cloud / VPN : lancez ce script
depuis votre connexion à la maison (par exemple sur le Raspberry Pi).

Étape 1 — récupérer l'index (liste des objets / monstres d'abrak) :
    python3 tools/import_abrak_drops.py probe

Étape 2 — trouver l'adresse qui renvoie les drops d'un monstre ou d'un objet :
    python3 tools/import_abrak_drops.py discover
  -> essaie plusieurs adresses possibles et affiche ce qui répond.

Étape 3 — télécharger les drops de tous les monstres, avec l'adresse trouvée :
    python3 tools/import_abrak_drops.py fetch "/5/drop/{type}/{id}"

Étape 4 — convertir en site/data/drops.json :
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
    types = {}
    for e in data if isinstance(data, list) else []:
        t = e.get("translatable_type")
        types[t] = types.get(t, 0) + 1
    print("  ->", os.path.join(RAW, "drop_index.json"))
    print("  entrées par type :", types)


def index_entries(kind=None):
    data = json.load(open(os.path.join(RAW, "drop_index.json")))
    return [e for e in data if kind is None or e.get("translatable_type") == kind]


CANDIDATES = [
    "/5/drop/{type}/{id}", "/5/drop/{type}s/{id}", "/5/drop/{id}", "/5/drop/{id}/{type}",
    "/5/drop?type={type}&id={id}", "/5/drop/{type}?id={id}", "/5/{type}/{id}/drop",
    "/5/{type}s/{id}/drop", "/5/{type}/{id}", "/5/{type}s/{id}", "/5/drop/show/{type}/{id}",
]


def discover():
    samples = []
    for kind in ("monster", "item"):
        ents = index_entries(kind)
        if ents:
            samples.append(ents[min(10, len(ents) - 1)])
    if not samples:
        sys.exit("Index vide : lancez d'abord « probe ».")
    found = []
    for e in samples:
        print(f"\n== {e['translatable_type']} {e['translatable_id']} « {e.get('title')} »")
        for pat in CANDIDATES:
            url = API + pat.format(type=e["translatable_type"], id=e["translatable_id"])
            try:
                d = get(url)
                txt = json.dumps(d, ensure_ascii=False)
                print(f"  OK  {pat:32s} {len(txt):7d} car. : {txt[:160]}")
                found.append(pat)
                with open(os.path.join(RAW, f"sample_{e['translatable_type']}_{e['translatable_id']}.json"), "w") as f:
                    json.dump(d, f, ensure_ascii=False, indent=1)
            except Exception as ex:
                print(f"  --  {pat:32s} {ex}")
            time.sleep(0.3)
    if found:
        print("\nAdresse(s) qui répondent :", sorted(set(found)))
        print("Envoyez cette sortie (et un fichier raw/abrak/sample_*.json) si la suite ne marche pas.")
    else:
        print("\nAucune adresse trouvée : regardez l'onglet Réseau du navigateur (voir README).")


def fetch(pattern, kind="monster"):
    ents = index_entries(kind)
    print(f"{len(ents)} {kind}s à récupérer avec {pattern}")
    os.makedirs(RAW, exist_ok=True)
    for n, e in enumerate(ents, 1):
        mid = e["translatable_id"]
        dest = os.path.join(RAW, f"{kind}_{mid}.json")
        if os.path.exists(dest):
            continue
        try:
            d = get(API + pattern.format(type=kind, id=mid))
        except Exception as ex:
            print(f"  {kind} {mid} : {ex}")
            continue
        with open(dest, "w") as f:
            json.dump(d, f, ensure_ascii=False)
        if n % 50 == 0:
            print(f"  {n}/{len(ents)}")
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
    for path in sorted(glob.glob(os.path.join(RAW, "monster_*.json"))):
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
    elif cmd == "discover":
        discover()
    elif cmd == "fetch" and len(sys.argv) > 2:
        fetch(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "monster")
    elif cmd == "convert":
        convert()
    else:
        print(__doc__)
