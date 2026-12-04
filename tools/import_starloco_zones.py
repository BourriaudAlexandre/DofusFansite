#!/usr/bin/env python3
"""Monstres par sous-zone (fenêtre Monstres de l'overlay) et plan des mines.

Les fichiers du client Retro ne disent pas où vivent les monstres (le serveur gère les
apparitions). On s'appuie sur la base de l'émulateur libre StarLoco
(github.com/StarLoco/StarLoco, dossier docker/db-init) : sa table `maps` donne, pour chaque
carte, les groupes de monstres possibles (« |idMonstre,grade|… »), relevés sur les serveurs
officiels. C'est une approximation : les apparitions réelles peuvent différer un peu.

    python3 tools/import_starloco_zones.py            # télécharge les fichiers SQL (~72 Mo)
    python3 tools/import_starloco_zones.py DOSSIER    # ou utilise un dossier db-init local

Produit site/data/zones.json :
    {"source": "StarLoco", "subareas": {"<idSousZone>": [idMonstre, …]}}
(monstres triés par nombre de cartes de la sous-zone où ils apparaissent).
La sous-zone de chaque carte vient des fichiers du client (site/data/world.json).

Produit aussi site/data/links.json, les passages entre cartes intérieures (mines,
souterrains) : toutes les salles d'une mine portent les coordonnées de leur entrée, seul
ce graphe permet de dire par quelle sortie aller d'une salle à l'autre. Table
`scripted_cells` (action 0 = téléportation « carte,cellule ») :
    {"source": "StarLoco", "maps": {"<idCarte>": {"w": 15, "h": 17, "l": [[cellule, idCarteDestination, celluleArrivée], …]}}}
Les cartes extérieures n'y figurent qu'avec leurs passages vers l'intérieur (entrées).
Relancez ensuite tools/build_data.py pour produire le détail des salles sans ressource.

Et site/data/dungeons.json, les salles des donjons avec leur groupe de monstres fixe
(table `mobgroups_fix`) : les salles d'un donjon ont toutes les mêmes coordonnées, la
fenêtre Monstres propose donc de choisir la salle.
    {"source": "StarLoco", "dungeons": [{"n": nom, "x": x, "y": y, "rooms": [{"id": carte, "s": "1", "g": [[monstre, nivMin, nivMax], …]}]}]}
"""
import collections, datetime, json, os, re, sys, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "raw", "starloco")
BASE = "https://raw.githubusercontent.com/StarLoco/StarLoco/main/docker/db-init/"
FILES = ["04-game.sql", "05-update_game_16.04.23.sql", "07-update_game_24.04.23.sql",
         "08-update_game_08.05.23.sql"]


def sql_values(s, i):
    """Lit un tuple SQL « (a, 'b', …) » à partir de s[i] == '('. Renvoie (valeurs, fin)."""
    vals, i, n = [], i + 1, len(s)
    while i < n:
        while s[i] in " \n\t":
            i += 1
        if s[i] == "'":
            j, buf = i + 1, []
            while True:
                c = s[j]
                if c == "\\":
                    buf.append(s[j + 1]); j += 2
                elif c == "'" and s[j + 1] == "'":
                    buf.append("'"); j += 2
                elif c == "'":
                    break
                else:
                    buf.append(c); j += 1
            vals.append("".join(buf)); i = j + 1
        else:
            j = i
            while s[j] not in ",)":
                j += 1
            vals.append(s[i:j].strip()); i = j
        while s[i] in " \n\t":
            i += 1
        if s[i] == ")":
            return vals, i + 1
        i += 1  # virgule
    raise ValueError("tuple non terminé")


def monsters_of(field):
    out = []
    for grp in field.split("|"):
        a = grp.split(",")
        if a and a[0].strip().isdigit():
            out.append(int(a[0]))
    return out


def load(folder):
    maps = {}  # id -> (liste monstres, sous-zone StarLoco)
    global SIZES, TELEPORTS
    SIZES, TELEPORTS = {}, {}
    global FIXED
    FIXED = {}
    for name in FILES:
        path = os.path.join(folder, name)
        if not os.path.exists(path):
            print("  absent :", name); continue
        s = open(path, encoding="utf-8", errors="replace").read()
        for m in re.finditer(r"INSERT INTO `maps` VALUES ", s):
            i = m.end()
            while s[i] == "(":
                v, i = sql_values(s, i)
                sa = v[9].split(",")
                maps[int(v[0])] = (monsters_of(v[7]), int(sa[2]) if len(sa) > 2 and sa[2].lstrip("-").isdigit() else None)
                SIZES[int(v[0])] = (int(v[2]), int(v[3]))
                while i < len(s) and s[i] in ", \n":
                    if s[i] == ",":
                        i += 1
                        while s[i] in " \n":
                            i += 1
                        break
                    i += 1
        for m in re.finditer(r"UPDATE `maps` SET (.*?)WHERE[^;]*?`id`\s*=\s*'?(\d+)", s, re.S):
            mon = re.search(r"`monsters`\s*=\s*'([^']*)'", m.group(1))
            if mon:
                old = maps.get(int(m.group(2)), ([], None))
                maps[int(m.group(2))] = (monsters_of(mon.group(1)), old[1])
        for m in re.finditer(r"INSERT INTO `scripted_cells` VALUES \((\d+), (\d+), 0, -?\d+, '(\d+),(\d+)[^']*', '([^']*)'\)", s):
            TELEPORTS[(int(m.group(1)), int(m.group(2)))] = (int(m.group(3)), int(m.group(4)))
        for m in re.finditer(r"INSERT INTO `mobgroups_fix` VALUES \((\d+), (\d+), '([^']*)', '([^']*)', '([^']*)', \d+\)", s):
            FIXED[(int(m.group(1)), int(m.group(2)))] = (m.group(3), m.group(4).strip(), m.group(5).strip())
        print(f"  {name} : {len(maps)} cartes, {len(TELEPORTS)} passages")
    return maps


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else RAW
    if len(sys.argv) <= 1:
        os.makedirs(RAW, exist_ok=True)
        for name in FILES:
            dst = os.path.join(RAW, name)
            if not os.path.exists(dst):
                print("Téléchargement", name)
                urllib.request.urlretrieve(BASE + name, dst)
    maps = load(folder)
    world = json.load(open(os.path.join(ROOT, "site", "data", "world.json")))["m"]
    mons_db = json.load(open(os.path.join(ROOT, "site", "data", "monsters.json")))
    known = {str(m["id"]) for m in mons_db} if isinstance(mons_db, list) else set(mons_db)
    count = collections.defaultdict(collections.Counter)
    for mid, (mons, sl_sa) in maps.items():
        sa = world.get(str(mid), {}).get("sa", sl_sa)
        if sa is None or not mons:
            continue
        for mo in set(mons):
            count[sa][mo] += 1
    subareas = {}
    for sa, c in sorted(count.items()):
        ids = [m for m, _ in c.most_common() if str(m) in known]
        if ids:
            subareas[str(sa)] = ids
    out = {"source": "StarLoco", "imported": datetime.date.today().isoformat(), "subareas": subareas}
    dst = os.path.join(ROOT, "site", "data", "zones.json")
    with open(dst, "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(subareas)} sous-zones avec monstres -> {os.path.normpath(dst)} ({os.path.getsize(dst)//1024} Ko)")

    # Passages vers / entre cartes intérieures
    indoor = lambda i: str(i) in world and not world[str(i)].get("o")
    links = collections.defaultdict(list)
    for (src, cell), (dst_map, dst_cell) in sorted(TELEPORTS.items()):
        if str(dst_map) not in world or str(src) not in world or src == dst_map:
            continue
        if indoor(src) or indoor(dst_map):
            links[src].append([cell, dst_map, dst_cell])
    lmaps = {}
    for mid, l in sorted(links.items()):
        w, h = SIZES.get(mid, (15, 17))
        lmaps[str(mid)] = {"w": w, "h": h, "l": l}
    for mid in {d for l in links.values() for _, d, _ in l}:  # taille des salles sans sortie connue
        if str(mid) not in lmaps:
            w, h = SIZES.get(mid, (15, 17))
            lmaps[str(mid)] = {"w": w, "h": h, "l": []}
    dst = os.path.join(ROOT, "site", "data", "links.json")
    with open(dst, "w") as f:
        json.dump({"source": "StarLoco", "imported": out["imported"], "maps": lmaps}, f, separators=(",", ":"))
    dj = dungeons(world, known)
    dst2 = os.path.join(ROOT, "site", "data", "dungeons.json")
    with open(dst2, "w") as f:
        json.dump({"source": "StarLoco", "imported": out["imported"], "dungeons": dj}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(dj)} donjons -> {os.path.normpath(dst2)} ({os.path.getsize(dst2)//1024} Ko)")
    print(f"{len(lmaps)} cartes avec passages -> {os.path.normpath(dst)} ({os.path.getsize(dst)//1024} Ko)")


def room_key(label):
    """Ordre des salles : numéros d'abord, puis « Boss », puis le reste."""
    m = re.match(r"\d+", label)
    if m:
        return (0, int(m.group()), label)
    return (1 if label.lower().startswith("boss") else 2, 0, label)


def dungeons(world, known):
    by = collections.defaultdict(dict)  # donjon -> carte -> salle
    for (mid, _cell), (data, name, label) in sorted(FIXED.items()):
        if not name or str(mid) not in world:
            continue
        g = []
        for part in data.split(";"):
            a = part.split(",")
            if len(a) >= 3 and a[0].isdigit() and a[0] in known:
                g.append([int(a[0]), int(a[1]), int(a[2])])
        if not g:
            continue
        room = by[name].setdefault(mid, {"id": mid, "s": label, "g": []})
        room["g"] += g
    out = []
    for name, rooms in sorted(by.items()):
        rooms = sorted(rooms.values(), key=lambda r: room_key(r["s"]))
        # un donjon d'une seule salle « 0 » : maison, mini-mine… on l'ignore
        if len(rooms) < 2 and not rooms[0]["s"].lower().startswith("boss"):
            continue
        xy = collections.Counter((world[str(r["id"])]["x"], world[str(r["id"])]["y"]) for r in rooms)
        (x, y), _ = xy.most_common(1)[0]
        out.append({"n": name, "x": x, "y": y, "rooms": rooms})
    return out


if __name__ == "__main__":
    main()
