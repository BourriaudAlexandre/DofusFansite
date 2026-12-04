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
// Donjon en cours : { i: indice dans DB.dungeons, room: indice de la salle }
const DJ_KEY = "grimoire-dj-v1";
let dj = null;
try { dj = JSON.parse(localStorage.getItem(DJ_KEY) || "null"); } catch { dj = null; }
let djOut = 0;
const saveDj = () => localStorage.setItem(DJ_KEY, JSON.stringify(dj));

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
function render() {
  if (view.kind === "monster") return renderMonster();
  if (view.kind === "djpick") return renderDjPick();
  if (dj && DB.dungeons[dj.i] && !view.q) return renderDungeon();
  renderList();
}

// --- Donjons ----------------------------------------------------------------------------
// Les salles d'un donjon ont toutes les coordonnées de sa carte d'entrée (ou d'une carte
// extérieure) : la position seule ne dit pas si l'on est dedans, ni dans quelle salle.
// On propose donc le donjon quand on est à ses coordonnées, puis on suit les salles.
function dungeonsAt(p) {
  if (!p) return [];
  return DB.dungeons.map((d, i) => [d, i]).filter(([d]) => d.rooms.some((r) => { const m = DB.world.m[r.id]; return m && m.x === p.x && m.y === p.y; })).map(([, i]) => i);
}
function enterDungeon(i, room = 0) { dj = { i, room }; saveDj(); view = { kind: "list", q: "", all: false, id: null }; render(); }
function leaveDungeon() { dj = null; saveDj(); render(); }
const roomName = (r) => (/^\d+$/.test(r.s) ? `Salle ${r.s}` : r.s ? r.s.replace(/^boss$/i, "Boss") : "Salle");

function renderDungeon() {
  const d = DB.dungeons[dj.i];
  dj.room = Math.max(0, Math.min(d.rooms.length - 1, dj.room));
  const room = d.rooms[dj.room];
  titleEl.textContent = d.n;
  // Groupe de la salle : un monstre par ligne, avec le nombre et les niveaux
  const byMon = new Map();
  for (const [id, a, b] of room.g) {
    const e = byMon.get(id) || { id, n: 0, lo: a, hi: b };
    e.n++; e.lo = Math.min(e.lo, a); e.hi = Math.max(e.hi, b); byMon.set(id, e);
  }
  const mons = [...byMon.values()].filter((e) => DB.monster.get(e.id)).sort((p, q) => q.hi - p.hi);
  main.innerHTML = `<div class="ov-zone">🏰 <b>${esc(d.n)}</b> <span class="ov-muted">(${d.x},${d.y})</span></div>
    <div class="ov-djroom"><button id="dj-prev" ${dj.room ? "" : "disabled"}>◀</button>
      <div><b>${esc(roomName(room))}</b><small>${dj.room + 1} / ${d.rooms.length}</small></div>
      <button class="primary" id="dj-next" ${dj.room < d.rooms.length - 1 ? "" : "disabled"}>▶</button></div>
    <div class="ov-chips ov-djchips">${d.rooms.map((r, k) => `<button data-r="${k}" class="${k === dj.room ? "on" : k < dj.room ? "done" : ""}">${esc(/^\d+$/.test(r.s) ? r.s : (r.s || "?").replace(/^boss$/i, "Boss"))}</button>`).join("")}</div>
    <div class="ov-mlist">${mons.map((e) => { const m = DB.monster.get(e.id); return `<a data-m="${m.id}">${sprite(m.id, "mini")}<span class="nm">${esc(m.n)}${e.n > 1 ? ` <b class="ov-x">×${e.n}</b>` : ""}<small>niv. ${e.lo}${e.hi !== e.lo ? "–" + e.hi : ""}</small></span>
      <span class="drops">${drops(m.id).slice(0, 3).map((x) => itemIcon(x.i)).join("")}</span></a>`; }).join("")}</div>
    <p class="ov-muted ov-small">Groupe fixe de la salle (d'après StarLoco). Après chaque combat, passez à la salle suivante (▶).</p>
    <div class="ov-nav"><button id="dj-leave">Quitter le donjon</button></div>`;
  main.querySelector("#dj-prev").onclick = () => { dj.room--; saveDj(); render(); };
  main.querySelector("#dj-next").onclick = () => { dj.room++; saveDj(); render(); };
  main.querySelector("#dj-leave").onclick = leaveDungeon;
  main.querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { dj.room = Number(b.dataset.r); saveDj(); render(); }));
  main.querySelectorAll("[data-m]").forEach((a) => a.addEventListener("click", () => { view = { ...view, kind: "monster", id: Number(a.dataset.m) }; render(); }));
}

function renderDjPick() {
  titleEl.textContent = "Donjons";
  const list = DB.dungeons.map((d, i) => [d, i]).sort((a, b) => a[0].n.localeCompare(b[0].n, "fr"));
  main.innerHTML = `<span class="ov-back" id="back">← monstres</span>
    <div class="ov-mlist">${list.map(([d, i]) => `<a data-dj="${i}"><span class="nm">🏰 ${esc(d.n)}<small>${d.rooms.length} salles · ${d.x},${d.y}</small></span></a>`).join("")}</div>`;
  main.querySelector("#back").onclick = () => { view.kind = "list"; render(); };
  main.querySelectorAll("[data-dj]").forEach((a) => (a.onclick = () => enterDungeon(Number(a.dataset.dj))));
}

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
  const here = dungeonsAt(pos);
  const djBanner = here.length && !q ? `<div class="ov-djhere">🏰 Donjon à ces coordonnées :${here.map((i) => `<button data-enter="${i}">${esc(DB.dungeons[i].n)} — j'y suis</button>`).join("")}</div>` : "";
  main.innerHTML = `${zoneLine}${djBanner}
    <input type="search" id="q" placeholder="Bouftou, Tofu, Arakne…" value="${esc(view.q)}">
    ${inZone.length && !q ? `<div class="ov-chips"><button class="${view.all ? "" : "on"}" id="c-zone">Cette zone (${inZone.length})</button></div>` : ""}
    ${hint}
    ${DB.dungeons.length && !q ? `<p class="ov-small"><a id="dj-pick" class="ov-link2">🏰 Choisir un donjon…</a></p>` : ""}
    <div class="ov-mlist">${list.map((m) => `<a data-m="${m.id}">${sprite(m.id, "mini")}<span class="nm">${esc(m.n)}<small>${lvl(m)}</small></span>
      <span class="drops">${drops(m.id).slice(0, 3).map((d) => itemIcon(d.i)).join("")}</span></a>`).join("")}</div>`;
  const input = main.querySelector("#q");
  input.addEventListener("input", () => { view.q = input.value; renderList(); const i = main.querySelector("#q"); i.focus(); i.setSelectionRange(view.q.length, view.q.length); });
  main.querySelector("#c-zone")?.addEventListener("click", () => { view.all = false; renderList(); });
  main.querySelectorAll("[data-enter]").forEach((b) => (b.onclick = () => enterDungeon(Number(b.dataset.enter))));
  main.querySelector("#dj-pick")?.addEventListener("click", () => { view.kind = "djpick"; render(); });
  main.querySelectorAll("[data-m]").forEach((a) => a.addEventListener("click", () => { view = { ...view, kind: "monster", id: Number(a.dataset.m) }; render(); }));
}

function renderMonster() {
  const m = DB.monster.get(view.id);
  if (!m) { view.kind = "list"; return render(); }
  titleEl.textContent = m.n;
  const ds = drops(m.id);
  main.innerHTML = `<span class="ov-back" id="back">← ${dj && DB.dungeons[dj.i] && !view.q ? esc(roomName(DB.dungeons[dj.i].rooms[dj.room] || {})) : sa != null && !view.q ? esc(zoneName(sa)) : "liste"}</span>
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
    // Sorti du donjon : les coordonnées ne sont plus celles de ses salles
    // (deux lectures de suite, pour ne pas sortir sur une erreur de lecture)
    if (dj && !dungeonsAt(p).includes(dj.i)) { if (++djOut >= 2) { dj = null; djOut = 0; saveDj(); } } else djOut = 0;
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
