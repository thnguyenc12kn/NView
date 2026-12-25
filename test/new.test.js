// Phụ đề, nhớ vị trí, tự cập nhật. Chạy: SHOTS=... xvfb-run node test/new.test.js
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert'), http = require('http');
const { spawnSync, execSync } = require('child_process');
const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-new-')), ff = path.join(root, 'vendor/ffmpeg-linux');
let bad = 0;
const F = (...a) => { const r = spawnSync(path.join(ff, 'bin/ffmpeg'), ['-v', 'error', '-y', ...a], { env: { LD_LIBRARY_PATH: path.join(ff, 'lib') } }); if (r.status) throw new Error(String(r.stderr)); };
(async () => {
  const srt = '1\r\n00:00:00,000 --> 00:01:40,000\r\n<i>Xin chào</i> các bạn\r\nDòng hai\r\n\r\n2\r\n00:01:40,000 --> 00:03:20,000\r\nĐoạn sau &amp; hết\r\n';
  fs.writeFileSync(path.join(tmp, 's.srt'), srt);
  F('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=10:d=200', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(tmp, 'Dài.mp4'));
  F('-i', path.join(tmp, 'Dài.mp4'), '-i', path.join(tmp, 's.srt'), '-map', '0', '-map', '1', '-c:v', 'copy', '-c:s', 'ass', '-metadata:s:s:0', 'language=vie', path.join(tmp, 'Nhúng.mkv'));
  fs.renameSync(path.join(tmp, 's.srt'), path.join(tmp, 'Dài.vi.srt'));
  fs.writeFileSync(path.join(tmp, 'Cũ.srt'), Buffer.concat([Buffer.from('1\n00:00:00,000 --> 00:03:00,000\nTi'), Buffer.from([0xea, 0xec]), Buffer.from('ng\n')])); // windows-1258
  fs.copyFileSync(path.join(tmp, 'Dài.mp4'), path.join(tmp, 'Cũ.mp4'));
  // Bản đóng gói giả, phiên bản cũ
  const pk = path.join(tmp, 'pk'), appDir = path.join(pk, 'resources/app');
  fs.cpSync(path.join(root, 'node_modules/electron/dist'), pk, { recursive: true }); fs.renameSync(path.join(pk, 'electron'), path.join(pk, 'NView'));
  execSync(`unzip -q ${path.join(root, 'tai-ve/NView.zip')} -d ${tmp}/z && mv ${tmp}/z/NView/app ${appDir} && cp -r ${ff}/bin ${pk}/resources/ffmpeg && cp -r ${ff}/lib ${pk}/resources/lib`);
  const pj = path.join(appDir, 'package.json'), cur = JSON.parse(fs.readFileSync(pj)).version;
  fs.writeFileSync(pj, JSON.stringify({ ...JSON.parse(fs.readFileSync(pj)), version: '1.0.9' })); fs.writeFileSync(path.join(appDir, 'cu.txt'), '');
  let corrupt = true;
  const srv = http.createServer((q, r) => { const f = path.join(root, 'tai-ve', path.basename(q.url.split('?')[0])); let b = fs.readFileSync(f); if (corrupt && f.endsWith('zip')) b = b.subarray(0, 5000); r.end(b); }).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  const env = { ...process.env, N_DATA: path.join(tmp, 'data'), N_UPDATE_BASE: `http://127.0.0.1:${srv.address().port}/` };
  const start = async () => { const app = await _electron.launch({ executablePath: path.join(pk, 'NView'), args: ['--no-sandbox'], env }); const p = await app.firstWindow(); p.setDefaultTimeout(9000); p.on('pageerror', (e) => { bad++; console.log('LỖI JS', e.message); }); return [app, p]; };
  let [app, p] = await start();
  const t = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 500)); await p.screenshot({ path: path.join(process.env.SHOTS, 'loi-moi.png') }).catch(() => {}); } };
  const wait = (f, a) => p.waitForFunction(f, a, { timeout: 12000 }), open = (n) => p.evaluate((x) => api.open([x]).then(handleOpen), path.join(tmp, n));
  await t('phụ đề đi kèm tự bật, đổi theo thời gian', async () => {
    await open('Dài.mp4'); await wait(() => $('cue').textContent === 'Xin chào các bạn\nDòng hai'); assert.equal(await p.evaluate(() => $('subSel').selectedOptions[0].text), 'Tiếng Việt'); await p.screenshot({ path: path.join(process.env.SHOTS, 'phude.png') });
    await p.evaluate(() => P.seek(120)); await wait(() => $('cue').textContent === 'Đoạn sau & hết'); await p.keyboard.press('c'); await wait(() => $('cue').textContent === ''); await p.keyboard.press('c'); await wait(() => $('cue').textContent !== '');
  });
  await t('nhớ chỗ đang xem, bấm Home về đầu', async () => { await p.keyboard.press('Escape'); await open('Dài.mp4'); await wait(() => P.want === null && P.time > 120 && P.time < 126 && !video.paused); await p.keyboard.press('Home'); await wait(() => P.want === null && P.time < 3); });
  await t('phụ đề trong MKV', async () => { await open('Nhúng.mkv'); await wait(() => $('cue').textContent.startsWith('Xin chào các bạn')); });
  await t('phụ đề bảng mã cũ', async () => { await open('Cũ.mp4'); await wait(() => $('cue').textContent.startsWith('Ti')); assert.equal((await p.textContent('#cue')).normalize('NFC'), 'Tiếng'); });
  await t('về trang đầu, thấy bản mới', async () => { await p.keyboard.press('Escape'); await p.click('#brand'); await p.waitForSelector('#home:not([hidden])'); await p.waitForSelector('#upBtn:not([hidden])'); await p.click('#upBtn'); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.SHOTS, 'capnhat.png') }); });
  await t('bản tải hỏng thì từ chối, ứng dụng còn nguyên', async () => { await p.click('#upGo'); await wait(() => /bị lỗi/.test($('upBox').textContent)); assert(fs.existsSync(path.join(appDir, 'cu.txt'))); corrupt = false; });
  await t('cập nhật rồi tự mở lại', async () => {
    const gone = new Promise((r) => app.process().once('exit', r)); await p.click('#upGo'); await gone; await new Promise((r) => setTimeout(r, 2500));
    assert.equal(JSON.parse(fs.readFileSync(pj)).version, cur); assert(!fs.existsSync(path.join(appDir, 'cu.txt')));
    const pids = spawnSync('pgrep', ['-f', `^${pk}/NView`]).stdout.toString().trim(); assert(pids, 'không tự mở lại'); spawnSync('pkill', ['-f', `^${pk}/NView`]); await new Promise((r) => setTimeout(r, 1000));
    assert(!fs.existsSync(appDir + '-cu')); [app, p] = await start(); await wait((v) => $('ver').textContent.endsWith(v), cur); await p.waitForTimeout(4000); assert(await p.evaluate(() => $('upBtn').hidden)); await p.click('#verCheck'); await wait(() => /mới nhất/.test($('toast').textContent)); await app.close();
  });
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})();
