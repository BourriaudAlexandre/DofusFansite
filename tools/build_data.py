#!/usr/bin/env python3
"""Construit les fichiers JSON du site à partir des fichiers officiels Dofus Retro.

Entrées :
  raw/lang/*.swf          (tools/fetch_lang.py)
  raw/maps_plain.json     (tools/crack3.py : données de cellules déchiffrées)
  raw/maps_meta.json      (tools/extract_maps.py : largeur / hauteur des cartes)
Sortie : site/data/

Usage : python3 tools/build_data.py raw site/data
"""
import json, os, re, sys, collections

sys.path.insert(0, os.path.dirname(__file__))
from avm1 import load  # noqa: E402
from cells import cells  # noqa: E402


def num(v):
    if isinstance(v, float) and v == int(v):
        return int(v)
    return v


def clean(o):
    if isinstance(o, dict):
        return {str(num(k)): clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [clean(v) for v in o]
    return num(o)


def lang(raw, name):
    return clean(load(os.path.join(raw, "lang", name + ".swf")))


# --- Effets -----------------------------------------------------------------

def fmt_effect(E, s):
    """'64#4#a#1d7+3' -> 'Dommages : 4 à 10 (neutre)'"""
    parts = s.split("#")
    try:
        eid = int(parts[0], 16)
    except ValueError:
        return None
    def p(i):
        if len(parts) > i and parts[i] not in ("", "0"):
            try:
                return int(parts[i], 16)
            except ValueError:
                return parts[i]
        return None
    p1, p2, p3 = p(1), p(2), p(3)
    p4 = parts[4] if len(parts) > 4 else ""
    e = E.get(str(eid))
    if not e:
        return None
    d = e.get("d", "")
    d = re.sub(r"\{~1~2([^}]*)\}", lambda m: m.group(1) if (p1 is not None and p2 is not None) else "", d)
    d = re.sub(r"\{~[^}]*\}", "", d)
    d = d.replace("#1", "" if p1 is None else str(p1))
    d = d.replace("#2", "" if p2 is None else str(p2))
    d = d.replace("#3", "" if p3 is None else str(p3))
    d = d.replace("#4", p4)
    return d.strip()


COND = {"CS": "Force", "CI": "Intelligence", "CA": "Agilité", "CC": "Chance", "CV": "Vitalité",
        "CW": "Sagesse", "Cs": "Force de base", "Ci": "Intelligence de base", "Ca": "Agilité de base",
        "Cc": "Chance de base", "Cv": "Vitalité de base", "Cw": "Sagesse de base", "PL": "Niveau",
        "PK": "Kamas", "PG": "Classe", "PS": "Sexe", "Ps": "Alignement", "Pa": "Grade d'alignement",
        "PP": "Points d'honneur", "Pr": "Spécialisation", "PJ": "Métier", "PM": "Apparence",
        "PX": "Niveau d'abonnement", "PO": "Objet possédé", "MK": "Kamas"}


def fmt_cond(c):
    if not c:
        return None
    out = c
    for k, v in COND.items():
        out = re.sub(rf"\b{k}([<>=!~])", rf"{v} \1 ", out)
    return out.replace("&", " et ").replace("|", " ou ").replace("  ", " ").strip()


# --- Construction -------------------------------------------------------------

def main(raw, out):
    os.makedirs(out, exist_ok=True)
    os.makedirs(os.path.join(out, "maps"), exist_ok=True)

    I = lang(raw, "items")["I"]
    ISTA = lang(raw, "itemstats")["ISTA"]
    IS = lang(raw, "itemsets")["IS"]
    E = lang(raw, "effects")["E"]
    CR = lang(raw, "crafts")["CR"]
    J = lang(raw, "jobs")["J"]
    SK = lang(raw, "skills")["SK"]
    IO = lang(raw, "interactiveobjects")["IO"]
    MO = lang(raw, "monsters")
    MA = lang(raw, "maps")["MA"]

    # Types d'objets ; catégories (I.st) : 1 amulette, 2 arme, ...
    types = {k: {"n": v["n"], "c": v["t"]} for k, v in I["t"].items()}

    # Panoplies
    item_set = {}
    sets = {}
    for sid, s in IS.items():
        sets[sid] = {"n": s["n"], "i": s.get("i", [])}
        for iid in s.get("i", []):
            item_set[str(iid)] = int(sid)

    # Métiers & compétences
    icons = os.path.join(out, "icons")
    has_icon = lambda name: os.path.exists(os.path.join(icons, name + ".webp"))
    jobs = {}
    for k, v in J.items():
        if k == "1":
            continue
        jobs[k] = {"n": v["n"]}
        if v.get("g", -1) > 0 and has_icon(f"job_{v['g']}"):
            jobs[k]["g"] = v["g"]
    craft_skill = {}  # itemId -> skillId
    for sid, s in SK.items():
        for iid in s.get("cl", []):
            craft_skill.setdefault(str(iid), int(sid))

    io_d = IO["d"]
    skills = {}
    for sid, s in SK.items():
        skills[sid] = {"d": s.get("d"), "j": s.get("j"), "io": s.get("io")}
        io = io_d.get(str(s.get("io")))
        if io:
            skills[sid]["ion"] = io["n"]

    # Recettes
    recipes = {}
    for iid, ing in CR.items():
        sk = craft_skill.get(iid)
        r = {"i": [[int(a), int(b)] for a, b in ing]}
        if sk is not None:
            r["s"] = sk
            r["j"] = SK[str(sk)].get("j")
        recipes[iid] = r

    used_in = collections.defaultdict(list)
    for iid, r in recipes.items():
        for a, _ in r["i"]:
            used_in[str(a)].append(int(iid))

    # Objets
    items = []
    for iid, it in I["u"].items():
        o = {"id": int(iid), "n": it["n"], "t": it["t"], "l": it.get("l", 1)}
        if it.get("d"):
            o["d"] = it["d"]
        if it.get("p"):
            o["p"] = it["p"]
        if it.get("w"):
            o["w"] = it["w"]
        c = fmt_cond(it.get("c"))
        if c:
            o["c"] = c
        if iid in ISTA:
            fx = [fmt_effect(E, s) for s in str(ISTA[iid]).split(",") if s]
            fx = [f for f in fx if f]
            if fx:
                o["fx"] = fx
        if isinstance(it.get("e"), list):
            e = it["e"]
            o["e"] = {"cc": e[0], "pa": e[1], "pmin": e[2], "pmax": e[3], "tcc": e[4], "tec": e[5]}
        if iid in item_set:
            o["s"] = item_set[iid]
        # Icône rendue depuis clips/items/<type>/<gfx>.swf (tools/client/swf2svg.py)
        if it.get("g") is not None and has_icon(f"{it['t']}_{it['g']}"):
            o["g"] = it["g"]
        items.append(o)
    items.sort(key=lambda o: o["id"])

    # Monstres
    races = {k: {"n": v["n"]} for k, v in MO["MR"].items()}
    monsters = []
    for mid, m in MO["M"].items():
        grades = []
        for g in range(1, 11):
            gr = m.get(f"g{g}")
            if not gr:
                continue
            grades.append({"l": gr.get("l"), "r": gr.get("r")})
        o = {"id": int(mid), "n": m["n"], "b": m.get("b"), "gr": grades}
        # Vignette rendue depuis le sprite du client (tools/render_sprites.md)
        if m.get("g") is not None and os.path.exists(os.path.join(out, "sprites", f"{m['g']}.webp")):
            o["sp"] = m["g"]
        if m.get("a", -1) != -1:
            o["a"] = m["a"]
        if not m.get("s", True):
            o["h"] = 1  # non recherchable dans le client (invocation, boss scripté...)
        monsters.append(o)
    monsters.sort(key=lambda o: o["id"])

    # Monde : zones et cartes
    superareas = MA["sua"]
    areas = {k: {"n": v["n"], "sua": v.get("sua")} for k, v in MA["a"].items()}
    subareas = {k: {"n": v["n"], "a": v.get("a")} for k, v in MA["sa"].items()}

    meta = json.load(open(os.path.join(raw, "maps_meta.json")))
    plain = json.load(open(os.path.join(raw, "maps_plain.json")))

    # Ressources récoltables : objet interactif (gfx) -> type IO -> compétence -> objet
    gfx2io = {int(k): int(v) for k, v in IO["g"].items()}
    resources = {}
    for ioid, io in io_d.items():
        if io.get("t") != 1:
            continue
        sks = [s for s in io.get("sk", []) if str(s) in SK]
        harvest = [SK[str(s)] for s in sks if SK[str(s)].get("i")]
        if not harvest:
            continue
        resources[ioid] = {"n": io["n"], "j": harvest[0].get("j"), "i": harvest[0].get("i"),
                           "sk": harvest[0].get("d")}

    world = {}
    harvest = collections.defaultdict(list)  # ioId -> [[mapId, count]]
    for mid, m in MA["m"].items():
        if mid not in meta:
            continue
        sa = m.get("sa")
        w = {"x": m.get("x"), "y": m.get("y"), "sa": sa}
        if meta[mid].get("bOutdoor"):
            w["o"] = 1
        world[mid] = w
        p = plain.get(mid)
        if not p:
            continue
        cs = cells(p)
        found = collections.defaultdict(list)
        for idx, c in enumerate(cs):
            if c["inter"] and c["obj2"] in gfx2io:
                io = str(gfx2io[c["obj2"]])
                if io in resources:
                    found[io].append(idx)
        if found:
            w["r"] = {io: len(v) for io, v in found.items()}
            for io, v in found.items():
                harvest[io].append([int(mid), len(v)])
            # Fichier détaillé de la carte pour la mini-map (cellules + ressources)
            mv = "".join(str(c["movement"]) if c["active"] else "x" for c in cs)
            with open(os.path.join(out, "maps", f"{mid}.json"), "w") as f:
                json.dump({"id": int(mid), "w": meta[mid]["width"], "h": meta[mid]["height"],
                           "x": m.get("x"), "y": m.get("y"), "sa": sa, "mv": mv,
                           "r": found}, f, separators=(",", ":"))

    # Salles de passage des mines (sans ressource) : détail pour montrer la sortie à prendre.
    # Graphe des passages : site/data/links.json (tools/import_starloco_zones.py).
    links_path = os.path.join(out, "links.json")
    if os.path.exists(links_path):
        links = json.load(open(links_path))["maps"]
        indoor = lambda i: i in world and not world[i].get("o")
        adj = collections.defaultdict(set)
        for a, v in links.items():
            for _, b, _ in v["l"]:
                if indoor(a) and indoor(str(b)):
                    adj[a].add(str(b)); adj[str(b)].add(a)
        todo = [mid for mid, w in world.items() if w.get("r") and not w.get("o")]
        seen = set(todo)
        while todo:
            a = todo.pop()
            for b in adj[a]:
                if b not in seen:
                    seen.add(b); todo.append(b)
        # Entrées extérieures des mines (cartes d'où part un passage vers une salle)
        seen |= {a for a, v in links.items() if a in world and world[a].get("o") and any(str(b) in seen for _, b, _ in v["l"])}
        extra = 0
        for mid in seen:
            dst = os.path.join(out, "maps", f"{mid}.json")
            if world[mid].get("r") or mid not in plain or mid not in meta:
                continue
            cs = cells(plain[mid])
            mv = "".join(str(c["movement"]) if c["active"] else "x" for c in cs)
            m = MA["m"][mid]
            with open(dst, "w") as f:
                json.dump({"id": int(mid), "w": meta[mid]["width"], "h": meta[mid]["height"],
                           "x": m.get("x"), "y": m.get("y"), "sa": m.get("sa"), "mv": mv, "r": {}}, f, separators=(",", ":"))
            extra += 1
        print(f"salles de passage   {extra:6d}")

    for io in list(resources):
        resources[io]["maps"] = len(harvest.get(io, []))
        resources[io]["total"] = sum(c for _, c in harvest.get(io, []))

    def dump(name, obj):
        with open(os.path.join(out, name), "w") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        print(f"{name:20s} {os.path.getsize(os.path.join(out, name)) // 1024:6d} Ko")

    dump("items.json", items)
    dump("types.json", types)
    dump("sets.json", sets)
    dump("recipes.json", recipes)
    dump("usedin.json", used_in)
    dump("jobs.json", jobs)
    dump("skills.json", skills)
    dump("monsters.json", monsters)
    dump("races.json", races)
    dump("resources.json", resources)
    dump("world.json", {"sua": superareas, "a": areas, "sa": subareas, "m": world})
    dump("meta.json", {"lang": {n: lang(raw, n).get("VERSION") for n in
                                ["items", "crafts", "monsters", "maps"]}})


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "raw", sys.argv[2] if len(sys.argv) > 2 else "site/data")
