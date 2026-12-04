// Overlay de récolte : version compacte du guide de trajet, pensée pour une petite
// fenêtre au premier plan au-dessus du jeu (appli « Grimoire Overlay ») mais
// utilisable aussi dans un navigateur.
//
// L'appli Windows expose window.grimoire (voir overlay-app/preload.js) :
//   grimoire.on("hotkey", (name) => …)   name = next | prev
//   grimoire.on("pos", ({ x, y }) => …)   coordonnées lues à l'écran (OCR)
//   grimoire.on("ocr", (state) => …)      état de la lecture { enabled, text, ok }
//   grimoire.on("clickthrough", (on) => …)
//   grimoire.send("settings" | "hide" | "clickthrough")
import { DB, loadAll, esc, fmt, norm, itemIcon, jobName, zoneName } from "./data.js";
import { computeRoutes, drawIso } from "./harvest.js";

const KEY = "grimoire-overlay-v1";
const main = document.getElementById("ov-main");
const statusEl = document.getElementById("status");
const titleEl = document.getElementById("title");
const bridge = window.grimoire || null;

let S = { io: null, path: null, step: 0, visited: null, n: 15, gap: 4 };
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { /* état illisible : on repart de zéro */ }
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

let pos = null;          // dernière position lue { x, y }
let ocr = { enabled: false };
let mapCache = new Map();

// --- Utilitaires ----------------------------------------------------------------

const node = (id) => ({ id, ...DB.world.m[id] });
const co = (n) => `${n.x},${n.y}`;
const same = (a, b) => a && b && a.x === b.x && a.y === b.y;

function direction(from, to) {
  if (!from || !to) return "";
  const dx = to.x - from.x, dy = to.y - from.y;
  const parts = [];
  if (dx) parts.push(`${Math.abs(dx)} ${dx > 0 ? "→" : "←"}`);
  if (dy) parts.push(`${Math.abs(dy)} ${dy > 0 ? "↓" : "↑"}`);
  return parts.join(" · ");
}

function resIcon(io) { return itemIcon(DB.resources[io]?.i); }

function setStatus() {
  const parts = [];
  if (bridge) {
    if (!ocr.enabled) parts.push(`<span class="dot"></span>Lecture des coordonnées désactivée`);
    else if (ocr.ok && pos) parts.push(`<span class="dot ok"></span>Position lue : <b>${pos.x},${pos.y}</b>`);
    else parts.push(`<span class="dot warn"></span>Coordonnées non lues${ocr.text ? ` (« ${esc(ocr.text.slice(0, 20))} »)` : ""}`);
  } else {
    parts.push(`<span class="dot"></span>Mode navigateur : ← / → pour changer d'étape`);
  }
  statusEl.innerHTML = parts.join(" ");
}

// --- Écrans ------------------------------------------------------------------------

function pickResource(q = "") {
  titleEl.textContent = "Choisir une ressource";
  const list = Object.entries(DB.resources).filter(([, r]) => r.maps && DB.item.get(r.i))
    .filter(([, r]) => !q || norm(r.n).includes(norm(q)))
    .sort((a, b) => (DB.item.get(a[1].i)?.l ?? 0) - (DB.item.get(b[1].i)?.l ?? 0));
  main.innerHTML = `<input type="search" id="q" placeholder="Érable, Blé, Fer…" value="${esc(q)}">
    <div class="ov-list">${list.map(([io, r]) => `<a data-io="${io}">${resIcon(io)}<span>${esc(r.n)}</span><small>${esc(jobName(r.j))}</small></a>`).join("")}</div>`;
  const input = main.querySelector("#q");
  input.focus();
  input.addEventListener("input", () => { const v = input.value; pickResource(v); const i = main.querySelector("#q"); i.setSelectionRange(v.length, v.length); });
  main.querySelectorAll("[data-io]").forEach((a) => a.addEventListener("click", () => pickRoute(a.dataset.io)));
}

function pickRoute(io) {
  const r = DB.resources[io];
  titleEl.textContent = r.n;
  const { routes } = computeRoutes(io, { maxMaps: S.n, maxGap: S.gap });
  main.innerHTML = `<span class="ov-back" id="back">← ressources</span>
    <div class="ov-res">${resIcon(io)}<div><span class="n">${esc(r.n)}</span><small>${fmt(r.total)} sur ${fmt(r.maps)} cartes</small></div></div>
    <div class="ov-nav"><label class="ov-muted">Cartes <select id="n">${[5, 10, 15, 20, 30].map((v) => `<option ${v === S.n ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label class="ov-muted">Écart <select id="gap">${[1, 2, 3, 4, 6].map((v) => `<option ${v === S.gap ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
    ${routes.map((rt, i) => `<div class="ov-route" data-i="${i}"><b>#${i + 1} · ${esc(zoneName(rt.sa))}</b>
      <small>${rt.total} ressources · ${rt.path.length} cartes · ${rt.steps} déplacements${rt.o ? "" : " · intérieur"}</small></div>`).join("") || `<p class="ov-muted">Aucun trajet.</p>`}`;
  main.querySelector("#back").addEventListener("click", () => pickResource());
  main.querySelector("#n").addEventListener("change", (e) => { S.n = Number(e.target.value); save(); pickRoute(io); });
  main.querySelector("#gap").addEventListener("change", (e) => { S.gap = Number(e.target.value); save(); pickRoute(io); });
  main.querySelectorAll("[data-i]").forEach((d) => d.addEventListener("click", () => {
    const rt = routes[Number(d.dataset.i)];
    start(io, rt.path.map((n) => n.id));
  }));
}

function start(io, path, step = 0) {
  Object.assign(S, { io: String(io), path, step, visited: null });
  save();
  guide();
}

async function mapData(id) {
  if (!mapCache.has(id)) {
    mapCache.set(id, fetch(`data/maps/${id}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return mapCache.get(id);
}

function guide() {
  const r = DB.resources[S.io];
  if (!r || !S.path?.length) return pickResource();
  titleEl.textContent = `${r.n} · ${zoneName(DB.world.m[S.path[0]]?.sa)}`;
  const steps = S.path.map(node);
  if (S.step >= steps.length) {
    main.innerHTML = `<div class="ov-done">${resIcon(S.io)}<h3>Trajet terminé !</h3>
      <p class="ov-muted">${steps.reduce((s, n) => s + (n.r?.[S.io] || 0), 0)} ressources sur ${steps.length} cartes.</p>
      <div class="ov-nav"><button id="again">Recommencer</button><button class="primary" id="other">Autre trajet</button></div></div>`;
    main.querySelector("#again").onclick = () => { S.step = 0; S.visited = null; save(); guide(); };
    main.querySelector("#other").onclick = () => pickRoute(S.io);
    return;
  }
  const t = steps[S.step], next = steps[S.step + 1];
  const here = same(pos, t);
  const dir = pos && !here ? direction(pos, t) : "";
  main.innerHTML = `<span class="ov-back" id="back">← trajets</span>
    <div class="ov-target ${here ? "here" : ""}">
      <div class="lbl">${here ? "Vous y êtes" : "Étape"} ${S.step + 1}/${steps.length}</div>
      <div class="co">${co(t)}</div>
      <div class="dir">${here ? "Récoltez !" : dir || (pos ? "" : "&nbsp;")}</div>
      <div class="cnt">${resIcon(S.io)} ${t.r?.[S.io] || 0} ${esc(r.n)} sur cette carte</div>
    </div>
    <div class="ov-nav"><button id="prev">◀ Préc.</button><button class="primary" id="nxt">Suivante ▶</button></div>
    <div class="ov-next">${next ? `Ensuite : <b>${co(next)}</b> (${direction(t, next)})` : "Dernière carte du trajet"}</div>
    <canvas id="iso" width="640" height="340" title="Position des ressources sur la carte"></canvas>
    <canvas id="mini" width="640" height="260" style="margin-top:6px"></canvas>
    <div class="ov-steps">${steps.map((n, i) => `<span data-s="${i}" class="${i < S.step ? "done" : i === S.step ? "cur" : ""}">${co(n)}</span>`).join("")}</div>
    <div class="ov-help">${bridge ? "<kbd>F8</kbd> précédente · <kbd>F9</kbd> suivante · <kbd>F10</kbd> clic à travers · <kbd>F7</kbd> masquer" : "<kbd>←</kbd> / <kbd>→</kbd> pour changer d'étape"}</div>`;
  main.querySelector("#back").onclick = () => pickRoute(S.io);
  main.querySelector("#prev").onclick = () => go(-1);
  main.querySelector("#nxt").onclick = () => go(1);
  main.querySelectorAll("[data-s]").forEach((s) => (s.onclick = () => { S.step = Number(s.dataset.s); S.visited = null; save(); guide(); }));
  mapData(t.id).then((d) => { const cv = main.querySelector("#iso"); if (d && cv) drawIso(cv, d, Number(S.io)); else cv?.remove(); });
  drawMini(main.querySelector("#mini"), steps);
}

function drawMini(cv, steps) {
  const ctx = cv.getContext("2d");
  const pts = steps.concat(pos ? [pos] : []);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  const W = cv.width, H = cv.height;
  const k = Math.min(W / (x1 - x0 + 1), H / (y1 - y0 + 1));
  const ox = (W - k * (x1 - x0 + 1)) / 2, oy = (H - k * (y1 - y0 + 1)) / 2;
  const P = (p) => [ox + (p.x - x0 + 0.5) * k, oy + (p.y - y0 + 0.5) * k];
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(148,163,184,.12)";
  for (let x = x0; x <= x1 + 1; x++) { ctx.beginPath(); ctx.moveTo(ox + (x - x0) * k, oy); ctx.lineTo(ox + (x - x0) * k, oy + (y1 - y0 + 1) * k); ctx.stroke(); }
  for (let y = y0; y <= y1 + 1; y++) { ctx.beginPath(); ctx.moveTo(ox, oy + (y - y0) * k); ctx.lineTo(ox + (x1 - x0 + 1) * k, oy + (y - y0) * k); ctx.stroke(); }
  ctx.lineWidth = Math.max(2, k * 0.12); ctx.strokeStyle = "rgba(139,92,246,.8)"; ctx.beginPath();
  steps.forEach((p, i) => { const [x, y] = P(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
  steps.forEach((p, i) => {
    const [x, y] = P(p);
    ctx.beginPath(); ctx.arc(x, y, Math.max(5, k * 0.3), 0, 7);
    ctx.fillStyle = i < S.step ? "#475569" : i === S.step ? "#fbbf24" : "#22d3ee"; ctx.fill();
    ctx.fillStyle = "#0a0e1a"; ctx.font = `bold ${Math.max(9, k * 0.3)}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(i + 1, x, y + 0.5);
  });
  if (pos) {
    const [x, y] = P(pos);
    ctx.beginPath(); ctx.arc(x, y, Math.max(7, k * 0.42), 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = "#34d399"; ctx.stroke();
  }
}

function go(d) {
  if (!S.path) return;
  S.step = Math.max(0, Math.min(S.path.length, S.step + d));
  S.visited = null; save(); guide();
}

// --- Position lue à l'écran ------------------------------------------------------
// Arrivé sur la carte de l'étape : « Vous y êtes ». En la quittant, l'étape est
// validée et la suivante s'affiche. Sur une carte plus loin dans le trajet, on y saute.
function onPos(p) {
  const changed = !same(p, pos);
  pos = p; setStatus();
  if (!changed || !S.path || S.step >= S.path.length) return;
  const steps = S.path.map(node);
  const k = steps.findIndex((n, i) => i >= S.step && same(n, p));
  if (k >= 0) { S.step = k; S.visited = k; }
  else if (S.visited === S.step) { S.step++; S.visited = null; }
  save();
  if (main.querySelector(".ov-target") || main.querySelector(".ov-done")) guide();
}

// --- Démarrage ----------------------------------------------------------------------

await loadAll();
const params = new URLSearchParams(location.search);
if (params.get("io") && params.get("path")) {
  start(params.get("io"), params.get("path").split(",").map(Number));
  history.replaceState(null, "", location.pathname);
} else if (S.path) guide();
else pickResource();
setStatus();

document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, select")) return;
  if (e.key === "ArrowRight") go(1);
  if (e.key === "ArrowLeft") go(-1);
});

if (bridge) {
  for (const id of ["b-pin", "b-set", "b-min"]) document.getElementById(id).hidden = false;
  document.getElementById("b-set").onclick = () => bridge.send("settings");
  document.getElementById("b-min").onclick = () => bridge.send("hide");
  document.getElementById("b-pin").onclick = () => bridge.send("clickthrough");
  bridge.on("hotkey", (k) => go(k === "next" ? 1 : -1));
  bridge.on("pos", onPos);
  bridge.on("ocr", (st) => { ocr = st; setStatus(); });
  bridge.on("clickthrough", (on) => document.getElementById("b-pin").classList.toggle("on", on));
}
