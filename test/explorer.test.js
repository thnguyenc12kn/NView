// Trình chiếu, mở nhiều tệp, menu chuột phải. Chạy: SAMPLES=... SHOTS=... xvfb-run node test/explorer.test.js
// Có WINEPREFIX thì thử luôn việc ghi vào Registry.
const { _electron } = require('playwright'), { spawn, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const root = path.join(__dirname, '..'), ex = require('../src/main/explorer'), media = require('../src/main/media');
const dir = process.env.SAMPLES, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-ex-')), shot = (n) => ({ path: path.join(process.env.SHOTS, n + '.png') });
let bad = 0, p;
const t = async (n, f) => { const s = Date.now(); try { await f(); console.log('ok  ', n, ((Date.now() - s) / 1000).toFixed(1) + 's'); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 400)); await p?.screenshot(shot('loi-ex')).catch(() => {}); } };
(async () => {
  if (process.env.WINEPREFIX) await t('ghi và gỡ trong Registry', async () => {
    const env = { HOME: process.env.HOME, PATH: process.env.PATH, WINEPREFIX: process.env.WINEPREFIX, WINEDEBUG: '-all', LANG: 'C.UTF-8' };
    const reg = (...a) => { const r = spawnSync('wine', ['reg', ...a], { env, timeout: 40000 }); return r.stdout.toString().replace(/\r/g, ''); }, ask = (o, v) => o.includes(v.replace(/[^\x00-\x7f]/g, '?')); // cửa sổ lệnh in chữ có dấu thành ?
    const load = (s) => { fs.writeFileSync(path.join(tmp, 'x.reg'), s, 'utf16le'); reg('import', path.join(tmp, 'x.reg').replace(/^/, 'Z:').replace(/\//g, '\\')); };
    const exe = 'C:\\Users\\Nguyễn A\\NView\\NView.exe', K = 'HKCU\\Software\\Classes\\', text = (on) => ex.regText(exe, 'C:\\i.ico', media.exts, on);
    reg('add', K + '.jpg', '/ve', '/d', 'AnhCu', '/f'); reg('add', K + '.jpg\\OpenWithProgids', '/v', 'AnhCu', '/f');
    load(text(true));
    for (const [k, v] of [['SystemFileAssociations\\.jpg\\shell\\NView', 'Xem bằng NView'], ['SystemFileAssociations\\.mkv\\shell\\NView\\command', `"${exe}" "%1"`], ['Directory\\shell\\NView\\command', '"%1"'], ['Directory\\Background\\shell\\NView\\command', '"%V\\."'], ['NView.Video\\shell\\open\\command', '"%1"'], ['.jpg', 'AnhCu']]) { const o = reg('query', K + k, '/ve'); assert(ask(o, v), `${k}: ${o}`); }
    const caps = reg('query', 'HKCU\\Software\\NView\\Capabilities\\FileAssociations'); assert(/\.jpg\s+REG_SZ\s+NView\.Anh/.test(caps) && /\.mp4\s+REG_SZ\s+NView\.Video/.test(caps));
    assert(/Software\\NView\\Capabilities/.test(reg('query', 'HKCU\\Software\\RegisteredApplications')));
    reg('export', K + 'NView.Anh', 'Z:' + path.join(tmp, 'o.reg').replace(/\//g, '\\'), '/y'); assert(/@="Ảnh"/.test(fs.readFileSync(path.join(tmp, 'o.reg'), 'utf16le')) && fs.readFileSync(path.join(tmp, 'o.reg'), 'utf16le').includes('Nguyễn A'), 'sai dấu tiếng Việt');
    load(text(false)); assert(!reg('query', K + 'Directory\\shell\\NView').includes('HKEY')); assert(reg('query', K + 'NView.Anh', '/ve').includes('REG_SZ'));
    load(text(true)); load(ex.undoText(media.exts)); const left = reg('query', 'HKCU\\Software', '/s'); assert(left.length > 500 && !/NView/.test(left), left.match(/.*NView.*/)?.[0]); assert(left.includes('AnhCu'), 'mất lựa chọn cũ của người dùng');
  });
  const names = ['Ảnh jpg.jpg', 'Ảnh png.png', 'Phim 1.mp4'].filter((n) => fs.existsSync(path.join(dir, n))), files = names.map((n) => path.join(dir, n)); assert(files.length > 1, 'thiếu tệp mẫu');
  const env = { ...process.env, N_DATA: path.join(tmp, 'data') };
  const again = (...a) => new Promise((r) => spawn(require('electron'), ['--no-sandbox', root, ...a], { env, stdio: 'ignore' }).on('exit', r));
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', root, files[0]], env });
  p = await app.firstWindow(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => { bad++; console.log('LỖI JS', e.message); });
  const wait = (f, a, ms = 12000) => p.waitForFunction(f, a, { timeout: ms }), asleep = () => app.evaluate(({ powerSaveBlocker }) => [0, 1, 2, 3, 4, 5].some((i) => powerSaveBlocker.isStarted(i)));
  await t('mở kèm tệp', async () => { await wait((n) => V.item?.name === n && photo.naturalWidth, names[0]); });
  await t('chọn nhiều tệp thì gom thành một lần mở', async () => {
    await p.waitForTimeout(1200); await Promise.all(files.map((f) => again(f)));
    await wait((n) => lib.list?.items.length === n && !lib.list.folder, files.length); assert.equal(await p.evaluate(() => page), 'library');
    await p.waitForTimeout(1200); await again(files[1]); await wait((n) => V.item?.name === n, names[1]); await again(dir); await wait(() => page === 'library' && lib.list.folder && lib.view.length > 5);
  });
  await t('trình chiếu từ thư viện', async () => {
    await p.screenshot(shot('ex-thuvien')); await p.evaluate(() => { $('slideSec').value = '2'; $('slideSec').onchange({ target: $('slideSec') }); });
    await p.click('#libSlide'); await wait(() => V.slide && V.fs && photo.naturalWidth && V.items.every((i) => i.kind === 'image')); assert(await asleep());
    const s = Date.now(); await wait(() => V.i === 1); assert(Date.now() - s > 1200); await wait(() => photo.style.visibility === ''); await p.waitForTimeout(250); await p.screenshot(shot('ex-chieu')); await wait(() => V.i === 2); await p.waitForTimeout(300); await wait(() => !document.querySelector('.ghost'), null, 1400);
  });
  await t('Space tạm dừng, chiếu tiếp; Esc về thư viện', async () => {
    await p.keyboard.press('Space'); const i = await p.evaluate(() => V.i); await p.waitForTimeout(2600); assert.equal(await p.evaluate(() => V.i), i); await p.keyboard.press('Space'); await wait((x) => V.i !== x, i);
    await p.keyboard.press('Escape'); await wait(() => page === 'library' && !V.slide); await wait(() => !V.fs); assert(!await asleep()); await p.waitForTimeout(2500); assert.equal(await p.evaluate(() => page), 'library');
  });
  await t('chiếu những ảnh đang chọn, tệp hỏng không làm kẹt', async () => {
    const want = await p.evaluate(() => { const a = lib.view.filter((i) => i.kind === 'image' && /Hỏng|Ảnh jpg|Ảnh png/.test(i.name)); a.forEach((i) => lib.sel.add(i)); renderSel(); return a.length; }); assert(want >= 2);
    await p.click('#libSlide'); await wait((n) => V.slide && V.items.length === n, want); await p.evaluate(() => { window.seenI = new Set(); window.tick = setInterval(() => seenI.add(V.i), 100); }); await wait((n) => seenI.size === n, want, 15000); await p.keyboard.press('Escape'); await wait(() => page === 'library'); await p.evaluate(() => clearInterval(tick));
  });
  await t('mọi kiểu chuyển ảnh, không để sót gì', async () => {
    const alb = path.join(tmp, 'Album'), jpg = path.join(dir, 'Ảnh jpg.jpg'), dọc = path.join(dir, 'Hoàng hôn dọc.jpg');
    for (const [f, n] of [['', 2], ['Đà Lạt', 2], ['Đà Lạt/Ngày 2', 1], ['Huế', 2], ['Trống', 0]]) { fs.mkdirSync(path.join(alb, f), { recursive: true }); for (let i = 0; i < n; i++) fs.copyFileSync(i % 2 ? dọc : jpg, path.join(alb, f, `a${i}.jpg`)); }
    await p.evaluate((f) => api.open([f]).then(handleOpen), alb); await wait(() => lib.list.name === 'Album'); await p.evaluate(() => { S.slideSec = 15; S.slideFx = 'fade'; });
    await p.click('#libSlide'); await wait(() => V.slide && photo.naturalWidth && photo.style.visibility === '');
    assert.deepEqual(await p.evaluate(() => V.items.map((i) => i.folder)), ['Album', 'Album', 'Đà Lạt', 'Đà Lạt', 'Đà Lạt / Ngày 2', 'Huế', 'Huế']);
    for (const fx of ['fade', 'drift', 'push', 'rise', 'zoom', 'wipe', 'circle', 'blur', 'flip', 'random', 'none']) {
      const i = await p.evaluate((x) => { S.slideFx = x; const k = V.i; step(1); return k; }, fx);
      await wait((k) => V.i !== k && photo.style.visibility === '', i); await p.waitForTimeout(330);
      const run = await p.evaluate(() => [pbox.getAnimations().length, document.querySelectorAll('.ghost').length]); assert.deepEqual(run, fx === 'none' ? [0, 0] : [1, 1], `${fx}: ${run}`);
      await p.screenshot(shot('fx-' + fx)); await wait(() => !pbox.getAnimations().length && !document.querySelector('.ghost') && !pbox.style.background);
      assert.equal(await p.evaluate(() => inner.getAnimations().length), (await p.evaluate(() => lastFx)) === 'drift' ? 1 : 0, fx);
    }
  });
  await t('hiện tên thư mục khi sang thư mục mới; bấm nhanh không kẹt', async () => {
    await p.evaluate(() => { S.slideFx = 'push'; load(1); }); await wait(() => V.i === 1 && photo.style.visibility === ''); await p.keyboard.press('ArrowRight'); await wait(() => !$('slideName').hidden && $('slideName').textContent === 'Đà Lạt'); await p.screenshot(shot('ex-ten'));
    for (let k = 0; k < 12; k++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(40); } await p.waitForTimeout(1300); assert.deepEqual(await p.evaluate(() => [document.querySelectorAll('.ghost').length, pbox.getAnimations().length, photo.style.visibility, $('spinner').hidden]), [0, 0, '', true]);
    await p.evaluate(() => { S.slideFx = 'drift'; step(1); }); await p.waitForTimeout(600); await p.keyboard.press('Space'); await p.waitForTimeout(150); const at = () => p.evaluate(() => getComputedStyle(inner).transform), a = await at(); await p.waitForTimeout(400); assert.equal(await at(), a); await p.keyboard.press('Escape');
    await wait(() => page === 'library' && !inner.getAnimations().length && $('slideName').hidden); await p.waitForTimeout(300); await p.evaluate(() => { S.slideSec = 2; });
  });
  await t('F5 khi xem ảnh, Esc ở lại ảnh', async () => { await p.evaluate((f) => api.open([f]).then(handleOpen), files[0]); await wait(() => photo.naturalWidth && photo.style.visibility === ''); await p.keyboard.press('F5'); await wait(() => V.slide && V.fs); await p.keyboard.press('Escape'); await wait(() => !V.slide && !V.fs); assert.equal(await p.evaluate(() => page), 'viewer'); await p.screenshot(shot('ex-anh')); });
  await t('hộp mở mặc định', async () => { await p.keyboard.press('Escape'); await p.click('#brand'); await p.click('#defOpen'); await p.waitForSelector('#defBox[open]'); assert(await p.evaluate(() => $('menuOn').checked && $('menuOn').disabled)); await p.evaluate(() => { $('menuOn').disabled = false; }); await p.screenshot(shot('ex-macdinh')); await p.click('#defGo'); await wait(() => /đã cài trên Windows/.test($('toast').textContent)); await p.click('#defClose'); });
  await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('LỖI ', e.message); process.exit(1); });
