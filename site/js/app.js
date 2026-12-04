// Grimoire Retro : routeur et pages de l'encyclopédie.
import { DB, loadAll, CATEGORIES, EQUIP_CATS, typeName, typeCat, jobName, craftLevel,
  norm, esc, fmt, itemLink, monsterLink } from "./data.js";
import { renderAtelier, addToAtelier, updateBadge, state as atelier } from "./atelier.js";
import { renderResources, renderResource } from "./harvest.js";

const app = document.getElementById("app");
const PAGE = 60;

// --- Recherche globale --------------------------------------------------------

let searchIndex = [];
function buildSearch() {
  searchIndex = [
    ...DB.items.map((it) => ({ k: norm(it.n), h: `#/objet/${it.id}`, n: it.n, s: `${typeName(it.t)} · niv. ${it.l}` })),
    ...DB.monsters.filter((m) => !m.h).map((m) => ({ k: norm(m.n), h: `#/monstre/${m.id}`, n: m.n, s: "Monstre" })),
    ...Object.entries(DB.resources).filter(([, r]) => r.maps).map(([io, r]) => ({ k: norm(r.n), h: `#/ressource/${io}`, n: r.n, s: "Récolte" })),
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
    box.innerHTML = results.map((r, i) => `<a href="${r.h}" class="${i === sel ? "sel" : ""}"><span>${esc(r.n)}</span><small>${esc(r.s)}</small></a>`).join("") || `<div class="empty">Aucun résultat</div>`;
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
    <p class="muted">${esc(jobName(r.j))} · niveau de métier ${craftLevel(r.i.length)} minimum (${r.i.length} ingrédient${r.i.length > 1 ? "s" : ""})</p>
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

function home() {
  const nCraft = Object.keys(DB.recipes).length;
  const nRes = Object.values(DB.resources).filter((r) => r.maps).length;
  app.innerHTML = `
    <h1>Bienvenue dans le Grimoire Retro</h1>
    <p class="muted">Encyclopédie et outils pour <b>Dofus Retro (1.29)</b> uniquement. Toutes les données proviennent des fichiers officiels du client Retro.</p>
    <div class="summary">
      <a class="stat" href="#/objets"><div class="v">${fmt(DB.items.length)}</div><div class="k">objets</div></a>
      <a class="stat" href="#/recettes"><div class="v">${fmt(nCraft)}</div><div class="k">recettes</div></a>
      <a class="stat" href="#/monstres"><div class="v">${fmt(DB.monsters.filter((m) => !m.h).length)}</div><div class="k">monstres</div></a>
      <a class="stat" href="#/ressources"><div class="v">${nRes}</div><div class="k">ressources localisées</div></a>
    </div>
    <div class="grid3">
      <div class="panel"><h2>Encyclopédie</h2><p>Équipements (${CATEGORIES.slice(0, 10).map((c) => `<a href="#/objets/${c.k}">${c.n.toLowerCase()}</a>`).join(", ")}), ressources, monstres et panoplies.</p></div>
      <div class="panel"><h2>Atelier</h2><p>Ajoutez des objets à fabriquer, cochez les ressources que vous possédez : le Grimoire fait le bilan de ce qu'il vous reste à acheter ou récolter.</p><p><a href="#/atelier">Ouvrir l'atelier →</a></p></div>
      <div class="panel"><h2>Trajets de récolte</h2><p>Choisissez une ressource (Érable, Fer, Blé…) et obtenez les circuits les plus rentables, avec les positions exactes sur la carte.</p><p><a href="#/ressources">Voir les ressources →</a></p></div>
    </div>`;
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
    <h1>${c ? c.n : "Tous les objets"}</h1>
    <div class="chips"><a class="chip ${!c ? "on" : ""}" href="#/objets">Tous</a>${CATEGORIES.map((x) => `<a class="chip ${x.k === cat ? "on" : ""}" href="#/objets/${x.k}">${x.n}</a>`).join("")}</div>
    ${types.length > 1 ? `<div class="chips">${types.map((t) => `<a class="chip ${String(t) === typeF ? "on" : ""}" href="#/objets/${cat}?type=${String(t) === typeF ? "" : t}">${esc(typeName(t))}</a>`).join("")}</div>` : ""}
    <form class="toolbar" id="f">
      <input type="search" name="q" placeholder="Filtrer par nom…" value="${esc(params.get("q") || "")}">
      <label>Niveau <input type="number" name="min" value="${lmin}" min="1" max="200"> à <input type="number" name="max" value="${lmax}" min="1" max="200"></label>
      <label><input type="checkbox" name="craft" value="1" ${craft ? "checked" : ""}> fabricables uniquement</label>
      <button>Filtrer</button>
    </form>
    <div class="panel" style="padding:0;overflow:auto"><table>
      <thead><tr><th>Nom</th><th>Type</th><th class="num">Niveau</th><th>Recette</th></tr></thead>
      <tbody>${slice.map((it) => `<tr><td>${itemLink(it.id)}</td><td><small>${esc(typeName(it.t))}</small></td><td class="num lvl">${it.l}</td>
        <td>${DB.recipes[it.id] ? `<span class="badge gold">${esc(jobName(DB.recipes[it.id].j))}</span>` : ""}</td></tr>`).join("")}</tbody>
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
    <p><a href="#/objets/${CATEGORIES.find((c) => c.c.includes(cat))?.k ?? ""}">← ${esc(typeName(it.t))}</a></p>
    <h1>${esc(it.n)}</h1>
    <p><span class="badge gold">${esc(typeName(it.t))}</span> <span class="badge">Niveau ${it.l}</span>
      ${it.w ? `<span class="badge">${it.w} pods</span>` : ""} ${it.p ? `<span class="badge">prix PNJ ${fmt(it.p)} k</span>` : ""}
      ${set ? `<a class="badge green" href="#/panoplie/${it.s}">${esc(set.n)}</a>` : ""}</p>
    ${it.d ? `<p class="desc">${esc(it.d)}</p>` : ""}
    <div class="grid2">
      <div>
        ${it.fx || it.e ? `<div class="panel"><h2>${EQUIP_CATS.has(cat) ? "Caractéristiques" : "Effets"}</h2>${fxList(it.fx)}
          ${it.e ? `<p class="muted">${it.e.pa} PA · portée ${it.e.pmin}${it.e.pmax !== it.e.pmin ? " à " + it.e.pmax : ""}${it.e.tcc ? ` · CC 1/${it.e.tcc} (+${it.e.cc})` : ""}${it.e.tec ? ` · EC 1/${it.e.tec}` : ""}</p>` : ""}</div>` : ""}
        ${it.c ? `<div class="panel"><h2>Conditions</h2><p>${esc(it.c)}</p></div>` : ""}
        ${harvest.length ? `<div class="panel"><h2>Récolte</h2>${harvest.map((io) => `<p><a href="#/ressource/${io}">${esc(DB.resources[io].n)}</a> — ${esc(jobName(DB.resources[io].j))}, ${fmt(DB.resources[io].total)} emplacements sur ${fmt(DB.resources[io].maps)} cartes. <a href="#/ressource/${io}">Voir les trajets →</a></p>`).join("")}</div>` : ""}
        ${drops.length ? `<div class="panel"><h2>Lâché par</h2><table><thead><tr><th>Monstre</th><th class="num">Taux</th></tr></thead><tbody>
          ${drops.sort((a, b) => (b.p ?? 0) - (a.p ?? 0)).map((d) => `<tr><td>${monsterLink(d.m)} <small class="lvl">${lvlRange(d.m)}</small></td><td class="num">${rate(d)}</td></tr>`).join("")}</tbody></table>
          <p class="muted"><small>Taux de drop : ${esc(DB.drops?.source ?? "import")}</small></p></div>` : ""}
      </div>
      <div>
        ${recipeBlock(id)}
        ${used.length ? `<div class="panel"><h2>Utilisé dans ${used.length} recette${used.length > 1 ? "s" : ""}</h2>
          <div style="max-height:420px;overflow:auto"><table><tbody>${used.map((u) => DB.item.get(u)).filter(Boolean).sort((a, b) => a.l - b.l)
            .map((u) => `<tr><td>${itemLink(u.id)}</td><td><small>${esc(typeName(u.t))}</small></td><td class="num lvl">${u.l}</td>
            <td class="num">${DB.recipes[u.id].i.find(([i]) => i === id)?.[1]}×</td></tr>`).join("")}</tbody></table></div></div>` : ""}
        ${set ? `<div class="panel"><h2>${esc(set.n)}</h2>${set.i.map((i) => `<div>${itemLink(i)}</div>`).join("")}</div>` : ""}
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
    <h1>Recettes</h1>
    <div class="chips"><a class="chip ${!job ? "on" : ""}" href="#/recettes">Tous les métiers</a>${jobsWith.map((j) => `<a class="chip ${String(j) === job ? "on" : ""}" href="#/recettes?job=${j}">${esc(jobName(j))}</a>`).join("")}</div>
    <form class="toolbar" id="f"><input type="search" name="q" placeholder="Filtrer par nom…" value="${esc(params.get("q") || "")}"><button>Filtrer</button></form>
    <div class="panel" style="padding:0;overflow:auto"><table>
      <thead><tr><th>Objet</th><th class="num">Niv.</th><th>Métier</th><th>Ingrédients</th><th></th></tr></thead>
      <tbody>${slice.map(({ it, r }) => `<tr><td>${itemLink(it.id)}<br><small class="muted">${esc(typeName(it.t))}</small></td><td class="num lvl">${it.l}</td>
        <td><small>${esc(jobName(r.j))}<br>niv. ${craftLevel(r.i.length)}</small></td>
        <td><small>${r.i.map(([i, n]) => `${n}× ${itemLink(i)}`).join(", ")}</small></td>
        <td><button class="small" data-add="${it.id}" title="Ajouter à l'atelier">+ atelier</button></td></tr>`).join("")}</tbody>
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
    <h1>Monstres</h1>
    <form class="toolbar" id="f">
      <input type="search" name="q" placeholder="Filtrer par nom…" value="${esc(params.get("q") || "")}">
      <select name="race"><option value="">Toutes les familles</option>${racesUsed.map((r) => `<option value="${r}" ${String(r) === race ? "selected" : ""}>${esc(DB.races[r].n)}</option>`).join("")}</select>
      <button>Filtrer</button>
    </form>
    <div class="panel" style="padding:0;overflow:auto"><table>
      <thead><tr><th>Monstre</th><th>Famille</th><th class="num">Niveaux</th>${DB.drops ? "<th class='num'>Drops</th>" : ""}</tr></thead>
      <tbody>${slice.map((m) => `<tr><td>${monsterLink(m.id)}</td><td><small>${esc(DB.races[m.b]?.n ?? "")}</small></td>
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
    <p><a href="#/monstres">← Monstres</a></p>
    <h1>${esc(m.n)}</h1>
    <p><span class="badge gold">${esc(DB.races[m.b]?.n ?? "")}</span></p>
    <div class="grid2">
      <div class="panel"><h2>Grades</h2>
        <table><thead><tr><th>Grade</th><th class="num">Niv.</th>${RES.map((r) => `<th class="num">${r}</th>`).join("")}</tr></thead>
        <tbody>${m.gr.map((g, i) => `<tr><td>${i + 1}</td><td class="num">${g.l ?? ""}</td>${(g.r || []).map((v, k) => `<td class="num">${v}${k < 5 ? "%" : ""}</td>`).join("")}</tr>`).join("")}</tbody></table>
        <p class="muted"><small>Résistances élémentaires en % ; esquives PA / PM.</small></p>
      </div>
      <div class="panel"><h2>Butin</h2>
        ${drops.length ? `<table><thead><tr><th>Objet</th><th class="num">Taux</th><th class="num">Max / combat</th></tr></thead><tbody>
          ${drops.sort((a, b) => (b.p ?? 0) - (a.p ?? 0)).map((d) => `<tr><td>${itemLink(d.i)}</td><td class="num">${rate(d)}</td><td class="num">${d.max ?? "∞"}</td></tr>`).join("")}</tbody></table>
          <p class="muted"><small>Taux de drop : ${esc(DB.drops.source ?? "import")}</small></p>`
          : `<p class="muted">Les fichiers du client Retro ne contiennent pas les drops (ils sont gérés par le serveur).
             Importez les taux d'abrak.fr avec <code>tools/import_abrak_drops.py</code> (voir le README).</p>`}
      </div>
    </div>`;
}

function sets(params) {
  const q = norm(params.get("q") || "");
  const list = Object.entries(DB.sets).map(([id, s]) => ({ id, ...s, l: Math.max(0, ...s.i.map((i) => DB.item.get(i)?.l ?? 0)) }))
    .filter((s) => !q || norm(s.n).includes(q)).sort((a, b) => a.l - b.l);
  app.innerHTML = `<h1>Panoplies</h1>
    <form class="toolbar" id="f"><input type="search" name="q" placeholder="Filtrer…" value="${esc(params.get("q") || "")}"><button>Filtrer</button></form>
    <div class="cards">${list.map((s) => `<a class="card" href="#/panoplie/${s.id}"><div class="t">${esc(s.n)}</div><div class="s">niveau ${s.l} · ${s.i.length} objets</div></a>`).join("")}</div>`;
  app.querySelector("#f").addEventListener("submit", (e) => { e.preventDefault(); location.hash = `#/panoplies?q=${encodeURIComponent(new FormData(e.target).get("q"))}`; });
}

function set(id) {
  const s = DB.sets[id];
  if (!s) { app.innerHTML = `<p class="empty">Panoplie introuvable.</p>`; return; }
  const its = s.i.map((i) => DB.item.get(i)).filter(Boolean);
  const craftable = its.filter((it) => DB.recipes[it.id]);
  app.innerHTML = `<p><a href="#/panoplies">← Panoplies</a></p><h1>${esc(s.n)}</h1>
    ${craftable.length ? `<p><button class="primary" id="add-all">Ajouter les ${craftable.length} objets fabricables à l'atelier</button></p>` : ""}
    <div class="cards">${its.map((it) => `<div class="panel"><h3>${itemLink(it.id)}</h3><p class="muted">${esc(typeName(it.t))} · niveau ${it.l}</p>${fxList(it.fx)}</div>`).join("")}</div>`;
  app.querySelector("#add-all")?.addEventListener("click", () => craftable.forEach((it) => addToAtelier(it.id)));
}

// --- Routeur ------------------------------------------------------------------

function route() {
  const [path, qs] = location.hash.slice(1).split("?");
  const params = new URLSearchParams(qs || "");
  const parts = path.split("/").filter(Boolean);
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === (parts[0] === "objet" ? "objets" : parts[0] === "monstre" ? "monstres" : parts[0] === "ressource" ? "ressources" : parts[0] === "panoplie" ? "panoplies" : parts[0])));
  window.scrollTo(0, 0);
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
