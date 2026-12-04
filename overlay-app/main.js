// Grimoire Overlay : fenêtre au premier plan affichant le guide de récolte du
// Grimoire Retro (page overlay.html servie par le Pi). Ne touche pas au client du
// jeu : aucune injection, aucune lecture de mémoire ni du réseau. La seule source
// d'information optionnelle est une capture d'écran d'une petite zone (coordonnées).
const { app, BrowserWindow, globalShortcut, ipcMain, desktopCapturer, screen, nativeImage, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const ocr = require('./ocr');

const SETTINGS = path.join(app.getPath('userData'), 'settings.json');
const DEFAULTS = {
  server: '',
  bounds: { width: 340, height: 640 },
  opacity: 0.95,
  keys: { prev: 'F8', next: 'F9', click: 'F10', hide: 'F7', mon: 'F6' },
  monsters: { enabled: true, bounds: { width: 300, height: 700 } },
  ocr: { enabled: false, region: null, threshold: 150, interval: 900, mode: 'auto' },
};
let cfg = load();
let win = null, monWin = null, settingsWin = null, calibWin = null;
let clickThrough = false;

function load() {
  try {
    const c = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    return { ...DEFAULTS, ...c, keys: { ...DEFAULTS.keys, ...c.keys }, ocr: { ...DEFAULTS.ocr, ...c.ocr }, monsters: { ...DEFAULTS.monsters, ...c.monsters } };
  } catch { return JSON.parse(JSON.stringify(DEFAULTS)); }
}
function save() { fs.mkdirSync(path.dirname(SETTINGS), { recursive: true }); fs.writeFileSync(SETTINGS, JSON.stringify(cfg, null, 2)); }

// --- Fenêtres au premier plan -------------------------------------------------------
function overlayWindow(bounds, title) {
  const w = new BrowserWindow({
    ...bounds, minWidth: 240, minHeight: 300,
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: false, resizable: true,
    title, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setOpacity(cfg.opacity);
  w.webContents.setWindowOpenHandler(({ url }) => { require('electron').shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('did-fail-load', (_e, code, desc, url) => {
    if (url.startsWith('file:')) return;
    w.loadFile(path.join(__dirname, 'ui', 'offline.html'), { query: { server: cfg.server, err: desc } });
  });
  return w;
}

// Fenêtre « Monstres » (monstres de la zone, taux de drop)
function createMonsters() {
  if (monWin && !monWin.isDestroyed()) return;
  // Première ouverture : à gauche de l'écran principal (bande noire d'un jeu en 4/3)
  if (cfg.monsters.bounds.x == null) {
    const wa = screen.getPrimaryDisplay().workArea;
    cfg.monsters.bounds = { ...cfg.monsters.bounds, x: wa.x + 8, y: wa.y + 40, height: Math.min(cfg.monsters.bounds.height, wa.height - 80) };
  }
  monWin = overlayWindow(cfg.monsters.bounds, 'Grimoire — Monstres');
  const remember = () => { if (!monWin.isDestroyed()) { cfg.monsters.bounds = monWin.getBounds(); save(); } };
  monWin.on('moved', remember); monWin.on('resized', remember);
  monWin.on('closed', () => { monWin = null; });
  loadMonsters();
}
function loadMonsters() {
  if (!monWin || monWin.isDestroyed()) return;
  if (!cfg.server) return monWin.loadFile(path.join(__dirname, 'ui', 'offline.html'), { query: { server: '', err: '' } });
  monWin.loadURL(cfg.server.replace(/\/+$/, '') + '/monstres-overlay.html');
}
function syncMonsters() {
  if (cfg.monsters.enabled) createMonsters();
  else if (monWin && !monWin.isDestroyed()) monWin.close();
}

function createOverlay() {
  win = new BrowserWindow({
    ...cfg.bounds, minWidth: 260, minHeight: 300,
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: false, resizable: true,
    title: 'Grimoire Overlay', backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setOpacity(cfg.opacity);
  const remember = () => { if (!win.isDestroyed()) { cfg.bounds = win.getBounds(); save(); } };
  win.on('moved', remember); win.on('resized', remember);
  win.on('closed', () => app.quit());
  // Les liens externes s'ouvrent dans le navigateur, pas dans l'overlay
  win.webContents.setWindowOpenHandler(({ url }) => { require('electron').shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    if (url.startsWith('file:')) return;
    win.loadFile(path.join(__dirname, 'ui', 'offline.html'), { query: { server: cfg.server, err: desc } });
  });
  loadOverlay();
}

function loadOverlay() {
  if (!cfg.server) return win.loadFile(path.join(__dirname, 'ui', 'offline.html'), { query: { server: '', err: '' } });
  win.loadURL(cfg.server.replace(/\/+$/, '') + '/overlay.html');
}

function send(ev, data) {
  for (const w of [win, monWin]) if (w && !w.isDestroyed()) w.webContents.send(ev, data);
}

function setClickThrough(on) {
  clickThrough = on;
  for (const w of [win, monWin]) if (w && !w.isDestroyed()) w.setIgnoreMouseEvents(on, { forward: true });
  send('clickthrough', on);
}

// --- Raccourcis globaux ------------------------------------------------------------
function registerKeys() {
  globalShortcut.unregisterAll();
  const k = cfg.keys;
  const reg = (key, fn) => { if (!key) return; try { globalShortcut.register(key, fn); } catch (e) { console.error('raccourci', key, e.message); } };
  reg(k.next, () => send('hotkey', 'next'));
  reg(k.prev, () => send('hotkey', 'prev'));
  reg(k.click, () => setClickThrough(!clickThrough));
  reg(k.hide, () => (win.isVisible() ? win.hide() : win.showInactive()));
  reg(k.mon, () => {
    if (!monWin || monWin.isDestroyed()) { cfg.monsters.enabled = true; save(); return createMonsters(); }
    monWin.isVisible() ? monWin.hide() : monWin.showInactive();
  });
}

// --- Réglages et calibrage -----------------------------------------------------------
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.focus();
  settingsWin = new BrowserWindow({
    width: 520, height: 720, title: 'Grimoire Overlay — réglages', autoHideMenuBar: true, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  settingsWin.loadFile(path.join(__dirname, 'ui', 'settings.html'));
}

function openCalibration() {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  calibWin = new BrowserWindow({
    ...d.bounds, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, fullscreen: false, resizable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  calibWin.setAlwaysOnTop(true, 'screen-saver');
  calibWin.loadFile(path.join(__dirname, 'ui', 'calibrate.html'));
  calibWin.displayId = d.id;
}

const fromSettings = (e) => settingsWin && !settingsWin.isDestroyed() && e.sender === settingsWin.webContents;
const fromCalib = (e) => calibWin && !calibWin.isDestroyed() && e.sender === calibWin.webContents;

ipcMain.on('cmd', (e, cmd, arg) => {
  if (win && e.sender === win.webContents) {
    if (cmd === 'settings') openSettings();
    if (cmd === 'hide') win.hide();
    if (cmd === 'clickthrough') setClickThrough(!clickThrough);
    return;
  }
  if (monWin && !monWin.isDestroyed() && e.sender === monWin.webContents) {
    if (cmd === 'hide') monWin.hide();
    if (cmd === 'clickthrough') setClickThrough(!clickThrough);
    return;
  }
  if (fromCalib(e)) {
    if (cmd === 'region' && arg) { cfg.ocr.region = { displayId: calibWin.displayId, ...arg }; cfg.ocr.enabled = true; save(); }
    calibWin.close(); calibWin = null;
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('config', cfg);
    return;
  }
  if (fromSettings(e)) {
    if (cmd === 'save') {
      const reloadPage = arg.server !== cfg.server;
      cfg = { ...cfg, ...arg, keys: { ...cfg.keys, ...arg.keys }, ocr: { ...cfg.ocr, ...arg.ocr }, monsters: { ...cfg.monsters, ...arg.monsters } };
      save(); registerKeys();
      for (const w of [win, monWin]) if (w && !w.isDestroyed()) w.setOpacity(cfg.opacity);
      syncMonsters();
      if (reloadPage) { loadOverlay(); loadMonsters(); coordsFor = null; }
      settingsWin.webContents.send('config', cfg);
    }
    if (cmd === 'calibrate') openCalibration();
    if (cmd === 'reload') { loadOverlay(); loadMonsters(); }
    if (cmd === 'get') settingsWin.webContents.send('config', cfg);
  }
});
// La page « hors ligne » (fichier local) peut ouvrir les réglages
ipcMain.on('offline', (e, cmd) => {
  const fromOverlay = [win, monWin].some((w) => w && !w.isDestroyed() && e.sender === w.webContents);
  if (fromOverlay && cmd === 'settings') openSettings();
});

// --- Lecture des coordonnées ------------------------------------------------------------
let busy = false, accepted = null, candidate = null, candCount = 0;

async function captureRegion() {
  const r = cfg.ocr.region;
  const d = screen.getAllDisplays().find((x) => x.id === r.displayId) || screen.getPrimaryDisplay();
  const sf = d.scaleFactor;
  const size = { width: Math.round(d.size.width * sf), height: Math.round(d.size.height * sf) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
  if (!src) throw new Error('écran introuvable');
  const crop = src.thumbnail.crop({ x: Math.round(r.x * sf), y: Math.round(r.y * sf), width: Math.max(4, Math.round(r.w * sf)), height: Math.max(4, Math.round(r.h * sf)) });
  const scale = Math.max(1, Math.min(6, Math.round(120 / crop.getSize().height * 2) / 2 || 3));
  const big = crop.resize({ width: Math.round(crop.getSize().width * scale), quality: 'best' });
  const { width, height } = big.getSize();
  const bmp = big.toBitmap();
  // Plusieurs lectures possibles, de la plus probable à la moins probable : contour au
  // seuil choisi, puis seuils voisins, puis contraste simple (mode auto).
  const t = cfg.ocr.threshold;
  let variants;
  if (cfg.ocr.mode === 'contrast') variants = [['contrast', t], ['contrast', t - 25], ['contrast', t + 25]];
  else if (cfg.ocr.mode === 'outline') variants = [['outline', t], ['outline', t - 25], ['outline', t + 25]];
  else variants = [['outline', t], ['outline', t - 25], ['outline', t + 25], ['contrast', t]];
  const pngs = variants.map(([m, th]) => {
    const bin = ocr.binarize(bmp, width, height, Math.max(60, Math.min(240, th)), 12, m, scale);
    return nativeImage.createFromBitmap(bin.buf, { width: bin.w, height: bin.h }).toPNG();
  });
  return { raw: crop, pngs };
}

// Coordonnées des cartes qui existent (fichier du Grimoire) : une lecture qui ne tombe sur
// aucune carte est forcément fausse.
let coords = null, coordsFor = null;
async function loadCoords() {
  if (!cfg.server || coordsFor === cfg.server) return;
  coordsFor = cfg.server;
  try {
    const res = await fetch(cfg.server.replace(/\/+$/, '') + '/data/world.json');
    const w = await res.json();
    coords = new Set(Object.values(w.m || {}).map((m) => `${m.x},${m.y}`));
  } catch { coords = null; coordsFor = null; }
}
const exists = (p) => !coords || coords.has(`${p.x},${p.y}`);
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// Corrections des confusions habituelles de l'OCR (6 lu 5, signe « - » perdu…), retenues
// seulement si elles donnent une carte qui existe tout près de la dernière position sûre.
const CONFUSE = { 0: '869', 1: '7', 2: '7', 3: '85', 5: '63', 6: '58', 7: '12', 8: '6309', 9: '80' };
function corrections(text) {
  const m = String(text).replace(/\s+/g, '').match(/(-?\d{1,4}),(-?\d{1,4})/);
  if (!m || !accepted || !coords) return [];
  const out = [];
  const alts = (v) => {
    const r = new Set([v, v.startsWith('-') ? v.slice(1) : '-' + v]);
    // « - » lu comme un chiffre (« -100 » lu « 4100 » ou « 1100 »)
    if (/^[1-47]\d{1,3}$/.test(v)) r.add('-' + v.slice(1));
    for (let i = 0; i < v.length; i++) for (const c of CONFUSE[v[i]] || '') r.add(v.slice(0, i) + c + v.slice(i + 1));
    return [...r];
  };
  for (const x of alts(m[1])) for (const y of alts(m[2])) {
    const p = { x: Number(x), y: Number(y) };
    if (Number.isFinite(p.x) && Number.isFinite(p.y) && exists(p) && dist(p, accepted) <= 2) out.push(p);
  }
  return out.sort((a, b) => dist(a, accepted) - dist(b, accepted));
}

// Filtre de cohérence : une carte voisine de la position connue est acceptée tout de
// suite ; un « saut » (zaap, potion, erreur de lecture) doit être lu plusieurs fois de suite.
function plausible(p) {
  if (candidate && candidate.x === p.x && candidate.y === p.y) candCount++; else { candidate = p; candCount = 1; }
  const near = accepted && dist(accepted, p) <= 1;
  if (near || candCount >= (coords ? 2 : 3)) { accepted = p; return true; }
  return false;
}

async function tick() {
  if (busy || !cfg.ocr.enabled || !cfg.ocr.region) return;
  busy = true;
  try {
    await loadCoords();
    const { raw, pngs } = await captureRegion();
    let found = null, first = null, png = pngs[0], note = '';
    for (const p of pngs) {
      const res = await ocr.read(p, app.getPath('userData'));
      if (!first) { first = res; png = p; }
      if (res.pos && exists(res.pos)) { found = res.pos; first = res; png = p; break; }
      if (res.pos && !note) note = `${res.pos.x},${res.pos.y} : aucune carte`;
    }
    if (!found && first) {
      const fix = corrections(first.text)[0];
      if (fix) { found = fix; note = `corrigé en ${fix.x},${fix.y}`; }
    }
    const text = first ? first.text : '';
    if (found && plausible(found)) send('pos', accepted);
    if (process.env.GRIMOIRE_DEBUG) console.log('ocr', JSON.stringify({ text, found, accepted, note }));
    send('ocr', { enabled: true, ok: !!found, text });
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.webContents.send('ocr-debug', { raw: raw.toDataURL(), bin: 'data:image/png;base64,' + png.toString('base64'), text, pos: found, accepted, note });
    }
  } catch (e) {
    send('ocr', { enabled: true, ok: false, text: 'erreur : ' + e.message });
  } finally { busy = false; }
}

let timer = null;
function startOcrLoop() {
  clearInterval(timer);
  timer = setInterval(() => {
    if (!cfg.ocr.enabled || !cfg.ocr.region) { send('ocr', { enabled: false }); return; }
    tick();
  }, Math.max(400, cfg.ocr.interval));
}

app.whenReady().then(async () => {
  // Pages du Grimoire toujours fraîches (sinon une ancienne version peut rester en cache)
  try { await require('electron').session.defaultSession.clearCache(); } catch {}
  Menu.setApplicationMenu(null);
  createOverlay();
  syncMonsters();
  registerKeys();
  startOcrLoop();
  if (!cfg.server) openSettings();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
