'use strict';
// YouTube nhúng trong cửa sổ NView: một khung trình duyệt riêng, không có quyền gì với máy.
const { WebContentsView, clipboard, dialog, session, shell } = require('electron');
const browser = require('./browser');

const HOME = 'https://www.youtube.com/';
const FIRST = 'nhạc và video hay mới nhất';
const BAR = 48, SIDE = 374;
const INSIDE = /(^|\.)(youtube\.com|youtu\.be)$|^consent\.google\.com$/;
let win, tell, view = null, shown = false, full = false, side = false, atHome = false;

const init = (w, fn) => {
  win = w; tell = fn;
  for (const e of ['resize', 'enter-full-screen', 'leave-full-screen']) win.on(e, layout);
  // Nút lùi/tới của chuột
  win.on('app-command', (_e, c) => { if (shown && c === 'browser-backward') act('back'); if (shown && c === 'browser-forward') act('forward'); });
  win.on('focus', checkCopied);
  win.on('closed', () => { view?.webContents.close(); view = null; });
};
// /sorry/ là trang Google xác minh không phải robot
const inside = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !isLogin(u) && (INSIDE.test(x.hostname) || (/^(www\.)?google\.com$/.test(x.hostname) && x.pathname.startsWith('/sorry/'))); } catch { return false; } };
// Google không cho đăng nhập trong trình duyệt nhúng, nên mời mở bằng trình duyệt thật
const isLogin = (u) => { try { return /^accounts\.(google\.[a-z.]+|youtube\.com)$/.test(new URL(u).hostname); } catch { return false; } };
// Sau khi mở cửa sổ tài khoản, quay lại NView mà vừa sao chép link YouTube thì hỏi xem hoặc tải luôn
let copied = null;
const readCopied = async () => { try { return String(await clipboard.readText()).trim(); } catch { return ''; } };
async function openAccount() {
  const url = videoOf(view?.webContents.getURL()) || HOME;
  copied = await readCopied();
  pause();
  if (!await browser.openApp(url)) shell.openExternal(url);
}
async function checkCopied() {
  if (copied === null) return;
  const text = await readCopied();
  if (copied === null || text === copied) return;
  copied = text;
  if (/^https:\/\/((www|m|music)\.)?(youtube\.com\/(watch\?|shorts\/|live\/)|youtu\.be\/)\S+$/.test(text)) tell({ copied: text });
}
let asking = false;
async function askLogin() {
  if (asking) return;
  asking = true;
  const { response } = await dialog.showMessageBox(win, { type: 'info', buttons: ['Mở bằng tài khoản của tôi', 'Xem tiếp, không đăng nhập'], defaultId: 0, cancelId: 1, noLink: true,
    message: 'Google không cho đăng nhập YouTube trong NView', detail: 'NView có thể mở YouTube trong cửa sổ riêng bằng trình duyệt của bạn, dùng tài khoản đã đăng nhập sẵn ở đó, kể cả Premium.\n\nGặp video muốn tải, hãy sao chép link rồi quay lại NView.' }).catch(() => ({ response: 1 }));
  asking = false;
  if (response === 0) openAccount();
}
const outside = (u) => { if (isLogin(u)) askLogin(); else if (/^https?:\/\//.test(u)) shell.openExternal(u); };
const searchUrl = (q) => `${HOME}results?search_query=${encodeURIComponent(q)}`;

function videoOf(url) {
  const u = new URL(url || HOME);
  const id = u.pathname === '/watch' ? u.searchParams.get('v') : /^\/shorts\/([^/]+)/.exec(u.pathname)?.[1];
  return /^[\w-]{11}$/.test(id || '') ? `https://www.youtube.com/watch?v=${id}` : null;
}
function state(more) {
  if (!view) return;
  const c = view.webContents, h = c.navigationHistory;
  tell({ back: h.canGoBack(), forward: h.canGoForward(), video: videoOf(c.getURL()), ...more });
}
async function current() {
  const c = view?.webContents, video = c && videoOf(c.getURL());
  if (!video) return null;
  const head = await c.executeJavaScript('document.querySelector("ytd-watch-metadata h1")?.innerText || ""').catch(() => '');
  return { url: video, title: String(head).trim() || c.getTitle().replace(/^\(\d+\+?\)\s*/, '').replace(/ - YouTube$/, '') };
}

function layout() {
  if (!view || !shown) return;
  const [w, h] = win.getContentSize();
  view.setBounds(full ? { x: 0, y: 0, width: w, height: h } : { x: 0, y: BAR, width: Math.max(0, w - (side ? SIDE : 0)), height: h - BAR });
}

function create() {
  const ses = session.fromPartition('persist:youtube');
  ses.setUserAgent(ses.getUserAgent().replace(/ (nview|electron)\/\S+/gi, ''), 'vi-VN,vi,en-US,en');
  const allowed = (p) => p === 'fullscreen' || p === 'clipboard-sanitized-write';
  ses.setPermissionRequestHandler((_w, p, done) => done(allowed(p)));
  ses.setPermissionCheckHandler((_w, p) => allowed(p));
  ses.on('will-download', (e) => e.preventDefault());
  view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  view.setBackgroundColor('#0f0f0f');
  const c = view.webContents;
  const guard = (e) => { if (e.isMainFrame !== false && !inside(e.url)) { e.preventDefault(); outside(e.url); } };
  c.on('will-navigate', guard); c.on('will-redirect', guard);
  c.setWindowOpenHandler(({ url }) => { if (inside(url)) c.loadURL(url).catch(() => {}); else outside(url); return { action: 'deny' }; });
  for (const e of ['did-navigate', 'did-navigate-in-page', 'page-title-updated']) c.on(e, () => state());
  c.on('did-start-loading', () => state({ loading: true })); c.on('did-stop-loading', () => state({ loading: false }));
  c.on('did-navigate', () => { if (shown) view.setVisible(true); });
  c.on('dom-ready', fillHome);
  c.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) { view.setVisible(false); state({ error: true }); } });
  c.on('render-process-gone', () => { view?.setVisible(false); state({ error: true }); });
  c.on('enter-html-full-screen', () => { full = true; layout(); });
  c.on('leave-html-full-screen', () => { full = false; layout(); });
  win.contentView.addChildView(view);
}
// Chưa đăng nhập và chưa xem gì thì trang chủ YouTube trống. Khi đó mở sẵn một trang có nhiều video.
async function fillHome() {
  if (!atHome) return;
  atHome = false;
  const c = view.webContents;
  const empty = await c.executeJavaScript(`new Promise((done) => { let n = 0; const t = setInterval(() => {
    const nudge = document.querySelector('ytd-feed-nudge-renderer'), some = document.querySelector('ytd-rich-item-renderer a[href^="/watch"]');
    if (nudge || some || ++n > 40) { clearInterval(t); done(!!nudge && !some); } }, 150); })`).catch(() => false);
  if (empty && view && new URL(c.getURL()).pathname === '/') c.loadURL(searchUrl(FIRST)).catch(() => {});
}
function go(url) { atHome = url === HOME; view.webContents.loadURL(url).catch(() => {}); }

const pause = () => view?.webContents.executeJavaScript('document.querySelectorAll("video").forEach((v) => v.pause())').catch(() => {});
function act(what, arg) {
  if (what === 'hide') {
    if (!view || !shown) return;
    shown = false; view.setVisible(false);
    pause();
    return;
  }
  if (what === 'side') { side = !!arg; layout(); return; }
  const first = !view;
  if (first) create();
  const c = view.webContents, h = c.navigationHistory;
  if (what === 'show') {
    shown = true; layout(); view.setVisible(true); c.focus();
    if (arg) go(searchUrl(arg)); else if (first || !c.getURL()) go(HOME); else state();
  }
  if (what === 'home') go(HOME);
  if (what === 'search') go(searchUrl(arg));
  if (what === 'back' && h.canGoBack()) h.goBack();
  if (what === 'forward' && h.canGoForward()) h.goForward();
  if (what === 'reload') { if (c.getURL()) c.reload(); else go(HOME); }
}
module.exports = { init, act, current, openAccount };
