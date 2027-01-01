// Cần mạng. Chạy: TOOLS=<thư mục có sẵn yt-dlp_linux, deno> SHOTS=... SAMPLES=... xvfb-run node test/links.test.js
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert'), http = require('http');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-link-')), ff = path.join(root, 'vendor/ffmpeg-linux');
const PAGE = 'https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm';
let bad = 0;
const t = async (n, f, p) => { try { await f(); console.log('ok  ', n); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 500)); await p?.screenshot({ path: path.join(process.env.SHOTS, 'loi-link.png') }); } };
(async () => {
  // Trang giả: DASH có hình và tiếng tách riêng, đủ dài để thử huỷ
  spawnSync(path.join(ff, 'bin/ffmpeg'), ['-v', 'error', '-i', path.join(process.env.SAMPLES, 'Phim 1.mp4'), '-c', 'copy', '-f', 'dash', path.join(tmp, 'm.mpd')], { env: { LD_LIBRARY_PATH: path.join(ff, 'lib') } });
  let slow = false, hold = false, mode = '', refused = 0;
  fs.copyFileSync(path.join(process.env.SAMPLES, 'Phim 1.mp4'), path.join(tmp, 'v.mp4')); fs.copyFileSync(path.join(process.env.SAMPLES, 'Phim 2.mp4'), path.join(tmp, 'w.mp4'));
  spawnSync(path.join(ff, 'bin/ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=14', '-vf', 'noise=alls=40:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '6M', '-pix_fmt', 'yuv420p', '-movflags', 'faststart', path.join(tmp, 'big.mp4')], { env: { LD_LIBRARY_PATH: path.join(ff, 'lib') } });
  const srv = http.createServer(async (q, r) => { while (hold && /m4s/.test(q.url)) await new Promise((z) => setTimeout(z, 100)); const f = path.join(tmp, path.basename(q.url)); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } if (slow && /m4s/.test(f)) return;
    if (/\.mp4$/.test(f)) {
      const b = fs.readFileSync(f), m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), ua = q.headers['user-agent'] || '';
      // 'chunk': như YouTube, chỉ nhận yêu cầu từng đoạn; 'block': chỉ yt-dlp lấy được
      if ((mode === 'chunk' && (/Lavf/.test(ua) || (m && !m[2] && !q.headers['sec-fetch-mode']))) || (mode === 'cut' && q.headers['accept-encoding'] === 'identity' && m?.[2] && +m[1] > 0) || (mode === 'block' && q.headers['accept-encoding'] === 'identity' && m?.[2])) { refused++; r.statusCode = 403; return r.end(); }
      const s = m ? +m[1] : 0, e = Math.min(m?.[2] ? +m[2] : b.length - 1, b.length - 1);
      r.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': e - s + 1, ...(m ? { 'content-range': `bytes ${s}-${e}/${b.length}` } : {}) });
      return r.end(b.subarray(s, e + 1));
    } r.setHeader('content-type', f.endsWith('mpd') ? 'application/dash+xml' : f.endsWith('html') ? 'text/html' : 'video/mp4'); r.end(fs.readFileSync(f)); }).listen(0);
  fs.writeFileSync(path.join(tmp, 'trong.html'), '<!doctype html><p>Không có video</p>');
  const local = `http://localhost:${srv.address().port}/m.mpd`;
  const data = path.join(tmp, 'data'); fs.mkdirSync(path.join(data, 'cong-cu'), { recursive: true });
  fs.mkdirSync(path.join(data, 'cong-cu/yt-thu')); fs.copyFileSync(path.join(process.env.TOOLS, 'deno'), path.join(data, 'cong-cu/deno')); fs.copyFileSync(path.join(process.env.TOOLS, 'yt-dlp_linux'), path.join(data, 'cong-cu/yt-thu/yt-dlp_linux')); fs.writeFileSync(path.join(data, 'cong-cu/yt-thu/xong'), '');
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', root], env: { ...process.env, N_DATA: data } });
  app.process().stderr.on('data', (d) => { if (/live:|yt-dlp:/.test(d)) console.log('  main:', String(d).trim().slice(0, 400)); });
  const p = await app.firstWindow(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => { bad++; console.log('LỖI JS', e.message); });
  const wait = (f, a, ms = 30000) => p.waitForFunction(f, a, { timeout: ms });
  const save = (o) => app.evaluate(({ dialog }, x) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: x }); }, o);
  const go = async (u) => { await p.keyboard.press('Control+l'); await p.fill('#linkUrl', u); await p.keyboard.press('Enter'); };
  await p.waitForSelector('#home:not([hidden])');
  await t('link sai báo lỗi', async () => { await go('ftp://abc'); await wait(() => /không hợp lệ/.test($('linkMsg').textContent)); await p.click('#linkClose'); await go(local.replace('m.mpd', 'trong.html')); await wait(() => $('linkMsg').className === 'err'); console.log('     ', await p.textContent('#linkMsg')); await p.click('#linkClose'); }, p);
  await t('dán link mở hộp thoại', async () => { await p.evaluate(() => { const d = new DataTransfer(); d.setData('text', 'https://a.b/c'); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); }); assert.equal(await p.inputValue('#linkUrl'), 'https://a.b/c'); await p.screenshot({ path: path.join(process.env.SHOTS, 'link1.png') }); await p.click('#linkClose'); }, p);
  await t('xem link Wikimedia và tua', async () => { await go(PAGE); await wait(() => V.item?.link || $('linkMsg').className === 'err'); if (/giới hạn/.test(await p.textContent('#linkMsg'))) { console.log('      Wikimedia đang giới hạn, bỏ qua'); return p.click('#linkClose'); } await wait(() => V.item?.link && video.videoWidth > 0 && P.time > 0.5); await p.evaluate(() => P.seek(120)); await wait(() => P.want === null && P.time > 120.3 && P.time < 126); await p.screenshot({ path: path.join(process.env.SHOTS, 'link2.png') }); assert(await p.evaluate(() => $('trimBtn').hidden && $('trashBtn').hidden && !$('dlBtn').hidden)); await p.keyboard.press('Delete'); await p.keyboard.press('Escape'); }, p);
  await t('xem link DASH hình tiếng tách riêng', async () => { await go(local); await wait(() => V.item?.link && /localhost/.test(V.item.page) && P.time > 0.5 && P.info.duration > 11); await p.evaluate(() => P.seek(7)); await wait(() => P.want === null && P.time > 7.3 && P.time < 10 && !video.paused); }, p);
  const base = local.replace('m.mpd', '');
  await t('trang chỉ cho lấy từng đoạn: xem và tua trực tiếp', async () => { await p.keyboard.press('Escape'); mode = 'chunk'; await go(base + 'v.mp4'); await wait(() => /v\.mp4/.test(V.item?.page) && P.time > 0.5); await p.evaluate(() => P.seek(8)); await wait(() => P.want === null && P.time > 8.3 && !video.paused); assert(!(await p.evaluate(() => V.item.path))); }, p);
  await t('trang chặn xem trực tiếp: tự tải tạm rồi phát', async () => { await p.keyboard.press('Escape'); mode = 'block'; await go(base + 'w.mp4'); await wait(() => /w\.mp4/.test(V.item?.page) && V.item.path && P.time > 0.5 && $('stageMsg').hidden && $('fail').hidden && $('trimBtn').hidden); assert(refused > 0); mode = ''; await p.keyboard.press('Escape'); await go(local); await wait(() => /mpd/.test(V.item?.page) && P.time > 0.3); }, p);
  await t('trang ngắt giữa chừng: phát tiếp từ chỗ đang xem', async () => { await p.keyboard.press('Escape'); mode = 'cut'; await go(base + 'big.mp4'); await wait(() => /big/.test(V.item?.page) && !V.item.path && P.time > 0.5); await wait(() => V.item.path && P.time > 3 && !video.paused && $('fail').hidden, null, 45000); mode = ''; await p.keyboard.press('Escape'); await go(local); await wait(() => /mpd/.test(V.item?.page) && P.time > 0.3); }, p);
  const done = (n) => wait((x) => [...D.values()].some((d) => d.name === x && d.state === 'done'), n, 40000);
  await t('tải ngầm: vẫn xem, thấy tiến trình, mở được link khác', async () => {
    await p.evaluate(() => { window.pcts = new Set(); api.on('download', (d) => pcts.add(d.p)); });
    await save(path.join(tmp, 'Tải về 100%.mp4')); hold = true; await p.keyboard.press('d'); await wait(() => !document.querySelector('#viewer .dlt').hidden);
    assert(await p.evaluate(() => !video.paused && !document.querySelector('dialog[open]')));
    await go(base + 'v.mp4'); await wait(() => /v\.mp4/.test(V.item?.page) && P.time > 0.5 && D.size === 1 && [...D.values()][0].state === 'run');
    await p.click('#viewer .dlt'); await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.SHOTS, 'tai1.png') });
    hold = false; await done('Tải về 100%.mp4'); assert(await p.evaluate(() => pcts.size > 2 && V.item.link)); await p.screenshot({ path: path.join(process.env.SHOTS, 'tai2.png') });
    await p.getByLabel('Xem video').click(); await wait(() => V.item?.path?.endsWith('100%.mp4') && P.time > 0.3 && P.info.hasAudio && !$('trimBtn').hidden && $('downloads').hidden); await p.keyboard.press('Escape');
  }, p);
  await t('hai video tải cùng lúc, một MP3', async () => {
    for (const [n, q] of [['a.mp3', 'mp3'], ['b.mp4', '720']]) { await save(path.join(tmp, n)); await p.keyboard.press('Control+l'); await p.fill('#linkUrl', local); await p.selectOption('#linkQ', q); await p.click('#linkSave'); await wait((x) => [...D.values()].some((d) => d.name === x), n); }
    await done('a.mp3'); await done('b.mp4'); assert(fs.statSync(path.join(tmp, 'a.mp3')).size > 10000 && fs.statSync(path.join(tmp, 'b.mp4')).size > 10000);
  }, p);
  await t('huỷ tải thì dừng sạch', async () => {
    slow = true; await save(path.join(tmp, 'h.mp4')); await p.keyboard.press('Control+l'); await p.fill('#linkUrl', local); await p.click('#linkSave'); await wait(() => [...D.values()].some((d) => d.name === 'h.mp4')); await p.waitForTimeout(3000);
    await p.click('#library .dlt'); await p.getByLabel('Huỷ tải').click(); await wait(() => ![...D.values()].some((d) => d.name === 'h.mp4')); await new Promise((r) => setTimeout(r, 600));
    assert(!fs.readdirSync(tmp).some((f) => /^(~nview|h\.mp4)/.test(f))); assert.equal(spawnSync('pgrep', ['-f', 'cong-cu/yt-thu']).stdout.toString(), '');
  }, p);
  await app.close(); srv.close(); srv.closeAllConnections(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})();
