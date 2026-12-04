#!/usr/bin/env python3
"""Cherche sur abrak.fr la liste des monstres par zone (pour la fenêtre Monstres de l'overlay).

Les fichiers du client Retro ne disent pas où vivent les monstres (c'est le serveur qui
gère les apparitions). abrak.fr bloque les serveurs cloud : lancez ce script chez vous.

Étape 1 — repérer où abrak publie les zones des monstres :
    python3 tools/import_abrak_zones.py discover
    (envoyez la sortie : elle permet d'écrire l'étape d'import)

Ce que fait « discover » :
  1. lit les fichiers JavaScript du site abrak.fr et liste les adresses d'API qu'ils appellent ;
  2. interroge quelques adresses plausibles de l'encyclopédie pour un monstre connu
     (Larve Bleue, n° 31) et signale les champs qui ressemblent à des zones.
Les réponses sont gardées dans raw/abrak/zones/.
"""
import json, os, re, sys, time, urllib.request, urllib.error

SITE = "https://abrak.fr"
API = "https://backend.abrak.fr/api"
HEADERS = {"Accept": "application/json, text/plain, */*", "Origin": SITE, "Referer": SITE + "/",
           "User-Agent": "Mozilla/5.0 (X11; Linux aarch64) GrimoireRetro/1.0"}
ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "raw", "abrak", "zones")
ZONE_KEYS = re.compile(r"zone|area|sub|spawn|habitat|locali|map|region|lieu", re.I)
MONSTER = 31  # Larve Bleue


def fetch(url, accept_json=True):
    req = urllib.request.Request(url, headers=HEADERS if accept_json else {"User-Agent": HEADERS["User-Agent"]})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, r.read().decode("utf-8", "replace")


def zone_fields(obj, path="", out=None, depth=0):
    """Chemins des clés qui ressemblent à des zones, avec un exemple de valeur."""
    out = [] if out is None else out
    if depth > 6 or len(out) > 25:
        return out
    if isinstance(obj, dict):
        for k, v in obj.items():
            p = f"{path}.{k}"
            if ZONE_KEYS.search(str(k)):
                out.append((p, json.dumps(v, ensure_ascii=False)[:160]))
            zone_fields(v, p, out, depth + 1)
    elif isinstance(obj, list) and obj:
        zone_fields(obj[0], path + "[0]", out, depth + 1)
    return out


def endpoints_from_frontend():
    print("== Adresses d'API utilisées par le site abrak.fr ==")
    try:
        _, html = fetch(SITE + "/encyclopedie/drop", accept_json=False)
    except Exception as e:
        print("  page inaccessible :", e)
        return
    scripts = sorted(set(re.findall(r'(?:src|href)="([^"]+\.js)"', html)))
    found = set()
    for s in scripts[:40]:
        url = s if s.startswith("http") else SITE + ("" if s.startswith("/") else "/") + s
        try:
            _, js = fetch(url, accept_json=False)
        except Exception:
            continue
        for m in re.findall(r"""["'`]((?:/api)?/?(?:pages/)?encyclopedia[^"'`\s]{0,90})["'`]""", js):
            found.add(m)
        for m in re.findall(r"""["'`](/api/[A-Za-z0-9_/\-${}.:]{2,90})["'`]""", js):
            found.add(m)
        for m in re.findall(r"""["'`](/encyclopedie/[A-Za-z0-9_/\-${}.:]{2,60})["'`]""", js):
            found.add(m)
        time.sleep(0.1)
    for f in sorted(found):
        print("  ", f)
    if not found:
        print("  (rien trouvé : le site charge peut-être ses scripts autrement)")
    with open(os.path.join(RAW, "frontend_endpoints.json"), "w") as f:
        json.dump(sorted(found), f, ensure_ascii=False, indent=1)


def try_candidates():
    print(f"\n== Adresses testées pour le monstre {MONSTER} ==")
    enc = API + "/pages/encyclopedia"
    cands = [f"{enc}/{n}" for n in range(1, 13)]
    cands += [f"{enc}/{n}/monster/{MONSTER}" for n in range(1, 9)]
    cands += [f"{enc}/{n}/monsters/{MONSTER}" for n in range(1, 9)]
    cands += [f"{enc}/5/drop/{MONSTER}/monster", f"{enc}/monster/{MONSTER}", f"{enc}/monsters/{MONSTER}",
              f"{API}/monster/{MONSTER}", f"{API}/monsters/{MONSTER}", f"{API}/mobs/{MONSTER}",
              f"{enc}/bestiaire", f"{enc}/bestiary", f"{enc}/zones", f"{enc}/subareas", f"{enc}/areas"]
    for url in cands:
        try:
            status, body = fetch(url)
        except urllib.error.HTTPError as e:
            print(f"  {e.code}  {url}")
            continue
        except Exception as e:
            print(f"  ERR  {url}  {e}")
            continue
        try:
            data = json.loads(body)
        except ValueError:
            print(f"  {status}  {url}  (pas du JSON, {len(body)} octets)")
            continue
        name = re.sub(r"[^A-Za-z0-9]+", "_", url.split("/api/")[-1]).strip("_")
        with open(os.path.join(RAW, name + ".json"), "w") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        kind = f"liste de {len(data)}" if isinstance(data, list) else f"objet {list(data)[:8]}" if isinstance(data, dict) else type(data).__name__
        print(f"  {status}  {url}  -> {kind}, {len(body)} octets")
        for p, v in zone_fields(data)[:8]:
            print(f"        ZONE? {p} = {v}")
        time.sleep(0.3)


def discover():
    os.makedirs(RAW, exist_ok=True)
    endpoints_from_frontend()
    try_candidates()
    print("\nRéponses enregistrées dans", os.path.normpath(RAW))
    print("Envoyez cette sortie pour que l'import des zones soit écrit.")


if __name__ == "__main__":
    {"discover": discover}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: print(__doc__))()
