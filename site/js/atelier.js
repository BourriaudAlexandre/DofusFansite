// Atelier : liste d'objets à fabriquer, inventaire des ressources et bilan.
import { DB, esc, fmt, itemLink, jobIcon, jobName, craftLevel, typeName, toast } from "./data.js";

const KEY = "grimoire-retro-atelier-v1";

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.items) return { items: {}, have: {}, prices: {}, expand: {}, ...s };
  } catch (e) { /* état corrompu : on repart de zéro */ }
  return { items: {}, have: {}, prices: {}, expand: {} };
}
export const state = load();
function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
  updateBadge();
}
export function updateBadge() {
  const n = Object.keys(state.items).length;
  document.getElementById("atelier-count").textContent = n ? n : "";
}

export function addToAtelier(id, qty = 1) {
  if (!DB.recipes[id]) return;
  state.items[id] = (state.items[id] || 0) + qty;
  save();
  toast(`${DB.item.get(id)?.n ?? "Objet"} ajouté à l'atelier`);
}

// Besoins totaux. Un ingrédient lui-même fabricable peut être « développé » :
// on remplace alors ses besoins par ceux de sa propre recette.
function computeNeeds() {
  const needs = new Map(); // id -> quantité
  const crafted = new Map(); // ingrédients intermédiaires développés -> quantité
  const add = (id, q, depth) => {
    const r = DB.recipes[id];
    if (depth > 0 && r && state.expand[id]) {
      crafted.set(id, (crafted.get(id) || 0) + q);
      for (const [ing, n] of r.i) add(ing, n * q, depth + 1);
      return;
    }
    if (depth === 0) {
      for (const [ing, n] of r.i) add(ing, n * q, 1);
      return;
    }
    needs.set(id, (needs.get(id) || 0) + q);
  };
  for (const [id, q] of Object.entries(state.items)) {
    if (DB.recipes[id] && q > 0) add(Number(id), q, 0);
  }
  return { needs, crafted };
}

export function renderAtelier(el) {
  const ids = Object.keys(state.items).map(Number);
  if (!ids.length) {
    el.innerHTML = `<div class="page-head"><h1>Atelier</h1><p class="lead">Planifiez vos fabrications et suivez les ressources à réunir.</p></div>
      <div class="panel empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/></svg></div>
      <h2 style="justify-content:center">L'atelier est vide</h2>
      <p>Ouvrez la fiche d'un objet (une <a href="#/objets/chapeaux">coiffe</a>, une <a href="#/objets/capes">cape</a>…)
      et cliquez sur <b>« Ajouter à l'atelier »</b>.</p></div>`;
    return;
  }
  const { needs, crafted } = computeNeeds();
  const rows = [...needs.entries()].sort((a, b) => (DB.item.get(a[0])?.n ?? "").localeCompare(DB.item.get(b[0])?.n ?? ""));

  let totalUnits = 0, haveUnits = 0, buyKamas = 0, missingRes = 0, unpriced = 0;
  for (const [id, q] of rows) {
    const h = Math.min(state.have[id] || 0, q);
    totalUnits += q; haveUnits += h;
    const rest = q - h;
    if (rest > 0) {
      missingRes++;
      if (state.prices[id]) buyKamas += rest * state.prices[id];
      else unpriced++;
    }
  }
  const pct = totalUnits ? Math.round((100 * haveUnits) / totalUnits) : 0;

  const itemRows = ids.map((id) => {
    const it = DB.item.get(id), r = DB.recipes[id];
    return `<tr>
      <td>${itemLink(id)} <span class="badge accent">${esc(typeName(it?.t))}</span></td>
      <td class="lvl">niv. ${it?.l ?? "?"}</td>
      <td class="job-line">${jobIcon(r?.j, "sm")}${esc(jobName(r?.j))} <small>(niv. ${craftLevel(r?.i.length || 0)})</small></td>
      <td class="num"><input type="number" min="0" value="${state.items[id]}" data-qty="${id}"></td>
      <td class="num"><button class="small danger" data-del="${id}" title="Retirer">✕</button></td>
    </tr>`;
  }).join("");

  const resRows = rows.map(([id, q]) => {
    const h = state.have[id] || 0;
    const rest = Math.max(0, q - h);
    const harvest = DB.harvestOf.get(id);
    const craftable = !!DB.recipes[id];
    const where = [];
    if (harvest) where.push(...harvest.map((io) => `<a class="badge green" href="#/ressource/${io}">récolte : ${esc(DB.resources[io].n)}</a>`));
    if (craftable) where.push(`<button class="small" data-expand="${id}" title="Remplacer par les ingrédients de sa recette">fabriquer ⤵</button>`);
    const drops = DB.droppedBy.get(id);
    if (drops) where.push(`<span class="badge red">drop (${drops.length} monstre${drops.length > 1 ? "s" : ""})</span>`);
    return `<tr class="${rest === 0 ? "done" : ""}">
      <td class="num"><input type="checkbox" data-check="${id}" ${rest === 0 ? "checked" : ""} title="J'ai tout"></td>
      <td><span class="name">${itemLink(id)}</span><br><small>${esc(typeName(DB.item.get(id)?.t))}</small></td>
      <td class="num qty">${fmt(q)}</td>
      <td class="num"><input type="number" min="0" value="${h}" data-have="${id}"></td>
      <td class="num">${rest ? `<b>${fmt(rest)}</b>` : "✔"}</td>
      <td class="num"><input type="number" min="0" placeholder="—" value="${state.prices[id] ?? ""}" data-price="${id}" title="Prix unitaire (kamas)"></td>
      <td class="num">${rest && state.prices[id] ? fmt(rest * state.prices[id]) : ""}</td>
      <td>${where.join(" ")}</td>
    </tr>`;
  }).join("");

  const craftedRows = [...crafted.entries()].map(([id, q]) => `<span class="chip" data-collapse="${id}" title="Ne plus fabriquer : l'acheter / l'avoir directement">${esc(DB.item.get(id)?.n)} ×${q} ✕</span>`).join("");

  const toBuy = rows.filter(([id, q]) => q - (state.have[id] || 0) > 0);
  const toHarvest = toBuy.filter(([id]) => DB.harvestOf.get(id));

  const listOf = (list, harvestable) => list.length ? `<ul>${list.map(([id, q]) => {
    const rest = q - (state.have[id] || 0);
    const links = harvestable ? " " + DB.harvestOf.get(id).map((io) => `<a class="badge green" href="#/ressource/${io}">trajets</a>`).join(" ") : "";
    return `<li><span class="qty">${fmt(rest)}×</span> ${itemLink(id)}${state.prices[id] ? ` <small>≈ ${fmt(rest * state.prices[id])} k</small>` : ""}${links}</li>`;
  }).join("")}</ul>` : "";

  el.innerHTML = `
    <div class="page-head"><h1>Atelier</h1><p class="lead">${ids.length} objet${ids.length > 1 ? "s" : ""} à fabriquer · ${rows.length} ressource${rows.length > 1 ? "s" : ""} différente${rows.length > 1 ? "s" : ""}.</p></div>
    <div class="summary">
      <div class="stat"><div class="v">${pct}%</div><div class="k">des ressources réunies (${fmt(haveUnits)} / ${fmt(totalUnits)})</div><div class="progress"><div style="width:${pct}%"></div></div></div>
      <div class="stat"><div class="v">${missingRes}</div><div class="k">ressource${missingRes > 1 ? "s" : ""} manquante${missingRes > 1 ? "s" : ""} sur ${rows.length}</div></div>
      <div class="stat"><div class="v">${fmt(buyKamas)}</div><div class="k">kamas à dépenser${unpriced ? ` <br>(${unpriced} sans prix renseigné)` : ""}</div></div>
      <div class="stat"><div class="v">${toHarvest.length}</div><div class="k">manquante${toHarvest.length > 1 ? "s" : ""} récoltable${toHarvest.length > 1 ? "s" : ""} soi-même</div></div>
    </div>

    <div class="panel">
      <h2>Objets à fabriquer</h2>
      <div style="overflow:auto"><table class="atelier-items"><thead><tr><th>Objet</th><th>Niveau</th><th>Métier</th><th class="num">Quantité</th><th></th></tr></thead>
      <tbody>${itemRows}</tbody></table></div>
      <div class="toolbar" style="margin-top:.8rem">
        <button class="danger" id="clear-all">Vider l'atelier</button>
        <button id="reset-have">Remettre l'inventaire à zéro</button>
        <button id="copy-list">Copier la liste de courses</button>
      </div>
    </div>

    <div class="panel">
      <h2>Ressources nécessaires</h2>
      ${craftedRows ? `<p class="muted">Fabriqués en intermédiaire : ${craftedRows}</p>` : ""}
      <p class="muted">Cochez une ressource quand vous l'avez toute, ou indiquez la quantité possédée.
      Renseignez un prix unitaire pour estimer le coût en kamas de ce qu'il reste à acheter.</p>
      <div style="overflow:auto"><table class="atelier-res">
        <thead><tr><th class="num">✔</th><th>Ressource</th><th class="num">Besoin</th><th class="num">Possédé</th><th class="num">Reste</th><th class="num">Prix/u</th><th class="num">Sous-total</th><th>Obtention</th></tr></thead>
        <tbody>${resRows}</tbody>
      </table></div>
    </div>

    <div class="panel">
      <h2>Bilan : ce qu'il me reste à réunir</h2>
      ${toBuy.length ? `<div class="grid2">
        <div><h3>À récolter soi-même (${toHarvest.length})</h3>${listOf(toHarvest, true) || `<p class="muted">Rien.</p>`}</div>
        <div><h3>À acheter / obtenir (${toBuy.length - toHarvest.length})</h3>${listOf(toBuy.filter(([id]) => !DB.harvestOf.get(id)), false) || `<p class="muted">Rien.</p>`}</div>
      </div>` : `<p>Tout est prêt, il n'y a plus qu'à fabriquer ! 🎉</p>`}
    </div>`;

  const rerender = () => { save(); renderAtelier(el); };
  el.querySelectorAll("[data-qty]").forEach((i) => i.addEventListener("change", () => {
    const v = Math.max(0, parseInt(i.value) || 0);
    if (v === 0) delete state.items[i.dataset.qty]; else state.items[i.dataset.qty] = v;
    rerender();
  }));
  el.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => { delete state.items[b.dataset.del]; rerender(); }));
  el.querySelectorAll("[data-have]").forEach((i) => i.addEventListener("change", () => { state.have[i.dataset.have] = Math.max(0, parseInt(i.value) || 0); rerender(); }));
  el.querySelectorAll("[data-price]").forEach((i) => i.addEventListener("change", () => {
    const v = parseInt(i.value);
    if (v > 0) state.prices[i.dataset.price] = v; else delete state.prices[i.dataset.price];
    rerender();
  }));
  el.querySelectorAll("[data-check]").forEach((c) => c.addEventListener("change", () => {
    const id = Number(c.dataset.check);
    state.have[id] = c.checked ? needs.get(id) : 0;
    rerender();
  }));
  el.querySelectorAll("[data-expand]").forEach((b) => b.addEventListener("click", () => { state.expand[b.dataset.expand] = true; rerender(); }));
  el.querySelectorAll("[data-collapse]").forEach((b) => b.addEventListener("click", () => { delete state.expand[b.dataset.collapse]; rerender(); }));
  el.querySelector("#clear-all").addEventListener("click", () => {
    if (confirm("Vider l'atelier ? (les prix renseignés sont conservés)")) { state.items = {}; state.have = {}; state.expand = {}; rerender(); }
  });
  el.querySelector("#reset-have").addEventListener("click", () => { state.have = {}; rerender(); });
  el.querySelector("#copy-list").addEventListener("click", async () => {
    const txt = toBuy.map(([id, q]) => `${q - (state.have[id] || 0)}x ${DB.item.get(id)?.n}`).join("\n");
    try { await navigator.clipboard.writeText(txt); toast("Liste copiée"); } catch (e) { prompt("Liste de courses :", txt); }
  });
}
