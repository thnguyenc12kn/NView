// Tìm video với yt-dlp giả. Chạy: TOOLS=... SHOTS=... SAMPLES=... xvfb-run node test/search.test.js
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert'), http = require('http');
const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tim-'));
let bad = 0;
(async () => {
  const srv = http.createServer((q, r) => { const b = fs.readFileSync(path.join(process.env.SAMPLES, 'Phim 1.mp4')), m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), s = m ? +m[1] : 0, e = Math.min(m?.[2] ? +m[2] : Infinity, b.length - 1); r.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': e - s + 1, ...(m ? { 'content-range': `bytes ${s}-${e}/${b.length}` } : {}) }); r.end(b.subarray(s, e + 1)); }).listen(0);
  const ct = path.join(tmp, 'data/cong-cu'); fs.mkdirSync(ct, { recursive: true });
  fs.copyFileSync(path.join(process.env.TOOLS, 'deno'), path.join(ct, 'deno')); fs.copyFileSync(path.join(process.env.TOOLS, 'yt-dlp_linux'), path.join(ct, 'that'));
  fs.writeFileSync(path.join(ct, 'yt-dlp_linux'), `#!/usr/bin/python3 -I
import sys, json, os, re, time
a = sys.argv[1:]; open(${JSON.stringify(path.join(tmp, 'args'))}, 'a').write(json.dumps(a) + '\\n')
m = re.match(r'ytsearch(\\d+):(.*)', a[-1], re.S)
if m:
    q = m[2]
    if q == 'mất mạng': sys.exit(print('ERROR: unable to connect', file=sys.stderr) or 1)
    if q == 'lâu': time.sleep(60)
    n = 0 if q == 'không có' else min(int(m[1]), 30)
    print(json.dumps({'_type': 'playlist', 'entries': [None] + [{'id': 'video%06d' % i, 'title': ('<b>Nhạc</b> & phim ' + str(i)) * (1 + 5 * (i == 1)), 'channel': 'Kênh %d' % i, 'duration': None if i == 2 else 61 + i * 700, 'live_status': 'is_live' if i == 2 else None, 'view_count': [999, 45200, None, 1234567, 2000000000][i % 5]} for i in range(n)]})); sys.exit()
a[-1] = re.sub(r'^https://www.youtube.com/watch.v=.*', 'http://localhost:${srv.address().port}/v.mp4', a[-1])
os.execv(${JSON.stringify(path.join(ct, 'that'))}, ['yt-dlp'] + a)
`, { mode: 0o755 });
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', root], env: { ...process.env, N_DATA: path.join(tmp, 'data') } });
  const p = await app.firstWindow(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => { bad++; console.log('LỖI JS', e.message); });
  const t = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { bad++; console.log('LỖI ', n, '-', e.message.slice(0, 400)); await p.screenshot({ path: path.join(process.env.SHOTS, 'loi-tim.png') }); } };
  const wait = (f, a) => p.waitForFunction(f, a, { timeout: 15000 }), find = async (q) => { await p.fill('#linkUrl', q); await p.keyboard.press('Enter'); }, hits = () => p.locator('#found .hit').count();
  await p.waitForSelector('#home:not([hidden])');
  // Ảnh bìa giả vì bài thử không vào YouTube
  const jpg = fs.readFileSync(path.join(root, 'build/icon.png')).toString('base64');
  await app.evaluate(({ ipcMain }, b) => { ipcMain.removeHandler('videoPicture'); ipcMain.handle('videoPicture', () => ({ ok: `data:image/png;base64,${b}` })); }, jpg);
  await t('tìm theo tên, hiện danh sách', async () => {
    await p.click('#homeLink'); assert.equal((await p.textContent('#linkGo')).trim(), 'Tìm'); assert(!(await p.isVisible('#linkSave')));
    await find('  -nhạc "xuân"   & $(id) '); await wait(() => document.querySelectorAll('#found .hit').length === 20); await wait(() => $('found').querySelectorAll('img').length === 20);
    const a = JSON.parse(fs.readFileSync(path.join(tmp, 'args'), 'utf8').trim()); assert.deepEqual(a.slice(-2), ['--', 'ytsearch20:-nhạc "xuân" & $(id)']);
    const x = await p.textContent('#found'); assert(x.includes('<b>Nhạc</b> & phim 0') && x.includes('45 nghìn lượt xem') && x.includes('1,2 triệu') && x.includes('2 tỷ') && x.includes('Trực tiếp'), x.slice(0, 400));
    await p.waitForTimeout(200); await p.screenshot({ path: path.join(process.env.SHOTS, 'tim.png') });
  });
  await t('xem thêm', async () => { await p.click('#found .more'); await wait(() => document.querySelectorAll('#found .hit').length === 30); assert.equal(await p.locator('#found .more').count(), 0); });
  await t('bấm là xem, quay lại thấy kết quả', async () => { await p.click('#found .see >> nth=3'); await wait(() => V.item?.link && P.time > 0.4); assert(!(await p.isVisible('#link'))); await p.keyboard.press('Escape'); await p.waitForSelector('#link[open]'); assert.equal(await hits(), 30); });
  await t('tải ngay từ danh sách', async () => { const o = path.join(tmp, 'tai.mp4'); await app.evaluate(({ dialog }, x) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: x }); }, o); await p.click('#found .hit >> nth=0 >> .ib'); await wait(() => [...D.values()].some((d) => d.state === 'done')); assert(fs.statSync(o).size > 10000); assert(await p.isVisible('#link')); });
  await t('không có kết quả, mất mạng, huỷ khi đang tìm', async () => {
    await find('không có'); await wait(() => /Không tìm thấy/.test($('linkMsg').textContent)); assert.equal(await hits(), 0);
    await find('mất mạng'); await wait(() => $('linkMsg').className === 'err' && /kết nối/.test($('linkMsg').textContent));
    for (const q of ['lâu', 'lâu']) { await find(q); await p.waitForTimeout(600); await p.keyboard.press('Escape'); await p.evaluate(() => openLinkDialog()); } // mở lại ngay lập tức
    await find('nhạc'); await wait(() => document.querySelectorAll('#found .hit').length === 20);
    assert(!/mất mạng/.test(fs.readFileSync(path.join(tmp, 'data/nhat-ky.txt'), 'utf8')));
  });
  await t('dán link thiếu https vẫn hiểu là link', async () => { await p.fill('#linkUrl', 'youtu.be/video000001'); assert.equal((await p.textContent('#linkGo')).trim(), 'Xem'); assert(await p.isVisible('#linkSave')); });
  await app.close(); srv.close(); srv.closeAllConnections(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} lỗi` : 'Tất cả đạt'); process.exit(bad ? 1 : 0);
})();
