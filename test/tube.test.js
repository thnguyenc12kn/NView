// YouTube thật trong NView, cần mạng. Chạy: TOOLS=... SHOTS=... xvfb-run node test/tube.test.js
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-yt-'));
let bad = 0;
(async () => {
  const ct = path.join(tmp, 'cong-cu'); fs.mkdirSync(ct);
  fs.copyFileSync(path.join(process.env.TOOLS, 'deno'), path.join(ct, 'deno'));
  // yt-dlp giả: ghi lại lời gọi rồi tạo tệp
  fs.mkdirSync(path.join(ct, 'yt-thu')); fs.writeFileSync(path.join(ct, 'yt-thu/xong'), '');
  fs.writeFileSync(path.join(ct, 'yt-thu/yt-dlp_linux'), `#!/usr/bin/python3 -I
import sys, json
a = sys.argv[1:]
open(${JSON.stringify(path.join(tmp, 'goi'))}, 'a').write(json.dumps(a) + '\\n')
if '-J' in a: sys.exit(print(json.dumps({'formats': [{}]})))
open(a[a.index('-o') + 1].replace('%(ext)s', 'mp4'), 'w').write('x')
`, { mode: 0o755 });
  const proxy = process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`, '--proxy-bypass-list=<-loopback>'] : [];
  const start = async () => { const a = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ...proxy, root], env: { ...process.env, N_DATA: tmp } }); let p; for (let i = 0; !p && i < 50; i++) { p = a.windows().find((w) => w.url().startsWith('file:')); if (!p) await new Promise((r) => setTimeout(r, 100)); } p.setDefaultTimeout(8000); p.on('pageerror', (e) => { bad++; console.log('LỖI JS', e.message); }); return [a, p]; };
  let [app, p] = await start();
  const js = (code) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents.executeJavaScript(c), code);
  const info = () => app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0].contentView.children.at(-1); return { url: v.webContents.getURL(), b: v.getBounds(), on: v.getVisible(), ua: v.webContents.getUserAgent() }; });
  const until = async (f, ms = 20000) => { const end = Date.now() + ms; let x; for (;;) { x = await f().catch(() => null); if (x) return x; if (Date.now() > end) throw new Error('hết giờ chờ'); await new Promise((r) => setTimeout(r, 200)); } };
  const shot = (n) => require('child_process').spawnSync('import', ['-window', 'root', path.join(process.env.SHOTS, n)]);
  const t = async (n, f) => { const s = Date.now(); try { await f(); console.log('ok  ', n, `${((Date.now() - s) / 1000).toFixed(1)}s`); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 400), JSON.stringify(await info().catch(() => null))); shot('loi-yt.png'); } };
  await p.waitForSelector('#home:not([hidden])');
  await t('mở YouTube, tự có nhiều video', async () => { await p.evaluate(() => document.body.classList.add('win')); await p.click('#homeTube'); await until(() => js('document.querySelectorAll("ytd-video-renderer, ytd-rich-item-renderer").length >= 8')); const i = await info(); assert(!/electron|nview/i.test(i.ua), i.ua); assert.equal(i.b.y, 48); await new Promise((r) => setTimeout(r, 2500)); shot('yt1.png'); });
  await t('chủ đề', async () => { await p.click('#topics >> text=Nấu ăn'); await until(async () => /n%E1%BA%A5u/i.test((await info()).url) && js('document.querySelectorAll("ytd-video-renderer").length > 5')); assert(!(await p.isDisabled('#tPrev'))); });
  await t('bấm Đăng nhập thì mời mở trình duyệt, không vào trang lỗi của Google', async () => {
    await app.evaluate(({ dialog, shell }) => { globalThis.hoi = 0; globalThis.ngoai = ''; shell.openExternal = async (u) => { globalThis.ngoai = u; }; dialog.showMessageBox = async () => ({ response: globalThis.hoi++ ? 0 : 1 }); });
    const press = () => js('document.querySelector("a[href*=\\"accounts.google.com/ServiceLogin\\"]").click(); 1');
    await until(press); await until(() => app.evaluate(() => globalThis.hoi === 1)); assert(/youtube/.test((await info()).url)); assert.equal(await app.evaluate(() => globalThis.ngoai), '');
    await press(); await until(() => app.evaluate(() => /^https:\/\/www\.youtube\.com\//.test(globalThis.ngoai))); assert((await info()).on);
  });
  await t('mở video: có khung chọn bên phải, hiện nút tải', async () => { await js('document.querySelector("ytd-video-renderer a#thumbnail[href^=\\"/watch\\"]").click()'); await p.waitForSelector('#ytSave:not([hidden])', { timeout: 15000 }); await until(() => js('document.querySelectorAll("#secondary yt-lockup-view-model, #secondary ytd-compact-video-renderer").length > 5'), 8000).catch(() => console.log('      YouTube không trả trang xem cho máy thử này, bỏ qua khung bên phải')); await new Promise((r) => setTimeout(r, 2000)); shot('yt2.png'); });
  await t('toàn màn hình phủ kín cửa sổ rồi trở lại', async () => {
    const full = (c) => app.evaluate(({ BrowserWindow }, x) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents.executeJavaScript(x, true), c);
    await full('document.documentElement.requestFullscreen().then(() => 1)'); await until(async () => (await info()).b.y === 0); await full('document.exitFullscreen().then(() => 1)'); await until(async () => (await info()).b.y === 48);
  });
  await t('tải video đang xem', async () => {
    const out = path.join(tmp, 'ra.mp4');
    await app.evaluate(async ({ dialog, Menu }, o) => {
      dialog.showSaveDialog = async (_w, x) => { globalThis.ten = x?.defaultPath; return { canceled: false, filePath: o }; };
      const real = Menu.buildFromTemplate; Menu.buildFromTemplate = (m) => { if (!m.some((x) => x.label === '720p')) return real(m); return { popup: () => m.find((x) => x.label === '720p').click() }; };
    }, out);
    await p.click('#ytSave'); await until(async () => fs.existsSync(out));
    const calls = fs.readFileSync(path.join(tmp, 'goi'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); assert.equal(calls.length, 2); assert(calls[0].at(-1).startsWith('https://www.youtube.com/watch?v=')); assert.equal(calls[1].at(-2), '--load-info-json');
    console.log('      tên tệp:', path.basename(await app.evaluate(() => globalThis.ten || '')));
    assert((await info()).on);
  });
  await t('danh sách tải không bị che, trang lạ không mở trong khung', async () => {
    const w = (await info()).b.width; await p.click('#tube .dlt'); await until(async () => (await info()).b.width < w - 300); await p.click('#tube .dlt'); await until(async () => (await info()).b.width === w);
    await app.evaluate(({ shell }) => { shell.openExternal = async (u) => { globalThis.ngoai = u; }; }); await js('location.href = "https://example.com/a"; 1'); await until(() => app.evaluate(() => globalThis.ngoai === 'https://example.com/a')); assert(/youtube/.test((await info()).url));
  });
  await t('chọn đúng trình duyệt trên Windows', async () => {
    const b = require('../src/main/browser'), env = { ProgramFiles: '/pf', 'ProgramFiles(x86)': '/x86', LOCALAPPDATA: '/lad' };
    assert.equal(b.parse('\r\nHKEY_CURRENT_USER\\Software\\x\r\n    ProgId    REG_SZ    ChromeHTML\r\n\r\n'), 'ChromeHTML');
    assert.equal(b.find('ChromeHTML', env, (x) => x.startsWith('/lad')), '/lad/Google/Chrome/Application/chrome.exe'); assert.equal(b.find('MSEdgeHTM', env, (x) => x.startsWith('/x86')), '/x86/Microsoft/Edge/Application/msedge.exe');
    assert.equal(b.find('FirefoxURL-1', env, () => true), null); assert.equal(b.find('ChromeHTML', env, () => false), null);
  });
  await t('mở bằng tài khoản, sao chép link rồi quay lại NView', async () => {
    const focus = (c) => app.evaluate(({ BrowserWindow, clipboard }, x) => { if (x !== null) clipboard.writeText(x); BrowserWindow.getAllWindows()[0].emit('focus'); }, c), open = () => p.evaluate(() => $('link').open);
    await focus('https://youtu.be/aaaaaaaaaaa'); await p.waitForTimeout(300); if (await open()) { await p.keyboard.press('Escape'); await p.click('#libTube'); }
    await app.evaluate(() => { globalThis.ngoai = ''; }); await js('location.href = "https://accounts.google.com/ServiceLogin"; 1'); await until(() => app.evaluate(() => /youtube/.test(globalThis.ngoai)));
    await focus(null); await focus('chữ thường'); await p.waitForTimeout(200); assert(!(await open()));
    await focus('https://youtu.be/bbbbbbbbbbb?si=x'); await until(open); assert.equal(await p.inputValue('#linkUrl'), 'https://youtu.be/bbbbbbbbbbb?si=x'); assert(!(await info()).on);
    await p.keyboard.press('Escape'); await focus(null); await p.waitForTimeout(200); assert(!(await open())); await p.click('#libTube'); await until(async () => (await info()).on);
  });
  await t('mất mạng thì báo và thử lại được', async () => {
    const proxyTo = (r) => app.evaluate(async ({ session }, x) => { const z = session.fromPartition('persist:youtube'); await z.clearStorageData({ storages: ['serviceworkers'] }); await z.setProxy(x); await z.closeAllConnections(); }, r); await proxyTo({ proxyRules: 'http://127.0.0.1:1' }); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(820, 560)); await p.click('#topics >> text=Nhạc'); await p.waitForSelector('#tRetry:not([hidden])'); assert(!(await info()).on); shot('yt3.png');
    await proxyTo({ proxyRules: process.env.HTTPS_PROXY || '' }); await p.click('#tRetry'); await until(async () => (await info()).on && js('document.querySelectorAll("ytd-video-renderer").length > 5'));
  });
  await t('gõ tên ở ô mở link thì tìm trên YouTube', async () => { await p.click('#tBack'); await until(async () => !(await info()).on); await p.click('#homeLink'); await p.fill('#linkUrl', 'hoa & lá'); await p.keyboard.press('Enter'); await until(async () => { const i = await info(); return i.on && /hoa%20%26%20l%C3%A1/.test(i.url); }); });
  await t('mở lại NView thì vào thẳng YouTube', async () => { await app.close(); [app, p] = await start(); await until(async () => (await info()).on && /youtube/.test((await info()).url)); });
  await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})();
