'use strict';
// Mọi thao tác với tệp ảnh/video: nhận dạng, đọc thông tin, chuyển đổi để hiển thị, cắt và ghép.
const { spawn } = require('child_process');
const { Worker } = require('worker_threads');
const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const set = (s) => new Set(s.split(' '));
const NATIVE_IMG = set('jpg jpeg jpe jfif png apng gif webp avif bmp ico svg');
const HEIC = set('heic heif hif');
const RAW = set('cr2 cr3 crw nef nrw arw sr2 srf dng orf rw2 raf pef srw x3f rwl 3fr iiq erf kdc dcr mrw mos');
const CONV_IMG = set('tif tiff psd tga dds jxl jp2 j2k jpx pcx pbm pgm ppm pnm pam pfm exr qoi dpx xbm xpm xwd sgi rgb ras cur');
const VIDEO = set('mp4 m4v mov qt mkv webm avi wmv asf flv f4v mpg mpeg mpe m1v m2v ts mts m2ts m2t vob 3gp 3g2 ogv ogm rm rmvb divx xvid dv mxf mjpeg mjpg y4m wtv amv nut');

const extOf = (p) => path.extname(p).slice(1).toLowerCase();
function kindOf(p) {
  const e = extOf(p);
  if (VIDEO.has(e)) return 'video';
  if (NATIVE_IMG.has(e) || HEIC.has(e) || RAW.has(e) || CONV_IMG.has(e)) return 'image';
  return null;
}
const isNative = (p) => NATIVE_IMG.has(extOf(p));

let bin, cacheDir;
function init({ packaged, resources, root, cache }) {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const dir = packaged ? path.join(resources, 'ffmpeg')
    : process.platform === 'win32' ? path.join(root, 'vendor/ffmpeg-win') : path.join(root, 'vendor/ffmpeg-linux/bin');
  const env = { ...process.env };
  if (process.platform === 'linux') env.LD_LIBRARY_PATH = path.join(dir, '../lib');
  bin = { ffmpeg: path.join(dir, 'ffmpeg' + exe), ffprobe: path.join(dir, 'ffprobe' + exe), env };
  cacheDir = cache;
  fs.mkdirSync(cacheDir, { recursive: true });
  pruneCache().catch(() => {});
  hwArgs();
}

async function pruneCache() {
  const now = Date.now();
  for (const f of await fsp.readdir(cacheDir)) {
    const p = path.join(cacheDir, f);
    const st = await fsp.stat(p).catch(() => null);
    const days = f.startsWith('link-') ? 2 : f.startsWith('full-') ? 7 : 90;
    if (st && now - st.mtimeMs > days * 864e5) await fsp.rm(p, { force: true });
  }
}

const start = (tool, args) => spawn(bin[tool], args, { env: bin.env, windowsHide: true });
const src = (p) => 'file:' + p;

function run(tool, args, { input, onSpawn } = {}) {
  return new Promise((resolve, reject) => {
    const c = start(tool, args);
    onSpawn?.(c);
    const out = [];
    let err = '';
    c.stdout.on('data', (d) => out.push(d));
    c.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    c.stdin.on('error', () => {});
    c.stdin.end(input);
    c.on('error', reject);
    c.on('close', (code) => (code === 0 ? resolve({ out: Buffer.concat(out), err }) : reject(new Error(err.trim() || `${tool} lỗi ${code}`))));
  });
}

// Giới hạn số tiến trình nền chạy cùng lúc để máy không bị ì.
function limiter(n) {
  let active = 0;
  const q = [];
  const next = () => {
    if (active >= n || !q.length) return;
    active++;
    const [fn, res, rej] = q.shift();
    fn().then(res, rej).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((res, rej) => { q.push([fn, res, rej]); next(); });
}
const thumbLimit = limiter(3);
const heavyLimit = limiter(2);

async function cacheKey(p, prefix) {
  const st = await fsp.stat(p);
  return prefix + crypto.createHash('sha1').update(`${p}|${st.mtimeMs}|${st.size}`).digest('hex');
}
const exists = (p) => fsp.access(p).then(() => true, () => false);

// ---------- Thông tin video ----------
const probes = new Map();
async function probe(p) {
  const key = await cacheKey(p, '');
  if (!probes.has(key)) {
    if (probes.size > 500) probes.clear();
    const job = readProbe(p);
    probes.set(key, job);
    job.catch(() => probes.delete(key));
  }
  return probes.get(key);
}

const rate = (s) => { const [a, b] = String(s || '0/1').split('/').map(Number); return b ? a / b : 0; };

async function readProbe(p) {
  const { out } = await run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-show_data_hash', 'md5', '-of', 'json', src(p)]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!v) throw new Error('Tệp này không có hình ảnh video.');
  const audios = j.streams.filter((s) => s.codec_type === 'audio');
  const a = audios[0];
  let duration = Number(j.format.duration) || Number(v.duration) || 0;
  if (!duration) {
    const { err } = await run('ffmpeg', ['-i', src(p), '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-']);
    const t = [...err.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop();
    if (t) duration = +t[1] * 3600 + +t[2] * 60 + +t[3];
  }
  const rot = Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation) || 0;
  const turned = Math.abs(rot) % 180 === 90;
  const [sn, sd] = (v.sample_aspect_ratio || '1:1').split(':').map(Number);
  const sar = sn > 0 && sd > 0 ? sn / sd : 1;
  const w = Math.round(v.width * sar), h = v.height;
  let fps = rate(v.avg_frame_rate) || rate(v.r_frame_rate) || 30;
  if (fps > 240) fps = 30;

  const box = /mov|mp4|matroska|webm/.test(j.format.format_name);
  const vok = ['vp8', 'vp9', 'av1', 'hevc'].includes(v.codec_name)
    || (v.codec_name === 'h264' && /^yuvj?420p$/.test(v.pix_fmt));
  const aok = !a || ['aac', 'mp3', 'opus', 'vorbis', 'flac'].includes(a.codec_name);
  return {
    duration, fps,
    width: turned ? h : w, height: turned ? w : h,
    vcodec: v.codec_name, acodec: a?.codec_name || null, hasAudio: !!a,
    hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer),
    bitrate: Number(j.format.bit_rate) || 0,
    t0: Number(j.format.start_time) || 0,
    direct: box && vok && aok,
    subs: j.streams.filter((s) => s.codec_type === 'subtitle').map((s) => ({ index: s.index, codec: s.codec_name, lang: s.tags?.language, title: s.tags?.title })),
    // Hai clip cùng chữ ký thì nối thẳng được, không cần mã hoá lại.
    signature: [v.codec_name, v.width, v.height, v.pix_fmt, v.extradata_hash, v.sample_aspect_ratio, rot, v.time_base, rate(v.r_frame_rate).toFixed(3),
      a?.codec_name, a?.sample_rate, a?.channels, a?.extradata_hash].join('|'),
  };
}

const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,';
const baseFilter = (info) => `bwdif=deint=interlaced,${info.hdr ? TONEMAP : ''}scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1`;

// Phát trực tiếp định dạng mà trình phát không đọc được: FFmpeg chuyển đổi ngay khi xem.
const live = async (p, ss) => liveFrom([{ url: src(p) }], await probe(p), ss);
// Nguồn trên mạng có thể tách riêng hình và tiếng thành hai đường dẫn.
const netArgs = (i) => [...(i.args || []), ...(i.headers ? ['-headers', i.headers] : []), ...(i.plain ? ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5'] : [])];
// Có máy giải mã bằng phần cứng bị lỗi (trình điều khiển cũ, máy ảo). Thử một đoạn nhỏ, chỉ bật khi chạy được.
let hwCheck = null;
function hwArgs() {
  if (process.platform !== 'win32') return [];
  hwCheck ??= (async () => {
    const f = path.join(cacheDir, `thu-${crypto.randomBytes(4).toString('hex')}.mp4`);
    try {
      await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=10:d=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', src(f)]);
      let child;
      const timer = setTimeout(() => child?.kill(), 6000);
      await run('ffmpeg', ['-v', 'error', '-hwaccel', 'auto', '-i', src(f), '-f', 'null', '-'], { onSpawn: (c) => { child = c; } }).finally(() => clearTimeout(timer));
      return ['-hwaccel', 'auto'];
    } catch { return []; } finally { await fsp.rm(f, { force: true }).catch(() => {}); }
  })();
  return hwCheck;
}
async function liveFrom(inputs, info, ss) {
  const hw = await hwArgs();
  return start('ffmpeg', ['-v', 'error', '-nostdin', ...hw, ...inputs.flatMap((i) => [...netArgs(i), ...(ss ? ['-ss', String(ss)] : []), '-i', i.url]),
    '-map', '0:V:0', '-map', `${inputs.length - 1}:a:0?`, '-sn', '-dn',
    '-vf', `${baseFilter(info)},scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '21', '-g', '60',
    '-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-af', 'aresample=async=1:first_pts=0',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-frag_duration', '500000', '-f', 'mp4', 'pipe:1']);
}

async function remoteDuration(i) {
  const { out } = await run('ffprobe', ['-v', 'error', ...netArgs(i), '-show_entries', 'format=duration', '-of', 'csv=p=0', i.url]);
  return Number(out) || 0;
}

// ---------- Ảnh ----------
// Tệp RAW luôn nhúng sẵn ảnh JPEG xem trước; tìm tấm lớn nhất.
function largestJpeg(buf) {
  let best = null;
  let at = 0;
  while ((at = buf.indexOf('\xff\xd8\xff', at, 'latin1')) !== -1) {
    let i = at + 2, area = 0, end = -1;
    while (i + 4 < buf.length && buf[i] === 0xff) {
      const m = buf[i + 1];
      if (m === 0xff) { i++; continue; }
      const len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xc2) area = buf.readUInt16BE(i + 5) * buf.readUInt16BE(i + 7);
      else if (m === 0xc3) break; // dữ liệu cảm biến nén lossless, không phải ảnh xem trước
      i += 2 + len;
      if (m === 0xda) {
        // Bỏ qua dữ liệu nén cho tới dấu kết thúc FFD9
        for (;;) {
          i = buf.indexOf(0xff, i);
          if (i === -1 || i + 1 >= buf.length) break;
          const n = buf[i + 1];
          if (n === 0xd9) { end = i + 2; break; }
          if (n === 0 || n === 0xff || (n >= 0xd0 && n <= 0xd7)) { i += n === 0xff ? 1 : 2; continue; }
          break;
        }
        if (end !== -1 || i === -1 || i + 1 >= buf.length) break;
      }
    }
    if (end !== -1 && area && (!best || area > best.area)) best = { area, data: buf.subarray(at, end) };
    at = end !== -1 ? end : at + 3;
  }
  return best?.data || null;
}

function exifOrientationSegment(o) {
  const b = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010000000000000000', 'hex');
  b.writeUInt16BE(o, 28);
  return b;
}

async function convertRaw(p, out) {
  const jpg = largestJpeg(await fsp.readFile(p));
  if (!jpg) throw new Error('Không tìm thấy ảnh xem trước trong tệp RAW.');
  const exifr = require('exifr');
  const own = await exifr.orientation(jpg).catch(() => null);
  const o = own ? 0 : await exifr.orientation(p).catch(() => 0);
  await fsp.writeFile(out, o > 1 ? Buffer.concat([jpg.subarray(0, 2), exifOrientationSegment(o), jpg.subarray(2)]) : jpg);
}

function decodeHeic(p) {
  return new Promise((resolve, reject) => {
    const w = new Worker(path.join(__dirname, 'heic-worker.js'), { workerData: p });
    w.once('message', (m) => (m.error ? reject(new Error(m.error)) : resolve(m)));
    w.once('error', reject);
    w.once('exit', () => reject(new Error('Không giải mã được ảnh HEIC.')));
  });
}

const tmpName = (out) => out.replace(/(\.\w+)$/, `.${crypto.randomBytes(4).toString('hex')}$1`);

const converting = new Map();
// Trả về đường dẫn tệp mà Chromium hiển thị được.
async function displayable(p, force) {
  if (isNative(p) && !force) return p;
  const e = extOf(p);
  const jpeg = HEIC.has(e) || RAW.has(e);
  const out = path.join(cacheDir, `${await cacheKey(p, 'full-')}.${jpeg ? 'jpg' : 'png'}`);
  if (await exists(out)) return out;
  if (!converting.has(out)) {
    converting.set(out, heavyLimit(async () => {
      const tmp = tmpName(out);
      try {
        if (HEIC.has(e)) {
          const { data, width, height } = await decodeHeic(p);
          await run('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', 'pipe:0', '-frames:v', '1', '-update', '1', '-q:v', '2', src(tmp)], { input: Buffer.from(data) });
        } else if (RAW.has(e)) {
          await convertRaw(p, tmp);
        } else {
          await run('ffmpeg', ['-v', 'error', '-y', ...(e === 'exr' ? ['-apply_trc', 'iec61966_2_1'] : []), '-i', src(p), '-frames:v', '1', '-update', '1', '-compression_level', '1', src(tmp)]);
        }
        await fsp.rename(tmp, out);
      } finally { await fsp.rm(tmp, { force: true }); }
      return out;
    }).finally(() => converting.delete(out)));
  }
  return converting.get(out);
}

// Phụ đề trong video (theo số luồng) hoặc văn bản ASS thành WebVTT
async function toVtt(p, index, text) {
  const { out } = await run('ffmpeg', ['-v', 'error', ...(text === undefined ? ['-i', src(p), '-map', `0:${Number(index)}`] : ['-f', 'ass', '-i', 'pipe:0']), '-f', 'webvtt', 'pipe:1'], { input: text });
  return out.toString('utf8');
}

// ---------- Ảnh thu nhỏ ----------
async function thumb(p) {
  const base = path.join(cacheDir, await cacheKey(p, 't-'));
  const file = base + '.jpg';
  if (await exists(file)) return { file, duration: Number(await fsp.readFile(base + '.d', 'utf8').catch(() => 0)) || 0 };
  if (kindOf(p) === 'image') return { store: path.basename(file), from: await displayable(p) };
  return thumbLimit(async () => {
    const tmp = tmpName(file);
    const grab = (ss) => run('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...(ss ? ['-ss', ss] : []), '-i', src(p), '-map', '0:V:0', '-frames:v', '1', '-update', '1',
      '-vf', "scale=iw*sar:ih,scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuvj420p", '-q:v', '4', src(tmp)]);
    try {
      let r = await grab('2').catch(() => null);
      if (!r || !(await exists(tmp))) r = await grab();
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(r.err);
      const duration = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
      await fsp.writeFile(base + '.d', String(duration));
      await fsp.rename(tmp, file);
      return { file, duration };
    } finally { await fsp.rm(tmp, { force: true }); }
  });
}
async function storeThumb(name, bytes) {
  if (!/^t-[0-9a-f]{40}\.jpg$/.test(name)) throw new Error('Tên không hợp lệ');
  await fsp.writeFile(path.join(cacheDir, name), bytes);
}

// Dải hình nhỏ cho thanh cắt video
async function strip(p, n) {
  const { duration } = await probe(p);
  return Promise.all(Array.from({ length: n }, (_, i) => heavyLimit(async () => {
    // Chỉ giải mã khung chính cho nhanh; video ít khung chính thì lấy đúng vị trí.
    const grab = (fast) => run('ffmpeg', ['-v', 'error', '-nostdin', ...(fast ? ['-skip_frame', 'nokey'] : []), '-ss', String((duration * (i + 0.5)) / n), '-i', src(p), '-map', '0:V:0', '-frames:v', '1',
      '-vf', 'scale=iw*sar:ih,scale=-2:96,format=yuvj420p', '-f', 'mjpeg', 'pipe:1']).then((r) => r.out, () => Buffer.alloc(0));
    let out = await grab(true);
    if (!out.length) out = await grab(false);
    return out.length ? 'data:image/jpeg;base64,' + out.toString('base64') : null;
  })));
}

async function snapshot(p, t, out) {
  const info = await probe(p);
  await run('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-ss', String(t), '-i', src(p), '-map', '0:V:0', '-frames:v', '1', '-update', '1', '-vf', baseFilter(info), '-q:v', '2', src(out)]);
  if (!(await exists(out))) throw new Error('Không lấy được khung hình tại vị trí này.');
}

// ---------- Cắt và ghép ----------
let job = null;
const jobRunning = () => !!job;
function cancelJob() { if (job) { job.cancelled = true; job.child?.kill('SIGKILL'); } }

const same = (a, b) => {
  const n = (x) => (process.platform === 'win32' ? path.resolve(x).toLowerCase() : path.resolve(x));
  return n(a) === n(b);
};

async function encode(args, out, total, onProgress) {
  const part = path.join(path.dirname(out), `~${crypto.randomBytes(4).toString('hex')}${path.extname(out)}`);
  try {
    await run('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...args, src(part)], {
      onSpawn: (c) => {
        job.child = c;
        if (job.cancelled) c.kill('SIGKILL');
        c.stdout.on('data', (d) => {
          const m = [...String(d).matchAll(/out_time_us=(\d+)/g)].pop();
          if (m && total) onProgress(Math.min(0.99, m[1] / 1e6 / total));
        });
      },
    });
    if (job.cancelled) throw new Error('cancelled');
    const made = await probe(part).catch(() => null);
    if (!made?.duration) throw new Error('Kết quả không có hình. Hãy thử chế độ "Chính xác" hoặc chọn đoạn dài hơn.');
    await fsp.rename(part, out);
    return { out, duration: made.duration };
  } finally { await fsp.rm(part, { force: true }).catch(() => {}); }
}

async function withJob(fn) {
  if (job) throw new Error('Đang xử lý một video khác. Hãy đợi xong rồi thử lại.');
  job = {};
  try { return await fn(); } catch (e) {
    if (job.cancelled) return { cancelled: true };
    throw e;
  } finally { job = null; }
}

const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p'];
const FINE = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p']; // nhìn như gốc
const AAC = ['-c:a', 'aac', '-b:a', '192k'];
const COPY_EXT = set('mp4 m4v mov mkv webm avi wmv flv ts mts m2ts mpg mpeg 3gp ogv');
const trimExt = (p, exact) => (exact ? 'mp4' : COPY_EXT.has(extOf(p)) ? extOf(p) : 'mkv');

function trim({ path: p, start: a, end: b, exact, out }, onProgress) {
  return withJob(async () => {
    if (same(p, out)) throw new Error('Không thể ghi đè lên video gốc. Hãy chọn tên khác.');
    const len = b - a;
    const input = ['-ss', a.toFixed(3), '-i', src(p), '-t', len.toFixed(3)];
    const info = await probe(p);
    const args = exact
      ? [...input, '-map', '0:V:0', '-map', '0:a?', '-sn', '-dn', '-vf', baseFilter(info), ...X264, ...AAC, '-movflags', '+faststart']
      : [...input, '-map', '0:V:0', '-map', '0:a?', '-c', 'copy', '-avoid_negative_ts', 'make_zero', ...(/^(mp4|m4v|mov)$/.test(extOf(out)) ? ['-movflags', '+faststart'] : [])];
    return encode(args, out, len, onProgress);
  });
}

// Đoạn chưa chỉnh gì ngoài cắt
const plain = (c) => (c.speed ?? 1) === 1 && (c.vol ?? 1) === 1 && !c.rot && !c.flip && (c.zoom ?? 1) === 1 && !c.x && !c.y;
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
// Xoay, lật, phóng to và dời hình trong khung W×H; phần ngoài khung bị cắt, phần trống là nền đen. Khớp với place() và dress() ở edit.js.
function framing(c, info, W, H) {
  const [w, h] = c.rot % 180 ? [info.height, info.width] : [info.width, info.height], k = Math.min(W / w, H / h) * (c.zoom || 1);
  const sw = even(w * k), sh = even(h * k);
  const axis = (s, S, o) => { const p = Math.min(S - 2, Math.max(2 - s, 2 * Math.round(((S - s) / 2 + (o || 0) * S) / 2))), from = Math.max(0, -p), to = Math.max(0, p); return [Math.min(s - from, S - to), from, to]; };
  const [cw, cx, px] = axis(sw, W, c.x), [ch, cy, py] = axis(sh, H, c.y);
  return [{ 90: 'transpose=clock', 180: 'hflip,vflip', 270: 'transpose=cclock' }[c.rot], c.flip && 'hflip', `scale=${sw}:${sh}`, 'setsar=1', 'format=yuv420p', `crop=${cw}:${ch}:${cx}:${cy}`, `pad=${W}:${H}:${px}:${py}`].filter(Boolean).join(',');
}
const tempo = (s) => (s === 1 ? '' : s < 0.5 ? `atempo=0.5,atempo=${s / 0.5},` : `atempo=${s},`);

// Các đoạn liền nhau của cùng một tệp (vừa cắt đôi rồi để nguyên) gộp lại thành một
function merged(clips) {
  const out = [];
  for (const c of clips) {
    const p = out.at(-1);
    if (p && p.path === c.path && Math.abs(p.end - c.start) < 0.02 && ['speed', 'vol', 'rot', 'flip', 'zoom', 'x', 'y'].every((k) => p[k] === c[k])) p.end = c.end; else out.push({ ...c });
  }
  return out;
}
// Chép thẳng hình gốc chỉ bắt đầu được ở khung chính, nên lùi về khung chính gần nhất phía trước
async function keyBefore(p, t, info) {
  const { out } = await run('ffprobe', ['-v', 'error', '-select_streams', 'V:0', '-read_intervals', `${(t + info.t0).toFixed(3)}%+#1`, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', src(p)]);
  const k = parseFloat(out) - info.t0;
  return Number.isFinite(k) && k <= t + 0.05 ? Math.max(0, k) : null;
}
// Khung hình được lưu không theo thứ tự hiện, nên chỉ dừng ở chỗ mọi khung phía trước đã trọn vẹn.
// Trả về end: lúc dừng, stop: mốc giải mã của khung đầu tiên bị bỏ (null là lấy tới hết tệp).
async function cleanEnd(p, t, info) {
  const { out } = await run('ffprobe', ['-v', 'error', '-select_streams', 'V:0', '-read_intervals', `${(t + info.t0).toFixed(3)}%+2`, '-show_entries', 'packet=pts_time,dts_time', '-of', 'csv=p=0', src(p)]);
  const list = String(out).trim().split('\n').map((l) => l.split(',').map((n) => parseFloat(n) - info.t0));
  if (!list.length || list.some(([pts]) => !Number.isFinite(pts))) return null;
  const rest = []; let min = Infinity;
  for (let i = list.length - 1; i >= 0; i--) rest[i] = min = Math.min(min, list[i][0]);
  let max = -Infinity;
  for (const [i, [pts, dts]] of list.entries()) {
    if (rest[i] > max && rest[i] > t - 0.01) return Number.isFinite(dts) ? { end: rest[i], stop: dts } : null;
    max = Math.max(max, pts);
  }
  return { end: info.duration, stop: null };
}
// Giữ nguyên chất lượng gốc được không? Trả về các đoạn đã khớp khung chính và độ lệch lớn nhất, hoặc null.
async function losslessPlan(list) {
  if (!list.every(plain)) return null;
  const clips = merged(list), infos = await Promise.all(clips.map((c) => probe(c.path)));
  if (!infos.every((i) => i.signature === infos[0].signature) || !['h264', 'hevc', 'av1', 'vp9'].includes(infos[0].vcodec) || ![null, 'aac', 'mp3', 'opus'].includes(infos[0].acodec)) return null;
  let drift = 0;
  for (const [i, c] of clips.entries()) {
    c.whole = c.start < 0.05 && c.end > infos[i].duration - 0.05;
    if (!c.whole && !/^(mp4|m4v|mov|qt|mkv|webm)$/.test(extOf(c.path))) return null; // định dạng khác không tua chính xác được
    if (c.end <= infos[i].duration - 0.05) {
      const e = await cleanEnd(c.path, c.end, infos[i]);
      if (!e) return null;
      drift = Math.max(drift, e.end - c.end); c.end = e.end; c.stop = e.stop;
    }
    if (c.start < 0.05) { c.start = 0; continue; }
    const k = await keyBefore(c.path, c.start, infos[i]);
    if (k === null) return null;
    drift = Math.max(drift, c.start - k); c.start = k;
  }
  return { clips, drift };
}
async function joinLossless(clips, out, onProgress) {
  const total = clips.reduce((s, c) => s + c.end - c.start, 0), tag = crypto.randomBytes(4).toString('hex'), temps = [];
  const list = path.join(cacheDir, `join-${tag}.txt`), copy = ['-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn', '-c', 'copy', '-avoid_negative_ts', 'make_zero'];
  const cut = (c) => {
    const ss = c.start ? c.start + 0.002 : 0, drop = [ss && `lt(pts*tb,${(c.start - ss - 0.004).toFixed(4)})`, c.stop != null && `gte(dts*tb,${(c.stop - ss - 0.004).toFixed(4)})`].filter(Boolean);
    return [...(ss ? ['-ss', ss.toFixed(3)] : []), '-i', src(c.path), '-t', (c.end - c.start).toFixed(3), ...copy, ...(drop.length ? ['-bsf:v', `noise=drop='${drop.join('+')}'`] : []),
      // Tiếng lấy đúng khoảng của hình, nếu không chỗ nối sẽ khựng
      ...(ss ? ['-bsf:a', `noise=drop='lt(pts*tb,${(c.start - ss - 0.012).toFixed(4)})'`] : [])];
  };
  try {
    if (clips.length === 1) return await encode([...cut(clips[0]), '-movflags', '+faststart'], out, total, onProgress);
    let done = 0;
    for (const [i, c] of clips.entries()) {
      if (clips.every((x) => x.whole)) { temps.push(null); continue; } // cùng loại tệp thì nối thẳng
      const f = path.join(path.dirname(out), `~nview-${tag}-${i}.mp4`); temps.push(f);
      await encode(cut(c), f, c.end - c.start, (v) => onProgress((done + v * (c.end - c.start)) / total / 2));
      done += c.end - c.start;
    }
    await fsp.writeFile(list, clips.map((c, i) => `file '${(temps[i] || c.path).replace(/'/g, "'\\''")}'${temps[i] ? `\nduration ${(c.end - c.start).toFixed(4)}` : ''}`).join('\n'));
    return await encode(['-f', 'concat', '-safe', '0', '-i', src(list), '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart'], out, total, (v) => onProgress(0.5 + v / 2));
  } finally { for (const f of [list, ...temps]) if (f) await fsp.rm(f, { force: true }).catch(() => {}); }
}

function join({ clips, size, exact, out }, onProgress) {
  return withJob(async () => {
    if (clips.some((c) => same(c.path, out))) throw new Error('Không thể ghi đè lên video gốc. Hãy chọn tên khác.');
    const keep = !size && !exact && await losslessPlan(clips);
    if (keep) return joinLossless(keep.clips, out, onProgress);
    clips = merged(clips);
    const infos = await Promise.all(clips.map((c) => probe(c.path)));
    const total = clips.reduce((s, c) => s + (c.end - c.start) / (c.speed || 1), 0);
    const list = path.join(cacheDir, `join-${crypto.randomBytes(4).toString('hex')}.txt`);
    try {
      const [W, H] = (size || (clips[0].rot % 180 ? [infos[0].height, infos[0].width] : [infos[0].width, infos[0].height])).map(even);
      const fps = Math.min(120, Math.max(...infos.map((i) => i.fps)));
      const audio = infos.some((i) => i.hasAudio);
      const f = [];
      clips.forEach((c, i) => {
        const sp = c.speed || 1, d = ((c.end - c.start) / sp).toFixed(3);
        f.push(`[${i}:V:0]${baseFilter(infos[i])},${framing(c, infos[i], W, H)},setpts=(PTS-STARTPTS)/${sp},fps=${fps.toFixed(3)}[v${i}]`);
        if (audio) {
          f.push(infos[i].hasAudio
            ? `[${i}:a:0]aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,${tempo(sp)}volume=${c.vol ?? 1},apad,atrim=duration=${d},asetpts=PTS-STARTPTS[a${i}]`
            : `anullsrc=r=48000:cl=stereo,aformat=sample_fmts=fltp,atrim=duration=${d}[a${i}]`);
        }
      });
      f.push(clips.map((_, i) => `[v${i}]${audio ? `[a${i}]` : ''}`).join('') + `concat=n=${clips.length}:v=1:a=${audio ? 1 : 0}[v]${audio ? '[a]' : ''}`);
      await fsp.writeFile(list, f.join(';\n'));
      return await encode([...clips.flatMap((c) => ['-ss', c.start.toFixed(3), '-t', (c.end - c.start).toFixed(3), '-i', src(c.path)]),
        '-/filter_complex', list, '-map', '[v]', ...(audio ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '256k'] : []), ...FINE, '-movflags', '+faststart'], out, total, onProgress);
    } finally { await fsp.rm(list, { force: true }); }
  });
}

// ---------- Thông tin chi tiết ảnh ----------
async function imageMeta(p) {
  const exifr = require('exifr');
  const m = await exifr.parse(p, { pick: ['Make', 'Model', 'LensModel', 'DateTimeOriginal', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength'] }).catch(() => null);
  return m || {};
}

module.exports = { init, toVtt, bins: () => bin, liveFrom, remoteDuration, kindOf, extOf, probe, live, displayable, thumb, storeThumb, strip, snapshot, trim, trimExt, join, losslessPlan, cancelJob, jobRunning, imageMeta,
  exts: { image: [...NATIVE_IMG, ...HEIC, ...RAW, ...CONV_IMG], video: [...VIDEO] }, largestJpeg };
