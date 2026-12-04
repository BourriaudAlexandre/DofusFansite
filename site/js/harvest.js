// Récolte : liste des ressources, calcul de trajets, carte du monde et vue de carte.
import { DB, esc, fmt, itemLink, itemIcon, jobIcon, jobName, zoneName } from "./data.js";
import { mineOf, mineRoute, minePlan, exitTo, exitWords, roomNumbers } from "./mines.js";

const areaOf = (sa) => DB.world.sa[sa]?.a;
const superOf = (sa) => DB.world.a[areaOf(sa)]?.sua;

export function renderResources(el) {
  const byJob = new Map();
  for (const [io, r] of Object.entries(DB.resources)) {
    if (!r.maps) continue;
    if (!byJob.has(r.j)) byJob.set(r.j, []);
    byJob.get(r.j).push([io, r]);
  }
  const label = (j) => (DB.jobs[j] ? jobName(j) : "Divers");
  const blocks = [...byJob.entries()].sort((a, b) => (DB.jobs[a[0]] ? 0 : 1) - (DB.jobs[b[0]] ? 0 : 1) || label(a[0]).localeCompare(label(b[0]))).map(([j, list]) => `
    <div class="panel job-panel"><h2 class="job-title">${jobIcon(j, "lg")}<span>${esc(label(j))}<small>${list.length} ressource${list.length > 1 ? "s" : ""}</small></span></h2><div class="cards res-cards">
    ${list.sort((a, b) => (DB.item.get(a[1].i)?.l ?? 0) - (DB.item.get(b[1].i)?.l ?? 0)).map(([io, r]) => `
      <a class="card res-card" href="#/ressource/${io}">${itemIcon(r.i, "lg")}<div><div class="t">${esc(r.n)}</div>
      <div class="s">niv. ${DB.item.get(r.i)?.l ?? "?"} · ${fmt(r.total)} sur ${fmt(r.maps)} cartes</div></div></a>`).join("")}
    </div></div>`).join("");
  el.innerHTML = `<div class="page-head res-hero"><div class="res-hero-art" aria-hidden="true">${[303, 289, 312, 421, 1336].map((i) => itemIcon(i)).join("")}</div><h1>Récolte</h1>
    <p class="muted">Choisissez une ressource : le Grimoire calcule les trajets les plus rentables, à partir de la position
    exacte de chaque ressource sur les cartes officielles de Dofus Retro.</p></div>${blocks}`;
}

// --- Calcul des trajets -------------------------------------------------------

const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function pathSteps(p) {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]);
  return s;
}

function twoOpt(p) {
  let improved = true, guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = 1; i < p.length - 2; i++) {
      for (let k = i + 1; k < p.length - 1; k++) {
        const d0 = dist(p[i - 1], p[i]) + dist(p[k], p[k + 1]);
        const d1 = dist(p[i - 1], p[k]) + dist(p[i], p[k + 1]);
        if (d1 < d0) { p.splice(i, k - i + 1, ...p.slice(i, k + 1).reverse()); improved = true; }
      }
    }
  }
  return p;
}

export function computeRoutes(io, { maxMaps = 15, maxGap = 4, count = 6 } = {}) {
  const nodes = [];
  for (const [id, m] of Object.entries(DB.world.m)) {
    const c = m.r?.[io];
    if (!c) continue;
    nodes.push({ id: Number(id), x: m.x, y: m.y, c, sa: m.sa, o: !!m.o, g: `${areaOf(m.sa)}|${m.o ? 1 : 0}` });
  }
  const groups = new Map();
  const candidates = [];
  // Mines : un trajet par mine, de l'entrée extérieure jusqu'aux salles (voir mines.js)
  const mines = new Set();
  for (const n of nodes) {
    const c = !n.o && mineOf(n.id);
    if (c && c.entrances.length) { mines.add(c); continue; }
    if (!groups.has(n.g)) groups.set(n.g, []);
    groups.get(n.g).push(n);
  }
  for (const c of mines) {
    const seq = mineRoute(c, io, maxMaps);
    if (!seq) continue;
    const seen = new Set();
    // Une salle traversée deux fois ne se récolte qu'à la première visite
    const path = seq.map((id) => { const m = DB.world.m[id]; const c = seen.has(id) ? 0 : m.r?.[io] || 0; seen.add(id); return { id, x: m.x, y: m.y, c, sa: m.sa, o: !!m.o }; });
    const total = path.reduce((s, n) => s + n.c, 0);
    const steps = path.length - 1;
    const rich = path.filter((n) => n.c).length;
    candidates.push({ path, total, steps, value: Math.pow(total, 1.5) / Math.sqrt(steps + 1 + rich), sa: path[1].sa, o: false, mine: true });
  }
  for (const list of groups.values()) {
    for (const seed of list) {
      const path = [seed], used = new Set([seed.id]);
      let cur = seed;
      while (path.length < maxMaps) {
        let best = null, bd = Infinity;
        for (const n of list) {
          if (used.has(n.id)) continue;
          // distance au trajet le plus proche (on part du bout courant)
          const d = dist(cur, n);
          const score = d - n.c * 0.15; // légère préférence pour les cartes riches
          if (d <= maxGap && score < bd) { bd = score; best = n; }
        }
        if (!best) break;
        path.push(best); used.add(best.id); cur = best;
      }
      twoOpt(path);
      const total = path.reduce((s, n) => s + n.c, 0);
      const steps = pathSteps(path);
      const moves = steps + 1;
      candidates.push({ path, total, steps, value: Math.pow(total, 1.5) / Math.sqrt(moves + path.length), sa: seed.sa, o: seed.o });
    }
  }
  candidates.sort((a, b) => b.value - a.value);
  const chosen = [];
  for (const c of candidates) {
    const ids = new Set(c.path.map((n) => n.id));
    const overlap = chosen.some((o) => o.path.filter((n) => ids.has(n.id)).length > Math.min(ids.size, o.path.length) * 0.4);
    if (!overlap) chosen.push(c);
    if (chosen.length >= count) break;
  }
  return { routes: chosen, nodes };
}

// --- Vue ressource ------------------------------------------------------------

export function renderResource(el, io, params) {
  const r = DB.resources[io];
  if (!r) { el.innerHTML = `<p class="empty">Ressource inconnue.</p>`; return; }
  const maxMaps = Number(params.get("n")) || 15;
  const maxGap = Number(params.get("gap")) || 4;
  const { routes, nodes } = computeRoutes(io, { maxMaps, maxGap });

  const topZones = new Map();
  for (const n of nodes) topZones.set(n.sa, (topZones.get(n.sa) || 0) + n.c);
  const zones = [...topZones.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);

  el.innerHTML = `
    <p><a href="#/ressources">← Récolte</a></p>
    <div class="item-head">${itemIcon(r.i, "xl")}<div><h1>${esc(r.n)}</h1>
    <p class="job-line">${jobIcon(r.j)}${esc(r.sk || "Récolter")} · métier <b>${esc(jobName(r.j))}</b>
     · donne ${itemLink(r.i)} · <b>${fmt(r.total)}</b> emplacements sur <b>${fmt(r.maps)}</b> cartes</p></div></div>
    <div class="toolbar">
      <label>Cartes par trajet <select id="opt-n">${[5, 10, 15, 20, 30, 40].map((v) => `<option ${v === maxMaps ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label>Écart max entre deux cartes <select id="opt-gap">${[1, 2, 3, 4, 6, 8].map((v) => `<option ${v === maxGap ? "selected" : ""} value="${v}">${v} carte${v > 1 ? "s" : ""}</option>`).join("")}</select></label>
    </div>
    <div class="route-layout">
      <div>
        <div class="panel"><h2>Trajets conseillés</h2>
          <div class="route-list">${routes.map((rt, i) => `
            <div class="route" data-route="${i}">
              <div class="h"><b>#${i + 1} · ${esc(zoneName(rt.sa))}</b><span class="badge gold">${rt.total} ${esc(r.n)}</span></div>
              <div class="steps">${rt.mine ? `Mine · ${rt.path.filter((n) => n.c).length} salles à récolter · ${rt.steps} passages` : `${rt.path.length} cartes · ${rt.steps} déplacements · ${(rt.total / rt.path.length).toFixed(1)} / carte${rt.o ? "" : " · <i>intérieur (mine, souterrain…)</i>"}`}</div>
              <a class="ov-link" target="grimoire-overlay" href="overlay.html?io=${io}&path=${rt.path.map((n) => n.id).join(",")}" title="Suivre ce trajet dans la fenêtre compacte (ou l'appli Grimoire Overlay)">Suivre en overlay ↗</a>
              <div class="steps">${rt.mine
                ? `Entrée <span class="coord">[${rt.path[0].x},${rt.path[0].y}]</span> → ${((no) => rt.path.slice(1).map((n) => `<span class="coord${n.c ? " rich" : ""}">salle ${no.get(n.id)}${n.c ? ` ★${n.c}` : ""}</span>`).join(" → "))(roomNumbers(rt.path.map((n) => n.id)))}`
                : `Départ <span class="coord">[${rt.path[0].x},${rt.path[0].y}]</span> → ${rt.path.slice(1).map((n) => `<span class="coord">[${n.x},${n.y}]</span>`).join(" → ")}`}</div>
            </div>`).join("") || `<p class="empty">Aucun emplacement trouvé.</p>`}
          </div>
        </div>
        <div class="panel"><h2>Meilleures zones</h2>
          <table><tbody>${zones.map(([sa, c]) => `<tr><td>${esc(zoneName(sa))}</td><td class="num">${c}</td></tr>`).join("")}</tbody></table>
        </div>
      </div>
      <div>
        <div class="panel"><h2><span id="wm-h">Carte du monde</span> <small id="wm-title"></small></h2>
          <div id="worldmap" class="wm-box"></div>
          <div class="legend"><span><i style="background:${HEAT_LO}"></i>peu</span><span><i style="background:${HEAT_HI}"></i>beaucoup</span><span><i style="background:#fbbf24"></i>étape du trajet</span><span>Molette : zoom · glisser : déplacer · clic sur une carte : emplacements exacts</span></div>
        </div>
        <div class="panel" id="mapdetail"><h2>Détail de la carte</h2><p class="muted">Sélectionnez une carte sur la carte du monde ou une étape du trajet.</p></div>
      </div>
    </div>`;

  const go = () => { location.hash = `#/ressource/${io}?n=${el.querySelector("#opt-n").value}&gap=${el.querySelector("#opt-gap").value}`; };
  el.querySelector("#opt-n").addEventListener("change", go);
  el.querySelector("#opt-gap").addEventListener("change", go);

  const select = (i) => {
    el.querySelectorAll(".route").forEach((d) => d.classList.toggle("on", Number(d.dataset.route) === i));
    const pick = (id) => showMap(el.querySelector("#mapdetail"), id, io, routes[i]);
    el.querySelector("#worldmap + .legend").style.display = routes[i].mine ? "none" : "";
    el.querySelector("#wm-h").textContent = routes[i].mine ? "Plan de la mine" : "Carte du monde";
    if (routes[i].mine) drawMine(el.querySelector("#worldmap"), el.querySelector("#wm-title"), io, routes[i], pick);
    else drawWorld(el.querySelector("#worldmap"), el.querySelector("#wm-title"), io, nodes, routes[i], pick);
    showMap(el.querySelector("#mapdetail"), routes[i].path[routes[i].mine ? 1 : 0].id, io, routes[i]);
  };
  el.querySelectorAll(".route").forEach((d) => d.addEventListener("click", () => select(Number(d.dataset.route))));
  if (routes.length) select(0);
}

const HEAT_LO = "#22d3ee", HEAT_HI = "#a855f7";
function heat(c, max) {
  const t = Math.min(1, Math.log(1 + c) / Math.log(1 + Math.max(max, 2)));
  const a = [34, 211, 238], b = [168, 85, 247];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
}

function drawWorld(box, title, io, nodes, route, onPick) {
  const first = route.path[0];
  const sua = superOf(first.sa);
  const bg = route.o ? DB.worldmaps?.[sua] : null;
  let cells;
  if (route.o) {
    cells = Object.entries(DB.world.m).filter(([, m]) => m.o && superOf(m.sa) === sua);
    title.textContent = `· ${DB.world.sua[sua] ?? ""}`;
  } else {
    const a = areaOf(first.sa);
    cells = Object.entries(DB.world.m).filter(([, m]) => !m.o && areaOf(m.sa) === a);
    title.textContent = `· ${DB.world.a[a]?.n ?? ""} (intérieur)`;
  }
  const seen = new Map();
  for (const [id, m] of cells) {
    const k = `${m.x},${m.y}`;
    const c = m.r?.[io] || 0;
    if (!seen.has(k) || c > seen.get(k).c) seen.set(k, { id: Number(id), x: m.x, y: m.y, c });
  }
  const list = [...seen.values()];
  const max = Math.max(1, ...list.map((n) => n.c));
  // Cadrage initial : autour du trajet, avec marge
  const xs = route.path.map((n) => n.x), ys = route.path.map((n) => n.y);
  const pad = bg ? 2.5 : 6;
  let vx = Math.min(...xs) - pad, vy = Math.min(...ys) - pad;
  let vw = Math.max(...xs) - Math.min(...xs) + 1 + 2 * pad, vh = Math.max(...ys) - Math.min(...ys) + 1 + 2 * pad;
  // Les cartes Retro sont plus larges que hautes : sur l'image du monde, une case fait cw × ch pixels.
  const sx = bg ? 1 : 1, sy = bg ? bg.ch / bg.cw : 1;
  if (vw < vh / sy * 1.4) { const nw = vh / sy * 1.4; vx -= (nw - vw) / 2; vw = nw; }
  const img = bg ? `<image href="${bg.img}" x="${-bg.ox / bg.cw}" y="${(-bg.oy / bg.ch) * sy}" width="${bg.w / bg.cw}" height="${(bg.h / bg.ch) * sy}" preserveAspectRatio="none"/>` : "";
  const Y = (y) => y * sy;
  const rects = list.filter((n) => bg ? n.c : true).map((n) =>
    `<rect class="cell ${n.c ? "has" : ""}${bg ? " on-map" : ""}" data-id="${n.id}" x="${n.x}" y="${Y(n.y)}" width="1" height="${sy}" style="${n.c ? `fill:${heat(n.c, max)}` : ""}"><title>[${n.x},${n.y}]${n.c ? ` — ${n.c} ${DB.resources[io].n}` : ""}</title></rect>`).join("");
  const pts = route.path.map((n) => `${n.x + 0.5},${Y(n.y + 0.5)}`).join(" ");
  const r = bg ? 0.3 : 0.4;
  const dots = route.path.map((n, i) => `<g class="route-step" data-id="${n.id}"><circle class="route-dot" cx="${n.x + 0.5}" cy="${Y(n.y + 0.5)}" r="${r}"/><text class="route-num" x="${n.x + 0.5}" y="${Y(n.y + 0.5) + 0.02}">${i + 1}</text></g>`).join("");
  box.innerHTML = `<svg class="worldmap${bg ? " has-bg" : ""}" viewBox="${vx} ${Y(vy)} ${vw} ${Y(vh)}" preserveAspectRatio="xMidYMid meet">
    ${img}${rects}<polyline class="route-halo" points="${pts}"/><polyline class="route-line" points="${pts}"/>${dots}</svg>
    <div class="wm-zoom"><button class="small" data-z="0.7" title="Zoomer">+</button><button class="small" data-z="1.4" title="Dézoomer">−</button><button class="small" data-z="0" title="Recentrer sur le trajet">⟲</button></div>`;
  const svg = box.querySelector("svg");
  const init = [vx, Y(vy), vw, Y(vh)];
  let vb = [...init];
  const apply = () => svg.setAttribute("viewBox", vb.join(" "));
  const zoom = (f, cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2) => {
    const nw = Math.min(Math.max(vb[2] * f, 4), 220), k = nw / vb[2];
    vb = [cx - (cx - vb[0]) * k, cy - (cy - vb[1]) * k, nw, vb[3] * k]; apply();
  };
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rc = svg.getBoundingClientRect();
    const scale = Math.max(vb[2] / rc.width, vb[3] / rc.height);
    const cx = vb[0] + vb[2] / 2 + (e.clientX - rc.left - rc.width / 2) * scale;
    const cy = vb[1] + vb[3] / 2 + (e.clientY - rc.top - rc.height / 2) * scale;
    zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, cx, cy);
  }, { passive: false });
  let drag = null, moved = false;
  svg.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY, vb[0], vb[1]]; moved = false; });
  window.addEventListener("pointerup", () => { drag = null; svg.classList.remove("dragging"); }, { once: false });
  svg.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const rc = svg.getBoundingClientRect();
    const scale = Math.max(vb[2] / rc.width, vb[3] / rc.height);
    const dx = e.clientX - drag[0], dy = e.clientY - drag[1];
    if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; svg.classList.add("dragging"); }
    vb[0] = drag[2] - dx * scale; vb[1] = drag[3] - dy * scale; apply();
  });
  box.querySelectorAll("[data-z]").forEach((b) => b.addEventListener("click", () => {
    const f = Number(b.dataset.z);
    if (f) zoom(f); else { vb = [...init]; apply(); }
  }));
  box.querySelectorAll("[data-id]").forEach((el) => el.addEventListener("click", () => {
    if (moved) return;
    const id = Number(el.dataset.id);
    if (DB.world.m[id]?.r) onPick(id);
  }));
}

// Plan d'une mine : salles numérotées dans l'ordre du trajet ; clic = détail de la salle.
function drawMine(box, title, io, route, onPick, current = -1) {
  title.textContent = `· ${zoneName(route.path[1].sa)}`;
  box.innerHTML = `${minePlan(route.path.map((n) => n.id), io, { current })}
    <p class="muted mp-help">Toutes les salles d'une mine ont les coordonnées de l'entrée : suivez les numéros.
    Chaque salle est dessinée du côté de la sortie qui y mène. ★ = emplacements de ${esc(DB.resources[io].n)}.</p>`;
  box.querySelectorAll("[data-id]").forEach((g) => g.addEventListener("click", () => {
    const id = Number(g.dataset.id);
    if (DB.world.m[id]) onPick(id);
  }));
}

// Vue isométrique d'une carte : cellules praticables + emplacements de la ressource.
async function showMap(panel, id, io, route) {
  const m = DB.world.m[id];
  panel.innerHTML = `<h2>Détail de la carte <span class="coord">[${m.x},${m.y}]</span></h2><p class="muted">Chargement…</p>`;
  let d;
  try { d = await (await fetch(`data/maps/${id}.json`)).json(); } catch (e) { panel.innerHTML += `<p>Carte indisponible.</p>`; return; }
  const idx = route ? route.path.findIndex((n) => n.id === id) : -1;
  const others = Object.entries(d.r).filter(([k]) => k !== String(io)).map(([k, v]) => `${esc(DB.resources[k]?.n ?? k)} ×${v.length}`);
  // Dans une mine : sortie à prendre vers l'étape suivante, et autres sorties de la salle
  const next = route?.mine && idx >= 0 ? route.path[idx + 1] : null;
  const marks = route?.mine ? (DB.links?.maps?.[id]?.l || []).map(([cell, to]) => ({ cell, main: next && to === next.id })) : [];
  const nextCell = next ? exitTo(id, next.id) : null;
  const no = route?.mine ? roomNumbers(route.path.map((n) => n.id)) : new Map();
  const dest = next ? `la salle ${no.get(next.id)}` : "";
  const where = next ? (nextCell != null ? `Pour aller dans ${dest} : sortie <b>${exitWords(id, next.id)}</b> (case verte).` : `Passage vers ${dest} inconnu.`) : route?.mine && idx === route.path.length - 1 ? "Dernière salle du trajet." : "";
  const head = no.has(id) ? `Salle ${no.get(id)}` : route?.mine && idx === 0 ? `Entrée de la mine <span class="coord">[${d.x},${d.y}]</span>` : `Détail de la carte <span class="coord">[${d.x},${d.y}]</span>`;
  panel.innerHTML = `<h2>${head} ${idx >= 0 ? `<span class="badge gold">étape ${idx + 1}/${route.path.length}</span>` : ""}</h2>
    <p class="muted">${esc(zoneName(d.sa))}${route?.mine && idx === 0 ? " · entrée de la mine (extérieur)" : ""} · ${(d.r[io] || []).length} ${esc(DB.resources[io].n)}${others.length ? ` · aussi : ${others.join(", ")}` : ""}</p>
    ${where ? `<p class="mine-exit">${where}</p>` : ""}
    <canvas class="mapview" width="1000" height="560"></canvas>
    <div class="legend"><span><i style="background:#fbbf24"></i>${esc(DB.resources[io].n)}</span><span><i style="background:#22d3ee"></i>autre ressource</span>${marks.length ? `<span><i style="background:#34d399"></i>sortie à prendre</span><span><i style="background:#166534"></i>autre sortie</span>` : ""}<span><i style="background:#2b3654"></i>case praticable</span><span><i style="background:#151b2e"></i>obstacle</span>
    ${idx >= 0 ? `<span style="margin-left:auto">${idx > 0 ? `<button class="small" data-step="${idx - 1}">← étape ${idx}</button>` : ""} ${idx < route.path.length - 1 ? `<button class="small" data-step="${idx + 1}">étape ${idx + 2} →</button>` : ""}</span>` : ""}</div>`;
  panel.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => showMap(panel, route.path[Number(b.dataset.step)].id, io, route)));
  drawIso(panel.querySelector("canvas"), d, io, marks);
}

// marks : sorties à signaler [{ cell, main }] (main = celle à prendre)
export function drawIso(cv, d, io, marks = []) {
  const ctx = cv.getContext("2d");
  const W = d.w, H = d.h;
  const cw = cv.width / (W + 0.5), ch = cw / 2;
  cv.height = Math.ceil(ch * (H + 1));
  const mine = new Set(d.r[io] || []);
  const other = new Set(Object.entries(d.r).filter(([k]) => k !== String(io)).flatMap(([, v]) => v));
  const exitMain = new Set(marks.filter((m) => m.main).map((m) => m.cell)), exitOther = new Set(marks.filter((m) => !m.main).map((m) => m.cell));
  const row = 2 * W - 1;
  for (let i = 0; i < d.mv.length; i++) {
    const line = Math.floor(i / row), col = i % row;
    let x, y;
    if (col < W) { x = col * cw; y = line * ch; } else { x = (col - W) * cw + cw / 2; y = line * ch + ch / 2; }
    const cx = x + cw / 2, cy = y + ch / 2;
    const mv = d.mv[i];
    let fill = mv === "x" ? null : mv === "0" ? "#151b2e" : "#2b3654";
    if (mine.has(i)) fill = "#fbbf24"; else if (other.has(i)) fill = "#22d3ee";
    if (exitMain.has(i)) fill = "#34d399"; else if (exitOther.has(i)) fill = "#166534";
    if (!fill) continue;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ch / 2); ctx.lineTo(cx + cw / 2, cy); ctx.lineTo(cx, cy + ch / 2); ctx.lineTo(cx - cw / 2, cy); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = "#0a0e1a"; ctx.lineWidth = 1; ctx.stroke();
    if (mine.has(i)) {
      ctx.fillStyle = "#0a0e1a"; ctx.font = `bold ${Math.round(ch * 0.55)}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("★", cx, cy);
    }
    if (exitMain.has(i)) {
      ctx.save(); ctx.strokeStyle = "#34d399"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, cw * 0.9, 0, 7); ctx.stroke(); ctx.restore();
    }
  }
}
