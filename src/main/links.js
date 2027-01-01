'use strict';
// Xem và tải video theo link, dùng yt-dlp. Công cụ được tải về ở lần dùng đầu và tự cập nhật,
// vì các trang như YouTube thay đổi liên tục.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const http = require('http');
const https = require('https');
const path = require('path');
const media = require('./media');
const { langName } = require('./subs');
const { unzip } = require('./zip');

const WIN = process.platform === 'win32';
const YT = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
const DENO = 'https://github.com/denoland/deno/releases/latest/download/';
const ytName = WIN ? 'yt-dlp.exe' : 'yt-dlp_linux';
const ytZip = WIN ? 'yt-dlp_win.zip' : 'yt-dlp_linux.zip';
const denoZip = WIN ? 'deno-x86_64-pc-windows-msvc.zip' : 'deno-x86_64-unknown-linux-gnu.zip';

let dir, get;
const init = (o) => { dir = o.dir; get = o.fetch; tidyTools().catch(() => {}); };
const yt = () => path.join(ytDir, ytName);
const deno = () => path.join(dir, WIN ? 'deno.exe' : 'deno');
const exists = (p) => fsp.access(p).then(() => true, () => false);

async function download(url) {
  let r;
  try { r = await get(url); } catch { throw new Error('Không có kết nối mạng để tải công cụ xem link.'); }
  if (!r.ok) throw new Error(`Không tải được công cụ xem link (mã ${r.status}).`);
  return Buffer.from(await r.arrayBuffer());
}
async function put(file, data) {
  const tmp = `${file}.${crypto.randomBytes(3).toString('hex')}`;
  await fsp.writeFile(tmp, data, { mode: 0o755 });
  try { await fsp.rename(tmp, file); } catch (e) { await fsp.rm(tmp, { force: true }); throw e; }
}
// Bản dạng thư mục khởi động nhanh hơn bản một tệp. Mỗi bản nằm ở thư mục riêng, có tệp "xong" khi đã giải nén đủ.
let ytDir = null;
async function findYt() {
  const all = [];
  for (const n of await fsp.readdir(dir).catch(() => [])) {
    const st = n.startsWith('yt-') && await fsp.stat(path.join(dir, n, 'xong')).catch(() => null);
    if (st) all.push({ p: path.join(dir, n), t: st.mtimeMs });
  }
  return all.sort((a, b) => b.t - a.t)[0] || null;
}
// Dọn bản cũ lúc mở ứng dụng, khi chưa có gì đang chạy
async function tidyTools() {
  const keep = await findYt();
  if (!keep) return;
  for (const n of await fsp.readdir(dir)) if (/^yt-/.test(n) && path.join(dir, n) !== keep.p) await fsp.rm(path.join(dir, n), { recursive: true, force: true }).catch(() => {});
}
async function updateYt() {
  const sums = await download(YT + 'SHA2-256SUMS');
  const want = String(sums).split('\n').find((l) => l.trim().endsWith('  ' + ytZip))?.split(/\s+/)[0];
  if (!want) throw new Error('Không tìm thấy công cụ xem link. Hãy thử lại sau.');
  const to = path.join(dir, `yt-${want.slice(0, 12)}`), mark = path.join(to, 'xong');
  if (await exists(mark)) await fsp.utimes(mark, new Date(), new Date()); // vẫn là bản mới nhất
  else {
    const data = await download(YT + ytZip);
    if (crypto.createHash('sha256').update(data).digest('hex') !== want) throw new Error('Công cụ xem link tải về bị lỗi. Hãy thử lại.');
    for (const f of unzip(data)) {
      const p = path.join(to, f.name);
      if (f.name.endsWith('/') || !p.startsWith(to + path.sep)) continue;
      await fsp.mkdir(path.dirname(p), { recursive: true });
      await fsp.writeFile(p, f.data(), { mode: 0o755 });
    }
    await fsp.writeFile(mark, '');
  }
  ytDir = to;
}
const unzipFirst = (b) => unzip(b).next().value.data();

let preparing = null, updating = null;
function prepare(status) {
  preparing ??= (async () => {
    await fsp.mkdir(dir, { recursive: true });
    const have = await findYt();
    ytDir = have?.p || null;
    const need = [];
    if (!have) need.push(updateYt());
    if (!(await exists(deno()))) need.push(download(DENO + denoZip).then((z) => put(deno(), unzipFirst(z))));
    if (need.length) { status('Đang tải công cụ xem link, chỉ lần đầu (khoảng 70 MB)'); await Promise.all(need); }
    // Cập nhật ngầm, lần mở link sau mới dùng bản mới
    else if (Date.now() - have.t > 3 * 864e5) updating ??= updateYt().catch(() => {}).finally(() => { updating = null; });
  })().finally(() => { preparing = null; });
  return preparing;
}

// Một việc "xem" tại một thời điểm; tải về thì chạy ngầm, nhiều việc cùng lúc.
let viewing = null;
const downloads = new Map();
function kill(c) {
  if (!c || c.exitCode !== null) return;
  // yt-dlp chạy thêm tiến trình con nên phải dừng cả cây
  if (WIN) spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true }).on('error', () => c.kill());
  else { try { process.kill(-c.pid, 'SIGKILL'); } catch { c.kill('SIGKILL'); } }
}
const stop = (t) => { if (t) { t.cancelled = true; kill(t.child); } };
const cancelView = () => stop(viewing);
const cancelDownload = (id) => stop(downloads.get(id));
const cancelAll = () => { cancelView(); dropPrefetch(); downloads.forEach(stop); };
const running = () => downloads.size > 0;

function explain(err) {
  const e = err.toLowerCase();
  if (/private|log ?in|sign in|cookies|members-only|registered users/.test(e)) return 'Video này riêng tư hoặc cần đăng nhập nên không mở được.';
  if (/unsupported url/.test(e)) return 'Không tìm thấy video ở link này.';
  if (/drm/.test(e)) return 'Video này có khoá bản quyền (DRM) nên không mở được.';
  if (/not available in your country|geo/.test(e)) return 'Video này bị chặn ở khu vực của bạn.';
  if (/getaddrinfo|timed out|connection|network|unable to connect/.test(e)) return 'Không kết nối được tới trang này. Hãy kiểm tra mạng rồi thử lại.';
  if (/unavailable|removed|404|not found/.test(e)) return 'Video không tồn tại hoặc đã bị gỡ.';
  if (/429|too many requests/.test(e)) return 'Trang này đang tạm giới hạn lượt truy cập. Hãy đợi một lúc rồi thử lại.';
  const last = err.trim().split('\n').filter((l) => /^ERROR/.test(l)).pop();
  return `Không mở được link này. ${last ? last.replace(/^ERROR:\s*/, '').slice(0, 220) : ''}`.trim();
}

function run(args, task, onLine) {
  return new Promise((resolve, reject) => {
    const c = spawn(yt(), ['--ignore-config', '--no-playlist', '--playlist-items', '1', '--no-warnings', '--socket-timeout', '20', '--encoding', 'utf-8',
      '--js-runtimes', `deno:${deno()}`, '--ffmpeg-location', path.dirname(media.bins().ffmpeg), ...args],
    { windowsHide: true, detached: !WIN, env: { ...media.bins().env, LD_LIBRARY_PATH: '', PYTHONIOENCODING: 'utf-8' } });
    task.child = c;
    if (task.cancelled) kill(c);
    const out = [];
    let err = '';
    c.stdout.on('data', (d) => { if (onLine) String(d).split(/[\r\n]+/).forEach(onLine); else out.push(d); });
    c.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    c.on('error', reject);
    c.on('close', (code) => {
      if (task.cancelled) reject(Object.assign(new Error('Đã huỷ'), { cancelled: true }));
      else if (code) { console.error('yt-dlp:', err.trim().slice(-600)); log(`yt-dlp: ${err.trim().split('\n').pop()}`); reject(new Error(explain(err))); } else resolve(Buffer.concat(out).toString('utf8'));
    });
  });
}
// Mở link mới thì bỏ link đang mở dở
async function view(fn) {
  while (viewing) { const t = viewing; stop(t); await t.done; }
  const t = viewing = {};
  let end;
  t.done = new Promise((r) => { end = r; });
  try { return await fn(t); } finally { viewing = null; end(); }
}

function check(url) {
  let u;
  try { u = new URL(url.trim()); } catch { /* báo lỗi bên dưới */ }
  if (!u || !/^https?:$/.test(u.protocol)) throw new Error('Link không hợp lệ. Link cần bắt đầu bằng https://');
  return tidy(u);
}
// Link phát trực tiếp kiểu VLC, FFmpeg đọc thẳng. Trả về null nếu không phải.
const STREAM = /^(rtsps?|rtmps?|udp|rtp|srt):\/\/([^\s/]+)(\/\S*)?$/i;
function streamOf(link) {
  const m = STREAM.exec(link.trim());
  if (!m) return null;
  const kind = m[1].toLowerCase(), host = m[2].replace(/^.*@/, ''); // bỏ tên và mật khẩu khỏi phần hiện ra
  // VLC viết udp://@:1234 để nghe ở cổng 1234 trên máy này
  const url = /^(udp|rtp)$/.test(kind) ? `${kind}://${host.replace(/^:/, '0.0.0.0:')}${m[3] || ''}` : link.trim();
  const args = { rtsp: ['-rtsp_flags', 'prefer_tcp', '-timeout', '10000000'], udp: ['-timeout', '10000000', '-fifo_size', '100000', '-overrun_nonfatal', '1'], rtp: ['-listen_timeout', '10'], srt: ['-connect_timeout', '10000'], rtmp: ['-rw_timeout', '10000000'] }[kind.replace(/^(rtsp|rtmp)s$/, '$1')];
  return { url, args: [...args, '-analyzeduration', '2000000'], kind, title: host.replace(/^:/, 'Cổng ') };
}
// Link YouTube chép từ thanh địa chỉ hay kèm danh sách phát và tham số thừa; chỉ giữ mã video.
function tidy(u) {
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com') id = u.pathname === '/watch' ? u.searchParams.get('v') : /^\/(?:shorts|live|embed)\/([^/]+)/.exec(u.pathname)?.[1];
  return /^[\w-]{11}$/.test(id || '') ? `https://www.youtube.com/watch?v=${id}` : u.href;
}

// ---------- Cầu nối ----------
// Nhiều trang (YouTube...) từ chối hoặc bóp tốc độ khi FFmpeg đòi cả tệp một lần.
// Cầu nối này lấy từng đoạn nhỏ với đúng header như yt-dlp rồi đưa lại cho FFmpeg.
const CHUNK = 4 << 20;
const agents = { 'http:': new http.Agent({ keepAlive: true }), 'https:': new https.Agent({ keepAlive: true }) };
function request(url, headers, signal, hops = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const r = (u.protocol === 'https:' ? https : http).get(u, { headers, agent: agents[u.protocol], signal, timeout: 15000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
        res.resume();
        const next = new URL(res.headers.location, u);
        const h = { ...headers };
        if (next.host !== u.host) delete h.Cookie;
        resolve(request(next.href, h, signal, hops + 1));
      } else if (res.statusCode >= 400) { res.resume(); reject(Object.assign(new Error(`máy chủ trả mã ${res.statusCode}`), { status: res.statusCode })); } else resolve(res);
    });
    r.on('timeout', () => r.destroy(new Error('máy chủ không phản hồi')));
    r.on('error', reject);
  });
}
async function relay(req, res) {
  const [, id, n] = req.url.split('/');
  const input = opened.get(id)?.inputs[n];
  if (!input) { res.writeHead(404); return res.end(); }
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const from = m ? +m[1] : 0;
  let pos = from, end = m?.[2] ? +m[2] : Infinity, fails = 0;
  try {
    while (pos <= end) {
      try {
        const up = await request(input.url, { ...input.head, 'Accept-Encoding': 'identity', Range: `bytes=${pos}-${Math.min(end, pos + CHUNK - 1)}` }, stop.signal);
        const total = +/\/(\d+)$/.exec(up.headers['content-range'] || '')?.[1];
        const whole = up.statusCode !== 206; // máy chủ không hỗ trợ lấy từng đoạn
        if (whole && pos > 0) throw Object.assign(new Error('máy chủ không cho tua'), { status: 416 });
        if (total) end = Math.min(end, total - 1);
        if (!res.headersSent) {
          const type = { 'Content-Type': up.headers['content-type'] || 'video/mp4' };
          if (whole) res.writeHead(200, { ...type, ...(up.headers['content-length'] ? { 'Content-Length': up.headers['content-length'] } : {}) });
          else res.writeHead(m ? 206 : 200, { ...type, 'Accept-Ranges': 'bytes', ...(total ? { 'Content-Length': end - from + 1, ...(m ? { 'Content-Range': `bytes ${from}-${end}/${total}` } : {}) } : {}) });
        }
        let got = 0;
        for await (const d of up) {
          got += d.length; pos += d.length;
          if (!res.write(d)) await new Promise((r) => { const go = () => { res.off('drain', go); res.off('close', go); r(); }; res.on('drain', go); res.on('close', go); });
          if (stop.signal.aborted) return;
        }
        fails = 0;
        if (whole || !got) break;
      } catch (e) {
        if (stop.signal.aborted) return;
        if (e.status === 416 || e.status === 403 || e.status === 404 || ++fails > 3) throw e;
        await new Promise((r) => setTimeout(r, 400 * fails));
      }
    }
    res.end();
  } catch (e) {
    log(`cầu nối: ${new URL(input.url).hostname}: ${e.message}`);
    if (!res.headersSent) { res.writeHead(e.status || 502); res.end(); } else res.destroy();
  }
}
let bridge = null;
const port = () => (bridge ??= new Promise((resolve, reject) => {
  const s = http.createServer((q, r) => { relay(q, r); });
  s.on('error', (e) => { bridge = null; reject(e); });
  s.listen(0, '127.0.0.1', () => { s.unref(); resolve(s.address().port); });
}));

// Nhật ký ngắn để tìm lỗi, không ghi link hay tên video.
function log(text) {
  const f = path.join(dir, '../nhat-ky.txt');
  try {
    if (fs.existsSync(f) && fs.statSync(f).size > 2e5) fs.rmSync(f);
    fs.appendFileSync(f, `${new Date().toISOString()} ${text.replace(/[a-z]+:\/\/\S+/gi, '<link>').slice(0, 600)}\n`);
  } catch { /* bỏ qua */ }
}

// ---------- Xem ----------
const opened = new Map();
const H = '[protocol^=http][protocol!*=dash]', M = '[protocol^=m3u8]';
const VIEW = `bv*${H}[height<=720]+ba${H}/b${H}[height<=720]/bv*${M}+ba${M}/b${M}/bv*${H}+ba${H}/b${H}/b/bv*`;

function toInput(f) {
  const headers = Object.entries(f.http_headers || {}).filter(([k]) => !/^accept-encoding$/i.test(k));
  const cookie = (f.cookies || '').split('; ').filter((p) => p.includes('=') && !/^(domain|path|expires|max-age|samesite)=/i.test(p)).join('; ');
  if (cookie) headers.push(['Cookie', cookie]);
  const dash = /dash/.test(f.protocol || '') && f.manifest_url;
  return {
    url: dash ? f.manifest_url : f.url,
    plain: /^https?$/.test(f.protocol || ''),
    head: Object.fromEntries(headers),
    headers: headers.map(([k, v]) => `${k}: ${String(v).replace(/[\r\n]/g, ' ')}\r\n`).join(''),
  };
}

// Phụ đề người làm video đăng, cộng bản tự động tiếng Việt, tiếng Anh và tiếng gốc
function listSubs(j) {
  const out = [];
  const add = (group, auto) => {
    for (const [lang, fs_] of Object.entries(group || {})) {
      if (auto && !/^(vi|en)$|-orig$/.test(lang)) continue;
      const f = fs_.find((x) => x.ext === 'vtt' && /^https?:/.test(x.url)) || fs_.find((x) => x.ext === 'srt' && /^https?:/.test(x.url));
      if (f && lang !== 'live_chat') out.push({ lang, label: langName(lang.replace(/-orig$/, '')) + (auto ? ' (tự động)' : ''), url: f.url, head: f.http_headers || j.http_headers || {} });
    }
  };
  add(j.subtitles, false); add(j.automatic_captions, true);
  return out.slice(0, 60);
}
async function loadSub(id, n) {
  const s = opened.get(id)?.subs[n];
  if (!s) throw new Error('Link đã hết hạn, hãy mở lại.');
  const res = await request(s.url, { ...s.head, 'Accept-Encoding': 'identity' }).catch((e) => { throw new Error(e.status === 429 ? 'Trang đang tạm giới hạn phụ đề này. Hãy thử lại sau.' : 'Không tải được phụ đề.'); });
  const parts = [];
  for await (const d of res) parts.push(d);
  return Buffer.concat(parts).toString('utf8');
}

async function open(link, status) {
  const s = streamOf(link);
  if (s) return view(async () => {
    const id = crypto.randomBytes(8).toString('hex'), info = { duration: 0, fps: 30, width: 0, height: 0, vcodec: '', acodec: null, hasAudio: true, hdr: false, bitrate: 0, direct: false };
    if (opened.size > 50) opened.clear();
    opened.set(id, { inputs: [], feed: [{ url: s.url, args: s.args }], info, subs: [] });
    return { id, page: '', stream: true, title: s.title, site: `Phát trực tiếp (${s.kind})`, author: '', info, subs: [] };
  });
  const url = check(link);
  return view(async (t) => {
    await prepare(status);
    status('Đang đọc link');
    let j = JSON.parse(await run(['-J', '-f', VIEW, '-S', 'res:720,hdr:SDR,vcodec:h264,acodec:aac', '--', url], t));
    if (j._type === 'playlist') j = j.entries?.find(Boolean);
    if (!j) throw new Error('Không tìm thấy video ở link này.');
    const fs_ = j.requested_formats || [j];
    const v = fs_.find((f) => f.vcodec !== 'none') || null;
    const a = fs_.find((f) => f !== v && f.acodec !== 'none') || null;
    if (!v?.url && !v?.manifest_url) throw new Error('Link này không có hình ảnh video.');
    const id = crypto.randomBytes(8).toString('hex');
    const info = {
      duration: j.is_live ? 0 : Number(j.duration) || 0, fps: v.fps || 30, width: v.width || 0, height: v.height || 0,
      vcodec: v.vcodec || '', acodec: (a || v).acodec || null, hasAudio: !!a || v.acodec !== 'none', hdr: /^(HDR|HLG|DV)/.test(v.dynamic_range || ''), bitrate: 0, direct: false,
    };
    const inputs = [toInput(v), ...(a ? [toInput(a)] : [])];
    const p = await port();
    const feed = inputs.map((i, n) => (i.plain ? { url: `http://127.0.0.1:${p}/${id}/${n}` } : i));
    if (opened.size > 50) opened.clear();
    const subs = listSubs(j);
    opened.set(id, { inputs, feed, info, subs });
    if (!info.duration && !j.is_live) info.duration = await media.remoteDuration(feed[0]).catch(() => 0);
    return { id, page: url, title: j.title || url, site: j.extractor_key === 'Generic' ? new URL(url).hostname : j.extractor_key, author: j.uploader || j.channel || '', info, subs: subs.map((x, n) => ({ id: `net:${n}`, label: x.label, lang: x.lang })) };
  });
}
function live(id, ss) {
  const o = opened.get(id);
  if (!o) throw new Error('Link đã hết hạn, hãy mở lại.');
  return media.liveFrom(o.feed, o.info, ss);
}

// ---------- Tải ----------
// YouTube chia sẵn thành nhiều phần để tải song song
const PARTS = ['--extractor-args', 'youtube:formats=dashy'];
// Đọc link trước trong lúc người dùng còn chọn chất lượng và chỗ lưu
let early = null;
function prefetch(link) {
  const url = check(link);
  if (early?.url === url && Date.now() - early.t < 6e5) return;
  dropPrefetch();
  const task = {};
  early = { url, task, t: Date.now(), json: prepare(() => {}).then(() => run(['-J', ...PARTS, '--', url], task)).then((text) => (JSON.parse(text)?.formats?.length ? text : null)).catch(() => null) };
}
function dropPrefetch() { stop(early?.task); early = null; }

const QUALITY = { best: 'res', 1080: 'res:1080', 720: 'res:720', 480: 'res:480' };
async function save(link, quality, out, status, onProgress, t) {
  const url = check(link);
  onProgress(0);
  await prepare(status);
  status('Đang đọc link');
  let ready = null;
  if (early?.url === url && Date.now() - early.t < 6e5) {
    t.child = early.task.child; // bấm huỷ thì dừng luôn việc đọc trước
    ready = await early.json;
  }
  const work = path.join(path.dirname(out), `~nview-${crypto.randomBytes(4).toString('hex')}`);
  await fsp.mkdir(work);
  try {
    const kind = quality === 'mp3'
      ? ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '0']
      : ['-f', 'bv*+ba/b', '-S', `${QUALITY[quality] || QUALITY[1080]},vcodec:h264,acodec:aac`, '--merge-output-format', 'mp4', '--remux-video', 'mp4'];
    let part = 0, last = 0;
    const info = path.join(work, 'info.json');
    if (ready) await fsp.writeFile(info, ready);
    const fetchIt = (from) => run([...kind, '-N', '8', ...PARTS, '--newline', '--progress', '--progress-template', 'download:NV %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.fragment_index)s %(progress.fragment_count)s',
      '-o', path.join(work, 'video.%(ext)s'), ...from], t, (l) => {
      const m = /^NV (\d+) (\S+) (\S+) (\S+) (\S+)/.exec(l);
      if (!m) return;
      const f = Number(m[5]) > 0 && Number(m[4]) >= 0 ? m[4] / m[5] : m[1] / (Number(m[2]) || Number(m[3]) || Infinity);
      // Hình và tiếng tải lần lượt: phần hình chiếm phần lớn thanh tiến trình
      if (f < last - 0.5) part++;
      last = f;
      status(quality === 'mp3' && f >= 1 ? 'Đang chuyển sang MP3' : part && quality !== 'mp3' ? 'Đang tải tiếng' : 'Đang tải');
      onProgress(quality === 'mp3' ? f * 0.95 : part ? 0.9 + Math.min(f, 1) * 0.08 : f * 0.9);
    });
    const direct = ['--', url];
    // Thông tin đọc trước có thể đã hết hạn: khi lỗi thì đọc lại từ đầu
    await (ready ? fetchIt(['--load-info-json', info]).catch((e) => { if (e.cancelled) throw e; dropPrefetch(); part = last = 0; return fetchIt(direct); }) : fetchIt(direct));
    const ext = path.extname(out);
    const made = (await fsp.readdir(work)).find((f) => f === `video${ext}`);
    if (!made) throw new Error('Tải xong nhưng không tạo được tệp. Hãy thử chất lượng khác.');
    await fsp.rename(path.join(work, made), out);
    const result = await media.probe(out).catch(() => null);
    return { out, duration: result?.duration || 0 };
  } catch (e) {
    if (e.cancelled) return { cancelled: true };
    throw e;
  } finally { await fsp.rm(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => {}); }
}
async function saveInBackground(id, link, quality, out, status, onProgress) {
  const t = {};
  downloads.set(id, t);
  try { return await save(link, quality, out, status, onProgress, t); } finally { downloads.delete(id); }
}

// Dự phòng khi không xem trực tiếp được: tải tạm bản 720p rồi phát như tệp thường.
async function cache(link, folder, status) {
  const out = path.join(folder, `link-${crypto.createHash('sha1').update(check(link)).digest('hex')}.mp4`);
  if (await exists(out)) return out;
  let note = '';
  const r = await view((t) => save(link, '720', out, (s) => { note = s; status(s); }, (v) => status(`${note || 'Đang tải'} ${Math.round(v * 100)}%`), t));
  return r.cancelled ? null : out;
}

module.exports = { init, loadSub, cache, log, open, live, save: saveInBackground, prefetch, dropPrefetch, cancelView, cancelDownload, cancelAll, running, check, unzipFirst };
