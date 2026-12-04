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
      if (reloadPage) { loadOverlay(); loadMonsters(); }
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
  // auto : contour d'abord (texte blanc cerné de noir, cas du jeu), contraste en secours
  const modes = cfg.ocr.mode === 'auto' ? ['outline', 'contrast'] : [cfg.ocr.mode === 'contrast' ? 'contrast' : 'outline'];
  const pngs = modes.map((m) => {
    const bin = ocr.binarize(bmp, width, height, cfg.ocr.threshold, 12, m, scale);
    return nativeImage.createFromBitmap(bin.buf, { width: bin.w, height: bin.h }).toPNG();
  });
  return { raw: crop, pngs };
}

// Filtre de cohérence : une carte voisine de la position connue est acceptée tout de
// suite ; un « saut » (zaap, potion, erreur de lecture) doit être lu 3 fois de suite.
function plausible(p) {
  if (candidate && candidate.x === p.x && candidate.y === p.y) candCount++; else { candidate = p; candCount = 1; }
  const near = accepted && Math.abs(accepted.x - p.x) + Math.abs(accepted.y - p.y) <= 1;
  if ((near && candCount >= 1) || candCount >= 3) { accepted = p; return true; }
  return false;
}

async function tick() {
  if (busy || !cfg.ocr.enabled || !cfg.ocr.region) return;
  busy = true;
  try {
    const { raw, pngs } = await captureRegion();
    let png = pngs[0], res = null;
    for (const p of pngs) {
      res = await ocr.read(p, app.getPath('userData')); png = p;
      if (res.pos) break;
    }
    const { text, pos } = res;
    const ok = !!pos;
    if (pos && plausible(pos)) send('pos', accepted);
    send('ocr', { enabled: true, ok, text });
    if (settingsWin && !settingsWin.isDestroyed()) {
      settingsWin.webContents.send('ocr-debug', { raw: raw.toDataURL(), bin: 'data:image/png;base64,' + png.toString('base64'), text, pos, accepted });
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
