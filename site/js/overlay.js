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
import { minePlan, exitTo, exitWords, exitAngle, roomNumbers } from "./mines.js";

const KEY = "grimoire-overlay-v1";
const main = document.getElementById("ov-main");
const statusEl = document.getElementById("status");
const titleEl = document.getElementById("title");
const bridge = window.grimoire || null;

let S = { io: null, path: null, step: 0, visited: null, n: 15, gap: 4 };
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { /* état illisible : on repart de zéro */ }
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

let pos = null;          // dernière position lue { x, y }
let fails = 0;           // lectures ratées d'affilée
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

// « 1 carte à droite · 2 cartes vers le haut » (x croît vers la droite, y vers le bas)
function dirWords(from, to) {
  if (!from || !to) return "";
  const dx = to.x - from.x, dy = to.y - from.y;
  const n = (v) => `${Math.abs(v)} carte${Math.abs(v) > 1 ? "s" : ""}`;
  const parts = [];
  if (dx) parts.push(`${n(dx)} <b>${dx > 0 ? "à droite" : "à gauche"}</b>`);
  if (dy) parts.push(`${n(dy)} <b>${dy > 0 ? "vers le bas" : "vers le haut"}</b>`);
  return parts.join(" · ") || "même carte";
}

// Grosse flèche orientée vers la destination
function arrow(from, to, cls = "") {
  if (!from || !to || (from.x === to.x && from.y === to.y)) return "";
  const deg = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
  return `<svg class="ov-arrow ${cls}" viewBox="0 0 48 48" style="transform:rotate(${deg}deg)"><path d="M6 20h22V9l16 15-16 15V28H6z"/></svg>`;
}

// Flèche orientée selon un angle (radians, 0 = droite, sens horaire comme à l'écran)
function arrowAt(rad, cls = "") {
  if (rad == null) return "";
  return `<svg class="ov-arrow ${cls}" viewBox="0 0 48 48" style="transform:rotate(${rad * 180 / Math.PI}deg)"><path d="M6 20h22V9l16 15-16 15V28H6z"/></svg>`;
}
const isIndoor = (id) => DB.world.m[id] && !DB.world.m[id].o;
// Trajet dans une mine : les salles ont toutes les coordonnées de l'entrée
const isMine = (path) => path.some((id) => isIndoor(id) && DB.links?.maps?.[id]);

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
  if (isMine(S.path)) return guideMine(r, steps);
  const t = steps[S.step], next = steps[S.step + 1], prev = steps[S.step - 1];
  const here = same(pos, t);
  // D'où vient-on ? de la position lue si on la connaît, sinon de l'étape précédente
  const from = pos && !here ? pos : !pos ? prev : null;
  main.innerHTML = `<div class="ov-head"><span class="ov-back" id="back">← trajets</span><span class="ov-muted">Étape ${S.step + 1}/${steps.length}</span></div>
    <div class="ov-card ov-target ${here ? "here" : "focus"}">
      <div class="lbl">${here ? "Vous y êtes" : "Aller à"}</div>
      <div class="ov-row">${here ? `<span class="ov-check">✓</span>` : arrow(from, t)}
        <div><div class="co">${co(t)}</div>
        <div class="dir">${here ? "Récoltez !" : from ? dirWords(from, t) : "Départ du trajet"}</div></div></div>
      <div class="cnt">${resIcon(S.io)} ${t.r?.[S.io] || 0} ${esc(r.n)} sur cette carte</div>
    </div>
    ${next ? `<div class="ov-card ov-nextc ${here ? "focus" : ""}">
      <div class="lbl">Prochaine position</div>
      <div class="ov-row">${arrow(t, next, "sm")}<div><div class="co sm">${co(next)}</div><div class="dir">${dirWords(t, next)}</div></div></div>
    </div>` : `<div class="ov-card ov-nextc"><div class="lbl">Dernière carte du trajet</div></div>`}
    <div class="ov-nav"><button id="prev">◀ Préc.</button><button class="primary" id="nxt">Suivante ▶</button></div>
    <canvas id="mini" title="Schéma du trajet (haut = nord, comme dans le jeu)"></canvas>
    <canvas id="iso" width="640" height="340" title="Position des ressources sur la carte"></canvas>
    <div class="ov-steps">${steps.map((n, i) => `<span data-s="${i}" class="${i < S.step ? "done" : i === S.step ? "cur" : ""}">${co(n)}</span>`).join("")}</div>
    <div class="ov-help">${bridge ? "<kbd>F8</kbd> précédente · <kbd>F9</kbd> suivante · <kbd>F10</kbd> clic à travers · <kbd>F7</kbd> masquer" : "<kbd>←</kbd> / <kbd>→</kbd> pour changer d'étape"}</div>`;
  main.querySelector("#back").onclick = () => pickRoute(S.io);
  main.querySelector("#prev").onclick = () => go(-1);
  main.querySelector("#nxt").onclick = () => go(1);
  main.querySelectorAll("[data-s]").forEach((s) => (s.onclick = () => { S.step = Number(s.dataset.s); S.visited = null; save(); guide(); }));
  mapData(t.id).then((d) => { const cv = main.querySelector("#iso"); if (d && cv) drawIso(cv, d, Number(S.io)); else cv?.remove(); });
  drawMini(main.querySelector("#mini"), steps);
}

// Guide dans une mine : on suit les salles par leur numéro (pas de coordonnées utiles),
// avec la sortie à prendre et le plan de la mine.
function guideMine(r, steps) {
  const ids = S.path, no = roomNumbers(ids);
  titleEl.textContent = `${r.n} · ${zoneName(DB.world.m[ids.find(isIndoor)]?.sa)}`;
  const t = steps[S.step], next = steps[S.step + 1];
  const name = (id) => (no.has(id) ? `Salle ${no.get(id)}` : `Entrée ${co(DB.world.m[id])}`);
  const cnt = (i) => (ids.indexOf(ids[i]) === i ? DB.world.m[ids[i]].r?.[S.io] || 0 : 0);
  const c = cnt(S.step);
  const entrance = !isIndoor(t.id);
  const here = entrance && same(pos, t);
  const exitLine = next ? (exitTo(t.id, next.id) != null ? `sortie <b>${exitWords(t.id, next.id)}</b> (case verte)` : "passage inconnu") : "";
  main.innerHTML = `<div class="ov-head"><span class="ov-back" id="back">← trajets</span><span class="ov-muted">Étape ${S.step + 1}/${steps.length} · mine</span></div>
    <div class="ov-card ov-target ${here || !entrance ? "here" : "focus"}">
      <div class="lbl">${entrance ? (here ? "Entrée de la mine" : "Aller à l'entrée de la mine") : "Vous êtes dans"}</div>
      <div class="ov-row">${entrance && !here ? arrow(pos, t) : `<span class="ov-check">${entrance ? "⌂" : no.get(t.id)}</span>`}
        <div><div class="co">${entrance ? co(t) : name(t.id)}</div>
        <div class="dir">${entrance ? (here ? "Entrez dans la mine" : pos ? dirWords(pos, t) : "Départ du trajet") : c ? "Récoltez !" : ids.indexOf(t.id) < S.step ? "Salle déjà récoltée, continuez" : "Salle de passage"}</div></div></div>
      ${c ? `<div class="cnt">${resIcon(S.io)} ${c} ${esc(r.n)} dans cette salle</div>` : ""}
    </div>
    ${next ? `<div class="ov-card ov-nextc focus">
      <div class="lbl">Ensuite : ${name(next.id)}</div>
      <div class="ov-row">${arrowAt(exitAngle(t.id, next.id), "sm")}<div><div class="dir">${exitLine}</div></div></div>
    </div>` : `<div class="ov-card ov-nextc"><div class="lbl">Dernière salle du trajet</div></div>`}
    <div class="ov-nav"><button id="prev">◀ Préc.</button><button class="primary" id="nxt">Suivante ▶</button></div>
    <div id="plan" title="Plan de la mine : salles numérotées dans l'ordre du trajet">${minePlan(ids, Number(S.io), { current: S.step, compact: true })}</div>
    <canvas id="iso" width="640" height="340" title="Salle actuelle : ressources et sortie à prendre"></canvas>
    <div class="ov-steps">${ids.map((id, i) => `<span data-s="${i}" class="${i < S.step ? "done" : i === S.step ? "cur" : ""}">${no.has(id) ? `S${no.get(id)}` : "E"}</span>`).join("")}</div>
    <div class="ov-help">Dans une mine, les coordonnées ne changent pas : passez à l'étape suivante à chaque changement de salle (${bridge ? "<kbd>F9</kbd>" : "<kbd>→</kbd>"}).</div>`;
  main.querySelector("#back").onclick = () => pickRoute(S.io);
  main.querySelector("#prev").onclick = () => go(-1);
  main.querySelector("#nxt").onclick = () => go(1);
  main.querySelectorAll("[data-s]").forEach((s) => (s.onclick = () => { S.step = Number(s.dataset.s); S.visited = null; save(); guide(); }));
  main.querySelectorAll("#plan [data-id]").forEach((g) => (g.onclick = () => { const k = ids.indexOf(Number(g.dataset.id), S.step); if (k >= 0) { S.step = k; save(); guide(); } }));
  const marks = (DB.links?.maps?.[t.id]?.l || []).map(([cell, to]) => ({ cell, main: next && to === next.id }));
  mapData(t.id).then((d) => { const cv = main.querySelector("#iso"); if (d && cv) drawIso(cv, d, Number(S.io), marks); else cv?.remove(); });
}

addEventListener("resize", () => {
  const cv = main.querySelector("#mini");
  if (cv && S.path && !isMine(S.path)) drawMini(cv, S.path.map(node));
});

// Schéma du trajet : même orientation que la carte du jeu (x vers la droite, y vers le bas).
function drawMini(cv, steps) {
  const pts = steps.concat(pos ? [pos] : []);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  const cols = x1 - x0 + 1, rows = y1 - y0 + 1;
  // Taille : toute la largeur ; hauteur selon la forme du trajet, jusqu'à ~55 % de la fenêtre
  const dpr = window.devicePixelRatio || 1, cssW = cv.clientWidth || main.clientWidth - 20;
  const cssH = Math.round(Math.max(170, Math.min(cssW * rows / cols, innerHeight * 0.55)));
  cv.style.height = cssH + "px"; cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = cssW, H = cssH;
  const k = Math.min(W / cols, H / rows);
  const ox = (W - k * cols) / 2, oy = (H - k * rows) / 2;
  const P = (p) => [ox + (p.x - x0 + 0.5) * k, oy + (p.y - y0 + 0.5) * k];
  ctx.clearRect(0, 0, W, H);
  // Quadrillage des cartes
  ctx.strokeStyle = "rgba(148,163,184,.10)"; ctx.lineWidth = 1;
  for (let x = 0; x <= cols; x++) { ctx.beginPath(); ctx.moveTo(ox + x * k, oy); ctx.lineTo(ox + x * k, oy + rows * k); ctx.stroke(); }
  for (let y = 0; y <= rows; y++) { ctx.beginPath(); ctx.moveTo(ox, oy + y * k); ctx.lineTo(ox + cols * k, oy + y * k); ctx.stroke(); }
  const r = Math.max(7, Math.min(16, k * 0.3));
  const seg = (a, b, color, width, head) => {
    const [ax, ay] = P(a), [bx, by] = P(b);
    const ang = Math.atan2(by - ay, bx - ax), len = Math.hypot(bx - ax, by - ay);
    const ex = bx - Math.cos(ang) * (r + 2), ey = by - Math.sin(ang) * (r + 2);
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.stroke();
    if (head && len > r * 2.2) {
      const hs = Math.max(7, width * 2.6);
      ctx.beginPath(); ctx.moveTo(ex, ey);
      ctx.lineTo(ex - hs * Math.cos(ang - 0.45), ey - hs * Math.sin(ang - 0.45));
      ctx.lineTo(ex - hs * Math.cos(ang + 0.45), ey - hs * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fill();
    }
  };
  for (let i = 1; i < steps.length; i++) {
    if (i - 1 === S.step) continue; // dessiné en dernier, en évidence
    const done = i <= S.step;
    seg(steps[i - 1], steps[i], done ? "rgba(100,116,139,.55)" : "rgba(139,92,246,.75)", Math.max(2, k * 0.07), !done);
  }
  if (pos && !same(pos, steps[S.step])) {
    ctx.setLineDash([5, 4]); seg(pos, steps[S.step], "#34d399", Math.max(2, k * 0.08), true); ctx.setLineDash([]);
  }
  if (steps[S.step + 1]) seg(steps[S.step], steps[S.step + 1], "#fbbf24", Math.max(3.5, k * 0.13), true);
  steps.forEach((p, i) => {
    const [x, y] = P(p);
    ctx.beginPath(); ctx.arc(x, y, i === S.step ? r * 1.25 : r, 0, 7);
    ctx.fillStyle = i < S.step ? "#475569" : i === S.step ? "#fbbf24" : "#22d3ee"; ctx.fill();
    if (i === S.step) { ctx.lineWidth = 3; ctx.strokeStyle = "rgba(251,191,36,.35)"; ctx.beginPath(); ctx.arc(x, y, r * 1.25 + 4, 0, 7); ctx.stroke(); }
    ctx.fillStyle = "#0a0e1a"; ctx.font = `700 ${Math.round(r * 1.05)}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(i + 1, x, y + 0.5);
  });
  if (pos) {
    const [x, y] = P(pos);
    ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = "#34d399"; ctx.stroke();
  }
  // Repère d'orientation
  ctx.fillStyle = "rgba(148,163,184,.6)"; ctx.font = "600 10px system-ui"; ctx.textAlign = "right"; ctx.textBaseline = "top";
  ctx.fillText("↑ haut", W - 4, 4);
}

function go(d) {
  if (!S.path) return;
  S.step = Math.max(0, Math.min(S.path.length, S.step + d));
  S.visited = null; save(); guide();
}

// --- Position lue à l'écran ------------------------------------------------------
// Arrivé sur la carte de l'étape : « Vous y êtes ». En la quittant, l'étape est
// validée et la suivante s'affiche. Sur une carte plus loin dans le trajet, on y saute.
// Coordonnées de cartes existantes sur le continent du trajet : une lecture qui ne
// correspond à aucune carte (erreur d'OCR) est ignorée.
const supOf = (sa) => DB.world.a[DB.world.sa[sa]?.a]?.sua;
let validFor = null, validSet = null;
function validCoords() {
  if (!S.path) return null;
  const sup = supOf(DB.world.m[S.path[0]]?.sa);
  if (validFor !== sup) {
    validFor = sup; validSet = new Set();
    for (const m of Object.values(DB.world.m)) if (supOf(m.sa) === sup) validSet.add(`${m.x},${m.y}`);
  }
  return validSet;
}

function onPos(p) {
  const valid = validCoords();
  if (valid && !valid.has(`${p.x},${p.y}`)) return;
  fails = 0;
  const changed = !same(p, pos);
  pos = p; setStatus();
  if (!changed || !S.path || S.step >= S.path.length) return;
  const steps = S.path.map(node);
  if (isMine(S.path)) { save(); if (main.querySelector(".ov-target")) guide(); return; }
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
  bridge.on("ocr", (st) => {
    ocr = st;
    // Après ~5 lectures ratées, on oublie la position : le guidage repart de l'étape précédente
    if (!st.ok && pos && ++fails >= 5) { pos = null; if (main.querySelector(".ov-target")) guide(); }
    setStatus();
  });
  bridge.on("clickthrough", (on) => document.getElementById("b-pin").classList.toggle("on", on));
}
