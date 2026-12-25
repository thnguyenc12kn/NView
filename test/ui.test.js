// Chạy: SAMPLES=<thư mục mẫu> SHOTS=<nơi lưu ảnh> xvfb-run node test/ui.test.js
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const dir = process.env.SAMPLES, shots = process.env.SHOTS, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-ui-'));
let bad = 0;
(async () => {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...process.env, N_DATA: path.join(tmp, 'data') } });
  app.process().stderr.on('data', (d) => { if (/live:|Error/.test(d)) console.log('  main:', String(d).trim().slice(0, 300)); });
  const p = await app.firstWindow(); p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => { bad++; console.log('LỖI JS', e.message); });
  const t = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 500)); await p.screenshot({ path: path.join(shots, 'loi.png') }); } };
  const shot = (n) => p.screenshot({ path: path.join(shots, n + '.png') });
  const wait = (f, a) => p.waitForFunction(f, a, { timeout: 12000 });
  const save = (out) => app.evaluate(({ dialog }, o) => { dialog.showSaveDialog = async () => ({ canceled: !o, filePath: o }); }, out);
  const open = async (n) => { await p.evaluate((x) => api.open([x]).then(handleOpen), path.join(dir, n)); };
  await p.waitForSelector('#home:not([hidden])'); await shot('1-dau');
  await t('mở thư mục, đủ ảnh thu nhỏ', async () => {
    await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);
    await p.click('#homeFolder'); await p.waitForSelector('.tile');
    await wait(() => [...document.querySelectorAll('.tile')].filter((x) => x.visible).every((x) => x.loaded)); 
    await p.evaluate(() => { $('scroll').scrollTop = 1e5; }); await p.waitForTimeout(400);
    await wait(() => [...document.querySelectorAll('.tile')].filter((x) => x.visible).every((x) => x.loaded));
    const badT = await p.$$eval('.tile.bad .nm', (x) => x.map((y) => y.textContent)); assert.deepEqual(badT.sort(), ['Hỏng.jpg', 'Hỏng.mp4']);
    await p.evaluate(() => { $('scroll').scrollTop = 0; }); await shot('2-thu-vien');
  });
  await t('xem từng ảnh', async () => {
    for (const f of fs.readdirSync(dir).filter((x) => /\.(jpg|webp|bmp|tif|tga|jp2|ppm|pcx|qoi|dpx|exr|jxl|avif|gif|svg|png|heic|nef)$/.test(x) && !/Hỏng/.test(x))) {
      await open(f); await wait((n) => V.item?.name === n && photo.style.visibility === '' && photo.naturalWidth > 0 && $('fail').hidden, f).catch(() => { throw new Error(f); });
    }
    await open('Máy ảnh.nef'); await wait(() => V.item.name.endsWith('nef') && photo.naturalHeight === 1600);
  });
  await t('tệp hỏng hiện thông báo', async () => { await open('Hỏng.jpg'); await p.waitForSelector('#fail:not([hidden])'); await open('Hỏng.mp4'); await wait(() => V.item.ext === 'mp4' && !$('fail').hidden); });
  await t('phóng to, xoay, lưu bản sao', async () => {
    await open('Ảnh jpg.jpg'); await wait(() => photo.style.visibility === '' && photo.naturalWidth === 1600);
    await p.keyboard.press('i'); await p.waitForSelector('#info dl'); await p.waitForTimeout(300); await shot('3-anh'); await p.keyboard.press('i');
    await p.mouse.move(400, 300); await p.mouse.wheel(0, -600); assert(await p.evaluate(() => Z.k > Z.fit));
    await p.keyboard.press('r'); const out = path.join(tmp, 'xoay.jpg'); await save(out); await p.keyboard.press('Control+s'); await wait(() => /Đã lưu bản sao/.test($('toast').textContent));
    const sz = await p.evaluate(async (o) => { const i = new Image(); i.src = await api.image(o); await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, out); assert.deepEqual(sz, [1067, 1600]);
    await p.keyboard.press('ArrowRight'); await wait(() => V.item.name !== 'Ảnh jpg.jpg');
  });
  for (const f of ['Phim 1.mp4', 'Phim webm.webm', 'Phim avi.avi', 'Phim wmv.wmv', 'Phim ac3.mkv', 'Phim flv.flv', 'Phim mpg.mpg', 'HDR hevc.mov', 'Quay điện thoại.mp4']) {
    await t('phát và tua ' + f, async () => {
      await open(f); await wait((n) => V.item?.name === n && !video.paused && video.videoWidth > 0 && P.time > 0.4, f);
      await p.evaluate(() => P.seek(4)); await wait(() => P.want === null && P.time > 4.3 && P.time < 6 && !video.paused);
      await p.keyboard.press('Space'); await wait(() => video.paused); const a = await p.evaluate(() => P.time); await p.keyboard.press('.'); await wait((x) => P.want === null && P.time > x && P.time < x + 0.2, a);
      assert(await p.evaluate(() => $('spinner').hidden));
    });
  }
  await t('hết video tua lại phát được (live)', async () => { await open('Phim avi.avi'); await wait(() => P.live && P.time > 0.3 && !video.paused); await p.evaluate(() => P.seek(11.3)); await wait(() => video.ended); await p.keyboard.press('Space'); await wait(() => !video.paused && P.want === null && P.time > 0.2 && P.time < 4); });
  await t('cắt video', async () => {
    await open('Phim 1.mp4'); await wait(() => V.item.name === 'Phim 1.mp4' && P.time > 0.5); await shot('4-video'); await p.keyboard.press('t'); await wait(() => $('frames').querySelectorAll('img').length === 14);
    const tr = await p.locator('#track').boundingBox(), h = await p.locator('#hIn').boundingBox();
    await p.mouse.move(h.x + 5, h.y + 20); await p.mouse.down(); await p.mouse.move(tr.x + tr.width / 4, h.y + 20, { steps: 5 }); await p.mouse.up();
    assert(await p.evaluate(() => Math.abs(T.a - 3) < 0.2)); await p.fill('#tOut', '0:08.500'); await p.keyboard.press('Enter'); assert.equal(await p.evaluate(() => T.b), 8.5);
    await p.waitForTimeout(300); await shot('5-cat');
    await p.click('#tPlay'); await wait(() => !video.paused && P.time >= T.a - 0.1 && P.time < T.a + 2); await p.evaluate(() => P.seek(8)); await wait(() => video.paused && Math.abs(P.time - 8.5) < 0.1);
    await save(path.join(tmp, 'cat.mp4')); await p.click('#tMode [data-v=exact]'); await p.click('#tSave'); await p.waitForSelector('#job[open] .btn.primary'); await shot('6-xong');
    assert(fs.existsSync(path.join(tmp, 'cat.mp4'))); await p.click('#job .btn.primary'); await p.click('#tMerge'); await p.click('#tClose'); await p.keyboard.press('Escape'); await p.waitForSelector('#library:not([hidden])');
  });
  await t('ghép video', async () => {
    await p.evaluate(() => { lib.view.filter((x) => /avi|Dọc không/.test(x.name)).forEach((x) => lib.sel.add(x)); renderSel(); }); await shot('7-chon'); await p.click('#selMerge'); await wait(() => document.querySelectorAll('.clip').length === 3);
    await p.waitForTimeout(400); await shot('8-ghep');
    const [a, c] = [await p.locator('.clip').nth(0).boundingBox(), await p.locator('.clip').nth(2).boundingBox()], first = await p.evaluate(() => M.clips[0].item.name);
    await p.mouse.move(a.x + 300, a.y + 30); await p.mouse.down(); await p.mouse.move(a.x + 300, a.y + 50, { steps: 4 }); await p.mouse.move(c.x + 300, c.y + c.height - 8, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(200);
    assert.equal(await p.evaluate(() => M.clips[2].item.name), first);
    await p.locator('.clip').nth(0).getByLabel('Cắt clip này').click(); await wait(() => T.on && V.trimClip); await p.evaluate(() => setEdge('b', 2)); await p.click('#tMerge'); await p.waitForSelector('#merge:not([hidden])'); assert.equal(await p.evaluate(() => M.clips[0].end), 2);
    await save(path.join(tmp, 'ghep.mp4')); await p.click('#mGo'); await p.waitForSelector('#job[open] .btn.primary', { timeout: 30000 }); assert.equal(await p.textContent('#jTitle'), 'Đã lưu video');
    await p.getByText('Xem video').click(); await wait(() => V.item?.name === 'ghep.mp4' && P.time > 0.3); await p.keyboard.press('Escape');
  });
  await t('nền tối', async () => { await open(''); await p.click('#theme'); await p.waitForTimeout(700); await shot('9-toi'); });
  await t('thoát sạch tiến trình', async () => { await app.close(); await new Promise((r) => setTimeout(r, 500)); const l = require('child_process').spawnSync('pgrep', ['-f', 'ffmpeg-linux/bin/ffmpeg.*pipe:1']).stdout.toString(); assert.equal(l, ''); });
  fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})();
