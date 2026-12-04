// Grimoire Retro : routeur et pages de l'encyclopédie.
import { DB, loadAll, CATEGORIES, EQUIP_CATS, typeName, typeCat, jobName, craftLevel,
  norm, esc, fmt, itemLink, itemIcon, jobIcon, monsterLink, sprite, clean } from "./data.js";
import { renderAtelier, addToAtelier, updateBadge, state as atelier } from "./atelier.js";
import { renderResources, renderResource } from "./harvest.js";

const app = document.getElementById("app");
const PAGE = 60;

// --- Recherche globale --------------------------------------------------------

let searchIndex = [];
function buildSearch() {
  searchIndex = [
    ...DB.items.map((it) => ({ k: norm(it.n), h: `#/objet/${it.id}`, n: it.n, s: `${typeName(it.t)} · niv. ${it.l}`, ic: () => itemIcon(it.id) })),
    ...DB.monsters.filter((m) => !m.h).map((m) => ({ k: norm(m.n), h: `#/monstre/${m.id}`, n: m.n, s: "Monstre", ic: () => sprite(m.id, "xs") })),
    ...Object.entries(DB.resources).filter(([, r]) => r.maps).map(([io, r]) => ({ k: norm(r.n), h: `#/ressource/${io}`, n: r.n, s: "Récolte", ic: () => itemIcon(r.i) })),
  ];
}
function setupSearch() {
  const input = document.getElementById("global-search");
  const box = document.getElementById("search-results");
  let sel = 0, results = [];
  const show = () => {
    const q = norm(input.value.trim());
    if (q.length < 2) { box.hidden = true; return; }
    results = searchIndex.filter((e) => e.k.includes(q))
      .sort((a, b) => (a.k.startsWith(q) ? 0 : 1) - (b.k.startsWith(q) ? 0 : 1) || a.k.length - b.k.length)
      .slice(0, 25);
    sel = 0;
    box.innerHTML = results.map((r, i) => `<a href="${r.h}" class="${i === sel ? "sel" : ""}">${r.ic()}<span>${esc(r.n)}</span><small>${esc(r.s)}</small></a>`).join("") || `<div class="empty">Aucun résultat</div>`;
    box.hidden = false;
  };
  input.addEventListener("input", show);
  input.addEventListener("focus", show);
  input.addEventListener("keydown", (e) => {
    if (box.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      sel = Math.max(0, Math.min(results.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1)));
      box.querySelectorAll("a").forEach((a, i) => a.classList.toggle("sel", i === sel));
      e.preventDefault();
    } else if (e.key === "Enter" && results[sel]) {
      location.hash = results[sel].h; box.hidden = true; input.blur();
    } else if (e.key === "Escape") { box.hidden = true; }
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("header")) box.hidden = true; });
  box.addEventListener("click", () => { box.hidden = true; input.value = ""; });
}

// --- Composants ---------------------------------------------------------------

function fxList(fx) {
  if (!fx?.length) return "";
  return `<ul class="fx">${fx.map((f) => {
    const cls = f.startsWith("-") ? "neg" : f.startsWith("Dommages") || f.startsWith("Vol ") ? "dmg" : "";
    return `<li class="${cls}">${esc(f)}</li>`;
  }).join("")}</ul>`;
}

function recipeBlock(id) {
  const r = DB.recipes[id];
  if (!r) return "";
  return `<div class="panel"><h2>Recette</h2>
    <p class="muted job-line">${jobIcon(r.j)}${esc(jobName(r.j))} · niveau de métier ${craftLevel(r.i.length)} minimum (${r.i.length} ingrédient${r.i.length > 1 ? "s" : ""})</p>
    ${r.i.map(([ing, q]) => `<div class="recipe-row"><span class="qty">${q}×</span> ${itemLink(ing)}
      <small class="muted">${esc(typeName(DB.item.get(ing)?.t))}</small>
      ${DB.harvestOf.get(ing) ? DB.harvestOf.get(ing).map((io) => `<a class="badge green" href="#/ressource/${io}">récolte</a>`).join(" ") : ""}
      ${DB.recipes[ing] ? `<span class="badge gold">fabricable</span>` : ""}</div>`).join("")}
    <div class="toolbar" style="margin-top:.8rem">
      <input type="number" id="add-qty" min="1" value="1">
      <button class="primary" id="add-atelier">Ajouter à l'atelier</button>
      ${atelier.items[id] ? `<span class="muted">déjà ${atelier.items[id]} dans l'<a href="#/atelier">atelier</a></span>` : ""}
    </div></div>`;
}

function pager(total, page, base) {
  const pages = Math.ceil(total / PAGE);
  if (pages <= 1) return "";
  const link = (p, t) => `<a class="chip ${p === page ? "on" : ""}" href="${base}${base.includes("?") ? "&" : "?"}p=${p}">${t}</a>`;
  const out = [];
  if (page > 1) out.push(link(page - 1, "←"));
  for (let p = Math.max(1, page - 3); p <= Math.min(pages, page + 3); p++) out.push(link(p, p));
  if (page < pages) out.push(link(page + 1, "→"));
  return `<div class="pager">${out.join("")} <small class="muted">${fmt(total)} résultats</small></div>`;
}

// --- Pages --------------------------------------------------------------------

const ICONS = {
  objets: '<path d="M12 2 4 6v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V6z"/><path d="m9 12 2 2 4-4"/>',
  recettes: '<path d="M9 3h6"/><path d="M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7.5 15h9"/>',
  monstres: '<path d="M12 3c-4.4 0-8 3.4-8 7.6 0 2.4 1.2 4.6 3 6V20l2.5-1.5L12 20l2.5-1.5L17 20v-3.4c1.8-1.4 3-3.6 3-6C20 6.4 16.4 3 12 3z"/><circle cx="9" cy="11" r="1.3"/><circle cx="15" cy="11" r="1.3"/>',
  panoplies: '<path d="M20.4 14.5 12 21l-8.4-6.5"/><path d="M20.4 9.5 12 16 3.6 9.5 12 3z"/>',
  recolte: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6"/>',
  atelier: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
};
// Illustrations tirées des icônes du client Retro (data/icons/<type>_<gfx>.webp)
export const ART = {
  objets: "9_47",       // Gelano
  recettes: "job_11",   // métier de forgeron
  monstres: null,       // sprite du Bouftou
  panoplies: "17_44",   // Cape Bouffante
  recolte: "38_17",     // Bois de Frêne
  atelier: "job_34",    // Bricoleur
};
const art = (k, cls = "") => k === "monstres"
  ? `<img class="art ${cls}" src="data/sprites/1566.webp" alt="" decoding="async">`
  : `<img class="art ${cls}" src="data/icons/${ART[k]}.webp" alt="" decoding="async">`;
const CAT_ART = { chapeaux: 2411, capes: 2414, amulettes: 2425, anneaux: 2469, ceintures: 2428, bottes: 2422,
  armes: 2416, boucliers: 6986, familiers: 7708, dofus: 737, ressources: 384, consommables: 548, autres: 679 };
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;

// Compteurs animés de la page d'accueil (présentation uniquement).
function countUp(root) {
  const els = root.querySelectorAll("[data-count]");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  els.forEach((el) => {
    const target = Number(el.dataset.count), t0 = performance.now(), dur = 1100;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(Math.round(target * e));
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    el.textContent = "0";
    requestAnimationFrame(step);
  });
}

function home() {
  const nCraft = Object.keys(DB.recipes).length;
  const nRes = Object.values(DB.resources).filter((r) => r.maps).length;
  const nMon = DB.monsters.filter((m) => !m.h).length;
  const nSets = Object.keys(DB.sets).length;
  const nAtelier = Object.keys(atelier.items).length;
  const kpi = (h, v, k) => `<a class="kpi" href="${h}"><span class="v" data-count="${v}">${fmt(v)}</span><span class="k">${k}</span></a>`;
  const tile = (cls, h, t, s, n) => `<a class="tile ${cls}" href="${h}"><span class="ico art-ico">${art(cls)}</span>
    <span class="body"><span class="t">${t}<span class="arrow">→</span></span><span class="s">${s}</span></span><span class="n">${n}</span></a>`;
  app.innerHTML = `
    <section class="hero">
      <div class="orb"></div>
      <div class="hero-dofus" aria-hidden="true">${["23_1", "23_2", "23_3", "23_6", "23_4"].map((g, i) => `<img src="data/icons/${g}.webp" alt="" style="--i:${i}">`).join("")}</div>
      <span class="eyebrow"><i>1.29</i> Encyclopédie &amp; outils Dofus Retro</span>
      <h1>Tout le savoir de <span class="grad-text">Dofus Retro</span>, au bout des doigts.</h1>
      <p class="lead">Objets, recettes, monstres, panoplies et trajets de récolte optimisés, extraits directement des fichiers officiels du client Retro.</p>
      <div class="hero-cta">
        <a class="btn primary" href="#/atelier">${icon("atelier")} Ouvrir l'atelier</a>
        <a class="btn" href="#/ressources">${icon("recolte")} Trajets de récolte</a>
      </div>
      <div class="kpis rise">
        ${kpi("#/objets", DB.items.length, "objets")}
        ${kpi("#/recettes", nCraft, "recettes")}
        ${kpi("#/monstres", nMon, "monstres")}
        ${kpi("#/ressources", nRes, "ressources localisées")}
      </div>
    </section>
    <div class="section-title"><h2>Accès rapides</h2><p>Explorez l'encyclopédie ou planifiez vos fabrications.</p></div>
    <div class="quick rise">
      ${tile("objets", "#/objets", "Objets", "Équipements, armes, ressources et consommables, filtrables par niveau.", `${fmt(DB.items.length)} fiches`)}
      ${tile("recettes", "#/recettes", "Recettes", "Toutes les recettes par métier, avec le niveau requis.", `${fmt(nCraft)} recettes`)}
      ${tile("monstres", "#/monstres", "Monstres", "Grades, niveaux et résistances de chaque créature.", `${fmt(nMon)} monstres`)}
      ${tile("panoplies", "#/panoplies", "Panoplies", "Les ensembles complets et leurs objets fabricables.", `${fmt(nSets)} panoplies`)}
      ${tile("recolte", "#/ressources", "Récolte", "Circuits les plus rentables avec positions exactes sur la carte.", `${nRes} ressources`)}
      ${tile("atelier", "#/atelier", "Atelier", "Listez vos crafts, cochez vos ressources, obtenez le bilan.", nAtelier ? `${nAtelier} objet${nAtelier > 1 ? "s" : ""} en cours` : "Vide pour l'instant")}
    </div>
    <div class="section-title"><h2>Équipements par catégorie</h2></div>
    <div class="chips home-cats">${CATEGORIES.map((c) => `<a class="chip cat-chip" href="#/objets/${c.k}">${itemIcon(CAT_ART[c.k])}${c.n}</a>`).join("")}</div>`;
  countUp(app);
}

function items(cat, params) {
  const q = norm(params.get("q") || "");
  const lmin = Number(params.get("min")) || 1, lmax = Number(params.get("max")) || 200;
  const craft = params.get("craft") === "1";
  const page = Number(params.get("p")) || 1;
  const c = CATEGORIES.find((x) => x.k === cat);
  const typeF = params.get("type");
  let list = DB.items.filter((it) => (!c || c.c.includes(typeCat(it.t))) && it.l >= lmin && it.l <= lmax
    && (!q || norm(it.n).includes(q)) && (!craft || DB.recipes[it.id]) && (!typeF || String(it.t) === typeF));
  list.sort((a, b) => a.l - b.l || a.n.localeCompare(b.n));
  const types = c ? [...new Set(DB.items.filter((it) => c.c.includes(typeCat(it.t))).map((it) => it.t))] : [];
  const base = `#/objets${cat ? "/" + cat : ""}?q=${encodeURIComponent(params.get("q") || "")}&min=${lmin}&max=${lmax}${craft ? "&craft=1" : ""}${typeF ? "&type=" + typeF : ""}`;
  const slice = list.slice((page - 1) * PAGE, page * PAGE);
  app.innerHTML = `
    <div class="page-head"><h1>${c ? c.n : "Tous les objets"}</h1><p class="lead">${fmt(list.length)} objet${list.length > 1 ? "s" : ""} · triés par niveau</p></div>
    <div class="chips"><a class="chip ${!c ? "on" : ""}" href="#/objets">Tous</a>${CATEGORIES.map((x) => `<a class="chip ${x.k === cat ? "on" : ""}" href="#/objets/${x.k}">${x.n}</a>`).join("")}</div>
    ${types.length > 1 ? `<div class="chips sub">${types.map((t) => `<a class="chip ${String(t) === typeF ? "on" : ""}" href="#/objets/${cat}?type=${String(t) === typeF ? "" : t}">${esc(typeName(t))}</a>`).join("")}</div>` : ""}
    <form class="toolbar" id="f">
      <input type="search" name="q" placeholder="Filtrer par nom…" value="${esc(params.get("q") || "")}">
      <label>Niveau <input type="number" name="min" value="${lmin}" min="1" max="200"> à <input type="number" name="max" value="${lmax}" min="1" max="200"></label>
      <label><input type="checkbox" name="craft" value="1" ${craft ? "checked" : ""}> fabricables uniquement</label>
      <button class="primary">Filtrer</button>
    </form>
    <div class="panel flush"><table>
      <thead><tr><th>Nom</th><th>Type</th><th class="num">Niveau</th><th>Recette</th></tr></thead>
      <tbody>${slice.map((it) => `<tr><td>${itemLink(it.id)}</td><td><small>${esc(typeName(it.t))}</small></td><td class="num lvl">${it.l}</td>
        <td>${DB.recipes[it.id] ? `<span class="badge gold job-badge">${jobIcon(DB.recipes[it.id].j, "sm")}${esc(jobName(DB.recipes[it.id].j))}</span>` : ""}</td></tr>`).join("")}</tbody>
    </table>${slice.length ? "" : `<p class="empty">Aucun objet.</p>`}</div>
    ${pager(list.length, page, base)}`;
  app.querySelector("#f").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    location.hash = `#/objets${cat ? "/" + cat : ""}?q=${encodeURIComponent(f.get("q"))}&min=${f.get("min")}&max=${f.get("max")}${f.get("craft") ? "&craft=1" : ""}${typeF ? "&type=" + typeF : ""}`;
  });
}

function item(id) {
  const it = DB.item.get(id);
  if (!it) { app.innerHTML = `<p class="empty">Objet introuvable.</p>`; return; }
  const set = it.s != null ? DB.sets[it.s] : null;
  const used = DB.usedin[id] || [];
  const harvest = DB.harvestOf.get(id) || [];
  const drops = DB.droppedBy.get(id) || [];
  const cat = typeCat(it.t);
  app.innerHTML = `
    <a class="back" href="#/objets/${CATEGORIES.find((c) => c.c.includes(cat))?.k ?? ""}">← ${esc(typeName(it.t))}</a>
    <div class="item-head">${itemIcon(it.id, "xl")}<div><h1>${esc(it.n)}</h1>
    <p class="badges"><span class="badge accent">${esc(typeName(it.t))}</span> <span class="badge">Niveau ${it.l}</span>
      ${it.w ? `<span class="badge">${it.w} pods</span>` : ""} ${it.p ? `<span class="badge">prix PNJ ${fmt(it.p)} k</span>` : ""}
      ${set ? `<a class="badge green" href="#/panoplie/${it.s}">${esc(set.n)}</a>` : ""}</p></div></div>
    ${it.d ? `<p class="desc">${esc(it.d)}</p>` : ""}
    <div class="grid2">
      <div>
        ${it.fx || it.e ? `<div class="panel"><h2>${EQUIP_CATS.has(cat) ? "Caractéristiques" : "Effets"}</h2>${fxList(it.fx)}
          ${it.e ? `<p class="muted">${it.e.pa} PA · portée ${it.e.pmin}${it.e.pmax !== it.e.pmin ? " à " + it.e.pmax : ""}${it.e.tcc ? ` · CC 1/${it.e.tcc} (+${it.e.cc})` : ""}${it.e.tec ? ` · EC 1/${it.e.tec}` : ""}</p>` : ""}</div>` : ""}
        ${it.c ? `<div class="panel"><h2>Conditions</h2><p>${esc(it.c)}</p></div>` : ""}
        ${harvest.length ? `<div class="panel"><h2>Récolte</h2>${harvest.map((io) => `<p class="job-line">${jobIcon(DB.resources[io].j)}<a href="#/ressource/${io}">${esc(DB.resources[io].n)}</a> — ${esc(jobName(DB.resources[io].j))}, ${fmt(DB.resources[io].total)} emplacements sur ${fmt(DB.resources[io].maps)} cartes. <a href="#/ressource/${io}">Voir les trajets →</a></p>`).join("")}</div>` : ""}
        ${drops.length ? `<div class="panel"><h2>Lâché par</h2><table><thead><tr><th>Monstre</th><th class="num">Taux</th></tr></thead><tbody>
          ${drops.sort((a, b) => (b.p ?? 0) - (a.p ?? 0)).map((d) => `<tr><td><div class="mon-cell">${sprite(d.m)}<span>${monsterLink(d.m)} <small class="lvl">${lvlRange(d.m)}</small></span></div></td><td class="num">${rate(d)}</td></tr>`).join("")}</tbody></table>
          <p class="muted"><small>Taux de drop : ${esc(DB.drops?.source ?? "import")}</small></p></div>` : ""}
      </div>
      <div>
        ${recipeBlock(id)}
        ${used.length ? `<div class="panel"><h2>Utilisé dans ${used.length} recette${used.length > 1 ? "s" : ""}</h2>
          <div class="scroll"><table><tbody>${used.map((u) => DB.item.get(u)).filter(Boolean).sort((a, b) => a.l - b.l)
            .map((u) => `<tr><td>${itemLink(u.id)}</td><td><small>${esc(typeName(u.t))}</small></td><td class="num lvl">${u.l}</td>
            <td class="num">${DB.recipes[u.id].i.find(([i]) => i === id)?.[1]}×</td></tr>`).join("")}</tbody></table></div></div>` : ""}
        ${set ? `<div class="panel"><h2>${esc(set.n)}</h2><div class="set-items">${set.i.map((i) => itemLink(i)).join("")}</div></div>` : ""}
      </div>
    </div>`;
  const btn = app.querySelector("#add-atelier");
  if (btn) btn.addEventListener("click", () => { addToAtelier(id, Math.max(1, parseInt(app.querySelector("#add-qty").value) || 1)); item(id); });
}

function recipes(params) {
  const job = params.get("job");
  const q = norm(params.get("q") || "");
  const page = Number(params.get("p")) || 1;
  const jobsWith = [...new Set(Object.values(DB.recipes).map((r) => r.j).filter((j) => j != null))].sort((a, b) => jobName(a).localeCompare(jobName(b)));
  let list = Object.entries(DB.recipes).map(([id, r]) => ({ it: DB.item.get(Number(id)), r }))
    .filter(({ it, r }) => it && (!job || String(r.j) === job) && (!q || norm(it.n).includes(q)));
  list.sort((a, b) => a.it.l - b.it.l || a.it.n.localeCompare(b.it.n));
  const slice = list.slice((page - 1) * PAGE, page * PAGE);
  app.innerHTML = `
    <div class="page-head"><h1>Recettes</h1><p class="lead">${fmt(list.length)} recette${list.length > 1 ? "s" : ""}${job ? ` de ${esc(jobName(Number(job)))}` : ""} · ajoutez-les à l'atelier pour calculer vos besoins.</p></div>
    <div class="chips"><a class="chip ${!job ? "on" : ""}" href="#/recettes">Tous les métiers</a>${jobsWith.map((j) => `<a class="chip job-chip ${String(j) === job ? "on" : ""}" href="#/recettes?job=${j}">${jobIcon(j)}${esc(jobName(j))}</a>`).join("")}</div>
    <form class="toolbar" id="f"><input type="search" name="q" placeholder="Filtrer par nom…" value="${esc(params.get("q") || "")}"><button class="primary">Filtrer</button></form>
    <div class="panel flush"><table class="stack recipes-table">
      <thead><tr><th>Objet</th><th class="num">Niv.</th><th>Métier</th><th>Ingrédients</th><th></th></tr></thead>
      <tbody>${slice.map(({ it, r }) => `<tr><td class="c-name">${itemLink(it.id)}<br><small class="muted">${esc(typeName(it.t))}</small></td><td class="num lvl c-lvl">${it.l}</td>
        <td class="c-job"><small class="job-line">${jobIcon(r.j, "sm")}${esc(jobName(r.j))}<span class="sep"> · </span><br>niv. ${craftLevel(r.i.length)}</small></td>
        <td class="c-ing"><small>${r.i.map(([i, n]) => `${n}× ${itemLink(i)}`).join(", ")}</small></td>
        <td class="c-act"><button class="small" data-add="${it.id}" title="Ajouter à l'atelier">+ atelier</button></td></tr>`).join("")}</tbody>
    </table></div>
    ${pager(list.length, page, `#/recettes?q=${encodeURIComponent(params.get("q") || "")}${job ? "&job=" + job : ""}`)}`;
  app.querySelector("#f").addEventListener("submit", (e) => {
    e.preventDefault();
    location.hash = `#/recettes?q=${encodeURIComponent(new FormData(e.target).get("q"))}${job ? "&job=" + job : ""}`;
  });
  app.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => addToAtelier(Number(b.dataset.add))));
}

function monsters(params) {
  const race = params.get("race");
  const q = norm(params.get("q") || "");
  const page = Number(params.get("p")) || 1;
  let list = DB.monsters.filter((m) => !m.h && (!race || String(m.b) === race) && (!q || norm(m.n).includes(q)));
  list.sort((a, b) => (a.gr[0]?.l ?? 0) - (b.gr[0]?.l ?? 0) || a.n.localeCompare(b.n));
  const racesUsed = [...new Set(DB.monsters.filter((m) => !m.h).map((m) => m.b))].filter((r) => DB.races[r]).sort((a, b) => DB.races[a].n.localeCompare(DB.races[b].n));
  const slice = list.slice((page - 1) * PAGE, page * PAGE);
  app.innerHTML = `
    <div class="page-head"><h1>Monstres</h1><p class="lead">${fmt(list.length)} monstre${list.length > 1 ? "s" : ""}${race && DB.races[race] ? ` · famille ${esc(DB.races[race].n)}` : ""} · triés par niveau.</p></div>
    <form class="toolbar" id="f">
      <input type="search" name="q" placeholder="Filtrer par nom…" value="${esc(params.get("q") || "")}">
      <select name="race"><option value="">Toutes les familles</option>${racesUsed.map((r) => `<option value="${r}" ${String(r) === race ? "selected" : ""}>${esc(DB.races[r].n)}</option>`).join("")}</select>
      <button class="primary">Filtrer</button>
    </form>
    <div class="panel flush"><table>
      <thead><tr><th>Monstre</th><th>Famille</th><th class="num">Niveaux</th>${DB.drops ? "<th class='num'>Drops</th>" : ""}</tr></thead>
      <tbody>${slice.map((m) => `<tr><td><div class="mon-cell">${sprite(m.id)}${monsterLink(m.id)}</div></td><td><small>${esc(DB.races[m.b]?.n ?? "")}</small></td>
        <td class="num lvl">${m.gr.length ? `${m.gr[0].l}${m.gr.length > 1 ? " – " + m.gr[m.gr.length - 1].l : ""}` : ""}</td>
        ${DB.drops ? `<td class="num">${DB.drops.monsters?.[m.id]?.length ?? ""}</td>` : ""}</tr>`).join("")}</tbody>
    </table></div>
    ${pager(list.length, page, `#/monstres?q=${encodeURIComponent(params.get("q") || "")}${race ? "&race=" + race : ""}`)}`;
  app.querySelector("#f").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    location.hash = `#/monstres?q=${encodeURIComponent(f.get("q"))}${f.get("race") ? "&race=" + f.get("race") : ""}`;
  });
}

function rate(d) {
  if (d.p == null) return "?";
  const v = d.p >= 1 ? d.p.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : d.p.toLocaleString("fr-FR", { maximumSignificantDigits: 3 });
  return `${v} %${d.fix ? ' <span class="badge" title="Taux fixe, non influencé par la prospection">fixe</span>' : ""}`;
}
function lvlRange(id) {
  const g = DB.monster.get(id)?.gr || [];
  return g.length ? `niv. ${g[0].l}${g.length > 1 ? "–" + g[g.length - 1].l : ""}` : "";
}

const RES = ["Neutre", "Terre", "Feu", "Eau", "Air", "Esq. PA", "Esq. PM"];
function monster(id) {
  const m = DB.monster.get(id);
  if (!m) { app.innerHTML = `<p class="empty">Monstre introuvable.</p>`; return; }
  const drops = DB.drops?.monsters?.[id] || [];
  app.innerHTML = `
    <a class="back" href="#/monstres">← Monstres</a>
    <div class="mon-head">
      ${sprite(id, "lg")}
      <div><h1>${esc(m.n)}</h1>
      <div class="badges"><span class="badge accent">${esc(DB.races[m.b]?.n ?? "")}</span>${m.gr.length ? `<span class="badge">${lvlRange(id)}</span><span class="badge">${m.gr.length} grade${m.gr.length > 1 ? "s" : ""}</span>` : ""}</div></div>
    </div>
    <div class="grid2">
      <div class="panel"><h2>Grades</h2>
        <div style="overflow:auto"><table class="compact"><thead><tr><th>Grade</th><th class="num">Niv.</th>${RES.map((r) => `<th class="num">${r}</th>`).join("")}</tr></thead>
        <tbody>${m.gr.map((g, i) => `<tr><td>${i + 1}</td><td class="num">${g.l ?? ""}</td>${(g.r || []).map((v, k) => `<td class="num">${v}${k < 5 ? "%" : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
        <p class="muted"><small>Résistances élémentaires en % ; esquives PA / PM.</small></p>
      </div>
      <div class="panel"><h2>Butin</h2>
        ${drops.length ? `<table><thead><tr><th>Objet</th><th class="num">Taux</th><th class="num">Max / combat</th></tr></thead><tbody>
          ${drops.sort((a, b) => (b.p ?? 0) - (a.p ?? 0)).map((d) => `<tr><td>${itemLink(d.i)}</td><td class="num">${rate(d)}</td><td class="num">${d.max ?? "∞"}</td></tr>`).join("")}</tbody></table>
          <p class="muted"><small>Taux de drop : ${esc(DB.drops.source ?? "import")}</small></p>`
          : `<p class="muted">Les fichiers du client Retro ne contiennent pas les drops (ils sont gérés par le serveur).
             Importez les taux d'abrak.fr avec <code>tools/import_abrak_drops.py</code> (voir le README).</p>`}
      </div>
    </div>
    ${zonesPanel(id)}`;
}

// Sous-zones où le monstre apparaît, groupées par zone
function zonesPanel(id) {
  if (!DB.zones) return "";
  const sas = DB.monsterZones.get(id) || [];
  if (!sas.length) return `<div class="panel"><h2>Où le trouver</h2><p class="muted">Aucune zone connue (monstre de donjon, d'événement ou d'invocation ?).</p></div>`;
  const byArea = new Map();
  for (const sa of sas) {
    const a = clean(DB.world.a[DB.world.sa[sa]?.a]?.n);
    if (!byArea.has(a)) byArea.set(a, []);
    byArea.get(a).push(clean(DB.world.sa[sa]?.n));
  }
  return `<div class="panel"><h2>Où le trouver</h2><div class="zone-list">
    ${[...byArea].sort((a, b) => a[0].localeCompare(b[0], "fr")).map(([a, l]) => `<p><b>${esc(a)}</b> — ${l.sort((x, y) => x.localeCompare(y, "fr")).map(esc).join(", ")}</p>`).join("")}</div>
    <p class="muted"><small>Apparitions d'après la base de l'émulateur StarLoco (relevés des serveurs officiels) : indicatif.</small></p></div>`;
}

function sets(params) {
  const q = norm(params.get("q") || "");
  const list = Object.entries(DB.sets).map(([id, s]) => ({ id, ...s, l: Math.max(0, ...s.i.map((i) => DB.item.get(i)?.l ?? 0)) }))
    .filter((s) => !q || norm(s.n).includes(q)).sort((a, b) => a.l - b.l);
  app.innerHTML = `<div class="page-head"><h1>Panoplies</h1><p class="lead">${list.length} panoplie${list.length > 1 ? "s" : ""} · triées par niveau.</p></div>
    <form class="toolbar" id="f"><input type="search" name="q" placeholder="Filtrer…" value="${esc(params.get("q") || "")}"><button class="primary">Filtrer</button></form>
    <div class="cards">${list.map((s) => `<a class="card set-card" href="#/panoplie/${s.id}"><div class="set-icons">${s.i.slice(0, 4).map((i) => itemIcon(i)).join("")}</div><div class="t">${esc(s.n)}</div><div class="s">niveau ${s.l} · ${s.i.length} objets</div></a>`).join("")}</div>
    ${list.length ? "" : `<p class="empty">Aucune panoplie.</p>`}`;
  app.querySelector("#f").addEventListener("submit", (e) => { e.preventDefault(); location.hash = `#/panoplies?q=${encodeURIComponent(new FormData(e.target).get("q"))}`; });
}

// Bonus selon le nombre d'objets portés (wiki abrak.fr)
function setBonus(id) {
  const b = DB.setbonus?.sets?.[id]?.b;
  if (!b?.length) {
    return DB.setbonus ? "" : `<p class="muted">Bonus de panoplie : importez-les depuis le wiki abrak avec <code>tools/import_abrak_sets.py</code> (voir le README).</p>`;
  }
  return `<h2>Bonus de panoplie</h2>
    <div class="set-bonus">${b.map(([nb, fx]) => `<div class="panel bonus-step"><div class="bonus-nb">${nb} objets</div>${fxList(fx)}</div>`).join("")}</div>
    <p class="muted small">Source : wiki.abrak.fr${DB.setbonus.updated ? ` (mise à jour du ${esc(DB.setbonus.updated)})` : ""}.</p>`;
}

function set(id) {
  const s = DB.sets[id];
  if (!s) { app.innerHTML = `<p class="empty">Panoplie introuvable.</p>`; return; }
  const its = s.i.map((i) => DB.item.get(i)).filter(Boolean);
  const nObj = Math.max(its.length, s.i.length);
  const craftable = its.filter((it) => DB.recipes[it.id]);
  app.innerHTML = `<a class="back" href="#/panoplies">← Panoplies</a><h1>${esc(s.n)}</h1>
    <p class="badges"><span class="badge">${nObj} objets</span>${DB.setbonus?.sets?.[id]?.b?.length ? `<span class="badge green">bonus abrak</span>` : ""}${craftable.length ? `<span class="badge gold">${craftable.length} fabricable${craftable.length > 1 ? "s" : ""}</span>` : ""}</p>
    ${craftable.length ? `<p><button class="primary" id="add-all">Ajouter les ${craftable.length} objets fabricables à l'atelier</button></p>` : ""}
    ${setBonus(id)}
    <h2>Objets</h2>
    <div class="cards">${s.i.map((iid) => {
      const it = DB.item.get(iid);
      if (it) return `<div class="panel"><h3 class="big-link">${itemLink(it.id)}</h3><p class="muted">${esc(typeName(it.t))} · niveau ${it.l}</p>${fxList(it.fx)}</div>`;
      const o = DB.setbonus?.sets?.[id]?.o?.find((x) => x.id === iid);
      return o ? `<div class="panel"><h3>${esc(o.n)}</h3><p class="muted">${esc(o.t)} · niveau ${o.l}</p>${fxList(o.fx)}</div>` : "";
    }).join("")}</div>`;
  app.querySelector("#add-all")?.addEventListener("click", () => craftable.forEach((it) => addToAtelier(it.id)));
}

// --- Routeur ------------------------------------------------------------------

function route() {
  const [path, qs] = location.hash.slice(1).split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === (parts[0] === "objet" ? "objets" : parts[0] === "monstre" ? "monstres" : parts[0] === "ressource" ? "ressources" : parts[0] === "panoplie" ? "panoplies" : parts[0])));
  window.scrollTo(0, 0);
  app.classList.remove("page-in");
  void app.offsetWidth; // relance l'animation de fondu
  app.classList.add("page-in");
  switch (parts[0]) {
    case "objets": return items(parts[1], params);
    case "objet": return item(Number(parts[1]));
    case "recettes": return recipes(params);
    case "monstres": return monsters(params);
    case "monstre": return monster(Number(parts[1]));
    case "panoplies": return sets(params);
    case "panoplie": return set(parts[1]);
    case "ressources": return renderResources(app);
    case "ressource": return renderResource(app, parts[1], params);
    case "atelier": return renderAtelier(app);
    default: return home();
  }
}

loadAll().then(() => {
  buildSearch();
  setupSearch();
  updateBadge();
  const v = DB.meta?.lang;
  if (v) document.getElementById("data-version").textContent = `Versions lang : objets ${v.items}, recettes ${v.crafts}, monstres ${v.monsters}, cartes ${v.maps}.`;
  window.addEventListener("hashchange", route);
  route();
}).catch((e) => {
  app.innerHTML = `<div class="panel"><h2>Erreur de chargement</h2><p>${esc(e.message)}</p></div>`;
  console.error(e);
});
