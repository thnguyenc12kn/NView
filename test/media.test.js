// Chạy: SAMPLES=<thư mục mẫu> node test/media.test.js
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const { execFileSync } = require('child_process');
const m = require('../src/main/media');
const dir = process.env.SAMPLES, tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kh d'ấu "));
const root = path.join(__dirname, '..');
m.init({ packaged: false, root, cache: path.join(tmp, 'cache') });
const s = (n) => path.join(dir, n);
const near = (a, b, e, msg) => assert(Math.abs(a - b) <= e, `${msg}: ${a} khác ${b}`);
let bad = 0;
const t = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 600)); } };
const streams = (p) => JSON.parse(execFileSync(path.join(root, 'vendor/ffmpeg-linux/bin/ffprobe'), ['-v', 'error', '-show_streams', '-of', 'json', p], { env: { LD_LIBRARY_PATH: path.join(root, 'vendor/ffmpeg-linux/lib') } })).streams;
const vol = (p, ss) => { const r = require('child_process').spawnSync(path.join(root, 'vendor/ffmpeg-linux/bin/ffmpeg'), ['-ss', ss, '-t', '1', '-i', p, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { env: { LD_LIBRARY_PATH: path.join(root, 'vendor/ffmpeg-linux/lib') } }); return +/mean_volume: (-?[\d.]+)/.exec(r.stderr)[1]; };
const clip = async (n, a, b) => { const i = await m.probe(s(n)); return { path: s(n), start: a ?? 0, end: b ?? i.duration }; };
(async () => {
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('Hỏng') || !m.kindOf(f)) continue;
    await t('mở ' + f, async () => {
      if (m.kindOf(f) === 'video') { const r = await m.thumb(s(f)); assert(fs.statSync(r.file).size > 500 && r.duration > 1); } else {
        const d = await m.displayable(s(f)); assert(fs.statSync(d).size > 100);
        if (/nef$/.test(f)) { const [v] = streams(d); assert(Math.max(v.width, v.height) === 1600); assert.equal(await require('exifr').orientation(d), 6); }
      }
    });
  }
  await t('tệp hỏng báo lỗi', async () => { await assert.rejects(m.probe(s('Hỏng.mp4'))); await assert.rejects(m.thumb(s('Hỏng.mp4'))); });
  await t('dải hình thanh cắt', async () => { for (const f of ['Phim 1.mp4', 'Phim avi.avi', 'HDR hevc.mov', 'Dọc không tiếng.mp4']) assert((await m.strip(s(f), 14)).every(Boolean), f); });
  await t('chiều video quay điện thoại', async () => { const i = await m.probe(s('Quay điện thoại.mp4')); assert.deepEqual([i.width, i.height], [720, 1280]); });
  await t('cắt nhanh mọi định dạng', async () => { for (const f of ['Phim 1.mp4', 'Phim avi.avi', 'Phim wmv.wmv', 'Phim ac3.mkv', 'Phim flv.flv', 'Phim mpg.mpg', 'Phim webm.webm', 'HDR hevc.mov']) {
    const out = path.join(tmp, 'n.' + m.trimExt(s(f), false)); const r = await m.trim({ path: s(f), start: 2.5, end: 5.5, out }, () => {}).catch((e) => { throw new Error(f + ' ' + e.message); });
    assert(r.duration > 2.5 && r.duration < 8, f + ' ' + r.duration); assert.equal(streams(out).length, 2, f); } });
  await t('cắt chính xác', async () => { let p = 0; for (const f of ['Phim 1.mp4', 'Phim avi.avi', 'HDR hevc.mov']) { const out = path.join(tmp, 'cx.mp4'); const r = await m.trim({ path: s(f), start: 1.234, end: 4.234, exact: true, out }, (v) => { p = v; }); near(r.duration, 3, 0.07, f); } assert(p > 0); });
  await t('không ghi đè video gốc', () => assert.rejects(m.trim({ path: s('Phim 1.mp4'), start: 0, end: 1, out: s('Phim 1.mp4') }), /gốc/));
  await t('cắt rồi nối không nén lại: hình và tiếng liền mạch (mp4, mkv)', async () => {
    const env = m.bins().env, go = (b, a) => require('child_process').spawnSync(m.bins()[b], ['-v', 'error', ...a], { env }), mkv = path.join(tmp, 'x.mkv'); go('ffmpeg', ['-y', '-i', path.join(dir, 'Phim 1.mp4'), '-c', 'copy', mkv]);
    for (const p of [path.join(dir, 'Phim 1.mp4'), mkv]) {
      const out = path.join(tmp, 'noi.mp4'), clips = [{ path: p, start: 0, end: 2.7 }, { path: p, start: 2.7, end: 5 }, { path: p, start: 8.5, end: 10.2 }, { path: p, start: 0, end: 12 }], plan = await m.losslessPlan(clips);
      assert.equal(plan.clips.length, 3, 'đoạn liền nhau phải gộp'); await m.join({ clips, out }, () => {});
      near((await m.probe(out)).duration, plan.clips.reduce((s, c) => s + c.end - c.start, 0), 0.08, 'dài');
      for (const s of ['V:0', 'a:0']) { const x = String(go('ffprobe', ['-select_streams', s, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', out]).stdout).trim().split('\n').map(parseFloat).sort((a, b) => a - b); for (let i = 1; i < x.length; i++) assert(x[i] - x[i - 1] < 0.066, `${s} hở ở ${x[i - 1]} -> ${x[i]}`); }
    }
  });
  await t('ghép nối thẳng', async () => { const c = [await clip('Phim 1.mp4'), await clip('Phim 2.mp4')]; assert(await m.losslessPlan(c)); const r = await m.join({ clips: c, out: path.join(tmp, 'g1.mp4') }, () => {}); near(r.duration, 20, 0.15, 'dài'); });
  await t('ghép hỗn hợp khác cỡ, có clip không tiếng, HDR', async () => {
    const c = [await clip('Phim avi.avi', 1, 4), await clip('Dọc không tiếng.mp4', 0, 3), await clip('HDR hevc.mov', 1, 3), await clip('Quay điện thoại.mp4', 2, 4)];
    assert(!(await m.losslessPlan(c))); const out = path.join(tmp, "g'2.mp4"); const r = await m.join({ clips: c, out }, () => {}); near(r.duration, 10, 0.1, 'dài');
    const st = streams(out); assert.equal(st[0].width, 1280); near(+st[0].duration, +st[1].duration, 0.1, 'hình/tiếng'); assert(vol(out, '1') > -40); assert(vol(out, '4') < -70); assert(vol(out, '8.5') > -40); });
  await t('ghép toàn clip không tiếng, đổi cỡ', async () => { const c = [await clip('Dọc không tiếng.mp4', 0, 2), await clip('Dọc không tiếng.mp4', 3, 5)]; const out = path.join(tmp, 'g3.mp4'); await m.join({ clips: c, size: [1080, 1080], out }, () => {}); assert.equal(streams(out).length, 1); });
  await t('huỷ thì không để lại tệp', async () => { const before = fs.readdirSync(tmp).length; const j = m.trim({ path: s('Phim 1.mp4'), start: 0, end: 12, exact: true, out: path.join(tmp, 'huy.mp4') }, () => {}); setTimeout(() => m.cancelJob(), 150); assert((await j).cancelled); assert.equal(fs.readdirSync(tmp).length, before); });
  await t('phát trực tiếp avi/hdr từ giữa', async () => { for (const f of ['Phim avi.avi', 'HDR hevc.mov', 'Phim ac3.mkv']) { const c = await m.live(s(f), 3); let n = 0; c.stdout.on('data', (d) => { n += d.length; }); const code = await new Promise((r) => c.on('close', r)); assert(code === 0 && n > 20000, f + n); } });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})();
