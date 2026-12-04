// Lecture des coordonnées « -22,-48 » dans une petite zone de l'écran.
// Aucune interaction avec le client du jeu : on ne lit que des pixels capturés.
const path = require('path');
const { createWorker } = require('tesseract.js');

let worker = null;
async function getWorker(cacheDir) {
  if (worker) return worker;
  worker = await createWorker('eng', 1, {
    langPath: path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int'),
    gzip: true,
    cachePath: cacheDir,
  });
  await worker.setParameters({ tessedit_char_whitelist: '-0123456789,', tessedit_pageseg_mode: '7' });
  return worker;
}

// BGRA brut -> texte noir sur fond blanc.
// Mode « contour » (par défaut) : les coordonnées du jeu sont écrites en blanc avec un
// contour sombre, souvent sur un décor clair et chargé. On garde les pixels blancs
// (peu colorés, très lumineux) qui ont un pixel sombre à proximité : les reflets du
// décor, blancs mais sans contour, sont ignorés.
// Mode « contraste » : simple seuil de luminosité (texte = pixels minoritaires).
function binarize(bgra, w, h, threshold = 150, pad = 12, mode = 'outline', scale = 1) {
  const n = w * h, lum = new Uint8Array(n);
  let bright = 0;
  for (let i = 0; i < n; i++) {
    const b = bgra[i * 4], g = bgra[i * 4 + 1], r = bgra[i * 4 + 2];
    lum[i] = (r * 299 + g * 587 + b * 114) / 1000;
    if (lum[i] > threshold) bright++;
  }
  let text;
  if (mode === 'outline') {
    const white = new Uint8Array(n), dark = new Uint8Array(n), pure = new Uint8Array(n);
    const minWhite = Math.max(threshold, 120);
    for (let i = 0; i < n; i++) {
      const b = bgra[i * 4], g = bgra[i * 4 + 1], r = bgra[i * 4 + 2];
      const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
      white[i] = mn >= minWhite && mx - mn <= 60 ? 1 : 0;
      dark[i] = mx < 90 ? 1 : 0;
      // Le texte du jeu est d'un blanc pur ; les reflets du décor sont rarement aussi neutres
      pure[i] = mn >= 232 && mx - mn <= 30 ? 1 : 0;
    }
    // Un pixel de chiffre est cerné de sombre des deux côtés (gauche ET droite, ou haut
    // ET bas) ; une traînée claire du décor ne touche le contour que d'un côté.
    // On garde chaque forme blanche (proche d'un contour) qui contient au moins un pixel
    // ainsi cerné, ou d'un blanc pur (le « - » n'a qu'une ombre en dessous) : les chiffres
    // restent entiers, les traînées du décor disparaissent.
    const near = dilate(dark, w, h, Math.max(2, Math.round(2.5 * scale)));
    const enclosed = enclosedBy(dark, w, h, Math.max(3, Math.round(4 * scale)));
    const cand = new Uint8Array(n), seed = new Uint8Array(n);
    for (let i = 0; i < n; i++) { cand[i] = white[i] && near[i] ? 1 : 0; seed[i] = !cand[i] ? 0 : enclosed[i] ? 2 : pure[i] ? 1 : 0; }
    // Le blanc pur ne compte qu'en quantité (≈ 3 pixels du jeu) : l'agrandissement crée
    // de fins liserés très clairs le long des contours, qu'il ne faut pas prendre pour du texte.
    const keep = keepSeeded(cand, seed, w, h, Math.round(2 * scale * scale), Math.round(3 * scale * scale));
    cleanLine(keep, w, h);
    text = (i) => keep[i];
  } else {
    const textIsBright = bright < n / 2;
    const m = new Uint8Array(n);
    for (let i = 0; i < n; i++) m[i] = (textIsBright ? lum[i] > threshold : lum[i] <= threshold) ? 1 : 0;
    cleanLine(m, w, h);
    text = (i) => m[i];
  }
  // Marge blanche autour du texte : Tesseract lit bien mieux un texte qui ne touche pas les bords.
  const W = w + 2 * pad, H = h + 2 * pad;
  const out = Buffer.alloc(W * H * 4, 255);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!text(y * w + x)) continue;
      const o = ((y + pad) * W + x + pad) * 4;
      out[o] = out[o + 1] = out[o + 2] = 0;
    }
  }
  return { buf: out, w: W, h: H };
}

function enclosedBy(m, w, h, r) {
  const out = new Uint8Array(m.length);
  const row = new Int32Array(w + 1), col = new Int32Array(h + 1);
  const H = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) row[x + 1] = row[x] + m[y * w + x];
    for (let x = 0; x < w; x++) {
      const l = row[x] - row[Math.max(0, x - r)], rr = row[Math.min(w, x + 1 + r)] - row[x + 1];
      H[y * w + x] = l > 0 && rr > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) col[y + 1] = col[y] + m[y * w + x];
    for (let y = 0; y < h; y++) {
      const u = col[y] - col[Math.max(0, y - r)], d = col[Math.min(h, y + 1 + r)] - col[y + 1];
      out[y * w + x] = H[y * w + x] || (u > 0 && d > 0) ? 1 : 0;
    }
  }
  return out;
}

// Garde les composantes connexes de m d'au moins minArea pixels qui contiennent un
// pixel cerné (seed = 2) ou au moins minPure pixels de blanc pur (seed = 1).
function keepSeeded(m, seed, w, h, minArea, minPure = 1) {
  const out = new Uint8Array(m.length), seen = new Uint8Array(m.length), stack = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const comp = []; let enclosed = false, pure = 0; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(); comp.push(i);
      if (seed[i] === 2) enclosed = true; else if (seed[i] === 1) pure++;
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if ((enclosed || pure >= minPure) && comp.length >= minArea) for (const i of comp) out[i] = 1;
  }
  return out;
}

// Ne garde que la ligne de texte : les chiffres ont tous à peu près la même hauteur et
// sont alignés. On estime cette bande à partir des plus grosses formes, puis on efface
// ce qui la déborde (branche, flocon au-dessus d'un chiffre), les formes hors de la bande
// et les formes bien trop hautes (bord d'un objet du décor, cadre).
function cleanLine(m, w, h) {
  const comps = components(m, w, h);
  if (!comps.length) return;
  const maxArea = Math.max(...comps.map((c) => c.px.length));
  const big = comps.filter((c) => c.px.length >= maxArea * 0.2 && c.y1 - c.y0 < h * 0.98);
  if (!big.length) return;
  const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
  const hm = med(big.map((c) => c.y1 - c.y0 + 1));
  const cy = med(big.map((c) => (c.y0 + c.y1) / 2));
  const top = Math.floor(cy - 0.62 * hm), bot = Math.ceil(cy + 0.62 * hm);
  for (const c of comps) {
    const tall = c.y1 - c.y0 + 1 > 1.45 * hm;
    const outside = c.y1 < top || c.y0 > bot;
    if (tall || outside) for (const i of c.px) m[i] = 0;
  }
  for (let y = 0; y < h; y++) if (y < top || y > bot) m.fill(0, y * w, y * w + w);
}

function components(m, w, h) {
  const seen = new Uint8Array(m.length), stack = [], out = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const px = []; let y0 = h, y1 = 0; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(); px.push(i);
      const x = i % w, y = (i / w) | 0;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    out.push({ px, y0, y1 });
  }
  return out;
}

// Supprime les composantes connexes de moins de minArea pixels (poussières).
function despeckle(m, w, h, minArea) {
  const seen = new Uint8Array(m.length), stack = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const comp = []; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(); comp.push(i);
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (comp.length < minArea) for (const i of comp) m[i] = 0;
  }
}

// Dilatation carrée (rayon r) d'un masque binaire, en deux passes séparables.
function dilate(m, w, h, r) {
  const tmp = new Uint8Array(m.length), out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    let cnt = 0;
    for (let x = -r; x < w + r; x++) {
      if (x + r < w && m[y * w + x + r]) cnt++;
      if (x - r - 1 >= 0 && m[y * w + x - r - 1]) cnt--;
      if (x >= 0 && x < w) tmp[y * w + x] = cnt > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let cnt = 0;
    for (let y = -r; y < h + r; y++) {
      if (y + r < h && tmp[(y + r) * w + x]) cnt++;
      if (y - r - 1 >= 0 && tmp[(y - r - 1) * w + x]) cnt--;
      if (y >= 0 && y < h) out[y * w + x] = cnt > 0 ? 1 : 0;
    }
  }
  return out;
}

function parse(text) {
  const m = String(text).replace(/\s+/g, '').match(/(-?\d{1,3}),(-?\d{1,3})/);
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  if (Math.abs(x) > 150 || Math.abs(y) > 150) return null;
  return { x, y };
}

async function read(png, cacheDir) {
  const w = await getWorker(cacheDir);
  const { data } = await w.recognize(png);
  const text = (data.text || '').trim();
  return { text, pos: parse(text) };
}

module.exports = { read, binarize, parse };
