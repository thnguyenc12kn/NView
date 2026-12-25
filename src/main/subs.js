'use strict';
// Phụ đề: tệp cạnh video, phụ đề dạng chữ nằm trong video. Trả về văn bản SRT/VTT cho giao diện tự hiển thị.
const fsp = require('fs').promises;
const path = require('path');
const media = require('./media');

const EXT = ['srt', 'vtt', 'ass', 'ssa'];
const TEXT = ['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'];
let langs;
function langName(code) {
  try { langs ??= new Intl.DisplayNames(['vi'], { type: 'language' }); const n = langs.of(code); return n[0].toUpperCase() + n.slice(1); } catch { return code; }
}
async function list(p) {
  const out = [];
  const stem = path.parse(p).name.toLowerCase();
  for (const f of await fsp.readdir(path.dirname(p)).catch(() => [])) {
    const l = f.toLowerCase(), ext = media.extOf(f);
    if (!EXT.includes(ext) || !l.startsWith(stem + '.')) continue;
    const tag = f.slice(stem.length + 1, -ext.length - 1);
    out.push({ id: `file:${path.join(path.dirname(p), f)}`, label: tag ? langName(tag) : 'Phụ đề kèm theo', lang: tag, auto: true });
  }
  for (const s of (await media.probe(p).catch(() => null))?.subs || []) {
    if (TEXT.includes(s.codec)) out.push({ id: `in:${s.index}`, label: [s.lang && s.lang !== 'und' ? langName(s.lang) : null, s.title].filter(Boolean).join(', ') || `Phụ đề ${out.length + 1}`, lang: s.lang || '' });
  }
  return out;
}
function decode(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1258').decode(b).normalize('NFC'); }
}
async function load(p, id) {
  if (id.startsWith('in:')) return media.toVtt(p, id.slice(3));
  const f = id.slice(5);
  if (!EXT.includes(media.extOf(f))) throw new Error('Tệp này không phải phụ đề.');
  if ((await fsp.stat(f)).size > 2e7) throw new Error('Tệp phụ đề quá lớn.');
  const text = decode(await fsp.readFile(f));
  return /^(ass|ssa)$/.test(media.extOf(f)) ? media.toVtt(null, 0, text) : text;
}
module.exports = { list, load, langName, EXT };
