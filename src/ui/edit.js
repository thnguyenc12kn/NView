'use strict';
/* global $, api, el, icon, setIcon, clamp, fmt, parseTime, toast, guard, show, closeViewer, renderLib, runJob, J, V, T, S, video, page */
// ---------- Chỉnh video ----------
// Các đoạn nằm liền nhau trên một dải. Mỗi đoạn lấy từ start đến end của tệp gốc; tệp gốc không bị thay đổi.
const M = { clips: [], sel: null, undo: [], redo: [], key: null, id: 0, pps: 20, z: 0, drag: null };
const MINLEN = 0.1;
const len = (c) => (c.end - c.start) / c.speed;
const total = () => M.clips.reduce((s, c) => s + len(c), 0);
const byId = (id) => M.clips.find((c) => c.id === id);
function offOf(c) { let s = 0; for (const x of M.clips) { if (x.id === c.id) break; s += len(x); } return s; }
function clipAt(t) { let s = 0; for (const c of M.clips) { s += len(c); if (t < s - 1e-6) return c; } return M.clips.at(-1); }
const isLive = (c) => c.item.live || !c.info.direct;
const keyOf = (c) => `${isLive(c) ? 'l' : 'd'}|${c.item.path}`;

function mergeCount() { $('libMerge').lastChild.textContent = M.clips.length ? `Chỉnh video (${M.clips.length})` : 'Chỉnh video'; }
async function addClips(items, range) {
  const made = [];
  for (const item of items) {
    try { const info = await api.probe(item.path); if (!info.duration) throw new Error(); made.push({ id: ++M.id, item, info, start: 0, end: info.duration, speed: 1, vol: 1, rot: 0, flip: false, zoom: 1, x: 0, y: 0, ...range }); } catch { toast(`Không đọc được ${item.name}`); }
  }
  if (made.length) { remember(); M.clips.push(...made); M.sel = made[0].id; refit(); changed(); }
  return made;
}
function openMerge() {
  if (page === 'viewer') closeViewer(false);
  show('merge'); M.pps = 0; changed();
  seekTo(byId(M.sel) ? offOf(byId(M.sel)) : 0);
}

// ---------- Hoàn tác ----------
const snap = () => ({ clips: M.clips.map((c) => ({ ...c })), sel: M.sel, size: $('mSize').value });
// key: kéo thanh trượt liên tục chỉ tính là một lần sửa
function remember(key = null) {
  if (key && key === M.key) return;
  M.key = key; M.undo.push(snap()); if (M.undo.length > 100) M.undo.shift(); M.redo = [];
}
function restore(from, to) {
  const s = from.pop(); if (!s) return;
  to.push(snap()); M.key = null; M.clips = s.clips; M.sel = s.sel; $('mSize').value = s.size;
  changed(); seekTo(E.t);
}
function changed() {
  mergeCount(); E.t = Math.min(E.t, total());
  if (page === 'merge') { const used = (total() * M.pps) / $('tl').clientWidth; if (!M.pps || (!M.z && M.clips.length && (used < 0.5 || used > 1))) refit(); renderLine(); renderSide(); arrange(); }
  clearTimeout(changed.timer);
  changed.timer = setTimeout(() => localStorage.setItem('chinh-video', JSON.stringify({ size: $('mSize').value, clips: M.clips.map(({ item, info, id, ...c }) => ({ ...c, path: item.path })) })), 300);
}

// ---------- Khung xem ----------
// Hai trình phát thay phiên: một cái đang hiện, một cái nạp sẵn đoạn kế tiếp để chuyển không bị khựng.
const E = { els: [$('ev1'), $('ev2')], cur: 0, t: 0, id: null, playing: false, n: 0 };
const now = () => E.els[E.cur];
const at = (v) => v.want ?? v.next ?? v.base + v.currentTime;
function outSize() {
  if ($('mSize').value) return $('mSize').value.split('x').map(Number);
  const c = M.clips[0]; if (!c) return [16, 9];
  return c.rot % 180 ? [c.info.height, c.info.width] : [c.info.width, c.info.height];
}
// Cỡ hình của đoạn khi đặt trong khung W×H
function place(c, W, H) {
  const [w, h] = c.rot % 180 ? [c.info.height, c.info.width] : [c.info.width, c.info.height], k = Math.min(W / w, H / h) * c.zoom;
  return { k, w: w * k, h: h * k };
}
function keepInside(c) { const [W, H] = outSize(), p = place(c, W, H), m = (s, S_) => (S_ + s) / 2 / S_ - 0.1 * Math.min(1, s / S_); c.x = clamp(c.x, -m(p.w, W), m(p.w, W)); c.y = clamp(c.y, -m(p.h, H), m(p.h, H)); }
function dress(v, c) {
  const W = $('frame').clientWidth, H = $('frame').clientHeight, { k } = place(c, W, H);
  Object.assign(v.style, { width: `${c.info.width * k}px`, height: `${c.info.height * k}px`, left: `${50 + c.x * 100}%`, top: `${50 + c.y * 100}%`, transform: `translate(-50%, -50%) scaleX(${c.flip ? -1 : 1}) rotate(${c.rot}deg)` });
  if (v.playbackRate !== c.speed || v.defaultPlaybackRate !== c.speed) v.playbackRate = v.defaultPlaybackRate = c.speed;
  v.volume = clamp(c.vol * (S.volume ?? 1), 0, 1);
}
function arrange() {
  const [w, h] = outSize(), r = $('estage').getBoundingClientRect(), k = Math.max(0.01, Math.min((r.width - 32) / w, (r.height - 20) / h));
  Object.assign($('frame').style, { width: `${Math.round(w * k)}px`, height: `${Math.round(h * k)}px` });
  $('frame').hidden = !M.clips.length; $('eEmpty').hidden = !!M.clips.length;
  const c = byId(E.id); if (c) dress(now(), c);
}
new ResizeObserver(() => { if (page === 'merge') arrange(); }).observe($('estage'));

// Đưa trình phát v tới giây s của tệp gốc
function source(v, c, s) {
  const key = keyOf(c);
  if (!isLive(c)) {
    if (v.key !== key) { clearTimeout(v.timer); Object.assign(v, { key, base: 0, want: null, next: null }); v.src = c.item.url; v.currentTime = s; } else if (v.seeking) v.next = s; else if (Math.abs(v.currentTime - s) > 0.002) v.currentTime = s;
  } else if (v.key !== key || Math.abs(at(v) - s) > 0.05) {
    const first = v.key !== key;
    Object.assign(v, { key, want: s, next: null }); clearTimeout(v.timer);
    v.timer = setTimeout(() => {
      v.base = s; v.want = null; v.src = `media://live/?p=${encodeURIComponent(c.item.path)}&ss=${s.toFixed(3)}&n=e${++E.n}`;
      if (E.playing && v === now()) v.play().catch(() => {});
    }, first ? 0 : 160);
  }
}
const ready = (v) => v.want == null && v.next == null && v.readyState >= 2 && !v.seeking;
function reveal(v) {
  if (v !== now() || !ready(v)) return;
  const other = E.els[1 - E.cur];
  v.classList.add('on'); other.classList.remove('on'); other.pause(); $('eBusy').hidden = true;
  if (E.playing) preload();
}
function go(c, s) {
  const key = keyOf(c);
  if (now().key && now().key !== key) { now().pause(); E.cur = 1 - E.cur; }
  const v = now();
  E.id = c.id; source(v, c, s); dress(v, c);
  if (E.playing) v.play().catch(() => {}); else v.pause();
  clearTimeout(E.busy); E.busy = setTimeout(() => { $('eBusy').hidden = ready(now()) || !E.id; }, 400);
  reveal(v);
}
const following = (c) => M.clips[M.clips.findIndex((x) => x.id === c.id) + 1];
const joined = (a, b) => a.item.path === b.item.path && Math.abs(a.end - b.start) < 0.02; // vừa tách, hình vẫn liền mạch
function preload() {
  const c = byId(E.id), n = c && following(c);
  if (n && !joined(c, n)) { const v = E.els[1 - E.cur]; v.pause(); source(v, n, n.start); dress(v, n); }
}
function advance() {
  const c = byId(E.id), n = following(c);
  if (!n) { E.t = total(); return setPlaying(false); }
  E.t = offOf(n);
  if (joined(c, n)) { E.id = n.id; dress(now(), n); return preload(); }
  now().pause(); E.cur = 1 - E.cur; go(n, n.start);
}
function seekTo(t) {
  E.t = clamp(t, 0, total());
  const c = clipAt(E.t);
  if (!c) { E.id = null; quiet(); } else go(c, clamp(c.start + (E.t - offOf(c)) * c.speed, c.start, Math.max(c.start, c.end - 0.04)));
  paintHead();
}
function setPlaying(on) {
  if (on && !M.clips.length) return;
  if (on && E.t >= total() - 0.05) E.t = 0;
  E.playing = on; setIcon($('ePlay'), on ? 'pause' : 'play');
  if (on) seekTo(E.t); else { now().pause(); paintHead(); }
}
// Bỏ nguồn để FFmpeg dừng và tệp không bị giữ
function quiet() {
  E.playing = false; setIcon($('ePlay'), 'play'); $('eBusy').hidden = true; clearTimeout(E.busy);
  for (const v of E.els) { clearTimeout(v.timer); Object.assign(v, { key: null, base: 0, want: null, next: null }); v.classList.remove('on'); v.pause(); if (v.getAttribute('src')) { v.removeAttribute('src'); v.load(); } }
}
for (const v of E.els) {
  Object.assign(v, { key: null, base: 0, want: null, next: null });
  const live = (c) => { c.item.live = true; v.key = null; if (v === now()) seekTo(E.t); };
  const mine = () => M.clips.find((c) => keyOf(c) === v.key);
  v.addEventListener('loadeddata', () => { const c = mine(); if (c && !v.videoWidth && !isLive(c)) return live(c); reveal(v); });
  v.addEventListener('seeked', () => { if (v.next != null) { const s = v.next; v.next = null; v.currentTime = s; } else reveal(v); });
  v.addEventListener('canplay', () => reveal(v));
  v.addEventListener('error', () => { const c = mine(); if (!c || !v.getAttribute('src')) return; if (!isLive(c)) live(c); else if (v === now()) { setPlaying(false); toast(`Không xem được ${c.item.name}`); } });
}
(function loop() {
  requestAnimationFrame(loop);
  if (!E.playing || page !== 'merge') return;
  const v = now(), c = byId(E.id);
  if (!c) return setPlaying(false);
  if (v.want != null || v.next != null || !v.classList.contains('on')) return;
  const s = at(v);
  E.t = offOf(c) + clamp((s - c.start) / c.speed, 0, len(c));
  if (s >= c.end - 0.015 || v.ended) advance();
  paintHead();
})();

// Bấm hình để phát hoặc dừng. Chỉ dời hình được khi mở "Chỉnh thêm", tránh lỡ tay làm phải nén lại
$('frame').onpointerdown = (e) => {
  const c = byId(E.id); if (!c || e.button) return;
  const W = $('frame').clientWidth, H = $('frame').clientHeight, from = { x: c.x, y: c.y };
  let moved = false;
  $('frame').setPointerCapture(e.pointerId);
  $('frame').onpointermove = (m) => {
    const dx = m.clientX - e.clientX, dy = m.clientY - e.clientY;
    if (!moved) { if (!$('pMore').open || Math.hypot(dx, dy) < 4) return; moved = true; remember(); M.sel = c.id; renderSel2(); }
    c.x = from.x + dx / W; c.y = from.y + dy / H;
    if (Math.abs(c.x * W) < 6) c.x = 0; if (Math.abs(c.y * H) < 6) c.y = 0;
    keepInside(c); dress(now(), c);
  };
  $('frame').onpointerup = $('frame').onpointercancel = (u) => { $('frame').onpointermove = $('frame').onpointerup = $('frame').onpointercancel = null; if (moved) changed(); else if (u.type === 'pointerup') setPlaying(!E.playing); };
};

// ---------- Dải thời gian ----------
const PAD = 16;
const X = (t) => PAD + t * M.pps;
function refit() {
  const w = $('tl').clientWidth; if (!w) { M.pps = 0; return; }
  const d = Math.max(1, total()), fit = ((w - PAD * 2) * 0.9) / d, max = Math.max(fit, Math.min(240, 60000 / d));
  M.pps = fit * (max / fit) ** M.z;
}
function zoomLine(z) { const x = X(E.t) - $('tl').scrollLeft; M.z = clamp(z, 0, 1); $('eZoom').value = M.z; $('eZoom').style.setProperty('--p', `${M.z * 100}%`); refit(); renderLine(); $('tl').scrollLeft = X(E.t) - x; }
const films = new Map();
function film(c) {
  const key = c.item.path;
  if (!films.has(key)) films.set(key, api.strip(key, 16).catch(() => []));
  const f = el('div', 'film'); films.get(key).then((s) => f.replaceChildren(...s.map((u) => { const i = el('i'); if (u) i.style.backgroundImage = `url("${u}")`; return i; })));
  return f;
}
function renderLine() {
  $('tli').querySelectorAll('.clip').forEach((x) => x.remove());
  for (const c of M.clips) {
    const b = el('div', 'clip'); b.dataset.id = c.id; b.title = c.item.name;
    b.append(film(c), el('span', 'nm', c.item.name), el('span', 'ln'));
    for (const w of ['a', 'b']) { const h = el('span', `edge ${w}`); h.dataset.w = w; h.title = 'Kéo để cắt ngắn hoặc lấy lại'; b.append(h); }
    $('tli').append(b);
  }
  placeClips(); renderSel2(); ruler(); paintHead();
}
function placeClips() {
  let t = 0;
  for (const c of M.clips) {
    const b = $('tli').querySelector(`[data-id="${c.id}"]`), w = len(c) * M.pps; if (!b) continue;
    b.style.left = `${X(t)}px`; b.style.width = `${Math.max(3, w - 2)}px`; b.classList.toggle('tiny', w < 56);
    Object.assign(b.querySelector('.film').style, { left: `${(-c.start / c.speed) * M.pps}px`, width: `${(c.info.duration / c.speed) * M.pps}px` });
    b.querySelector('.ln').textContent = `${fmt(len(c))}${c.speed !== 1 ? ` · ${String(c.speed).replace('.', ',')}×` : ''}${c.vol === 0 ? ' · tắt tiếng' : ''}`;
    t += len(c);
  }
  $('tli').style.width = `${X(t) + 80}px`;
}
function ruler() {
  const step = [0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600].find((s) => s * M.pps >= 64) || 7200, out = [];
  for (let t = 0; t <= total() + step / 2; t += step) { const s = el('span', '', step < 1 ? fmt(t, true).slice(0, -2) : fmt(t)); s.style.left = `${X(t)}px`; out.push(s); }
  $('ruler').replaceChildren(...out);
}
function paintHead() {
  const x = X(E.t); $('ehead').style.left = `${x}px`; $('eTime').textContent = `${fmt(E.t, true).slice(0, -2)} / ${fmt(total(), true).slice(0, -2)}`;
  const l = $('tl'); if (E.playing && (x > l.scrollLeft + l.clientWidth - 30 || x < l.scrollLeft)) l.scrollLeft = x - 60;
}
function renderSel2() {
  const c = byId(M.sel);
  $('tli').querySelectorAll('.clip').forEach((b) => b.classList.toggle('on', +b.dataset.id === M.sel));
  $('eDel').disabled = !c;
  for (const b of ['eSplit', 'eHead', 'eTail', 'ePlay', 'eZoom']) $(b).disabled = !M.clips.length;
  $('eUndo').disabled = !M.undo.length;
}
const timeAt = (e) => clamp((e.clientX - $('tli').getBoundingClientRect().left - PAD) / M.pps, 0, total());
function nudgeScroll(e) { const r = $('tl').getBoundingClientRect(); if (e.clientX > r.right - 30) $('tl').scrollLeft += 14; else if (e.clientX < r.left + 30) $('tl').scrollLeft -= 14; }
$('tl').onpointerdown = (e) => {
  if (e.button || !M.clips.length) return;
  if (e.offsetY > $('tl').clientHeight && e.target === $('tl')) return; // thanh cuộn
  const box = e.target.closest('.clip'), c = box && byId(+box.dataset.id), edge = e.target.dataset.w;
  $('tl').setPointerCapture(e.pointerId);
  const end = (fn) => { $('tl').onpointerup = $('tl').onpointercancel = (u) => { $('tl').onpointermove = $('tl').onpointerup = $('tl').onpointercancel = null; M.drag = null; fn(u); }; };
  if (c) { M.sel = c.id; M.key = null; renderSel2(); renderSide(); }
  if (c && edge) {
    setPlaying(false); box.classList.add('trimming');
    const from = c[edge === 'a' ? 'start' : 'end'], off = offOf(c), x0 = e.clientX; let moved = false;
    $('tl').onpointermove = (m) => {
      if (!moved) { if (Math.abs(m.clientX - x0) < 2) return; moved = true; remember(); }
      let d = (m.clientX - x0) / M.pps;
      if (edge === 'a') {
        c.start = clamp(from + d * c.speed, 0, c.end - MINLEN * c.speed);
        placeClips(); box.style.left = `${X(off + (c.start - from) / c.speed)}px`; // mép phải đứng yên trong lúc kéo
        go(c, c.start);
      } else { c.end = clamp(from + d * c.speed, c.start + MINLEN * c.speed, c.info.duration); placeClips(); go(c, Math.max(c.start, c.end - 0.04)); }
      renderSide();
    };
    return end(() => { box.classList.remove('trimming'); if (!moved) return; E.t = edge === 'a' ? offOf(c) : Math.max(offOf(c), offOf(c) + len(c) - 0.05); changed(); });
  }
  if (c) {
    const x0 = e.clientX; let to = null;
    const others = M.clips.filter((x) => x.id !== c.id);
    $('tl').onpointermove = (m) => {
      if (to === null && Math.abs(m.clientX - x0) < 5) return;
      if (to === null) { setPlaying(false); box.classList.add('dragging'); M.drag = c.id; }
      nudgeScroll(m);
      box.style.transform = `translateX(${m.clientX - x0}px)`;
      const t = timeAt(m); let s = 0; to = others.length;
      for (let i = 0, o = 0; i < M.clips.length; i++) { const x = M.clips[i], mid = s + len(x) / 2; s += len(x); if (x.id === c.id) continue; if (t < mid) { to = o; break; } o++; }
      const nx = others[to]; $('tmark').hidden = false; $('tmark').style.left = `${X(nx ? offOf(nx) : total()) - 2}px`;
    };
    return end((u) => {
      $('tmark').hidden = true; box.classList.remove('dragging'); box.style.transform = '';
      if (to === null) return seekTo(timeAt(u));
      if (u.type === 'pointerup' && M.clips.indexOf(c) !== to) { remember(); others.splice(to, 0, c); M.clips = others; changed(); seekTo(offOf(c)); }
    });
  }
  const move = (m) => { nudgeScroll(m); seekTo(timeAt(m)); };
  if (E.playing) setPlaying(false);
  seekTo(timeAt(e)); $('tl').onpointermove = move; end(() => {});
};
$('tl').addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey) zoomLine(M.z - Math.sign(e.deltaY) * 0.08); else $('tl').scrollLeft += e.deltaY + e.deltaX; }, { passive: false });
addEventListener('resize', () => { if (page === 'merge') { refit(); renderLine(); } });

// ---------- Nút lệnh ----------
// Đoạn đang nằm dưới vạch và vị trí vạch trong tệp gốc
function under() { const c = clipAt(E.t); return c && { c, s: c.start + (E.t - offOf(c)) * c.speed }; }
function cutAt(fn) {
  const u = under(); if (!u) return;
  const m = MINLEN * u.c.speed;
  if (u.s < u.c.start + m || u.s > u.c.end - m) return toast('Đưa vạch đỏ vào giữa đoạn rồi thử lại');
  setPlaying(false); remember(); fn(u.c, u.s); changed(); seekTo(E.t);
}
const split = () => cutAt((c, s) => { const r = { ...c, id: ++M.id, start: s }; c.end = s; M.clips.splice(M.clips.indexOf(c) + 1, 0, r); M.sel = r.id; });
const dropBefore = () => cutAt((c, s) => { E.t = offOf(c); c.start = s; M.sel = c.id; });
const dropAfter = () => cutAt((c, s) => { c.end = s; M.sel = c.id; E.t = Math.max(0, E.t - 0.05); });
function removeClip() {
  const c = byId(M.sel); if (!c) return;
  setPlaying(false); remember();
  const i = M.clips.indexOf(c), t = offOf(c); M.clips.splice(i, 1); M.sel = (M.clips[i] || M.clips[i - 1])?.id ?? null; E.t = t; changed(); seekTo(t);
}
function copyClip() { const c = byId(M.sel); if (!c) return; setPlaying(false); remember(); const n = { ...c, id: ++M.id }; M.clips.splice(M.clips.indexOf(c) + 1, 0, n); M.sel = n.id; changed(); seekTo(offOf(n)); }
function moveClip(d) { const c = byId(M.sel), i = M.clips.indexOf(c), j = i + d; if (!c || !M.clips[j]) return; setPlaying(false); remember(); [M.clips[i], M.clips[j]] = [M.clips[j], M.clips[i]]; changed(); seekTo(offOf(c)); }
function undo() { setPlaying(false); restore(M.undo, M.redo); }
function redo() { setPlaying(false); restore(M.redo, M.undo); }
for (const [id, fn] of Object.entries({ eUndo: undo, eSplit: split, eHead: dropBefore, eTail: dropAfter, eDel: removeClip, ePlay: () => setPlaying(!E.playing) })) $(id).onclick = fn;
$('eZoom').oninput = (e) => zoomLine(+e.target.value);

// ---------- Bảng bên phải ----------
function renderSide() {
  const c = byId(M.sel);
  $('pClip').hidden = !c; $('pNone').hidden = !!c || !M.clips.length;
  if (c) {
    $('pName').textContent = c.item.name; $('pName').title = c.item.name;
    if (document.activeElement !== $('pIn')) $('pIn').value = fmt(c.start, true);
    if (document.activeElement !== $('pOut')) $('pOut').value = fmt(c.end, true);
    $('pSpeed').value = String(c.speed); $('pVol').value = c.vol; $('pVol').style.setProperty('--p', `${c.vol * 100}%`); $('pVolT').textContent = c.info.hasAudio ? `${Math.round(c.vol * 100)}%` : 'Không có tiếng'; $('pVol').disabled = !c.info.hasAudio;
    const z = Math.log(c.zoom / 0.25) / Math.log(16); $('pZoom').value = z; $('pZoom').style.setProperty('--p', `${z * 100}%`); $('pZoomT').textContent = `${Math.round(c.zoom * 100)}%`;
  }
  $('mTotal').textContent = fmt(total()); $('mGo').disabled = !M.clips.length; $('mClear').hidden = !M.clips.length;
  hint();
}
function edit(key, fn) { const c = byId(M.sel); if (!c) return; remember(key && `${key}${c.id}`); fn(c); keepInside(c); changed(); }
$('pSpeed').onchange = (e) => { setPlaying(false); edit(null, (c) => { const t = offOf(c); c.speed = +e.target.value; E.t = t; }); seekTo(E.t); e.target.blur(); };
// Kéo thanh trượt: chỉ đổi phần cần đổi, không dựng lại cả dải
function slide(id, key, fn) { $(id).oninput = (e) => { const c = byId(M.sel); if (!c) return; remember(`${key}${c.id}`); fn(c, +e.target.value); keepInside(c); placeClips(); renderSide(); renderSel2(); if (E.id === c.id) dress(now(), c); }; $(id).onchange = (e) => { M.key = null; e.target.blur(); changed(); }; }
slide('pVol', 'vol', (c, v) => { c.vol = v; });
slide('pZoom', 'zoom', (c, v) => { const z = 0.25 * 16 ** v; c.zoom = Math.abs(z - 1) < 0.04 ? 1 : z; });
$('pRot').onclick = () => edit(null, (c) => { c.rot = (c.rot + (c.flip ? 270 : 90)) % 360; });
$('pFlip').onclick = () => edit(null, (c) => { c.flip = !c.flip; });
$('pFit').onclick = () => edit(null, (c) => Object.assign(c, { zoom: 1, x: 0, y: 0 }));
$('pFill').onclick = () => edit(null, (c) => { const [W, H] = outSize(), p = place({ ...c, zoom: 1 }, W, H); Object.assign(c, { zoom: Math.min(4, Math.max(W / p.w, H / p.h)), x: 0, y: 0 }); });
$('pReset').onclick = () => { setPlaying(false); edit(null, (c) => { E.t = offOf(c); Object.assign(c, { start: 0, end: c.info.duration, speed: 1, vol: 1, rot: 0, flip: false, zoom: 1, x: 0, y: 0 }); }); seekTo(E.t); };
for (const [id, w] of [['pIn', 'start'], ['pOut', 'end']]) {
  $(id).onchange = (e) => {
    const t = parseTime(e.target.value); e.target.blur();
    if (t === null) toast('Nhập thời gian dạng 1:23.500');
    else { setPlaying(false); edit(null, (c) => { const m = MINLEN * c.speed; c[w] = w === 'start' ? clamp(t, 0, c.end - m) : clamp(t, c.start + m, c.info.duration); E.t = w === 'start' ? offOf(c) : offOf(c) + len(c) - 0.05; }); seekTo(E.t); }
    renderSide();
  };
  $(id).onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); };
}

// ---------- Xuất ----------
const payload = () => M.clips.map(({ item, start, end, speed, vol, rot, flip, zoom, x, y }) => ({ path: item.path, start, end, speed, vol, rot, flip, zoom, x, y }));
async function hint() {
  const id = (hint.id = (hint.id || 0) + 1);
  let t = '', keep = null;
  if (M.clips.length) {
    keep = !$('mSize').value && await api.losslessPlan(payload()).catch(() => null);
    const off = keep && keep.drift > 0.05 ? ` Chỗ cắt có thể thừa tới ${keep.drift < 1 ? 'gần 1' : keep.drift.toFixed(1).replace('.', ',')} giây.` : '';
    t = keep && !$('mExact').value ? `Không nén lại, lưu rất nhanh.${off}` : 'Nén lại ở chất lượng cao, lâu hơn một chút.';
  }
  if (id === hint.id) { $('mHint').textContent = t; $('mCut').hidden = !keep || keep.drift <= 0.05; }
}
let sizeWas = '';
$('mSize').onfocus = () => { sizeWas = $('mSize').value; };
$('mSize').onchange = () => { const v = $('mSize').value; $('mSize').value = sizeWas; remember(); $('mSize').value = sizeWas = v; M.clips.forEach(keepInside); $('mSize').blur(); changed(); };
$('mGo').onclick = () => { setPlaying(false); runJob('Đang lưu video', () => api.join({ clips: payload(), size: $('mSize').value ? $('mSize').value.split('x').map(Number) : null, exact: !!$('mExact').value })); };
$('mExact').onchange = () => { $('mExact').blur(); hint(); };
$('mAdd').onclick = $('mAdd2').onclick = guard(async () => { const n = await addClips(await api.pickVideos()); if (n.length) seekTo(offOf(n[0])); });
$('mClear').onclick = () => { remember(); M.clips = []; M.sel = null; changed(); seekTo(0); toast('Đã xoá hết. Bấm Hoàn tác nếu muốn lấy lại'); };
$('libMerge').onclick = openMerge;
$('mBack').onclick = () => { quiet(); show('library'); renderLib(); };
$('addMerge').onclick = guard(async () => { const item = V.item; if ((await addClips([item])).length) openMerge(); });
$('tMerge').onclick = guard(async () => { const item = V.item, r = { start: T.a, end: T.b }; if ((await addClips([item], r)).length) openMerge(); });

function editKey(k, ctrl, shift, go_) {
  const m = ctrl
    ? { z: shift ? redo : undo, y: redo, d: copyClip, o: () => $('mAdd').click(), s: () => $('mGo').click(), ArrowLeft: () => moveClip(-1), ArrowRight: () => moveClip(1) }
    : { ' ': () => setPlaying(!E.playing), s: split, i: dropBefore, o: dropAfter, Delete: removeClip, Backspace: removeClip, Home: () => seekTo(0), End: () => seekTo(total()), ArrowLeft: () => seekTo(E.t - 1), ArrowRight: () => seekTo(E.t + 1),
      ',': () => { setPlaying(false); seekTo(E.t - 1 / 30); }, '.': () => { setPlaying(false); seekTo(E.t + 1 / 30); }, '+': () => zoomLine(M.z + 0.1), '=': () => zoomLine(M.z + 0.1), '-': () => zoomLine(M.z - 0.1), Escape: () => $('mBack').click() };
  if (m[k] && !M.drag) go_(m[k]);
}
$('merge').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && e.detail) b.blur(); });

// Mở lại NView thì còn nguyên bản đang chỉnh
(async () => {
  let s; try { s = JSON.parse(localStorage.getItem('chinh-video')); } catch { /* bỏ qua */ }
  if (!s?.clips?.length) return;
  const seen = new Map(), back = [];
  for (const { path, ...c } of s.clips) {
    if (!seen.has(path)) seen.set(path, (async () => ({ item: await api.describe(path), info: await api.probe(path) }))().catch(() => null));
    const f = await seen.get(path);
    if (f?.info.duration && c.end <= f.info.duration + 0.1 && c.end > c.start) back.push({ ...c, ...f, id: ++M.id });
  }
  if (!M.clips.length) $('mSize').value = s.size;
  M.clips = [...back, ...M.clips]; M.sel ??= back[0]?.id ?? null; changed();
  if (page === 'merge') seekTo(0);
})();
