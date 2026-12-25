'use strict';
// Cập nhật từ kho GitHub: đọc cap-nhat.json, tải NView.zip, thay thư mục ứng dụng rồi mở lại.
const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { unzip } = require('./zip');

const REPO = 'thnguyenc12kn/NView';
const test = /^http:\/\/127\.0\.0\.1:\d+\/$/.test(process.env.N_UPDATE_BASE || '') ? process.env.N_UPDATE_BASE : null;
const BASE = test || `https://raw.githubusercontent.com/${REPO}/HEAD/tai-ve/`;
const PAGE = `https://github.com/${REPO}`;

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
async function get(fetch, name) {
  const r = await fetch(`${BASE}${name}?t=${Date.now()}`);
  if (!r.ok) throw new Error(`Không tải được bản cập nhật (mã ${r.status}).`);
  return Buffer.from(await r.arrayBuffer());
}
// Trả về null nếu đang dùng bản mới nhất
async function check(fetch, version) {
  const j = JSON.parse(await get(fetch, 'cap-nhat.json'));
  if (!/^\d+\.\d+\.\d+$/.test(j.version) || !/^[0-9a-f]{64}$/.test(j.sha256)) throw new Error('Thông tin cập nhật không hợp lệ.');
  // Phần khung thay đổi thì phải chạy lại bộ cài
  return newer(j.version, version) ? { version: j.version, notes: String(j.notes || ''), sha256: j.sha256, full: j.electron !== process.versions.electron, page: PAGE } : null;
}

async function apply(fetch, info, appDir) {
  const zip = await get(fetch, 'NView.zip');
  if (crypto.createHash('sha256').update(zip).digest('hex') !== info.sha256) throw new Error('Bản cập nhật tải về bị lỗi. Hãy thử lại sau ít phút.');
  const next = `${appDir}-moi`, old = `${appDir}-cu`;
  await fsp.rm(next, { recursive: true, force: true });
  await fsp.rm(old, { recursive: true, force: true });
  for (const f of unzip(zip)) {
    const m = /^NView\/app\/(.+)$/.exec(f.name);
    if (!m || f.name.endsWith('/')) continue;
    const to = path.join(next, m[1]);
    if (!to.startsWith(next + path.sep)) throw new Error('Bản cập nhật không hợp lệ.');
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.writeFile(to, f.data());
  }
  if (JSON.parse(await fsp.readFile(path.join(next, 'package.json'), 'utf8')).version !== info.version) throw new Error('Bản cập nhật không đúng phiên bản.');
  const move = async (a, b) => { for (let i = 0; ; i++) try { return await fsp.rename(a, b); } catch (e) { if (i > 9) throw e; await new Promise((r) => setTimeout(r, 300)); } };
  try { await move(appDir, old); } catch { await fsp.rm(next, { recursive: true, force: true }); throw new Error('Windows đang giữ tệp của NView nên chưa cập nhật được. Hãy đóng NView, mở lại rồi thử lần nữa.'); }
  try { await move(next, appDir); } catch (e) { await move(old, appDir); throw e; }
}
const cleanup = (appDir) => { for (const s of ['-cu', '-moi']) fsp.rm(appDir + s, { recursive: true, force: true }).catch(() => {}); };

module.exports = { check, apply, cleanup, newer, PAGE };
