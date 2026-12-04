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

// BGRA brut -> texte noir sur fond blanc (le texte du jeu est clair sur fond sombre
// ou l'inverse : on prend comme « texte » les pixels minoritaires).
function binarize(bgra, w, h, threshold = 150, pad = 12) {
  const n = w * h, lum = new Uint8Array(n);
  let bright = 0;
  for (let i = 0; i < n; i++) {
    const b = bgra[i * 4], g = bgra[i * 4 + 1], r = bgra[i * 4 + 2];
    lum[i] = (r * 299 + g * 587 + b * 114) / 1000;
    if (lum[i] > threshold) bright++;
  }
  const textIsBright = bright < n / 2;
  // Marge blanche autour du texte : Tesseract lit bien mieux un texte qui ne touche pas les bords.
  const W = w + 2 * pad, H = h + 2 * pad;
  const out = Buffer.alloc(W * H * 4, 255);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const isText = textIsBright ? lum[i] > threshold : lum[i] <= threshold;
      if (!isText) continue;
      const o = ((y + pad) * W + x + pad) * 4;
      out[o] = out[o + 1] = out[o + 2] = 0;
    }
  }
  return { buf: out, w: W, h: H };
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
