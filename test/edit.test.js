// Chạy: SAMPLES=<thư mục mẫu> SHOTS=<nơi lưu ảnh> xvfb-run node test/edit.test.js
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert'), { spawnSync } = require('child_process');
const media = require('../src/main/media');
const dir = process.env.SAMPLES, shots = process.env.SHOTS, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-edit-'));
media.init({ packaged: false, root: path.join(__dirname, '..'), cache: path.join(tmp, 'c') });
const ff = (args) => spawnSync(media.bins().ffmpeg, ['-v', 'error', ...args], { env: media.bins().env, maxBuffer: 1e8 }).stdout;
let bad = 0;
(async () => {
  const run = () => _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...process.env, N_DATA: path.join(tmp, 'data') } });
  let app = await run(), p;
  const ready = async () => { p = await app.firstWindow(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => { bad++; console.log('LỖI JS', e.message); }); };
  await ready();
  const shot = (n) => p.screenshot({ path: path.join(shots, n + '.png') });
  const t = async (n, f) => { const s = Date.now(); try { await f(); console.log('ok  ', n, ((Date.now() - s) / 1000).toFixed(1) + 's'); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 1600)); await shot('loi-chinh'); } };
  const wait = (f, a) => p.waitForFunction(f, a, { timeout: 10000 });
  const st = () => p.evaluate(() => ({ n: M.clips.map((c) => c.item.name), s: M.clips.map((c) => [+c.start.toFixed(2), +c.end.toFixed(2)]), t: E.t, total: total(), sel: M.clips.findIndex((c) => c.id === M.sel) }));
  const box = (i, s = '') => p.locator('.clip').nth(i).locator(s || ':scope').boundingBox();
  const drag = async (x, y, dx, dy = 0) => { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await p.mouse.move(x + dx, y + dy, { steps: 6 }); await p.mouse.up(); };
  const near = (a, b, e, m) => assert(Math.abs(a - b) <= e, `${m || ''} ${a} khác ${b}`);
  const settled = () => wait(() => ready(now()) && now().classList.contains('on'));
  const clear = async () => { await p.evaluate(() => { setPlaying(false); M.clips = []; M.undo = []; M.sel = null; $('mSize').value = ''; changed(); seekTo(0); }); };
  const load = (...n) => p.evaluate(async (fs_) => { const d = []; for (const f of fs_) d.push(await api.describe(f)); await addClips(d); seekTo(0); }, n.map((x) => path.join(dir, x)));
  const save = async (name) => {
    const out = path.join(tmp, name);
    await app.evaluate(({ dialog }, o) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: o }); }, out);
    await p.click('#mGo'); await p.waitForSelector('#job[open] .btn.primary', { timeout: 40000 }); assert.equal(await p.textContent('#jTitle'), 'Đã lưu video', await p.textContent('#jText')); await p.click('#job .btn.primary');
    return out;
  };

  await p.click('#libMerge'); await p.waitForSelector('#eEmpty'); await shot('c0-trong');
  await t('thêm video, kéo hai đầu để cắt', async () => {
    await load('Phim 1.mp4', 'Phim 2.mp4', 'Dọc không tiếng.mp4'); await settled();
    const r = await box(0, '.edge.b'), pps = await p.evaluate(() => M.pps);
    await drag(r.x + 5, r.y + 30, -4 * pps); near((await st()).s[0][1], 8, 0.3, 'mép phải');
    const l = await box(0, '.edge.a'); await drag(l.x + 5, l.y + 30, 3 * pps); near((await st()).s[0][0], 3, 0.3, 'mép trái');
    near((await box(0)).x + (await box(0)).width, (await box(1)).x, 4, 'đoạn sau dồn sát');
    const r2 = await box(0, '.edge.b'); await drag(r2.x + 5, r2.y + 30, 2 * pps); near((await st()).s[0][1], 10, 0.4, 'kéo ra lấy lại'); await settled(); await shot('c1-cat');
  });
  await t('kéo đoạn sang phải, sang trái', async () => {
    const a = (await st()).n; let b0 = await box(0), b2 = await box(2);
    await p.mouse.move(b0.x + 60, b0.y + 34); await p.mouse.down(); await p.mouse.move(b2.x + 40, b0.y + 34, { steps: 8 }); await shot('c2-keo'); await p.mouse.move(b2.x + b2.width - 10, b0.y + 34, { steps: 4 }); await p.mouse.up();
    assert.deepEqual((await st()).n, [a[1], a[2], a[0]]); assert.equal((await st()).sel, 2);
    b2 = await box(2); b0 = await box(0); await drag(b2.x + 60, b2.y + 34, b0.x + 10 - b2.x - 60); assert.deepEqual((await st()).n, a);
    await p.keyboard.press('Control+ArrowRight'); assert.deepEqual((await st()).n, [a[1], a[0], a[2]]); await p.keyboard.press('Control+ArrowLeft'); assert.deepEqual((await st()).n, a);
  });
  await t('cắt đôi, bỏ phần trước/sau, xoá, nhân đôi, hoàn tác', async () => {
    await p.evaluate(() => seekTo(2)); const a = await st();
    await p.keyboard.press('s'); let b = await st(); assert.equal(b.n.length, 4); near(b.s[0][1], a.s[0][0] + 2, 0.02); near(b.total, a.total, 0.001); assert.equal(b.sel, 1);
    await p.keyboard.press('Delete'); assert.equal((await st()).n.length, 3); near((await st()).total, a.total - (a.s[0][1] - a.s[0][0] - 2), 0.02);
    await p.evaluate(() => seekTo(1)); await p.keyboard.press('i'); near((await st()).s[0][0], a.s[0][0] + 1, 0.02); near((await st()).t, 0, 0.01);
    await p.evaluate(() => seekTo(0.5)); await p.keyboard.press('o'); near((await st()).s[0][1], a.s[0][0] + 1.5, 0.02);
    await p.keyboard.press('Control+d'); assert.equal((await st()).n.length, 4);
    for (let i = 0; i < 5; i++) await p.keyboard.press('Control+z'); assert.deepEqual((await st()).s, a.s);
    for (let i = 0; i < 5; i++) await p.keyboard.press('Control+y'); assert.equal((await st()).n.length, 4); assert(await p.evaluate(() => page === 'merge'));
  });
  await t('phát liền qua nhiều đoạn, cả tệp cần chuyển đổi', async () => {
    await clear(); await load('Phim 1.mp4', 'Phim avi.avi', 'Phim 2.mp4'); await p.evaluate(() => { M.clips[0].end = 1.5; M.clips[1].start = 2; M.clips[1].end = 3.5; M.clips[2].end = 1.5; changed(); seekTo(0); }); await settled();
    await p.evaluate(() => { globalThis.qua = []; globalThis.dem = setInterval(() => { const i = M.clips.findIndex((c) => c.id === E.id); if (qua.at(-1) !== i) qua.push(i); }, 15); });
    const s = Date.now(); await p.keyboard.press('Space'); await wait(() => E.playing && E.t > 0.3); await wait(() => !E.playing); const sec = (Date.now() - s) / 1000;
    assert.deepEqual(await p.evaluate(() => { clearInterval(dem); return qua; }), [0, 1, 2]); near((await st()).t, 4.5, 0.05); assert(sec < 7.5, `phát mất ${sec}s cho 4,5s`); console.log('      4,5 giây phát trong', sec.toFixed(1));
    await p.evaluate(() => seekTo(2)); await settled(); near(await p.evaluate(() => at(now())), 2.5, 0.06, 'tua tệp AVI');
  });
  await t('hình xem trước khớp tệp lưu ra (xoay, lật, phóng to, kéo hình, tốc độ, tiếng)', async () => {
    await clear(); await load('Phim 1.mp4', 'Dọc không tiếng.mp4', 'Phim avi.avi', 'Phim 2.mp4');
    await p.evaluate(() => { M.clips.forEach((c) => { c.start = 1; c.end = 3; }); changed(); seekTo(1); }); await p.selectOption('#mSize', '1280x720'); await settled();
    const pick = async (i) => { const b = await box(i); await p.mouse.click(b.x + b.width / 2, b.y + 34); };
    await pick(0); await p.click('#pRot'); await p.click('#pFlip');
    const f = await p.locator('#frame').boundingBox(); await pick(1); await settled(); await drag(f.x + 300, f.y + 200, 60, -50); assert.equal(await p.evaluate(() => M.clips[1].x), 0, 'lỡ tay không dời hình'); await p.evaluate(() => setPlaying(false)); await pick(1); await p.click('#pMore summary'); await p.click('#pFill'); await settled(); await drag(f.x + 300, f.y + 200, 60, -50);
    await pick(2); await p.evaluate(() => { $('pZoom').value = 0.3; $('pZoom').oninput({ target: $('pZoom') }); $('pZoom').onchange({ target: $('pZoom') }); }); await settled(); await drag(f.x + f.width / 2, f.y + f.height / 2, 200, 120);
    const c2 = await p.evaluate(() => [M.clips[1].x, M.clips[1].y, M.clips[2].x, M.clips[2].zoom]); near(c2[0], 60 / f.width, 0.01); near(c2[1], -50 / f.height, 0.01); near(c2[2], 200 / f.width, 0.01); assert(c2[3] < 0.7);
    await pick(3); await p.selectOption('#pSpeed', '2'); await p.evaluate(() => { $('pVol').value = 0; $('pVol').oninput({ target: $('pVol') }); $('pVol').onchange({ target: $('pVol') }); });
    near((await st()).total, 7, 0.01); await settled(); await p.waitForTimeout(300); await shot('c3-chinh');
    const views = []; for (const x of [1, 3, 5, 6.5]) { await p.evaluate((v) => seekTo(v), x); await settled(); await p.waitForTimeout(150); const file = path.join(tmp, `v${x}.png`); await p.locator('#frame').screenshot({ path: file }); views.push([x, file]); }
    const out = await save('ra.mp4'), info = await media.probe(out); near(info.duration, 7, 0.1); assert.equal(`${info.width}x${info.height}`, '1280x720');
    for (const [x, file] of views) {
      const raw = (a) => ff([...a, '-frames:v', '1', '-vf', 'scale=128:72:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']), a = raw(['-i', file]), b = raw(['-ss', String(x), '-i', out]);
      assert.equal(a.length, b.length); let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); d /= a.length; console.log(`      giây ${x}: lệch ${d.toFixed(1)}`);
      if (d > 14 || process.env.LUU) { fs.copyFileSync(file, path.join(shots, `lech-${x}-xem.png`)); ff(['-y', '-ss', String(x), '-i', out, '-frames:v', '1', path.join(shots, `lech-${x}-luu.png`)]); } assert(d <= 14, `giây ${x} lệch ${d}`);
    }
    const loud = (a, d) => { const b = ff(['-ss', String(a), '-t', String(d), '-i', out, '-f', 's16le', '-ac', '1', 'pipe:1']); let m = 0; for (let i = 0; i + 1 < b.length; i += 2) m = Math.max(m, Math.abs(b.readInt16LE(i))); return m; };
    assert(loud(0.3, 1) > 500, 'đoạn đầu phải có tiếng'); assert(loud(6.2, 0.6) < 50, 'đoạn tắt tiếng');
  });
  await t('chỉ cắt ghép thì chép thẳng hình gốc, không nén lại', async () => {
    const giu = await p.evaluate(() => JSON.stringify(M.clips.map((c) => ({ ...c })))); const a = await st();
    await p.evaluate(() => { globalThis.cu = snap(); }); await clear(); await load('Phim 1.mp4');
    await p.evaluate(() => { seekTo(5); split(); seekTo(8.5); split(); M.sel = M.clips[1].id; removeClip(); }); // bỏ đoạn 5-8,5
    await wait(() => /Không nén lại.*thừa/.test($('mHint').textContent) && !$('mCut').hidden); console.log('      ', await p.textContent('#mHint')); await shot('c5-gon');
    const src = path.join(dir, 'Phim 1.mp4'), plan = await media.losslessPlan([{ path: src, start: 0, end: 5 }, { path: src, start: 8.5, end: 12 }]), out = await save('goc.mp4'), info = await media.probe(out);
    const a1 = plan.clips[0].end; near(info.duration, a1 + 12 - plan.clips[1].start, 0.06, 'thời lượng'); assert(plan.drift > 0.4 && a1 - 5 < 0.15);
    const grab = (f, s) => ff(['-ss', String(s), '-i', f, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1']); // giống từng bit
    assert(grab(src, 2).equals(grab(out, 2)), 'hình phải giống hệt gốc'); const k = plan.clips[1].start, x = 1.5; let hit = false; for (const d of [-0.05, -0.033, -0.017, 0, 0.017, 0.033, 0.05]) hit ||= grab(src, k + x).equals(grab(out, a1 + x + d)); assert(hit, 'đoạn sau phải giống hệt gốc');
    assert.equal(ff(['-xerror', '-i', out, '-f', 'null', '-']).length, 0); assert(!fs.readdirSync(tmp).some((f) => f.startsWith('~')), 'còn tệp tạm');
    await p.selectOption('#mExact', '1'); near((await media.probe(await save('dung.mp4'))).duration, 8.5, 0.08, 'đúng khung hình'); await p.selectOption('#mExact', '');
    await p.evaluate(() => { M.clips = cu.clips; M.sel = cu.sel; $('mSize').value = cu.size; changed(); seekTo(0); }); assert.deepEqual((await st()).s, a.s); assert(giu);
  });
  await t('đóng mở lại vẫn còn bản đang chỉnh', async () => {
    const a = await st(); await p.waitForTimeout(600); await app.close(); app = await run(); await ready(); await wait(() => M.clips.length === 4); const b = await st(); assert.deepEqual(b.s, a.s); near(b.total, a.total, 0.01);
    assert(await p.evaluate(() => M.clips[0].rot === 90 && M.clips[3].speed === 2 && $('mSize').value === '1280x720')); await p.click('#libMerge'); await settled(); await p.setViewportSize?.({ width: 1280, height: 820 }).catch(() => {}); await p.evaluate(() => $('theme').click()); await p.waitForTimeout(300); await shot('c4-toi');
    await p.keyboard.press('Escape'); await p.waitForSelector('#library:not([hidden])'); await p.waitForTimeout(400); const left = spawnSync('pgrep', ['-af', 'ffmpeg-linux/bin/ffmpeg.*-f mp4 pipe:1']).stdout.toString(); assert.equal(left, '', 'FFmpeg còn chạy: ' + left.slice(0, 1500));
  });
  await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})();
