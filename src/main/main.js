'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, clipboard, nativeImage, nativeTheme, Menu, net, powerSaveBlocker } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');
const path = require('path');
const { Readable } = require('stream');
const media = require('./media');
const links = require('./links');
const subs = require('./subs');
const update = require('./update');
const tube = require('./tube');
const explorer = require('./explorer');

protocol.registerSchemesAsPrivileged([{ scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
app.setPath('userData', process.env.N_DATA || path.join(app.getPath('appData'), 'NView'));
if (!app.requestSingleInstanceLock()) app.quit();

let win;
const lives = new Set();
const natural = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });

// ---------- Cài đặt ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { theme: 'system', recents: [], volume: 1 };
function saveSettings(patch) {
  Object.assign(settings, patch);
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings)); } catch { /* không ghi được thì bỏ qua */ }
}
function remember(folder) {
  saveSettings({ recents: [folder, ...settings.recents.filter((r) => r !== folder)].slice(0, 8) });
}

// Vị trí đang xem của từng video
const posFile = () => path.join(app.getPath('userData'), 'vi-tri.json');
let positions = null;
function posMap() {
  if (!positions) { try { positions = new Map(JSON.parse(fs.readFileSync(posFile(), 'utf8'))); } catch { positions = new Map(); } }
  return positions;
}
function setPos(key, t) {
  const m = posMap();
  if (!t && !m.has(key)) return;
  m.delete(key);
  if (t) m.set(key, Math.round(t * 10) / 10);
  while (m.size > 300) m.delete(m.keys().next().value);
  try { fs.writeFileSync(posFile(), JSON.stringify([...m])); } catch { /* bỏ qua */ }
}

// ---------- media:// ----------
const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', qt: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', apng: 'image/apng', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' };
const fileUrl = (p, v = '') => `media://file/?p=${encodeURIComponent(p)}&v=${v}`;

async function serve(req) {
  const url = new URL(req.url);
  const p = url.searchParams.get('p');
  const cors = { 'Access-Control-Allow-Origin': '*' };
  try {
    if (url.host === 'live') {
      const ss = Number(url.searchParams.get('ss')) || 0;
      const c = p ? await media.live(p, ss) : await links.live(url.searchParams.get('link'), ss);
      lives.add(c);
      let err = '';
      c.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
      c.on('error', () => c.stdout.destroy());
      c.on('close', (code) => { lives.delete(c); if (code && err) { console.error('live:', err); if (!p) links.log(`xem trực tiếp: ${err}`); } });
      c.stdout.on('close', () => c.kill('SIGKILL'));
      c.stdout.on('error', () => {});
      req.signal?.addEventListener('abort', () => c.kill('SIGKILL'));
      return new Response(Readable.toWeb(c.stdout), { headers: { ...cors, 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' } });
    }
    const { size } = await fsp.stat(p);
    const headers = { ...cors, 'Content-Type': MIME[media.extOf(p)] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    let start = 0, end = size - 1, status = 200;
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]); } else start = Math.max(0, size - m[2]);
      if (start > end) return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': `bytes */${size}` } });
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = String(end - start + 1);
    if (!size) return new Response(null, { status, headers });
    const s = fs.createReadStream(p, { start, end, highWaterMark: 1 << 18 });
    s.on('error', () => {});
    req.signal?.addEventListener('abort', () => s.destroy());
    return new Response(Readable.toWeb(s), { status, headers });
  } catch (e) { return new Response(e.message, { status: 404, headers: cors }); }
}

// ---------- Thư mục ----------
async function describe(p) {
  const st = await fsp.stat(p);
  return { path: p, name: path.basename(p), kind: media.kindOf(p), ext: media.extOf(p), size: st.size, mtime: st.mtimeMs, url: fileUrl(p, st.mtimeMs) };
}
async function listFolder(folder) {
  const entries = await fsp.readdir(folder, { withFileTypes: true });
  const items = [], folders = [];
  await Promise.all(entries.map(async (e) => {
    if (e.name.startsWith('.') || e.name.startsWith('$')) return;
    const p = path.join(folder, e.name);
    if (e.isDirectory()) folders.push({ path: p, name: e.name });
    else if (media.kindOf(e.name)) { const d = await describe(p).catch(() => null); if (d) items.push(d); }
  }));
  folders.sort((a, b) => natural.compare(a.name, b.name));
  items.sort((a, b) => natural.compare(a.name, b.name));
  const parent = path.dirname(folder);
  return { folder, name: path.basename(folder) || folder, parent: parent === folder ? null : parent, folders, items };
}

// Ảnh trong các thư mục con, lần lượt từng thư mục. Dừng ở 5000 ảnh hoặc sau 6 giây để không bắt chờ.
async function imagesUnder(folder) {
  const out = [], end = Date.now() + 6000;
  const walk = async (dir, depth) => {
    const l = await listFolder(dir).catch(() => null);
    if (!l) return;
    if (depth) for (const i of l.items) if (i.kind === 'image') out.push({ ...i, folder: path.relative(folder, dir).split(path.sep).join(' / ') });
    for (const f of l.folders) { if (out.length >= 5000 || depth > 7 || Date.now() > end) return; await walk(f.path, depth + 1); }
  };
  await walk(folder, 0);
  return out.slice(0, 5000);
}

// Đường dẫn được mở từ Explorer, kéo thả hoặc hộp thoại
async function resolveOpen(paths) {
  const found = [];
  for (const p of paths) {
    const st = await fsp.stat(p).catch(() => null);
    if (st) found.push({ p: path.resolve(p), dir: st.isDirectory() });
  }
  if (!found.length) return null;
  if (found[0].dir) { remember(found[0].p); return { list: await listFolder(found[0].p) }; }
  const files = found.filter((f) => !f.dir && media.kindOf(f.p));
  if (!files.length) return { unsupported: path.basename(found[0].p) };
  const folder = path.dirname(files[0].p);
  remember(folder);
  if (files.length > 1) return { list: { folder: null, name: `${files.length} tệp đã chọn`, parent: folder, folders: [], items: await Promise.all(files.map((f) => describe(f.p))) } };
  return { list: await listFolder(folder), open: files[0].p };
}
const first = () => { batchAt = Date.now(); batch = [...new Set([...argPaths(process.argv).map((p) => path.resolve(p)), ...batch])]; return resolveOpen(batch); };
const argPaths = (argv) => argv.slice(1).filter((a) => !a.startsWith('-') && a !== '.' && path.resolve(a) !== app.getAppPath());

const filters = [
  { name: 'Ảnh và video', extensions: [...media.exts.image, ...media.exts.video] },
  { name: 'Mọi tệp', extensions: ['*'] },
];
const safe = (s) => s.replace(/[<>:"/\\|?*]/g, '-');
async function freeName(dir, stem, ext) {
  for (let i = 1; ; i++) {
    const p = path.join(dir, `${safe(stem)}${i > 1 ? ` (${i})` : ''}.${ext}`);
    if (!fs.existsSync(p)) return p;
  }
}
async function askSave(dir, stem, ext, label) {
  const r = await dialog.showSaveDialog(win, { defaultPath: await freeName(dir, stem, ext), filters: [{ name: label, extensions: [ext] }] });
  if (r.canceled) return null;
  return media.extOf(r.filePath) === ext ? r.filePath : `${r.filePath}.${ext}`;
}

const downloads = new Map();
let downloadId = 0;
const progress = (v) => { if (!win.isDestroyed()) { win.webContents.send('job:progress', v); win.setProgressBar(v); } };
const linkStatus = (s) => { if (!win.isDestroyed()) win.webContents.send('link:status', s); };
async function runJob(fn) {
  try { return await fn(progress); } finally { if (!win.isDestroyed()) win.setProgressBar(-1); }
}

// Ghi vào Windows, chỉ khi bản cài thật và nội dung có thay đổi
const installed = () => app.isPackaged && process.platform === 'win32';
async function setMenu(menu, force) {
  const exe = process.execPath, mark = explorer.stamp(exe, media.exts, menu);
  if (!installed()) { if (force) throw new Error('Chỉ dùng được khi NView đã cài trên Windows.'); return; }
  if (!force && settings.explorer === mark) return;
  await explorer.register(app.getPath('userData'), exe, path.join(app.getAppPath(), 'src/ui/icon.ico'), media.exts, menu);
  saveSettings({ menu, explorer: mark });
}

// Chọn nhiều tệp rồi bấm "Xem bằng NView" thì Windows gọi riêng từng tệp; gom lại thành một lần mở
let batch = [], batchAt = 0, batchTimer;
function openLater(paths) {
  if (!paths.length) return;
  if (booted && Date.now() - batchAt > 1000) batch = [];
  batch.push(...paths.filter((p) => !batch.includes(p))); batchAt = Date.now();
  clearTimeout(batchTimer);
  if (booted) batchTimer = setTimeout(async () => { const r = await resolveOpen(batch).catch(() => null); if (r && !win.isDestroyed()) win.webContents.send('open', r); }, 250);
}

let booted = 0, awake = null;
const api = {
  boot: async () => ({ version: app.getVersion(), settings, recents: settings.recents.filter((r) => fs.existsSync(r)), initial: booted++ ? null : await first(), platform: process.platform, installed: installed() }),
  setMenu: (on) => setMenu(!!on, true),
  // Windows không cho ứng dụng tự đặt mình làm mặc định, chỉ mở được đúng trang để người dùng chọn
  defaultApps: () => { if (process.platform !== 'win32') throw new Error('Chỉ dùng được khi NView đã cài trên Windows.'); return shell.openExternal('ms-settings:defaultapps?registeredAppUser=NView'); },
  awake: (on) => { if (awake !== null) powerSaveBlocker.stop(awake); awake = on ? powerSaveBlocker.start('prevent-display-sleep') : null; },
  settings: (patch) => { if (patch.theme) nativeTheme.themeSource = patch.theme; saveSettings(patch); },
  list: async (folder) => { const l = await listFolder(folder); remember(folder); return l; },
  imagesUnder,
  open: (paths) => resolveOpen(paths),
  pickFolder: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? null : resolveOpen(r.filePaths);
  },
  pickFiles: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters });
    return r.canceled ? null : resolveOpen(r.filePaths);
  },
  pickVideos: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Video', extensions: media.exts.video }] });
    return r.canceled ? [] : Promise.all(r.filePaths.map(describe));
  },
  probe: (p) => media.probe(p),
  image: async (p, force) => fileUrl(await media.displayable(p, force), 'c'),
  imageMeta: (p) => media.imageMeta(p),
  thumb: async (p) => {
    const t = await media.thumb(p);
    return t.file ? { url: fileUrl(t.file), duration: t.duration } : { store: t.store, from: fileUrl(t.from, 't') };
  },
  storeThumb: (name, bytes) => media.storeThumb(name, Buffer.from(bytes)),
  strip: (p, n) => media.strip(p, n),
  trash: (p) => shell.trashItem(p),
  reveal: (p) => shell.showItemInFolder(p),
  copyImage: (bytes) => clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(bytes))),
  saveImage: async (p, ext, bytes) => {
    const out = await askSave(path.dirname(p), `${path.parse(p).name} - bản sao`, ext, 'Ảnh');
    if (out) await fsp.writeFile(out, Buffer.from(bytes));
    return out;
  },
  snapshot: async (p, t) => {
    const out = await askSave(path.dirname(p), `${path.parse(p).name} - khung hình`, 'png', 'Ảnh PNG');
    if (out) await media.snapshot(p, t, out);
    return out;
  },
  trim: async (o) => {
    const out = await askSave(path.dirname(o.path), `${path.parse(o.path).name} - đã cắt`, media.trimExt(o.path, o.exact), 'Video');
    return out ? runJob((cb) => media.trim({ ...o, out }, cb)) : { cancelled: true };
  },
  losslessPlan: async (clips) => { const r = await media.losslessPlan(clips); return r && { drift: r.drift }; },
  join: async (o) => {
    const out = await askSave(path.dirname(o.clips[0].path), `${path.parse(o.clips[0].path).name} - đã chỉnh`, 'mp4', 'Video MP4');
    return out ? runJob((cb) => media.join({ ...o, out }, cb)) : { cancelled: true };
  },
  getPos: (key) => posMap().get(key) || 0,
  setPos,
  subs: (p) => subs.list(p),
  loadSub: (p, link, id) => (id.startsWith('net:') ? links.loadSub(link, id.slice(4)) : subs.load(p, id)),
  pickSub: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Phụ đề', extensions: subs.EXT }] });
    return r.canceled ? null : { id: `file:${r.filePaths[0]}`, label: path.basename(r.filePaths[0]), lang: '' };
  },
  checkUpdate: () => update.check((u) => net.fetch(u), app.getVersion()),
  applyUpdate: async (info) => {
    if (!app.isPackaged) throw new Error('Bản chạy thử không tự cập nhật.');
    if (media.jobRunning() || links.running()) throw new Error('Đang có video được xử lý hoặc tải về. Hãy đợi xong rồi cập nhật.');
    await update.apply((u) => net.fetch(u), info, app.getAppPath());
    if (process.platform === 'win32') spawn('reg', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NView', '/v', 'DisplayVersion', '/d', info.version, '/f'], { windowsHide: true }).on('error', () => {});
    setTimeout(() => { app.relaunch({ args: process.argv.slice(1).filter((a) => a.startsWith('--')) }); app.exit(0); }, 400);
  },
  updatePage: () => shell.openExternal(update.PAGE),
  cancelJob: () => media.cancelJob(),
  cancelLink: () => links.cancelView(),
  openLink: (url) => links.open(url, linkStatus),
  // Trả về ngay sau khi chọn nơi lưu; việc tải chạy ngầm và báo qua kênh "download"
  saveLink: async (url, quality, title) => {
    links.prefetch(url);
    const mp3 = quality === 'mp3';
    const out = await askSave(app.getPath('downloads'), (title || 'Video tải về').slice(0, 120).trim(), mp3 ? 'mp3' : 'mp4', mp3 ? 'Âm thanh MP3' : 'Video MP4');
    if (!out) { links.dropPrefetch(); return null; }
    if ([...downloads.values()].some((d) => d.out.toLowerCase() === out.toLowerCase())) throw new Error('Đang tải một video vào đúng tên này. Hãy chọn tên khác.');
    const d = { id: ++downloadId, name: path.basename(out), out, state: 'run', note: 'Đang chuẩn bị', p: 0 };
    downloads.set(d.id, d);
    const tell = (patch) => {
      Object.assign(d, patch);
      if (win.isDestroyed()) return;
      win.webContents.send('download', d);
      const all = [...downloads.values()];
      if (!media.jobRunning()) win.setProgressBar(all.length ? all.reduce((s, x) => s + x.p, 0) / all.length : -1);
    };
    tell({});
    links.save(d.id, url, quality, out, (note) => tell({ note }), (p) => tell({ p })).then(
      (r) => { downloads.delete(d.id); tell(r.cancelled ? { state: 'cancelled' } : { state: 'done', duration: r.duration }); },
      (e) => { downloads.delete(d.id); console.error('saveLink', e.message); tell({ state: 'error', note: e.message }); });
    return d.id;
  },
  tube: (what, arg) => tube.act(what, arg),
  // Trả về chất lượng người dùng chọn cho video đang mở trong khung YouTube
  tubeSave: async () => {
    const v = await tube.current();
    if (v) links.prefetch(v.url);
    return v && new Promise((done) => {
    const pick = (label, quality) => ({ label, click: () => done({ ...v, quality }) });
    Menu.buildFromTemplate([pick('1080p', '1080'), pick('Cao nhất có thể', 'best'), pick('720p', '720'), pick('480p', '480'), { type: 'separator' }, pick('Chỉ lấy âm thanh (MP3)', 'mp3')])
      .popup({ window: win, callback: () => setTimeout(() => done(null), 200) });
    }).then((r) => { if (!r) links.dropPrefetch(); return r; });
  },
  cancelDownload: (id) => links.cancelDownload(id),
  cacheLink: async (url) => {
    const out = await links.cache(url, path.join(app.getPath('userData'), 'xem-truoc'), linkStatus);
    return out && { ...(await describe(out)), info: await media.probe(out) };
  },
  browse: (url) => shell.openExternal(links.check(url)),
  describe,
  fullscreen: (on) => { win.setFullScreen(on); },
  overlay: (dark) => { if (process.platform === 'win32') win.setTitleBarOverlay({ color: '#00000000', symbolColor: dark ? '#f2f2f0' : '#1d1f23', height: 48 }); },
};
for (const [name, fn] of Object.entries(api)) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: await fn(...args) }; } catch (e) { console.error(name, e.message); return { error: e.message }; }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 820, minHeight: 560, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17191d' : '#f4f5f6',
    icon: path.join(__dirname, '../ui', process.platform === 'win32' ? 'icon.ico' : 'icon.svg'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#f2f2f0' : '#1d1f23', height: 48 },
    webPreferences: { preload: path.join(__dirname, '../preload.js'), contextIsolation: true, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  win.on('enter-full-screen', () => win.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('fullscreen', false));
  win.on('close', (e) => {
    if (!media.jobRunning() && !links.running()) { links.cancelAll(); return; }
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Tiếp tục xử lý', 'Dừng và thoát'], defaultId: 0, cancelId: 0, message: 'Video đang được xử lý hoặc tải về.', detail: 'Nếu thoát bây giờ, tệp đang xuất sẽ bị bỏ.' });
    if (r === 0) e.preventDefault(); else { media.cancelJob(); links.cancelAll(); }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  tube.init(win, (s) => { if (!win.isDestroyed()) win.webContents.send('tube', s); });
  win.loadFile(path.join(__dirname, '../ui/index.html'));
}

app.on('second-instance', (_e, argv, cwd) => {
  openLater(argPaths(argv).map((p) => path.resolve(cwd, p)));
  if (!win || !booted) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* lần chạy đầu */ }
  nativeTheme.themeSource = settings.theme;
  media.init({ packaged: app.isPackaged, resources: process.resourcesPath, root: app.getAppPath(), cache: path.join(app.getPath('userData'), 'xem-truoc') });
  if (app.isPackaged) update.cleanup(app.getAppPath());
  links.init({ dir: path.join(app.getPath('userData'), 'cong-cu'), fetch: (u) => net.fetch(u) });
  protocol.handle('media', serve);
  Menu.setApplicationMenu(null);
  createWindow();
  setMenu(settings.menu !== false).catch((e) => console.error('explorer', e.message));
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { for (const c of lives) c.kill('SIGKILL'); });
