#!/usr/bin/env python3
"""Importe les taux de drop affichés par abrak.fr (encyclopédie > drop).

Les fichiers du client Dofus Retro ne contiennent pas les drops (c'est le serveur
qui les gère) : on s'appuie donc sur les chiffres d'abrak.fr.

abrak.fr refuse les requêtes venant de serveurs cloud / VPN : lancez ce script
depuis votre connexion à la maison (par exemple sur le Raspberry Pi).

Étape 1 — récupérer l'index (liste des objets / monstres d'abrak) :
    python3 tools/import_abrak_drops.py probe

Étape 2 — télécharger les drops de tous les monstres (environ 0,3 s par monstre) :
    python3 tools/import_abrak_drops.py fetch

Étape 3 — convertir en site/data/drops.json :
    python3 tools/import_abrak_drops.py convert

(En cas de changement de leur API : « discover » essaie plusieurs adresses
possibles, et « fetch "<adresse>" » permet d'en imposer une.)

Format produit (lu par le site) :
    {"source": "abrak.fr", "monsters": {"<idMonstre>": [{"i": idObjet, "p": pourcentage, "max": maxParCombat, "fix": 1}]}}

Réponse d'abrak pour GET /api/pages/encyclopedia/5/drop/<id>/monster (une entrée par objet) :
    {"taux": "100", "mob": 45, "item": 12804, "max_combat": 1, "is_fix_rate": 1,
     "taux_computed": "0.01%", "item_template": {...}}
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


DROP_URL = "/5/drop/{id}/{type}"


def fetch(pattern=DROP_URL, kind="monster"):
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


def pct(v):
    """'0.01%' -> 0.01 ; '100%' -> 100.0"""
    try:
        return float(str(v).replace("%", "").replace(",", ".").strip())
    except ValueError:
        return None


def records(o):
    """Toutes les entrées {mob, item, ...} d'une réponse, où qu'elles soient."""
    if isinstance(o, dict):
        if "mob" in o and "item" in o:
            yield o
        else:
            for v in o.values():
                yield from records(v)
    elif isinstance(o, list):
        for v in o:
            yield from records(v)


def convert():
    out = {}
    files = sorted(glob.glob(os.path.join(RAW, "monster_*.json")))
    if not files:
        sys.exit("Aucun fichier raw/abrak/monster_*.json : lancez d'abord « fetch ».")
    for path in files:
        for r in records(json.load(open(path))):
            try:
                m, i = int(r["mob"]), int(r["item"])
            except (TypeError, ValueError):
                continue
            lst = out.setdefault(str(m), [])
            if any(d["i"] == i for d in lst):
                continue
            e = {"i": i}
            p = pct(r.get("taux_computed"))
            if p is not None:
                e["p"] = p
            mx = r.get("max_combat")
            if mx not in (None, "", "∞"):
                try:
                    e["max"] = int(mx)
                except ValueError:
                    pass
            if str(r.get("is_fix_rate")) == "1":
                e["fix"] = 1
            lst.append(e)
    if not out:
        sys.exit("Aucun drop reconnu dans raw/abrak/monster_*.json : envoyez un de ces fichiers pour adapter le script.")
    dest = os.path.join(ROOT, "site", "data", "drops.json")
    with open(dest, "w") as f:
        json.dump({"source": "abrak.fr", "imported": time.strftime("%Y-%m-%d"), "monsters": out},
                  f, ensure_ascii=False, separators=(",", ":"))
    print(f"{sum(len(v) for v in out.values())} drops pour {len(out)} monstres -> {dest}")
    print("Reconstruisez ensuite le conteneur : sudo ./install.sh")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "probe":
        probe()
    elif cmd == "discover":
        discover()
    elif cmd == "fetch":
        fetch(sys.argv[2] if len(sys.argv) > 2 else DROP_URL, sys.argv[3] if len(sys.argv) > 3 else "monster")
    elif cmd == "convert":
        convert()
    else:
        print(__doc__)
