// Récolte : liste des ressources, calcul de trajets, carte du monde et vue de carte.
import { DB, esc, fmt, itemLink, jobName, zoneName } from "./data.js";

const areaOf = (sa) => DB.world.sa[sa]?.a;
const superOf = (sa) => DB.world.a[areaOf(sa)]?.sua;

export function renderResources(el) {
  const byJob = new Map();
  for (const [io, r] of Object.entries(DB.resources)) {
    if (!r.maps) continue;
    if (!byJob.has(r.j)) byJob.set(r.j, []);
    byJob.get(r.j).push([io, r]);
  }
  const blocks = [...byJob.entries()].sort((a, b) => jobName(a[0]).localeCompare(jobName(b[0]))).map(([j, list]) => `
    <div class="panel"><h2>${esc(jobName(j))}</h2><div class="cards">
    ${list.sort((a, b) => (DB.item.get(a[1].i)?.l ?? 0) - (DB.item.get(b[1].i)?.l ?? 0)).map(([io, r]) => `
      <a class="card" href="#/ressource/${io}"><div class="t">${esc(r.n)}</div>
      <div class="s">${fmt(r.total)} ressources sur ${fmt(r.maps)} cartes · donne ${esc(DB.item.get(r.i)?.n ?? "?")}</div></a>`).join("")}
    </div></div>`).join("");
  el.innerHTML = `<h1>Récolte</h1>
    <p class="muted">Choisissez une ressource : le Grimoire calcule les trajets les plus rentables, à partir de la position
    exacte de chaque ressource sur les cartes officielles de Dofus Retro.</p>${blocks}`;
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
  for (const n of nodes) {
    if (!groups.has(n.g)) groups.set(n.g, []);
    groups.get(n.g).push(n);
  }
  const candidates = [];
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
    <h1>${esc(r.n)}</h1>
    <p>${esc(r.sk || "Récolter")} · métier <b>${esc(jobName(r.j))}</b>
     · donne ${itemLink(r.i)} · <b>${fmt(r.total)}</b> emplacements sur <b>${fmt(r.maps)}</b> cartes</p>
    <div class="toolbar">
      <label>Cartes par trajet <select id="opt-n">${[5, 10, 15, 20, 30, 40].map((v) => `<option ${v === maxMaps ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <label>Écart max entre deux cartes <select id="opt-gap">${[1, 2, 3, 4, 6, 8].map((v) => `<option ${v === maxGap ? "selected" : ""} value="${v}">${v} carte${v > 1 ? "s" : ""}</option>`).join("")}</select></label>
    </div>
    <div class="grid2">
      <div>
        <div class="panel"><h2>Trajets conseillés</h2>
          <div class="route-list">${routes.map((rt, i) => `
            <div class="route" data-route="${i}">
              <div class="h"><b>#${i + 1} · ${esc(zoneName(rt.sa))}</b><span class="badge gold">${rt.total} ${esc(r.n)}</span></div>
              <div class="steps">${rt.path.length} cartes · ${rt.steps} déplacements · ${(rt.total / rt.path.length).toFixed(1)} / carte${rt.o ? "" : " · <i>intérieur (mine, souterrain…)</i>"}</div>
              <div class="steps">Départ <span class="coord">[${rt.path[0].x},${rt.path[0].y}]</span> → ${rt.path.slice(1).map((n) => `<span class="coord">[${n.x},${n.y}]</span>`).join(" → ")}</div>
            </div>`).join("") || `<p class="empty">Aucun emplacement trouvé.</p>`}
          </div>
        </div>
        <div class="panel"><h2>Meilleures zones</h2>
          <table><tbody>${zones.map(([sa, c]) => `<tr><td>${esc(zoneName(sa))}</td><td class="num">${c}</td></tr>`).join("")}</tbody></table>
        </div>
      </div>
      <div>
        <div class="panel"><h2>Carte du monde <small id="wm-title"></small></h2>
          <div id="worldmap"></div>
          <div class="legend"><span><i style="background:#3d6b2a"></i>peu</span><span><i style="background:#9bd65a"></i>beaucoup</span><span><i style="background:#e3b552"></i>étape du trajet</span><span>Cliquez une carte pour voir les emplacements exacts.</span></div>
        </div>
        <div class="panel" id="mapdetail"><h2>Détail de la carte</h2><p class="muted">Sélectionnez une carte sur la carte du monde ou une étape du trajet.</p></div>
      </div>
    </div>`;

  const go = () => { location.hash = `#/ressource/${io}?n=${el.querySelector("#opt-n").value}&gap=${el.querySelector("#opt-gap").value}`; };
  el.querySelector("#opt-n").addEventListener("change", go);
  el.querySelector("#opt-gap").addEventListener("change", go);

  const select = (i) => {
    el.querySelectorAll(".route").forEach((d) => d.classList.toggle("on", Number(d.dataset.route) === i));
    drawWorld(el.querySelector("#worldmap"), el.querySelector("#wm-title"), io, nodes, routes[i], (id) => showMap(el.querySelector("#mapdetail"), id, io, routes[i]));
    showMap(el.querySelector("#mapdetail"), routes[i].path[0].id, io, routes[i]);
  };
  el.querySelectorAll(".route").forEach((d) => d.addEventListener("click", () => select(Number(d.dataset.route))));
  if (routes.length) select(0);
}

function heat(c, max) {
  const t = Math.min(1, Math.log(1 + c) / Math.log(1 + Math.max(max, 2)));
  const a = [61, 107, 42], b = [155, 214, 90];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
}

function drawWorld(box, title, io, nodes, route, onPick) {
  const first = route.path[0];
  const sua = superOf(first.sa);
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
  // Cadrage : zone autour du trajet (avec marge), pour rester lisible
  const xs = route.path.map((n) => n.x), ys = route.path.map((n) => n.y);
  const pad = 6;
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const max = Math.max(1, ...list.map((n) => n.c));
  const rects = list.filter((n) => n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1).map((n) =>
    `<rect class="cell ${n.c ? "has" : ""}" data-id="${n.id}" x="${n.x}" y="${n.y}" width="1" height="1" style="${n.c ? `fill:${heat(n.c, max)}` : ""}"><title>[${n.x},${n.y}]${n.c ? ` — ${n.c}` : ""}</title></rect>`).join("");
  const pts = route.path.map((n) => `${n.x + 0.5},${n.y + 0.5}`).join(" ");
  const dots = route.path.map((n, i) => `<circle class="route-dot" data-id="${n.id}" cx="${n.x + 0.5}" cy="${n.y + 0.5}" r="0.38"/><text class="route-num" x="${n.x + 0.5}" y="${n.y + 0.52}">${i + 1}</text>`).join("");
  box.innerHTML = `<svg class="worldmap" viewBox="${x0} ${y0} ${w} ${h}" preserveAspectRatio="xMidYMid meet" style="aspect-ratio:${w}/${h}">
    ${rects}<polyline class="route-line" points="${pts}"/>${dots}</svg>`;
  box.querySelectorAll("[data-id]").forEach((r) => r.addEventListener("click", () => {
    const id = Number(r.dataset.id);
    if (DB.world.m[id]?.r) onPick(id);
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
  panel.innerHTML = `<h2>Détail de la carte <span class="coord">[${d.x},${d.y}]</span> ${idx >= 0 ? `<span class="badge gold">étape ${idx + 1}/${route.path.length}</span>` : ""}</h2>
    <p class="muted">${esc(zoneName(d.sa))} · ${(d.r[io] || []).length} ${esc(DB.resources[io].n)}${others.length ? ` · aussi : ${others.join(", ")}` : ""}</p>
    <canvas class="mapview" width="1000" height="560"></canvas>
    <div class="legend"><span><i style="background:#e3b552"></i>${esc(DB.resources[io].n)}</span><span><i style="background:#6fa8dc"></i>autre ressource</span><span><i style="background:#4a4134"></i>case praticable</span><span><i style="background:#221e18"></i>obstacle</span>
    ${idx >= 0 ? `<span style="margin-left:auto">${idx > 0 ? `<button class="small" data-step="${idx - 1}">← étape ${idx}</button>` : ""} ${idx < route.path.length - 1 ? `<button class="small" data-step="${idx + 1}">étape ${idx + 2} →</button>` : ""}</span>` : ""}</div>`;
  panel.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => showMap(panel, route.path[Number(b.dataset.step)].id, io, route)));
  drawIso(panel.querySelector("canvas"), d, io);
}

function drawIso(cv, d, io) {
  const ctx = cv.getContext("2d");
  const W = d.w, H = d.h;
  const cw = cv.width / (W + 0.5), ch = cw / 2;
  cv.height = Math.ceil(ch * (H + 1));
  const mine = new Set(d.r[io] || []);
  const other = new Set(Object.entries(d.r).filter(([k]) => k !== String(io)).flatMap(([, v]) => v));
  const row = 2 * W - 1;
  for (let i = 0; i < d.mv.length; i++) {
    const line = Math.floor(i / row), col = i % row;
    let x, y;
    if (col < W) { x = col * cw; y = line * ch; } else { x = (col - W) * cw + cw / 2; y = line * ch + ch / 2; }
    const cx = x + cw / 2, cy = y + ch / 2;
    const mv = d.mv[i];
    let fill = mv === "x" ? null : mv === "0" ? "#221e18" : "#4a4134";
    if (mine.has(i)) fill = "#e3b552"; else if (other.has(i)) fill = "#6fa8dc";
    if (!fill) continue;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ch / 2); ctx.lineTo(cx + cw / 2, cy); ctx.lineTo(cx, cy + ch / 2); ctx.lineTo(cx - cw / 2, cy); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = "#12100c"; ctx.lineWidth = 1; ctx.stroke();
    if (mine.has(i)) {
      ctx.fillStyle = "#1d1a15"; ctx.font = `bold ${Math.round(ch * 0.55)}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("★", cx, cy);
    }
  }
}
