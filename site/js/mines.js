// Mines et souterrains : toutes les salles portent les coordonnées de leur entrée, on ne
// peut donc pas s'y repérer avec [x,y]. On s'appuie sur le graphe des passages
// (data/links.json, « sur la carte A, la cellule C mène à la carte B ») pour :
//   - regrouper les salles d'une même mine et trouver son entrée extérieure ;
//   - calculer l'ordre de visite des salles qui contiennent la ressource ;
//   - dire quelle sortie prendre dans chaque salle, et dessiner un plan de la mine.
import { DB, esc } from "./data.js";

const indoor = (id) => DB.world.m[id] && !DB.world.m[id].o;
const links = (id) => DB.links?.maps?.[id]?.l || [];

let cache = null;
// Mines : groupes de salles intérieures reliées entre elles, avec leurs entrées extérieures.
function complexes() {
  if (cache) return cache;
  cache = { of: new Map(), list: [] };
  if (!DB.links) return cache;
  const adj = new Map();
  const add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
  for (const [a, v] of Object.entries(DB.links.maps)) {
    for (const [, b] of v.l) { add(Number(a), b); add(b, Number(a)); }
  }
  for (const start of adj.keys()) {
    if (!indoor(start) || cache.of.has(start)) continue;
    const rooms = new Set([start]), entrances = new Set(), todo = [start];
    while (todo.length) {
      const a = todo.pop();
      for (const b of adj.get(a) || []) {
        if (indoor(b)) { if (!rooms.has(b)) { rooms.add(b); todo.push(b); } }
        else if (DB.world.m[b]) entrances.add(b);
      }
    }
    const c = { id: cache.list.length, rooms, entrances: [...entrances] };
    for (const r of rooms) cache.of.set(r, c);
    cache.list.push(c);
  }
  return cache;
}
export const mineOf = (id) => complexes().of.get(Number(id)) || null;

// Cellule de la carte a qui mène à la carte b
export function exitTo(a, b) {
  const l = links(a).find(([, to]) => to === b);
  return l ? l[0] : null;
}

// Plus courts chemins (en nombre de passages) depuis `from`, sans ressortir de la mine.
function bfs(from, c) {
  const prev = new Map([[from, null]]), q = [from];
  while (q.length) {
    const a = q.shift();
    for (const [, b] of links(a)) {
      if (prev.has(b) || !(c.rooms.has(b))) continue;
      prev.set(b, a); q.push(b);
    }
  }
  return prev;
}
const pathTo = (prev, b) => { const p = []; for (let x = b; x != null; x = prev.get(x)) p.unshift(x); return p; };

// Trajet dans une mine : entrée extérieure, puis salles dans l'ordre (salles de passage
// comprises). Renvoie la liste des cartes, ou null si la mine n'a pas d'entrée connue.
export function mineRoute(c, io, maxRooms = 15) {
  const rich = [...c.rooms].filter((id) => DB.world.m[id].r?.[io]);
  if (!rich.length || !c.entrances.length) return null;
  let best = null;
  for (const e of c.entrances) {
    const prev = bfs(e, c);
    const d = Math.min(...rich.filter((r) => prev.has(r)).map((r) => pathTo(prev, r).length));
    if (Number.isFinite(d) && (!best || d < best.d)) best = { e, d };
  }
  if (!best) return null;
  const seq = [best.e], todo = new Set(rich);
  let cur = best.e, visited = 0;
  while (todo.size && visited < maxRooms) {
    const prev = bfs(cur, c);
    let pick = null;
    for (const r of todo) {
      if (!prev.has(r)) continue;
      const p = pathTo(prev, r), score = p.length - (DB.world.m[r].r[io] || 0) * 0.05;
      if (!pick || score < pick.score) pick = { r, p, score };
    }
    if (!pick) break;
    for (const id of pick.p.slice(1)) { seq.push(id); todo.delete(id); }
    cur = pick.r; visited++;
  }
  return seq;
}

// Numéro fixe de chaque salle du trajet (ordre de première visite) ; l'entrée n'en a pas.
export function roomNumbers(seq) {
  const no = new Map();
  for (const id of seq) if (indoor(id) && !no.has(id)) no.set(id, no.size + 1);
  return no;
}

// --- Directions -----------------------------------------------------------------------
// Position d'une cellule sur l'écran de la carte, ramenée à [-1, 1] dans les deux sens.
function cellDir(id, cell) {
  const w = DB.links?.maps?.[id]?.w || 15, h = DB.links?.maps?.[id]?.h || 17;
  const row = 2 * w - 1, line = Math.floor(cell / row), col = cell % row;
  const x = col < w ? col : col - w + 0.5, y = col < w ? line : line + 0.5;
  return { x: (x + 0.5) / (w + 0.5) * 2 - 1, y: (y + 0.5) / (h + 0.5) * 2 - 1 };
}
const SECTORS = [
  ["à droite", 1, 0], ["en bas à droite", 1, 1], ["en bas", 0, 1], ["en bas à gauche", -1, 1],
  ["à gauche", -1, 0], ["en haut à gauche", -1, -1], ["en haut", 0, -1], ["en haut à droite", 1, -1],
];
function sector(id, cell) {
  const d = cellDir(id, cell);
  const k = Math.round(Math.atan2(d.y, d.x) / (Math.PI / 4));
  return SECTORS[(k + 8) % 8];
}
// « en bas à gauche » : où se trouve, sur la carte a, la sortie vers b
export function exitWords(a, b) {
  const cell = exitTo(a, b);
  return cell == null ? null : sector(a, cell)[0];
}
export function exitAngle(a, b) {
  const cell = exitTo(a, b);
  if (cell == null) return null;
  const d = cellDir(a, cell);
  return Math.atan2(d.y, d.x);
}

// --- Plan -------------------------------------------------------------------------------
// Chaque salle est placée à côté de celle d'où l'on vient, du côté de la sortie empruntée.
function layout(c, seq) {
  const pos = new Map(), used = new Set();
  const key = (x, y) => `${x},${y}`;
  const place = (id, x, y, dx, dy) => {
    for (let ring = 0; ring < 8; ring++) {
      const cands = [];
      for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        cands.push([x + i, y + j, Math.abs(x + i - (x - dx)) + Math.abs(y + j - (y - dy))]);
      }
      cands.sort((p, q) => q[2] - p[2]);
      for (const [px, py] of cands) if (!used.has(key(px, py))) { pos.set(id, [px, py]); used.add(key(px, py)); return; }
    }
  };
  const start = seq[0];
  place(start, 0, 0, 0, 0);
  const q = [start, ...seq.slice(1)];
  const order = [];
  const seen = new Set();
  // D'abord les salles du trajet, dans l'ordre, puis le reste de la mine (parcours en largeur)
  for (const id of q) if (!seen.has(id)) { seen.add(id); order.push(id); }
  for (let i = 0; i < order.length; i++) {
    for (const [, b] of links(order[i])) if ((c.rooms.has(b)) && !seen.has(b)) { seen.add(b); order.push(b); }
  }
  for (const id of order) {
    if (pos.has(id)) continue;
    // voisin déjà placé par lequel on arrive
    let from = null;
    for (const p of pos.keys()) if (exitTo(p, id) != null) { from = p; if (seq.includes(p)) break; }
    if (from == null) { place(id, 0, 3, 0, 1); continue; }
    const [, dx, dy] = sector(from, exitTo(from, id));
    const [fx, fy] = pos.get(from);
    place(id, fx + dx, fy + dy, dx, dy);
  }
  return pos;
}

// Plan SVG : salles numérotées dans l'ordre du trajet, étape courante en évidence.
export function minePlan(seq, io, { current = -1, compact = false } = {}) {
  const c = mineOf(seq[1] ?? seq[0]);
  if (!c) return "";
  const pos = layout(c, seq);
  // Version compacte : seulement les salles du trajet et leurs voisines directes
  if (compact) {
    const keep = new Set(seq);
    for (const id of seq) for (const [, b] of links(id)) keep.add(b);
    for (const id of [...pos.keys()]) if (!keep.has(id)) pos.delete(id);
  }
  const no = roomNumbers(seq), curId = seq[current];
  const doneIds = new Set(seq.slice(0, Math.max(0, current)));
  const xs = [...pos.values()].map((p) => p[0]), ys = [...pos.values()].map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const S = 1.5, B = 0.62;
  const P = (id) => { const [x, y] = pos.get(id); return [(x - x0) * S + 0.5, (y - y0) * S + 0.5]; };
  const W = (Math.max(...xs) - x0 + 1) * S, H = (Math.max(...ys) - y0 + 1) * S;
  const drawn = new Set();
  let edges = "";
  for (const a of pos.keys()) for (const [, b] of links(a)) {
    if (!pos.has(b)) continue;
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (drawn.has(k)) continue; drawn.add(k);
    const [ax, ay] = P(a), [bx, by] = P(b);
    edges += `<line class="mp-edge" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}"/>`;
  }
  let route = "";
  for (let i = 1; i < seq.length; i++) {
    const [ax, ay] = P(seq[i - 1]), [bx, by] = P(seq[i]);
    const cls = i - 1 === current ? "mp-next" : i - 1 < current ? "mp-done" : "mp-route";
    route += `<line class="${cls}" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" marker-end="url(#mp-arrow-${cls})"/>`;
  }
  let rooms = "";
  for (const id of pos.keys()) {
    const [x, y] = P(id), i = no.get(id), n = DB.world.m[id]?.r?.[io] || 0;
    const ent = !indoor(id);
    const cls = ["mp-room", ent ? "ent" : "", n ? "rich" : "", i != null ? "on" : "", id === curId ? "cur" : "", id !== curId && doneIds.has(id) ? "done" : ""].join(" ");
    rooms += `<g class="${cls}" data-id="${id}"><rect x="${x - B / 2}" y="${y - B / 2}" width="${B}" height="${B}" rx="${ent ? B / 2 : 0.1}"/>
      ${i != null ? `<text class="mp-num" x="${x}" y="${y + 0.02}">${i}</text>` : ent ? `<text class="mp-num" x="${x}" y="${y + 0.02}">E</text>` : ""}
      ${n ? `<text class="mp-cnt" x="${x}" y="${y + B / 2 + 0.22}">★${n}</text>` : ""}
      ${ent ? `<text class="mp-ent" x="${x}" y="${y - B / 2 - 0.16}">Entrée [${DB.world.m[id].x},${DB.world.m[id].y}]</text>` : ""}
      <title>${ent ? "Entrée (extérieur)" : i != null ? `Salle ${i}` : "Salle hors trajet"}${n ? ` — ${n} ${esc(DB.resources[io]?.n ?? "")}` : ""}</title></g>`;
  }
  const m = (id, color) => `<marker id="mp-arrow-${id}" viewBox="0 0 10 10" refX="16" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker>`;
  return `<svg class="mineplan${compact ? " compact" : ""}" viewBox="-0.3 -0.45 ${W + 0.6} ${H + 0.75}" preserveAspectRatio="xMidYMid meet">
    <defs>${m("mp-route", "#8b5cf6")}${m("mp-next", "#fbbf24")}${m("mp-done", "#64748b")}</defs>
    ${edges}${route}${rooms}</svg>`;
}
