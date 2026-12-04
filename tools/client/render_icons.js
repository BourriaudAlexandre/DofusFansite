// Rend raw/client/svg_list.json en planches 20×10 d'icônes 80 px, fond transparent.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const raw = path.join(__dirname, '..', '..', 'raw', 'client');
  const list = JSON.parse(fs.readFileSync(path.join(raw, 'svg_list.json'))); const out = path.join(raw, 'sheets');
  const S = 80, COLS = 20, ROWS = 10, N = COLS * ROWS; fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: COLS * S, height: ROWS * S } });
  await p.setContent('<body style="margin:0;background:transparent"></body>');
  for (let k = 0; k < list.length; k += N) {
    const chunk = list.slice(k, k + N).map((c) => 'file://' + path.resolve(c));
    await p.evaluate(([chunk, S, COLS]) => {
      document.body.innerHTML = `<div style="display:grid;grid-template-columns:repeat(${COLS},${S}px)">` +
        chunk.map((u) => `<img src="${u}" style="width:${S}px;height:${S}px;display:block">`).join('') + '</div>';
      return Promise.all([...document.images].map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })));
    }, [chunk, S, COLS]);
    await p.screenshot({ path: path.join(out, `sheet_${String(k / N).padStart(3, '0')}.png`), omitBackground: true });
  }
  await b.close(); console.log(list.length, 'icônes rendues');
})();
