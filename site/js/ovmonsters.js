// Fenêtre « Monstres » de l'overlay : monstres de la sous-zone où l'on se trouve
// (déduite des coordonnées lues à l'écran), recherche, et fiche avec taux de drop.
import { DB, loadAll, esc, fmt, norm, itemIcon, sprite, zoneName, clean } from "./data.js";

const main = document.getElementById("ov-main");
const statusEl = document.getElementById("status");
const titleEl = document.getElementById("title");
const bridge = window.grimoire || null;
const RES = ["Neutre", "Terre", "Feu", "Eau", "Air"];

let pos = null, sa = null, lastSup = null;
let view = { kind: "list", q: "", all: false, id: null };
let coordIndex = null;

// --- Position -> sous-zone ------------------------------------------------------------
const supOf = (s) => DB.world.a[DB.world.sa[s]?.a]?.sua;
function subareaAt(p) {
  if (!coordIndex) {
    coordIndex = new Map();
    for (const [id, m] of Object.entries(DB.world.m)) {
      const k = `${m.x},${m.y}`;
      if (!coordIndex.has(k)) coordIndex.set(k, []);
      coordIndex.get(k).push({ id: Number(id), ...m });
    }
  }
  const maps = coordIndex.get(`${p.x},${p.y}`);
  if (!maps) return null;
  // Plusieurs cartes aux mêmes coordonnées (intérieurs, autres continents) : on préfère le
  // continent courant puis l'extérieur.
  maps.sort((a, b) => (supOf(b.sa) === lastSup) - (supOf(a.sa) === lastSup) || (b.o ? 1 : 0) - (a.o ? 1 : 0));
  return maps[0].sa;
}

const zoneMonsters = (s) => (DB.zones?.subareas?.[s] || []).filter((id) => DB.monster.get(id));

// --- Utilitaires --------------------------------------------------------------------
function lvl(m) {
  const g = m.gr || [];
  return g.length ? `niv. ${g[0].l}${g.length > 1 ? "–" + g[g.length - 1].l : ""}` : "";
}
function rate(d) {
  if (d.p == null) return "?";
  const v = d.p >= 1 ? d.p.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : d.p.toLocaleString("fr-FR", { maximumSignificantDigits: 3 });
  return `${v} %`;
}
const drops = (id) => (DB.drops?.monsters?.[id] || []).slice().sort((a, b) => (b.p ?? 0) - (a.p ?? 0));

function setStatus() {
  if (!bridge) { statusEl.innerHTML = `<span class="dot"></span>Mode navigateur`; return; }
  statusEl.innerHTML = pos ? `<span class="dot ok"></span>Position : <b>${pos.x},${pos.y}</b>` : `<span class="dot warn"></span>Position inconnue (lecture des coordonnées)`;
}

// --- Écrans ----------------------------------------------------------------------------
function render() { view.kind === "monster" ? renderMonster() : renderList(); }

function renderList() {
  const inZone = sa != null ? zoneMonsters(sa) : [];
  const hasZones = !!DB.zones;
  titleEl.textContent = sa != null ? zoneName(sa) : "Monstres";
  const q = norm(view.q);
  let list;
  if (q) list = DB.monsters.filter((m) => !m.h && norm(m.n).includes(q));
  else if (inZone.length && !view.all) list = inZone.map((id) => DB.monster.get(id));
  else list = [];
  list = list.slice().sort((a, b) => (a.gr?.[0]?.l ?? 0) - (b.gr?.[0]?.l ?? 0)).slice(0, 120);
  const zoneLine = sa != null
    ? `<div class="ov-zone">📍 <b>${esc(zoneName(sa))}</b>${pos ? ` <span class="ov-muted">(${pos.x},${pos.y})</span>` : ""}</div>`
    : `<div class="ov-zone ov-muted">📍 Zone inconnue${bridge ? " : activez la lecture des coordonnées dans les réglages" : ""}</div>`;
  let hint = "";
  if (!q && !list.length) {
    hint = !hasZones
      ? `<p class="ov-muted">La liste des monstres par zone n'est pas installée (<code>tools/import_starloco_zones.py</code>). Cherchez un monstre par son nom.</p>`
      : sa != null ? `<p class="ov-muted">Aucun monstre connu dans cette zone. Cherchez par nom.</p>` : `<p class="ov-muted">Cherchez un monstre par son nom.</p>`;
  }
  main.innerHTML = `${zoneLine}
    <input type="search" id="q" placeholder="Bouftou, Tofu, Arakne…" value="${esc(view.q)}">
    ${inZone.length && !q ? `<div class="ov-chips"><button class="${view.all ? "" : "on"}" id="c-zone">Cette zone (${inZone.length})</button></div>` : ""}
    ${hint}
    <div class="ov-mlist">${list.map((m) => `<a data-m="${m.id}">${sprite(m.id, "mini")}<span class="nm">${esc(m.n)}<small>${lvl(m)}</small></span>
      <span class="drops">${drops(m.id).slice(0, 3).map((d) => itemIcon(d.i)).join("")}</span></a>`).join("")}</div>`;
  const input = main.querySelector("#q");
  input.addEventListener("input", () => { view.q = input.value; renderList(); const i = main.querySelector("#q"); i.focus(); i.setSelectionRange(view.q.length, view.q.length); });
  main.querySelector("#c-zone")?.addEventListener("click", () => { view.all = false; renderList(); });
  main.querySelectorAll("[data-m]").forEach((a) => a.addEventListener("click", () => { view = { ...view, kind: "monster", id: Number(a.dataset.m) }; render(); }));
}

function renderMonster() {
  const m = DB.monster.get(view.id);
  if (!m) { view.kind = "list"; return render(); }
  titleEl.textContent = m.n;
  const ds = drops(m.id);
  main.innerHTML = `<span class="ov-back" id="back">← ${sa != null && !view.q ? esc(zoneName(sa)) : "liste"}</span>
    <div class="ov-mhead">${sprite(m.id, "big")}<div><div class="n">${esc(m.n)}</div>
      <small>${esc(DB.races[m.b]?.n ?? "")} · ${lvl(m)}</small></div></div>
    <div class="ov-sec">Butin${DB.drops ? "" : ""}</div>
    ${ds.length ? `<table class="ov-tab"><tbody>${ds.map((d) => `<tr><td class="it">${itemIcon(d.i)}<span>${esc(DB.item.get(d.i)?.n ?? "#" + d.i)}</span></td>
      <td class="num">${rate(d)}${d.fix ? ' <small title="Taux fixe">fixe</small>' : ""}</td><td class="num mx" title="Maximum par combat">${d.max ?? "∞"}</td></tr>`).join("")}</tbody></table>
      <small class="ov-muted">Taux : ${esc(DB.drops?.source ?? "")} · dernière colonne : max / combat</small>`
      : `<p class="ov-muted">${DB.drops ? "Aucun butin connu." : "Taux de drop non importés (tools/import_abrak_drops.py)."}</p>`}
    ${DB.zones ? `<div class="ov-sec">Zones</div><p class="ov-zones">${(DB.monsterZones.get(m.id) || []).map((z) => `<span${z === sa ? ' class="here"' : ""}>${esc(clean(DB.world.sa[z]?.n))}</span>`).join("") || '<span class="ov-muted">aucune connue</span>'}</p>` : ""}
    <div class="ov-sec">Grades</div>
    <table class="ov-tab res"><thead><tr><th>Niv.</th>${RES.map((r) => `<th>${r}</th>`).join("")}<th title="Esquive PA / PM">Esq.</th></tr></thead>
      <tbody>${m.gr.map((g) => `<tr><td>${g.l ?? ""}</td>${(g.r || []).slice(0, 5).map((v) => `<td class="${v < 0 ? "neg" : v >= 30 ? "hi" : ""}">${v}%</td>`).join("")}<td>${(g.r || [])[5] ?? ""}/${(g.r || [])[6] ?? ""}</td></tr>`).join("")}</tbody></table>`;
  main.querySelector("#back").onclick = () => { view.kind = "list"; render(); };
}

// --- Démarrage ------------------------------------------------------------------------
await loadAll();
render(); setStatus();

if (bridge) {
  document.getElementById("b-min").hidden = false;
  document.getElementById("b-pin").hidden = false;
  document.getElementById("b-min").onclick = () => bridge.send("hide");
  document.getElementById("b-pin").onclick = () => bridge.send("clickthrough");
  bridge.on("clickthrough", (on) => document.getElementById("b-pin").classList.toggle("on", on));
  bridge.on("pos", (p) => {
    const s = subareaAt(p);
    if (s == null) return; // coordonnées sans carte : erreur de lecture
    pos = p; lastSup = supOf(s);
    const changed = s !== sa; sa = s; setStatus();
    if (changed && view.kind === "list") { view.all = false; render(); }
    else if (view.kind === "list") render();
  });
}
// En navigateur : ?x=..&y=.. pour simuler une position
const qs = new URLSearchParams(location.search);
if (qs.has("x") && qs.has("y")) {
  const p = { x: Number(qs.get("x")), y: Number(qs.get("y")) }, s = subareaAt(p);
  if (s != null) { pos = p; sa = s; lastSup = supOf(s); render(); }
}
