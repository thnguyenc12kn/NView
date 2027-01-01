'use strict';
/* global api, ICONS, addClips, openMerge, editKey, seekTo, offOf */
const $ = (id) => document.getElementById(id);
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const setIcon = (el, n) => { el.querySelector('svg')?.remove(); el.insertAdjacentHTML('afterbegin', icon(n)); };
document.querySelectorAll('[data-icon]').forEach((e) => { setIcon(e, e.dataset.icon); if (e.title && !e.textContent.trim()) e.setAttribute('aria-label', e.title); });
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function fmt(s, ms) {
  const k = ms ? 1000 : 1;
  const n = Math.max(0, ms ? Math.round(s * k) : Math.floor(s + 0.001));
  const t = Math.floor(n / k), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0');
  return (h ? `${h}:${String(m).padStart(2, '0')}` : m) + `:${x}` + (ms ? `.${String(n % 1000).padStart(3, '0')}` : '');
}
function parseTime(str) {
  const parts = str.trim().replace(',', '.').split(':').map(Number);
  return parts.length && parts.length < 4 && parts.every((n) => Number.isFinite(n) && n >= 0) ? parts.reduce((a, b) => a * 60 + b, 0) : null;
}
const size = (b) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024))} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`);

let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200); }
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };

let S = {};
let page = 'library';
function show(p) {
  page = p;
  for (const n of ['library', 'viewer', 'merge', 'tube']) $(n).hidden = n !== p;
  if (p !== 'tube') api.tube('hide');
  api.overlay(p === 'viewer' || isDark());
}

// ---------- Giao diện sáng/tối ----------
const sys = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (S.theme === 'dark' || (S.theme !== 'light' && sys.matches));
function applyTheme() {
  document.documentElement.toggleAttribute('data-dark', isDark());
  setIcon($('theme'), isDark() ? 'sun' : 'moon');
  api.overlay(page === 'viewer' || isDark());
}
sys.addEventListener('change', applyTheme);
$('theme').onclick = () => { S.theme = isDark() ? 'light' : 'dark'; api.settings({ theme: S.theme }); applyTheme(); };

// ---------- Thư viện ----------
const lib = { list: null, view: [], filter: 'all', sort: 'name', q: '', sel: new Set() };
const thumbs = new Map();
let thumbActive = 0;
const thumbQueue = [];
function pump() {
  while (thumbActive < 6 && thumbQueue.length) {
    const t = thumbQueue.pop(); // ưu tiên những ô vừa hiện ra
    if (!t.want()) { t.done(null); continue; }
    thumbActive++;
    makeThumb(t.item).then(t.done, () => t.done(false)).finally(() => { thumbActive--; pump(); });
  }
}
async function makeThumb(item) {
  const r = await api.thumb(item.path);
  if (r.url) return r;
  const shrink = async (url) => {
    const blob = await (await fetch(url)).blob();
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    try {
      await img.decode();
      const w = img.naturalWidth || 480, h = img.naturalHeight || 480, k = Math.min(1, 480 / Math.max(w, h));
      const c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      const x = c.getContext('2d');
      x.fillStyle = '#d5d8dc'; x.fillRect(0, 0, c.width, c.height);
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, 0, 0, c.width, c.height);
      return await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    } finally { URL.revokeObjectURL(img.src); }
  };
  const blob = await shrink(r.from).catch(async () => shrink(await api.image(item.path, true)));
  api.storeThumb(r.store, new Uint8Array(await blob.arrayBuffer())).catch(() => {});
  return { url: URL.createObjectURL(blob), duration: 0 };
}
function thumb(item, want = () => true) {
  if (thumbs.has(item.url)) return Promise.resolve(thumbs.get(item.url));
  return new Promise((res) => { thumbQueue.push({ item, want, done: (r) => { if (r) thumbs.set(item.url, r); res(r); } }); pump(); });
}

const seen = new IntersectionObserver((es) => {
  for (const e of es) {
    const t = e.target;
    t.visible = e.isIntersecting;
    if (!e.isIntersecting || t.loading || t.loaded) continue;
    t.loading = true;
    thumb(t.item, () => t.visible && t.isConnected).then((r) => {
      t.loading = false;
      if (r === null) return;
      t.loaded = true;
      if (!r) { t.classList.add('bad'); return; }
      const img = el('img'); img.alt = ''; img.src = r.url; img.draggable = false;
      t.querySelector('.ph').replaceWith(img);
      if (r.duration) t.querySelector('.du').append(fmt(r.duration));
    });
  }
}, { root: $('scroll'), rootMargin: '300px' });

function openList(list) {
  lib.list = list; lib.sel.clear(); lib.q = ''; $('search').value = '';
  $('scroll').scrollTop = 0;
  renderLib();
}
function sorted(items) {
  const by = { new: (a, b) => b.mtime - a.mtime, old: (a, b) => a.mtime - b.mtime, big: (a, b) => b.size - a.size }[lib.sort];
  return by ? [...items].sort(by) : items;
}
function renderLib() {
  const l = lib.list;
  $('home').hidden = !!l; $('browse').hidden = !l;
  if (!l) return renderRecents();
  const q = lib.q.toLowerCase();
  lib.view = sorted(l.items.filter((i) => (lib.filter === 'all' || i.kind === lib.filter) && i.name.toLowerCase().includes(q)));
  $('folderName').textContent = l.name; $('folderName').title = l.folder || '';
  $('up').disabled = !l.parent;
  const nv = lib.view.filter((i) => i.kind === 'video').length, ni = lib.view.length - nv;
  $('count').textContent = [ni && `${ni} ảnh`, nv && `${nv} video`].filter(Boolean).join(', ');
  $('folders').replaceChildren(...(q ? [] : l.folders).map((f) => {
    const b = el('button'); b.innerHTML = icon('folder'); b.append(el('span', '', f.name)); b.title = f.name;
    b.onclick = guard(async () => openList(await api.list(f.path)));
    return b;
  }));
  seen.disconnect();
  $('grid').replaceChildren(...lib.view.map((item, i) => {
    const t = el('button', 'tile'); t.item = item; t.title = item.name;
    const ph = el('span', 'ph'); ph.innerHTML = icon(item.kind === 'video' ? 'film' : 'image');
    t.append(ph);
    if (item.kind === 'video') { const d = el('span', 'du'); d.innerHTML = icon('play'); t.append(d); }
    const ck = el('span', 'ck'); ck.innerHTML = icon('check');
    t.append(el('span', 'nm', item.name), ck);
    t.classList.toggle('sel', lib.sel.has(item));
    t.onclick = (e) => {
      if (e.ctrlKey || e.shiftKey || lib.sel.size || e.target.closest('.ck')) return toggleSel(t, i, e.shiftKey);
      openViewer(lib.view, i);
    };
    seen.observe(t);
    return t;
  }));
  $('empty').hidden = lib.view.length > 0;
  $('empty').textContent = l.items.length ? 'Không có tệp nào khớp với bộ lọc.' : l.folders.length ? 'Thư mục này chỉ có thư mục con.' : 'Thư mục này không có ảnh hay video.';
  renderSel();
}
let lastSel = 0;
function toggleSel(t, i, range) {
  if (range) for (let k = Math.min(lastSel, i); k <= Math.max(lastSel, i); k++) lib.sel.add(lib.view[k]);
  else if (!lib.sel.delete(t.item)) lib.sel.add(t.item);
  lastSel = i;
  renderSel();
}
function renderSel() {
  for (const t of $('grid').children) t.classList.toggle('sel', lib.sel.has(t.item));
  $('grid').classList.toggle('selecting', lib.sel.size > 0);
  $('selbar').hidden = !lib.sel.size;
  const v = [...lib.sel].filter((i) => i.kind === 'video').length;
  $('selCount').textContent = `Đã chọn ${lib.sel.size} mục`;
  $('selMerge').hidden = !v;
  $('selMerge').lastChild.textContent = v > 1 ? `Chỉnh ${v} video` : 'Chỉnh video';
}
function renderRecents() {
  $('recents').replaceChildren();
  if (!S.recents?.length) return;
  $('recents').append(el('h2', '', 'Mở gần đây'), ...S.recents.map((r) => {
    const b = el('button'); b.innerHTML = icon('folder');
    b.append(el('span', '', r.split(/[\\/]/).filter(Boolean).pop() || r), el('small', '', r));
    b.onclick = guard(async () => openList(await api.list(r)));
    return b;
  }));
}
function handleOpen(r) {
  if (!r) return;
  if (r.unsupported) return toast(`Chưa hỗ trợ loại tệp này: ${r.unsupported}`);
  closeViewer(false);
  lib.filter = 'all'; segSet('filter', 'all');
  openList(r.list); show('library');
  if (r.open) { const i = lib.view.findIndex((x) => x.path === r.open); if (i >= 0) openViewer(lib.view, i); }
}
$('defOpen').onclick = () => $('defBox').showModal(); $('defClose').onclick = () => $('defBox').close();
$('defGo').onclick = guard(() => api.defaultApps());
$('menuOn').onchange = async (e) => { const on = e.target.checked; try { await api.setMenu(on); S.menu = on; toast(on ? 'Đã thêm vào menu chuột phải' : 'Đã bỏ khỏi menu chuột phải'); } catch (x) { e.target.checked = !on; toast(x.message); } };
const pickFolder = guard(async () => handleOpen(await api.pickFolder()));
const pickFiles = guard(async () => handleOpen(await api.pickFiles()));
$('homeFolder').onclick = $('openFolder').onclick = pickFolder;
$('homeFiles').onclick = $('openFiles').onclick = pickFiles;
$('up').onclick = guard(async () => openList(await api.list(lib.list.parent)));
$('search').oninput = (e) => { lib.q = e.target.value; renderLib(); };
$('sort').onchange = (e) => { lib.sort = e.target.value; renderLib(); };
function segSet(id, v) { for (const b of $(id).children) { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', b.dataset.v === v); } }
$('filter').onclick = (e) => { const v = e.target.dataset.v; if (v) { lib.filter = v; segSet('filter', v); renderLib(); } };
$('selClear').onclick = () => { lib.sel.clear(); renderSel(); };
$('selMerge').onclick = () => { const v = lib.view.filter((i) => lib.sel.has(i) && i.kind === 'video'); lib.sel.clear(); renderSel(); addClips(v).then(() => openMerge()); };
$('selTrash').onclick = guard(async () => {
  const items = [...lib.sel];
  if (!await confirmTrash(items.length === 1 ? items[0].name : `${items.length} mục đã chọn`)) return;
  for (const i of items) { await api.trash(i.path); drop(i); }
  renderLib(); toast('Đã chuyển vào Thùng rác');
});
function drop(item) { lib.list.items = lib.list.items.filter((x) => x !== item); lib.sel.delete(item); }

function confirmTrash(what) {
  const d = $('ask');
  d.querySelector('h3').textContent = 'Chuyển vào Thùng rác?';
  d.querySelector('p').textContent = what;
  d.returnValue = 'no'; d.showModal();
  return new Promise((res) => { d.onclose = () => res(d.returnValue === 'yes'); });
}
$('ask').querySelectorAll('button').forEach((b) => { b.onclick = () => $('ask').close(b.value); });

// ---------- Trình xem ----------
const V = { items: [], i: 0, item: null, token: 0, info: null, slide: false, hold: false, timer: 0, names: false, folder: null, fromLib: false, fs: false };
const photo = $('photo'), video = $('video');
const Z = { fit: 1, k: 1, x: 0, y: 0, rot: 0, flip: 1, isFit: true };

function openViewer(items, i) { V.items = items; show('viewer'); load(i); }
function closeViewer(render = true) {
  const last = V.item; V.token++;
  stopSlide(); stopTrim(); P.unload();
  photo.removeAttribute('src'); V.item = null; clearTimeout(idleTimer); $('viewer').classList.remove('idle');
  if (V.fs) api.fullscreen(false);
  if (render) { show('library'); const t = [...$('grid').children].find((x) => x.item === last); t?.focus({ preventScroll: true }); t?.scrollIntoView({ block: 'nearest' }); }
}
const busy = (on, token) => { clearTimeout(busy.t); if (on) busy.t = setTimeout(() => { if (token === V.token) $('spinner').hidden = false; }, 150); else $('spinner').hidden = true; };
function fail(msg) { busy(false); photo.style.visibility = 'hidden'; video.hidden = true; $('fail').hidden = false; $('fail').querySelector('p').textContent = msg; }

async function load(i) {
  const ghost = V.slide && ghostOf();
  stopTrim(); P.unload();
  const token = ++V.token;
  V.i = i; const item = V.item = V.items[i]; V.info = null;
  $('vName').textContent = item.name; $('vPos').textContent = V.items.length > 1 ? `${i + 1} / ${V.items.length}` : '';
  $('prev').hidden = $('next').hidden = V.items.length < 2;
  $('fail').hidden = true;
  const isV = item.kind === 'video', web = !!item.link;
  for (const b of ['revealBtn', 'trashBtn', 'trimBtn', 'addMerge', 'snap']) $(b).hidden = web;
  $('subSel').hidden = !isV; Sub.clear();
  $('dlBtn').hidden = $('webBtn').hidden = !web || !!item.stream; $('failReveal').hidden = web;
  $('photoBar').hidden = isV; $('videoBar').hidden = !isV;
  photo.hidden = isV; video.hidden = !isV; photo.style.visibility = 'hidden';
  photo.removeAttribute('src');
  busy(true, token);
  renderInfo();
  try {
    if (isV) {
      const [info, at] = await Promise.all([item.info || api.probe(item.path), api.getPos(item.page || item.path)]);
      if (token !== V.token) return;
      V.info = info; renderInfo();
      P.load(item, info, true, at);
      Sub.init(item);
    } else {
      const put = async (url) => { const im = new Image(); im.src = url; await im.decode().catch(async () => { if (!im.naturalWidth) throw new Error(); }); return url; };
      const url = await api.image(item.path).then(put).catch(async () => put(await api.image(item.path, true)));
      if (token !== V.token) return;
      photo.src = url;
      await photo.decode().catch(() => {});
      if (token !== V.token) return;
      Object.assign(Z, { rot: 0, flip: 1, x: 0, y: 0, isFit: true });
      photo.style.visibility = ''; busy(false); fit(); renderInfo(); fadeIn(ghost); slideName(item);
      const nx = V.items[(i + 1) % V.items.length];
      if (nx?.kind === 'image') api.image(nx.path).then((u) => { new Image().src = u; }).catch(() => {});
      slideNext(S.slideSec * 1000);
    }
  } catch (e) {
    if (token !== V.token) return;
    console.error(item.name, e.message);
    fail(`Không mở được ${item.name}. Tệp có thể bị hỏng hoặc dùng định dạng chưa hỗ trợ.`);
    dropGhost(); slideNext(1500);
  }
}
const step = (d) => { clearTimeout(V.timer); if (V.items.length) load((V.i + d + V.items.length) % V.items.length); };
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('back').onclick = () => closeViewer();
$('failReveal').onclick = $('revealBtn').onclick = () => api.reveal(V.item.path);
$('trashBtn').onclick = guard(trashCurrent);
async function trashCurrent() {
  const item = V.item;
  if (item.link) return;
  if (!await confirmTrash(item.name) || V.item !== item) return;
  P.unload(); photo.removeAttribute('src');
  try { await api.trash(item.path); } catch (e) { load(V.i); throw new Error(`Không xoá được: ${e.message}`); }
  V.items = V.items.filter((x) => x !== item); drop(item); renderLib();
  toast('Đã chuyển vào Thùng rác');
  if (V.items.length) load(Math.min(V.i, V.items.length - 1)); else closeViewer();
}

// Bảng thông tin
let infoOn = false;
$('infoBtn').onclick = () => { infoOn = !infoOn; renderInfo(); };
async function renderInfo() {
  $('info').hidden = !infoOn; $('infoBtn').classList.toggle('on', infoOn);
  if (!infoOn || !V.item) return;
  const it = V.item, inf = V.info, token = V.token;
  const rows = it.link ? [['Tiêu đề', it.name], ['Trang', it.site], ['Kênh', it.author]] : [['Tên tệp', it.name], ['Dung lượng', size(it.size)], ['Ngày sửa đổi', new Date(it.mtime).toLocaleString('vi-VN')]];
  if (inf) rows.push(['Kích thước', inf.width ? `${inf.width} × ${inf.height}` : null], ['Thời lượng', inf.duration ? fmt(inf.duration) : null], ['Tốc độ khung hình', `${+inf.fps.toFixed(2)} hình/giây`], ['Mã hoá', [inf.vcodec, inf.acodec].filter(Boolean).join(' + ') + (inf.hdr ? ' (HDR)' : '')], ['Bitrate', inf.bitrate ? `${(inf.bitrate / 1e6).toFixed(1)} Mbps` : null]);
  if (it.kind === 'image') {
    if (photo.naturalWidth) rows.push(['Kích thước', `${photo.naturalWidth} × ${photo.naturalHeight}`]);
    const m = await api.imageMeta(it.path);
    if (token !== V.token) return;
    const shot = [m.FocalLength && `${Math.round(m.FocalLength)}mm`, m.FNumber && `f/${m.FNumber}`, m.ExposureTime && (m.ExposureTime < 1 ? `1/${Math.round(1 / m.ExposureTime)}s` : `${m.ExposureTime}s`), m.ISO && `ISO ${m.ISO}`].filter(Boolean).join('  ');
    rows.push(['Ngày chụp', m.DateTimeOriginal ? new Date(m.DateTimeOriginal).toLocaleString('vi-VN') : null], ['Máy ảnh', [m.Make, m.Model].filter(Boolean).join(' ')], ['Ống kính', m.LensModel], ['Thông số chụp', shot]);
  }
  if (!it.stream) rows.push(it.link ? ['Link', it.page] : ['Đường dẫn', it.path]);
  const dl = el('dl');
  for (const [k, v] of rows) if (v) dl.append(el('dt', '', k), el('dd', '', v));
  $('info').replaceChildren(dl);
}

// Phóng to, xoay ảnh
const natural = () => { const w = photo.naturalWidth || 512, h = photo.naturalHeight || 512; return Z.rot % 180 ? [h, w] : [w, h]; };
function fit() {
  const r = $('stage').getBoundingClientRect(), [w, h] = natural();
  Z.fit = Math.min(r.width / w, r.height / h, 1);
  if (Z.isFit) { Z.k = Z.fit; Z.x = Z.y = 0; }
  paint();
}
function paint() {
  const r = $('stage').getBoundingClientRect(), [w, h] = natural();
  const mx = Math.max(0, (w * Z.k - r.width) / 2), my = Math.max(0, (h * Z.k - r.height) / 2);
  Z.x = clamp(Z.x, -mx, mx); Z.y = clamp(Z.y, -my, my);
  photo.style.transform = `translate(-50%, -50%) translate(${Z.x}px, ${Z.y}px) scale(${Z.k * Z.flip}, ${Z.k}) rotate(${Z.rot * Z.flip}deg)`;
  photo.style.imageRendering = Z.k >= 4 ? 'pixelated' : '';
  photo.classList.toggle('grab', mx > 0 || my > 0);
  $('zLabel').textContent = `${Math.round(Z.k * 100)}%`;
}
function zoom(k, cx = 0, cy = 0) {
  k = clamp(k, Math.min(Z.fit, 0.05), 32);
  if (Math.abs(k - Z.fit) < Z.fit * 0.02) k = Z.fit;
  const f = k / Z.k;
  Z.x = cx - (cx - Z.x) * f; Z.y = cy - (cy - Z.y) * f; Z.k = k; Z.isFit = k === Z.fit;
  paint();
}
const fromCenter = (e) => { const r = $('stage').getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
const toggleZoom = (e) => (Z.isFit ? zoom(Z.fit === 1 ? 2 : 1, ...(e ? fromCenter(e) : [])) : (Z.isFit = true, fit()));
$('stage').addEventListener('wheel', (e) => {
  if (V.item?.kind === 'image') { e.preventDefault(); zoom(Z.k * Math.exp(-e.deltaY * 0.0016), ...fromCenter(e)); } else setVolume(video.volume - Math.sign(e.deltaY) * 0.05);
}, { passive: false });
photo.ondblclick = toggleZoom;
photo.onpointerdown = (e) => {
  if (e.button || !photo.classList.contains('grab')) return;
  photo.setPointerCapture(e.pointerId); photo.classList.add('grabbing');
  const sx = e.clientX - Z.x, sy = e.clientY - Z.y;
  photo.onpointermove = (m) => { Z.x = m.clientX - sx; Z.y = m.clientY - sy; paint(); };
};
photo.onpointerup = photo.onpointercancel = () => { photo.onpointermove = null; photo.classList.remove('grabbing'); };
new ResizeObserver(() => { if (V.item?.kind === 'image') fit(); }).observe($('stage'));
$('zIn').onclick = () => zoom(Z.k * 1.3); $('zOut').onclick = () => zoom(Z.k / 1.3); $('zLabel').onclick = () => toggleZoom();
$('rotate').onclick = () => { Z.rot = (Z.rot + 90) % 360; Z.isFit = true; fit(); };
$('flip').onclick = () => { Z.flip *= -1; paint(); };

async function rendered(type) {
  const [w, h] = natural();
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d');
  if (type === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = photo.src; await img.decode();
  x.translate(w / 2, h / 2); x.scale(Z.flip, 1); x.rotate((Z.rot * Z.flip * Math.PI) / 180);
  const nw = photo.naturalWidth || 512, nh = photo.naturalHeight || 512;
  x.drawImage(img, -nw / 2, -nh / 2, nw, nh);
  return new Uint8Array(await (await c.convertToBlob({ type, quality: 0.95 })).arrayBuffer());
}
$('copyImg').onclick = guard(async () => { await api.copyImage(await rendered('image/png')); toast('Đã sao chép ảnh'); });
$('saveImg').onclick = guard(async () => {
  const it = V.item, png = ['png', 'gif', 'webp', 'svg', 'ico', 'psd', 'tga', 'avif'].includes(it.ext);
  const out = await api.saveImage(it.path, png ? 'png' : 'jpg', await rendered(png ? 'image/png' : 'image/jpeg'));
  if (out) { await added(out); toast('Đã lưu bản sao'); }
});
// Tệp mới xuất ra cùng thư mục thì hiện luôn trong thư viện
async function added(p) {
  const l = lib.list, d = await api.describe(p);
  if (l?.folder && p.startsWith(l.folder) && !p.slice(l.folder.length + 1).match(/[\\/]/) && d.kind) {
    l.items = [...l.items.filter((x) => x.path !== p), d].sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true })); renderLib();
  }
  return d;
}

// Trình chiếu và toàn màn hình
function slideNext(ms) { clearTimeout(V.timer); if (V.slide && !V.hold && V.items.length > 1) V.timer = setTimeout(() => step(1), ms); }
function startSlide(fromLib = false) {
  if (V.items.length < 2) return toast('Cần ít nhất 2 ảnh để trình chiếu');
  Object.assign(V, { slide: true, hold: false, fromLib }); slideNext(S.slideSec * 1000);
  $('slide').classList.add('on');
  if (!fromLib) { V.names = false; if (S.slideFx === 'drift' && !calm.matches) drift(); }
  api.fullscreen(true); api.awake(true); // màn hình không tự tắt
}
function stopSlide() {
  if (!V.slide) return;
  clearTimeout(V.timer); V.slide = V.hold = false; dropGhost(); stopFx(); $('slideName').hidden = true;
  $('slide').classList.remove('on'); api.awake(false);
}
function holdSlide() { V.hold = !V.hold; toast(V.hold ? 'Tạm dừng trình chiếu. Bấm Space để chiếu tiếp.' : 'Chiếu tiếp'); inner.getAnimations().forEach((a) => (V.hold ? a.pause() : a.play())); slideNext(600); }
const dropGhost = () => document.querySelectorAll('.ghost').forEach((g) => g.remove());
// Kiểu chuyển: vào = ảnh mới, ra = ảnh cũ, che = ảnh mới phủ lên ảnh cũ nên cần nền
const FX = {
  fade: { vao: [{ opacity: 0 }, { opacity: 1 }], ra: [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }] },
  drift: { vao: [{ opacity: 0 }, { opacity: 1 }], ra: [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], ms: 1100 },
  push: { vao: [{ transform: 'translateX(100%)' }, { transform: 'none' }], ra: [{ transform: 'none' }, { transform: 'translateX(-100%)' }] },
  rise: { vao: [{ transform: 'translateY(100%)' }, { transform: 'none' }], ra: [{ transform: 'none' }, { transform: 'translateY(-100%)' }] },
  zoom: { vao: [{ transform: 'scale(.75)', opacity: 0 }, { transform: 'none', opacity: 1 }], ra: [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }] },
  wipe: { vao: [{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0)' }], che: true },
  circle: { vao: [{ clipPath: 'circle(0%)' }, { clipPath: 'circle(75%)' }], che: true, ms: 1000 },
  blur: { vao: [{ filter: 'blur(28px)', opacity: 0 }, { filter: 'blur(0)', opacity: 1 }], ra: [{ filter: 'blur(0)', opacity: 1 }, { filter: 'blur(28px)', opacity: 0 }] },
  flip: { vao: [{ transform: 'perspective(1800px) rotateY(90deg)' }, { transform: 'perspective(1800px) rotateY(90deg)', offset: 0.5 }, { transform: 'perspective(1800px) rotateY(0)' }], ra: [{ transform: 'perspective(1800px) rotateY(0)' }, { transform: 'perspective(1800px) rotateY(-90deg)', offset: 0.5 }, { transform: 'perspective(1800px) rotateY(-90deg)' }] },
};
const calm = matchMedia('(prefers-reduced-motion: reduce)'), pbox = $('pbox'), inner = pbox.firstElementChild;
let lastFx = '', driftNo = 0;
function pickFx() {
  if (calm.matches || S.slideFx === 'none') return '';
  if (S.slideFx !== 'random') return S.slideFx;
  const names = Object.keys(FX).filter((n) => n !== lastFx);
  return names[Math.floor(Math.random() * names.length)];
}
const stopFx = () => { for (const e of [pbox, inner]) e.getAnimations().forEach((a) => a.cancel()); pbox.style.background = ''; };
// Chụp lại ảnh đang hiện, kể cả chỗ nó đang trôi tới
function ghostOf() {
  dropGhost();
  if (photo.hidden || !photo.naturalWidth || photo.style.visibility) return null;
  const g = pbox.cloneNode(true); g.removeAttribute('id'); g.className = 'pbox ghost'; g.style.background = '';
  g.querySelector('img').removeAttribute('id'); g.firstElementChild.style.transform = getComputedStyle(inner).transform;
  pbox.before(g);
  return g;
}
function fadeIn(ghost) {
  stopFx();
  if (!V.slide) return dropGhost();
  const name = lastFx = pickFx(), fx = FX[name];
  if (name === 'drift') drift();
  if (!fx || !ghost) return dropGhost();
  const o = { duration: fx.ms || 800, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' };
  if (fx.che) pbox.style.background = getComputedStyle($('viewer')).backgroundColor;
  const a = pbox.animate(fx.vao, o);
  if (fx.ra) ghost.animate(fx.ra, o);
  a.onfinish = () => { a.cancel(); pbox.style.background = ''; ghost.remove(); };
}
// Ảnh to dần hoặc nhỏ dần và lướt nhẹ trong lúc chờ ảnh sau
function drift() {
  const [x, y] = [[1.5, 1], [-1.5, 1], [1.5, -1], [-1.5, -1]][driftNo % 4], far = { transform: `scale(1.12) translate(${x}%, ${y}%)` }, near = { transform: 'scale(1.01) translate(0, 0)' };
  const a = inner.animate(driftNo++ % 2 ? [far, near] : [near, far], { duration: S.slideSec * 1000 + 1500, fill: 'both' });
  if (V.hold) a.pause();
}
$('slideFx').onchange = (e) => { S.slideFx = e.target.value; api.settings({ slideFx: S.slideFx }); e.target.blur(); if (V.slide) step(1); };
// Tên thư mục hiện vài giây khi chuyển sang thư mục khác
let nameTimer;
function slideName(item) {
  if (!V.slide || !V.names || item.folder === V.folder) return;
  V.folder = item.folder; $('slideName').textContent = item.folder; $('slideName').hidden = false;
  clearTimeout(nameTimer); nameTimer = setTimeout(() => { $('slideName').hidden = true; }, 3000);
}
$('slideSec').onchange = (e) => { S.slideSec = +e.target.value; api.settings({ slideSec: S.slideSec }); e.target.blur(); slideNext(S.slideSec * 1000); };
let gathering = false;
$('libSlide').onclick = guard(async () => {
  if (gathering) return;
  const l = lib.list, picked = lib.sel.size > 1, here = l.name;
  let items = lib.view.filter((i) => i.kind === 'image' && (!picked || lib.sel.has(i)));
  if (!picked && !lib.q && l.folder && l.folders.length) {
    gathering = true; const t = setTimeout(() => toast('Đang gom ảnh trong các thư mục con'), 400);
    try { items = [...items.map((i) => ({ ...i, folder: here })), ...await api.imagesUnder(l.folder)]; } finally { gathering = false; clearTimeout(t); }
    if (page !== 'library' || lib.list !== l) return; // người dùng đã sang chỗ khác
  }
  if (items.length < 2) return toast('Cần ít nhất 2 ảnh để trình chiếu');
  V.names = new Set(items.map((i) => i.folder)).size > 1; V.folder = null;
  openViewer(items, 0); startSlide(true);
});
$('slide').onclick = () => (V.slide ? stopSlide() : startSlide());
const toggleFs = () => api.fullscreen(!V.fs);
$('fsImg').onclick = $('fsVid').onclick = toggleFs;
video.ondblclick = toggleFs;
api.on('fullscreen', (on) => { V.fs = on; document.body.classList.toggle('fs', on); for (const b of ['fsImg', 'fsVid']) setIcon($(b), on ? 'minimize' : 'maximize'); if (!on) stopSlide(); wake(); });
let idleTimer;
function wake() {
  $('viewer').classList.remove('idle'); clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (V.fs && !T.on && (V.slide || V.item?.kind === 'image' || !video.paused)) $('viewer').classList.add('idle'); }, 2500);
}
$('viewer').addEventListener('pointermove', wake);

// ---------- Phát video ----------
// "direct": Chromium đọc thẳng tệp. "live": FFmpeg chuyển đổi khi xem, nên tua là mở lại luồng từ vị trí mới.
const P = {
  item: null, info: null, live: false, base: 0, want: null,
  load(item, info, autoplay, at = 0) {
    this.item = item; this.info = info; this.live = !info.direct; this.base = 0; this.auto = autoplay; this.saved = 0;
    const t = at && at < info.duration - 5 ? at : 0;
    this.src(t, autoplay);
    if (t) toast(`Phát tiếp từ ${fmt(t)}. Bấm Home để xem từ đầu`);
  },
  src(t, play) {
    const live = this.live;
    this.base = live ? t : 0; this.want = t;
    // Mỗi lần mở là một địa chỉ riêng (n), nếu không trình phát ghép phần đã nhớ tạm với luồng mới và báo hỏng
    video.src = live ? `media://live/?${this.item.link && !this.item.path ? `link=${this.item.link}` : `p=${encodeURIComponent(this.item.path)}`}&ss=${t.toFixed(3)}&n=${this.nth = (this.nth || 0) + 1}` : this.item.url;
    video.playbackRate = video.defaultPlaybackRate = +$('speed').value;
    busy(true, V.token);
    clearTimeout(this.wait);
    if (this.item.link && !this.item.path) this.wait = setTimeout(() => this.fallback(), 20000);
    if (!live && t) video.currentTime = t;
    if (play) video.play().catch(() => {}); 
  },
  // Nhớ chỗ đang xem, chỉ với video dài hơn 2 phút
  remember() {
    if (!this.item || this.duration < 120) return;
    const t = this.time;
    api.setPos(this.item.page || this.item.path, t > 20 && t < this.duration - 15 ? t : 0).catch(() => {});
  },
  unload() { this.remember(); if (this.caching) { this.caching = false; api.cancelLink(); } $('stageMsg').hidden = true; clearTimeout(this.wait); this.item = null; clearTimeout(this.timer); video.pause(); video.removeAttribute('src'); video.load(); },
  get time() { return this.want ?? this.base + video.currentTime; },
  get duration() { return this.info?.duration || (!this.item?.link && Number.isFinite(video.duration) ? video.duration : 0); },
  seek(t) {
    if (!this.item || (this.live && !this.duration)) return; // đang phát trực tiếp thì không tua được
    t = clamp(t, 0, Math.max(0, this.duration - 0.04));
    this.want = t;
    if (!this.live) { if (!video.seeking) video.currentTime = t; else this.pending = true; } else {
      this.resume ??= !video.paused;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { const r = this.resume; this.resume = null; this.src(t, r); }, 180);
    }
    tick();
  },
  toggle() {
    if (!this.item) return;
    if (!video.paused) return video.pause();
    if (this.item.stream) return this.src(0, true); // dừng rồi phát lại thì nối vào lúc hiện tại
    if (T.on && (this.time >= T.b - 0.05 || this.time < T.a - 0.05)) this.seek(T.a);
    else if (!T.on && this.duration && this.time >= this.duration - 0.1) this.seek(0);
    if (this.live && this.timer && this.resume !== undefined && this.resume !== null) this.resume = true;
    video.play().catch(() => {});
  },
  // Không xem trực tiếp được thì tải tạm rồi phát
  async cache() {
    const item = this.item, token = V.token, t = this.want || 0;
    this.caching = true; clearTimeout(this.wait);
    video.pause(); video.removeAttribute('src'); video.load();
    busy(true, token); $('stageMsg').hidden = false; $('stageMsg').textContent = 'Đang chuẩn bị video';
    try {
      const r = await api.cacheLink(item.page);
      if (token !== V.token || !r) return;
      Object.assign(item, { path: r.path, url: r.url, size: r.size, mtime: r.mtime, info: r.info });
      V.info = this.info = r.info; this.live = !r.info.direct;
      this.src(Math.min(t, Math.max(0, r.info.duration - 1)), true); renderInfo();
    } catch (e) { if (token === V.token) fail(e.message); } finally { if (token === V.token) { this.caching = false; $('stageMsg').hidden = true; } }
  },
  fallback() {
    if (this.item?.stream) { // không có gì để tải tạm, báo luôn
      clearTimeout(this.wait); video.pause(); video.removeAttribute('src'); video.load();
      fail('Không kết nối được tới link này. Kênh có thể đang tắt, sai địa chỉ, hoặc bị tường lửa chặn.'); return true;
    }
    if (this.item?.link && !this.item.path) { if (!this.caching) this.cache(); return true; }
    if (this.live || !this.item) return false;
    this.live = true; this.src(this.want || 0, this.auto); return true;
  },
};
video.addEventListener('loadeddata', () => { clearTimeout(P.wait); if (!video.videoWidth && P.fallback()) return; if (P.live) P.want = null; busy(false); tick(); });
video.addEventListener('seeked', () => { if (P.pending) { P.pending = false; video.currentTime = P.want; } else if (!P.live) P.want = null; busy(false); tick(); });
video.addEventListener('canplay', () => { if (!video.seeking) { if (!P.live) P.want = null; busy(false); } });
video.addEventListener('waiting', () => busy(true, V.token));
video.addEventListener('playing', () => busy(false));
video.addEventListener('error', () => { if (!P.item || !video.getAttribute('src')) return; if (!P.fallback()) fail(P.item.link ? 'Không phát được video này. Link có thể đã hết hạn, hãy mở lại hoặc thử tải về.' : `Không phát được ${P.item.name}. Tệp có thể bị hỏng.`); });
video.addEventListener('ended', () => {
  if (P.item?.stream) return P.src(0, true); // rớt mạng thì nối lại, không được thì báo lỗi
  // Trang ngắt giữa chừng: tải tạm rồi phát tiếp từ chỗ đang xem
  if (P.item?.link && !P.item.path && P.duration && P.time < P.duration - 3) { P.want = P.time; P.fallback(); return; }
  if (T.on) return; if (V.slide) return step(1); if ($('loop').classList.contains('on')) { P.seek(0); if (P.live) P.resume = true; video.play().catch(() => {}); } });
for (const e of ['play', 'pause']) video.addEventListener(e, () => { for (const b of ['play', 'tPlay']) setIcon($(b), video.paused ? 'play' : 'pause'); wake(); });
video.onclick = () => { clearTimeout(video.ck); video.ck = setTimeout(() => P.toggle(), 180); };
video.addEventListener('dblclick', () => clearTimeout(video.ck));

function tick() {
  if (!P.item) return;
  Sub.paint(P.time);
  if (performance.now() - P.saved > 5000 && !video.paused) { P.saved = performance.now(); P.remember(); }
  const t = Math.min(P.time, P.duration || Infinity), d = P.duration || Infinity;
  $('seek').value = (t / d) * 1000; $('seek').style.setProperty('--p', `${(t / d) * 100}%`);
  $('time').textContent = P.duration ? `${fmt(t)} / ${fmt(P.duration)}` : P.item.link ? 'Trực tiếp' : fmt(t); $('seek').disabled = !P.duration;
  if (T.on) {
    $('head').style.left = `${(t / d) * 100}%`;
    if (!video.paused && P.want === null && t >= T.b) { video.pause(); P.seek(T.b); }
  }
}
(function loop() { if (P.item && !video.paused) tick(); requestAnimationFrame(loop); })();
$('seek').oninput = (e) => P.seek((e.target.value / 1000) * P.duration);
$('seek').onpointermove = (e) => { const r = $('seek').getBoundingClientRect(), f = clamp((e.clientX - r.left - 7) / (r.width - 14), 0, 1); $('seekTip').hidden = false; $('seekTip').textContent = fmt(f * P.duration); $('seekTip').style.left = `${clamp(e.clientX - r.left, 26, r.width - 26)}px`; };
$('seek').onpointerleave = () => { $('seekTip').hidden = true; };
$('play').onclick = $('tPlay').onclick = () => P.toggle();
const frame = (d) => { video.pause(); P.seek(P.time + d / (P.info?.fps || 30)); };
$('fBack').onclick = () => frame(-1); $('fFwd').onclick = () => frame(1);
function setVolume(v, muted = false) {
  video.volume = clamp(v, 0, 1); video.muted = muted;
  $('vol').value = muted ? 0 : video.volume; $('vol').style.setProperty('--p', `${$('vol').value * 100}%`);
  setIcon($('mute'), muted || !video.volume ? 'volume-x' : 'volume-2');
  clearTimeout(setVolume.t); setVolume.t = setTimeout(() => api.settings({ volume: video.volume }), 500);
}
$('vol').oninput = (e) => setVolume(+e.target.value);
$('mute').onclick = () => setVolume(video.volume || 0.5, !video.muted && video.volume > 0);
$('loop').onclick = () => $('loop').classList.toggle('on');
[...$('speed').options].forEach((o) => { o.value = o.text; o.text = o.value.replace('.', ',') + '×'; });
$('speed').onchange = (e) => { video.playbackRate = video.defaultPlaybackRate = +e.target.value; e.target.blur(); };
$('snap').onclick = guard(async () => { if (V.item.link) return; video.pause(); const out = await api.snapshot(V.item.path, P.time); if (out) { await added(out); toast('Đã lưu khung hình'); } });

// ---------- Phụ đề ----------
const Sub = {
  list: [], cues: [], cache: new Map(), id: '', shown: '',
  clear() { this.list = []; this.cues = []; this.id = ''; this.cache.clear(); this.shown = ''; $('cue').textContent = ''; this.menu(); },
  menu() {
    const o = (v, t) => { const x = el('option', '', t); x.value = v; return x; };
    $('subSel').replaceChildren(o('', this.list.length ? 'Phụ đề: tắt' : 'Phụ đề'), ...this.list.map((s) => o(s.id, s.label)), o('pick', 'Chọn tệp phụ đề...'));
    $('subSel').value = this.id;
  },
  async init(item) {
    const list = item.subs || await api.subs(item.path).catch(() => []);
    if (V.item !== item) return;
    this.list = [...list]; this.menu();
    // Có tệp phụ đề đi kèm thì bật luôn; loại khác chỉ bật nếu lần trước đang dùng
    const vi = (l) => l.find((s) => /^vi/i.test(s.lang || ''));
    const own = list.filter((s) => s.auto), pick = vi(own) || own[0] || (S.subs && (vi(list) || list[0]));
    if (pick) this.use(pick.id, true);
  },
  async use(id, quiet) {
    this.id = id; this.cues = []; this.menu(); this.paint(P.time);
    if (!id) return;
    const item = V.item;
    try {
      if (!this.cache.has(id)) { if (!quiet) toast('Đang mở phụ đề'); this.cache.set(id, api.loadSub(item.path, item.link, id).then(parseSubs)); }
      const cues = await this.cache.get(id);
      if (V.item !== item || this.id !== id) return;
      if (!cues.length) throw new Error('Phụ đề này không có nội dung.');
      this.cues = cues; this.paint(P.time);
    } catch (e) { this.cache.delete(id); if (V.item === item && this.id === id) { this.id = ''; this.menu(); if (!quiet) toast(e.message); } }
  },
  paint(t) {
    const text = this.cues.length ? this.cues.filter((c) => t >= c.s && t < c.e).map((c) => c.text).join('\n') : '';
    if (text !== this.shown) { this.shown = text; $('cue').textContent = text; }
  },
  toggle() { if (this.id) { this.last = this.id; pickSub(''); } else { const s = this.list.find((x) => x.id === this.last) || this.list[0]; if (s) pickSub(s.id); else toast('Video này không có phụ đề'); } },
};
function parseSubs(text) {
  const time = (s) => s.replace(',', '.').split(':').reduce((a, b) => a * 60 + Number(b), 0);
  const box = document.createElement('textarea'), out = [];
  for (const block of text.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n'), i = lines.findIndex((l) => l.includes('-->'));
    const m = i >= 0 && /([\d:]+[.,]\d+)\s*-->\s*([\d:]+[.,]\d+)/.exec(lines[i]);
    if (!m) continue;
    box.innerHTML = lines.slice(i + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '');
    const t = box.value.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
    if (t) out.push({ s: time(m[1]), e: time(m[2]), text: t });
  }
  return out;
}
function pickSub(id) { S.subs = !!id; api.settings({ subs: S.subs }); Sub.use(id); }
$('subSel').onchange = guard(async (e) => {
  const v = e.target.value; e.target.blur();
  if (v !== 'pick') return pickSub(v);
  $('subSel').value = Sub.id;
  const s = await api.pickSub();
  if (s) { Sub.list = [...Sub.list.filter((x) => x.id !== s.id), s]; pickSub(s.id); }
});

// ---------- Cắt ----------
const T = { on: false, a: 0, b: 0, mode: 'fast' };
async function startTrim() {
  if (V.item?.link) return toast('Hãy tải video về máy rồi cắt.');
  if (!V.info?.duration) return;
  T.on = true; T.a = 0; T.b = V.info.duration;
  $('videoBar').hidden = true; $('trimBar').hidden = false;
  paintTrim(); tick();
  const token = V.token;
  if ($('frames').dataset.for === V.item.url) return;
  $('frames').replaceChildren();
  const s = await api.strip(V.item.path, 14).catch(() => []);
  if (token !== V.token) return;
  $('frames').dataset.for = V.item.url;
  $('frames').replaceChildren(...s.map((u) => { if (!u) return el('span'); const i = el('img'); i.src = u; i.alt = ''; i.draggable = false; return i; }));
}
function stopTrim() { if (!T.on) return; T.on = false; $('trimBar').hidden = true; $('videoBar').hidden = V.item?.kind !== 'video'; }
function paintTrim() {
  const d = V.info.duration, l = (T.a / d) * 100, r = 100 - (T.b / d) * 100;
  Object.assign($('range').style, { left: `${l}%`, right: `${r}%` });
  document.querySelector('.shade.l').style.width = `${l}%`; document.querySelector('.shade.r').style.width = `${r}%`;
  if (document.activeElement !== $('tIn')) $('tIn').value = fmt(T.a, true);
  if (document.activeElement !== $('tOut')) $('tOut').value = fmt(T.b, true);
  $('tLen').textContent = `Dài ${fmt(T.b - T.a, true)}`;
}
const MIN = 0.1;
function setEdge(which, t, seek = true) {
  if (which === 'a') T.a = clamp(t, 0, T.b - MIN); else T.b = clamp(t, T.a + MIN, V.info.duration);
  paintTrim(); if (seek) { video.pause(); P.seek(which === 'a' ? T.a : T.b); }
}
$('track').onpointerdown = (e) => {
  const which = e.target === $('hIn') ? 'a' : e.target === $('hOut') ? 'b' : null;
  const r = $('track').getBoundingClientRect(), at = (m) => clamp((m.clientX - r.left) / r.width, 0, 1) * V.info.duration;
  $('track').setPointerCapture(e.pointerId);
  const off = which ? T[which] - at(e) : 0;
  const move = (m) => (which ? setEdge(which, at(m) + off) : P.seek(at(m)));
  if (!which) move(e);
  $('track').onpointermove = move;
  $('track').onpointerup = $('track').onpointercancel = () => { $('track').onpointermove = null; };
};
for (const [id, w] of [['hIn', 'a'], ['hOut', 'b']]) $(id).onkeydown = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); setEdge(w, T[w] + d * (e.shiftKey ? 1 : 1 / V.info.fps)); } };
for (const [id, w] of [['tIn', 'a'], ['tOut', 'b']]) {
  $(id).onchange = (e) => { const t = parseTime(e.target.value); e.target.blur(); if (t === null) toast('Nhập thời gian dạng 1:23.500'); else setEdge(w, t); paintTrim(); };
  $(id).onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); };
}
$('setIn').onclick = () => setEdge('a', P.time, false); $('setOut').onclick = () => setEdge('b', P.time, false);
$('tMode').onclick = (e) => { if (e.target.dataset.v) { T.mode = e.target.dataset.v; segSet('tMode', T.mode); } };
$('trimBtn').onclick = () => startTrim(); $('tClose').onclick = stopTrim;
$('tSave').onclick = () => { video.pause(); runJob('Đang cắt video', () => api.trim({ path: V.item.path, start: T.a, end: T.b, exact: T.mode === 'exact' })); };

// ---------- Hộp tiến trình ----------
const J = { running: false };
async function runJob(title, fn) {
  if (J.running) return;
  J.running = true;
  const btn = (t, f, c = '') => { const b = el('button', `btn ${c}`, t); b.onclick = f; return b; };
  const start = () => {
    if ($('job').open || !J.running) return;
    $('jTitle').textContent = title; $('jBar').hidden = false; $('jBar').value = 0; $('jText').textContent = 'Đang chuẩn bị';
    $('jBtns').replaceChildren(btn('Huỷ', () => api.cancelJob()));
    $('job').showModal();
  };
  J.progress = (v) => { start(); $('jBar').value = v; $('jText').textContent = `${Math.round(v * 100)}%`; };
  try {
    const r = await fn();
    if (r.cancelled) { if ($('job').open) toast('Đã huỷ'); $('job').close(); return; }
    const d = await added(r.out);
    start();
    $('jTitle').textContent = 'Đã lưu video'; $('jBar').hidden = true;
    $('jText').textContent = [d.name, r.duration && `dài ${fmt(r.duration)}`, size(d.size)].filter(Boolean).join(', ');
    $('jBtns').replaceChildren(btn('Hiện trong thư mục', () => api.reveal(r.out)), ...(d.kind ? [btn('Xem video', guard(async () => { $('job').close(); handleOpen(await api.open([r.out])); }))] : []), btn('Xong', () => $('job').close(), 'primary'));
  } catch (e) {
    start();
    $('jTitle').textContent = 'Không xuất được video'; $('jBar').hidden = true; $('jText').textContent = e.message;
    $('jBtns').replaceChildren(btn('Đóng', () => $('job').close(), 'primary'));
  } finally { J.running = false; }
}
api.on('job:progress', (v) => J.running && J.progress?.(v));
$('job').addEventListener('cancel', (e) => { if (J.running) e.preventDefault(); });

// ---------- Mở link ----------
const L = { id: 0, busy: false };
const isStream = (s) => /^(rtsps?|rtmps?|udp|rtp|srt):\/\/\S+$/i.test(s.trim()); // link kiểu VLC
const isLink = (s) => /^https?:\/\/\S+$/.test(s.trim());
// Cho phép dán link thiếu https://
const asLink = (s) => { s = s.trim(); return /^(www\.|m\.)?(youtube\.com|youtu\.be|facebook\.com|fb\.watch|tiktok\.com)\/\S+$/i.test(s) ? `https://${s}` : s; };
function linkMsg(text, cls = '') { $('linkMsg').textContent = text; $('linkMsg').className = cls; }
function linkMode() {
  const stream = isStream($('linkUrl').value), link = stream || isLink(asLink($('linkUrl').value));
  $('linkSave').hidden = !link || stream; setIcon($('linkGo'), link ? 'play' : 'search'); $('linkGo').lastChild.textContent = link ? 'Xem' : 'Tìm';
}
$('linkUrl').oninput = linkMode;
function openLinkDialog(url) {
  if ($('link').open || J.running) return;
  if (url) $('linkUrl').value = url.trim();
  linkMode(); linkMsg(''); $('link').showModal(); $('linkUrl').select();
}
api.on('link:status', (s) => { if (P.caching) $('stageMsg').textContent = s; else if (L.busy) linkMsg(s, 'busy'); });
async function linkTask(text, fn) {
  if (L.busy) return;
  const id = ++L.id;
  L.busy = true; $('linkGo').disabled = $('linkSave').disabled = true; linkMsg(text, 'busy');
  try { await fn(() => id === L.id); } catch (err) { if (id === L.id) linkMsg(err.message, 'err'); } finally { if (id === L.id) { L.busy = false; $('linkGo').disabled = $('linkSave').disabled = false; } }
}
const watchLink = (url) => linkTask('Đang đọc link', async (still) => {
  const r = await api.openLink(url);
  if (!still()) return;
  $('link').close();
  openViewer([{ link: r.id, page: r.page, stream: r.stream, name: r.title, site: r.site, author: r.author, subs: r.subs, info: r.info, kind: 'video', ext: '' }], 0);
});
$('linkForm').onsubmit = (e) => {
  e.preventDefault();
  const s = asLink($('linkUrl').value);
  if (isLink(s) || isStream(s)) return watchLink(s);
  if (!s) return linkMsg('Hãy gõ tên video hoặc dán link.', 'err');
  if (/^[a-z]+:\/\//i.test(s)) return linkMsg('Link không hợp lệ. Dùng được link https://, rtsp://, rtmp://, udp://, rtp://, srt://', 'err');
  closeLink(); openTube(s);
};
// Huỷ ngay khi đóng. Sự kiện close đến trễ, có thể huỷ nhầm link vừa mở sau đó.
function closeLink() { L.id++; if (L.busy) { L.busy = false; $('linkGo').disabled = $('linkSave').disabled = false; api.cancelLink(); } $('link').close(); }
$('link').addEventListener('cancel', (e) => { e.preventDefault(); closeLink(); });
$('linkClose').onclick = closeLink;
const saveLink = guard(async (url, title, quality = $('linkQ').value) => { if (await api.saveLink(url, quality, title)) toast('Đang tải ngầm, bạn cứ xem tiếp'); });

// Danh sách tải ngầm: nút nhỏ trên thanh tiêu đề, bấm vào mới mở chi tiết
const D = new Map();
api.on('download', (d) => {
  if (d.state === 'cancelled') D.delete(d.id); else D.set(d.id, d);
  if (d.state === 'done') { toast(`Đã tải xong ${d.name}`); added(d.out).catch(() => {}); }
  if (d.state === 'error') toast(`Không tải được ${d.name}. ${d.note}`);
  renderDownloads(d);
});
function renderDownloads(changed) {
  const all = [...D.values()], run = all.filter((d) => d.state === 'run'), box = $('downloads');
  for (const b of document.querySelectorAll('.dlt')) {
    b.hidden = !all.length;
    b.lastChild.nodeType === 3 && b.lastChild.remove();
    b.append(run.length ? `${run.length > 1 ? `${run.length} video, ` : ''}${Math.round((run.reduce((s, d) => s + d.p, 0) / run.length) * 100)}%` : all.some((d) => d.state === 'error') ? 'Lỗi tải' : 'Đã xong');
  }
  if (!all.length) box.hidden = true;
  const text = (d) => (d.state === 'run' ? `${d.note}, ${Math.round(d.p * 100)}%` : d.state === 'done' ? 'Đã tải xong' : d.note);
  const row = changed?.state === 'run' && box.querySelector(`[data-id="${changed.id}"]`);
  if (row) { row.querySelector('progress').value = changed.p; row.querySelector('small').textContent = text(changed); return; }
  box.replaceChildren(...all.reverse().map((d) => {
    const r = el('div', 'dl'), top = el('div', 'top'); r.dataset.id = d.id;
    const b = (n, title, fn) => { const x = el('button', 'ib'); x.innerHTML = icon(n); x.title = title; x.setAttribute('aria-label', title); x.onclick = fn; top.append(x); };
    const name = el('b', '', d.name); name.title = d.name; top.append(name);
    if (d.state === 'done') {
      if (!d.out.endsWith('.mp3')) b('play', 'Xem video', guard(async () => { box.hidden = true; handleOpen(await api.open([d.out])); }));
      b('folder-open', 'Hiện trong thư mục', () => api.reveal(d.out));
    }
    b('x', d.state === 'run' ? 'Huỷ tải' : 'Bỏ khỏi danh sách', () => { if (d.state === 'run') api.cancelDownload(d.id); else { D.delete(d.id); renderDownloads(); } });
    r.append(top);
    if (d.state === 'run') { const p = el('progress'); p.max = 1; p.value = d.p; r.append(p); }
    r.append(el('small', '', text(d)));
    return r;
  }));
}
document.querySelectorAll('.dlt').forEach((b) => { b.onclick = () => { $('downloads').hidden = !$('downloads').hidden; }; });
addEventListener('pointerdown', (e) => { if (!e.target.closest('#downloads, .dlt')) $('downloads').hidden = true; });
$('linkSave').onclick = () => { const url = asLink($('linkUrl').value); if (!isLink(url)) return; closeLink(); saveLink(url); };
$('dlBtn').onclick = () => { saveLink(V.item.page, V.item.name); };
$('webBtn').onclick = () => { video.pause(); api.browse(V.item.page); };
$('libLink').onclick = $('homeLink').onclick = () => openLinkDialog();
addEventListener('paste', (e) => {
  const s = e.clipboardData.getData('text');
  if ((isLink(s) || isStream(s)) && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !document.querySelector('dialog[open]')) openLinkDialog(s);
});

// ---------- Kéo thả ----------
const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); $('drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', guard(async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); $('drop').hidden = true;
  const paths = [...e.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (page === 'merge') { const ds = await Promise.all(paths.map((p) => api.describe(p))); const n = await addClips(ds.filter((d) => d.kind === 'video')); if (n.length) seekTo(offOf(n[0])); return; }
  handleOpen(await api.open(paths));
}));
api.on('open', handleOpen);

// ---------- Phím tắt ----------
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]') || /^(INPUT|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range') return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, ctrl = e.ctrlKey || e.metaKey;
  const go = (fn) => { e.preventDefault(); fn(); };
  if (page === 'merge') return editKey(k, ctrl, e.shiftKey, go);
  if (ctrl && k === 'o') return go(e.shiftKey ? pickFiles : pickFolder);
  if (ctrl && k === 'y') return go(() => openTube());
  if (page === 'tube') return;
  if (ctrl && k === 'l') return go(() => openLinkDialog());
  if (page === 'library') {
    if (ctrl && k === 'a' && lib.list) return go(() => { lib.view.forEach((i) => lib.sel.add(i)); renderSel(); });
    if (k === 'Escape' && lib.sel.size) return go(() => $('selClear').click());
    if (k === 'Delete' && lib.sel.size) return go(() => $('selTrash').click());
    if (k === 'F5' && lib.list?.folder) return go(guard(async () => openList(await api.list(lib.list.folder))));
    const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[k], t = document.activeElement.closest?.('.tile');
    if (n && t) go(() => { const c = [...$('grid').children], cols = getComputedStyle($('grid')).gridTemplateColumns.split(' ').length; c[c.indexOf(t) + (Math.abs(n) === 2 ? (n / 2) * cols : n)]?.focus(); });
    return;
  }
  wake();
  if (k === 'Escape') return go(() => { if (V.slide && V.fromLib) closeViewer(); else if (V.fs) api.fullscreen(false); else if (T.on) $('tClose').click(); else closeViewer(); });
  if (k === 'Delete') return go(() => $('trashBtn').click());
  if (k === 'PageDown') return go(() => step(1));
  if (k === 'PageUp') return go(() => step(-1));
  if (!ctrl && (k === 'f' || k === 'F11')) return go(toggleFs);
  if (V.item?.kind === 'image') {
    const m = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), ' ': () => (V.slide ? holdSlide() : step(1)), '+': () => zoom(Z.k * 1.3), '=': () => zoom(Z.k * 1.3), '-': () => zoom(Z.k / 1.3), 0: () => toggleZoom(), r: () => $('rotate').click(), h: () => $('flip').click(), i: () => $('infoBtn').click(), F5: () => $('slide').click() };
    if (ctrl) { if (k === 'c') go(() => $('copyImg').click()); if (k === 's') go(() => $('saveImg').click()); return; }
    if (m[k]) go(m[k]);
  } else if (!ctrl) {
    const m = { ' ': () => P.toggle(), ArrowRight: () => P.seek(P.time + 5), ArrowLeft: () => P.seek(P.time - 5), Home: () => P.seek(0), c: () => Sub.toggle(), ArrowUp: () => setVolume(video.volume + 0.05), ArrowDown: () => setVolume(video.volume - 0.05), m: () => $('mute').click(), ',': () => frame(-1), '.': () => frame(1), l: () => $('loop').click(), s: () => $('snap').click(), t: () => T.on || startTrim(), d: () => V.item?.link && !V.item.stream && $('dlBtn').click(), i: () => (T.on ? $('setIn') : $('infoBtn')).click(), o: () => T.on && $('setOut').click() };
    if (m[k]) go(m[k]);
  }
});
// Nút vừa bấm không giữ phím Space/mũi tên của trình xem
$('viewer').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && e.detail) b.blur(); });
$('seek').onchange = (e) => e.target.blur(); $('vol').onchange = (e) => e.target.blur();

// ---------- YouTube ----------
const TOPICS = { 'Nhạc': 'nhạc trẻ hay nhất', 'Phim': 'phim lẻ hay', 'Tin tức': 'tin tức hôm nay', 'Hài': 'hài mới nhất', 'Bóng đá': 'bóng đá highlight', 'Nấu ăn': 'nấu ăn ngon', 'Thiếu nhi': 'hoạt hình thiếu nhi', 'Du lịch': 'du lịch khám phá', 'Game': 'game hay' };
function tubeMsg(text, retry) { $('tubeMsg').querySelector('p').textContent = text; $('tRetry').hidden = !retry; }
function openTube(query) {
  if (document.querySelector('dialog[open]') || J.running) return;
  if (page === 'viewer') closeViewer(false);
  $('downloads').hidden = true;
  if (!S.tube) { S.tube = true; api.settings({ tube: true }); }
  tubeMsg('Đang mở YouTube'); show('tube'); api.tube('show', query);
}
$('topics').append(el('button', '', 'Trang chủ'), ...Object.keys(TOPICS).map((n) => el('button', '', n)));
$('topics').onclick = (e) => { const b = e.target.closest('button'); if (b) { tubeMsg('Đang mở YouTube'); if (TOPICS[b.textContent]) api.tube('search', TOPICS[b.textContent]); else api.tube('home'); } };
$('libTube').onclick = $('homeTube').onclick = () => openTube();
$('tBack').onclick = () => { S.tube = false; api.settings({ tube: false }); show('library'); };
$('tPrev').onclick = () => api.tube('back'); $('tNext').onclick = () => api.tube('forward');
$('tReload').onclick = $('tRetry').onclick = () => { tubeMsg('Đang mở YouTube'); api.tube('reload'); };
$('ytSave').onclick = guard(async () => { const v = await api.tubeSave(); if (v) saveLink(v.url, v.title, v.quality); });
api.on('tube', (s) => {
  if (s.copied) {
    if (document.querySelector('dialog[open]') || J.running || page === 'merge') return;
    if (page === 'tube') show('library'); // khung YouTube che mất hộp thoại
    return openLinkDialog(s.copied);
  }
  $('tPrev').disabled = !s.back; $('tNext').disabled = !s.forward; $('ytSave').hidden = !s.video;
  if (s.error) tubeMsg('Không mở được YouTube. Hãy kiểm tra mạng rồi thử lại.', true);
});
// Danh sách tải nằm bên phải, khung YouTube thu lại nhường chỗ
new MutationObserver(() => api.tube('side', !$('downloads').hidden)).observe($('downloads'), { attributeFilter: ['hidden'] });

// ---------- Cập nhật ----------
let newVersion = null;
async function findUpdate(ask) {
  try {
    newVersion = await api.checkUpdate();
    $('upBtn').hidden = !newVersion;
    if (newVersion) { $('upBtn').lastChild.textContent = `Cập nhật ${newVersion.version}`; if (ask) showUpdate(); } else if (ask) toast('Bạn đang dùng bản mới nhất');
  } catch (e) { if (ask) toast('Chưa kiểm tra được cập nhật. Hãy thử lại sau.'); console.warn(e.message); }
}
function showUpdate() {
  $('upBox').querySelector('h3').textContent = `Có NView ${newVersion.version}`;
  $('upBox').querySelector('p').textContent = newVersion.full ? 'Bản này cần cài lại. Hãy tải NView.zip ở trang sắp mở, giải nén rồi chạy CAI-DAT.bat.' : `${newVersion.notes}\n\nNView sẽ tự mở lại sau vài giây.`.trim();
  $('upGo').textContent = newVersion.full ? 'Mở trang tải' : 'Cập nhật';
  $('upGo').disabled = false; $('upBox').showModal();
}
$('upBtn').onclick = showUpdate; $('verCheck').onclick = () => findUpdate(true); $('upLater').onclick = () => $('upBox').close();
$('upGo').onclick = async () => {
  if (newVersion.full) { api.updatePage(); return $('upBox').close(); }
  $('upGo').disabled = true; $('upBox').querySelector('p').textContent = 'Đang cập nhật';
  try { await api.applyUpdate(newVersion); } catch (e) { $('upBox').querySelector('p').textContent = e.message; $('upGo').disabled = false; }
};
$('brand').onclick = guard(async () => { const b = await api.boot(); S.recents = b.recents; lib.list = null; renderLib(); });

// ---------- Khởi động ----------
(async () => {
  const b = await api.boot();
  S = { ...b.settings, recents: b.recents };
  document.body.classList.toggle('win', b.platform === 'win32');
  S.slideSec ||= 4; if (!$('slideFx').querySelector(`[value="${S.slideFx}"]`)) S.slideFx = 'fade'; $('slideFx').value = S.slideFx; $('slideSec').value = S.slideSec; $('menuOn').checked = S.menu !== false; $('menuOn').disabled = !b.installed;
  applyTheme(); setVolume(S.volume ?? 1); segSet('filter', 'all'); segSet('tMode', 'fast');
  renderLib();
  $('ver').textContent = `Phiên bản ${b.version}`;
  if (b.initial) handleOpen(b.initial); else if (S.tube) openTube(); // lần trước đang ở YouTube
  setTimeout(() => findUpdate(false), 3000);
})();
