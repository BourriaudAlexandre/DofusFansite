// Chargement des données Retro et petites fonctions utilitaires partagées.

export const DB = {};

async function json(name, optional = false) {
  const r = await fetch(`data/${name}`);
  if (!r.ok) {
    if (optional) return null;
    throw new Error(`data/${name} : ${r.status}`);
  }
  return r.json();
}

export async function loadAll() {
  const names = ["items", "types", "sets", "recipes", "usedin", "jobs", "skills",
    "monsters", "races", "resources", "world", "meta"];
  const res = await Promise.all(names.map((n) => json(`${n}.json`)));
  names.forEach((n, i) => (DB[n] = res[i]));
  DB.drops = (await json("drops.json", true)) || null;
  DB.worldmaps = (await json("worldmap.json", true)) || {};
  DB.setbonus = (await json("setbonus.json", true)) || null;
  // Monstres par sous-zone (tools/import_starloco_zones.py), optionnel
  DB.zones = (await json("zones.json", true)) || null;
  // Passages entre cartes intérieures (plan des mines), optionnel
  DB.links = (await json("links.json", true)) || null;
  // Salles des donjons et leurs groupes fixes, optionnel
  DB.dungeons = (await json("dungeons.json", true))?.dungeons || [];

  DB.item = new Map(DB.items.map((it) => [it.id, it]));
  DB.monster = new Map(DB.monsters.map((m) => [m.id, m]));
  // Monstre -> sous-zones où il apparaît
  DB.monsterZones = new Map();
  for (const [sa, ids] of Object.entries(DB.zones?.subareas || {}))
    for (const id of ids) {
      if (!DB.monsterZones.has(id)) DB.monsterZones.set(id, []);
      DB.monsterZones.get(id).push(Number(sa));
    }
  // Objet récolté -> types de ressources (ex. Bois d'Érable -> Érable)
  DB.harvestOf = new Map();
  for (const [io, r] of Object.entries(DB.resources)) {
    if (!r.maps) continue;
    if (!DB.harvestOf.has(r.i)) DB.harvestOf.set(r.i, []);
    DB.harvestOf.get(r.i).push(Number(io));
  }
  // Panoplies du wiki abrak : bonus, et panoplies absentes du client
  if (DB.setbonus) {
    for (const [id, s] of Object.entries(DB.setbonus.sets || {})) {
      if (!DB.sets[id]) DB.sets[id] = { n: s.n, i: s.i, abrak: 1 };
      for (const iid of s.i) {
        const it = DB.item.get(iid);
        if (it && it.s == null) it.s = Number(id);
      }
    }
  }
  // Objet -> monstres qui le lâchent (si un fichier de drops a été importé)
  DB.droppedBy = new Map();
  if (DB.drops) {
    for (const [mid, list] of Object.entries(DB.drops.monsters || {})) {
      for (const d of list) {
        if (!DB.droppedBy.has(d.i)) DB.droppedBy.set(d.i, []);
        DB.droppedBy.get(d.i).push({ ...d, m: Number(mid) });
      }
    }
  }
}

export const CATEGORIES = [
  { k: "chapeaux", n: "Chapeaux", c: [10] },
  { k: "capes", n: "Capes", c: [11] },
  { k: "amulettes", n: "Amulettes", c: [1] },
  { k: "anneaux", n: "Anneaux", c: [3] },
  { k: "ceintures", n: "Ceintures", c: [4] },
  { k: "bottes", n: "Bottes", c: [5] },
  { k: "armes", n: "Armes", c: [2] },
  { k: "boucliers", n: "Boucliers", c: [7] },
  { k: "familiers", n: "Familiers", c: [12] },
  { k: "dofus", n: "Dofus", c: [13] },
  { k: "ressources", n: "Ressources", c: [9] },
  { k: "consommables", n: "Consommables", c: [6, 16, 26] },
  { k: "autres", n: "Autres", c: [8, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25] },
];
export const EQUIP_CATS = new Set([1, 2, 3, 4, 5, 7, 10, 11, 12, 13]);

export const typeName = (t) => DB.types[t]?.n ?? "?";
export const typeCat = (t) => DB.types[t]?.c;
export const jobName = (j) => DB.jobs[j]?.n ?? "—";

// Nombre de cases d'ingrédients -> niveau de métier requis (règle Retro)
export function craftLevel(nIngredients) {
  if (nIngredients <= 2) return 1;
  return { 3: 10, 4: 20, 5: 40, 6: 60, 7: 80, 8: 100 }[nIngredients] ?? 100;
}

export const clean = (n) => String(n ?? "?").replace(/^\/\/+/, "").trim();
export function zoneName(sa) {
  const s = DB.world.sa[sa];
  if (!s) return "?";
  const a = DB.world.a[s.a];
  return a && clean(a.n) !== clean(s.n) ? `${clean(a.n)} — ${clean(s.n)}` : clean(s.n);
}

export const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export const fmt = (n) => Number(n || 0).toLocaleString("fr-FR");

// Icône d'objet rendue depuis le client Retro (clips/items/<type>/<gfx>.swf)
export function itemIcon(id, cls = "") {
  const it = DB.item.get(id);
  if (it?.g == null) return `<span class="ico-it none ${cls}" aria-hidden="true"></span>`;
  return `<img class="ico-it ${cls}" src="data/icons/${it.t}_${it.g}.webp" alt="" loading="lazy" decoding="async">`;
}

export function jobIcon(j, cls = "") {
  const g = DB.jobs[j]?.g;
  return g == null ? "" : `<img class="ico-job ${cls}" src="data/icons/job_${g}.webp" alt="" loading="lazy" decoding="async">`;
}

export function itemLink(id, extra = "") {
  const it = DB.item.get(id);
  if (!it) return `<span class="muted">Objet #${id}</span>`;
  return `<a class="ilink" href="#/objet/${id}">${itemIcon(id)}<span>${esc(it.n)}</span></a>${extra}`;
}

// Vignette du monstre (rendue depuis le sprite du client Retro)
export function sprite(id, cls = "") {
  const m = DB.monster.get(id);
  if (!m?.sp) return `<span class="sprite none ${cls}" aria-hidden="true"></span>`;
  return `<img class="sprite ${cls}" src="data/sprites/${m.sp}.webp" alt="" loading="lazy" decoding="async">`;
}

export function monsterLink(id) {
  const m = DB.monster.get(id);
  return m ? `<a href="#/monstre/${id}">${esc(m.n)}</a>` : `Monstre #${id}`;
}

export function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 1800);
}
