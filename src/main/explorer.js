'use strict';
// Ghi NView vào Windows: mục "Xem bằng NView" khi bấm chuột phải, và danh sách ứng dụng mặc định.
// Chỉ ghi phần của người dùng hiện tại (HKCU), không đụng lựa chọn mặc định đang có.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const REV = 1; // tăng khi đổi nội dung ghi vào Windows
const C = 'HKEY_CURRENT_USER\\Software\\Classes', CAP = 'HKEY_CURRENT_USER\\Software\\NView';
const IDS = { image: ['NView.Anh', 'Ảnh'], video: ['NView.Video', 'Video'] };
const q = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const verbs = (exts) => [...[...exts.image, ...exts.video].map((e) => `SystemFileAssociations\\.${e}`), 'Directory', 'Directory\\Background'].map((k) => `${C}\\${k}\\shell\\NView`);

// Nội dung tệp .reg. menu: có hiện mục chuột phải không
function regText(exe, icon, exts, menu) {
  const out = [];
  const key = (k, values = {}) => out.push(`[${k}]`, ...Object.entries(values).map(([n, v]) => `${n ? q(n) : '@'}=${q(v)}`), '');
  for (const [kind, [id, label]] of Object.entries(IDS)) {
    key(`${C}\\${id}`, { '': label, FriendlyTypeName: label });
    key(`${C}\\${id}\\DefaultIcon`, { '': icon });
    key(`${C}\\${id}\\shell\\open\\command`, { '': `"${exe}" "%1"` });
    for (const e of exts[kind]) key(`${C}\\.${e}\\OpenWithProgids`, { [id]: '' });
  }
  key(`${CAP}\\Capabilities`, { ApplicationName: 'NView', ApplicationDescription: 'Xem ảnh và video', ApplicationIcon: icon });
  key(`${CAP}\\Capabilities\\FileAssociations`, Object.fromEntries(Object.entries(IDS).flatMap(([kind, [id]]) => exts[kind].map((e) => [`.${e}`, id]))));
  key('HKEY_CURRENT_USER\\Software\\RegisteredApplications', { NView: 'Software\\NView\\Capabilities' });
  for (const k of verbs(exts)) {
    if (!menu) { out.push(`[-${k}]`, ''); continue; }
    key(k, { '': 'Xem bằng NView', Icon: icon });
    // Dấu chấm cuối để đường dẫn dạng D:\ không nuốt mất dấu nháy
    key(`${k}\\command`, { '': `"${exe}" "${k.includes('Background') ? '%V\\.' : '%1'}"` });
  }
  return wrap(out);
}
function undoText(exts) {
  const out = [...verbs(exts), ...Object.values(IDS).map(([id]) => `${C}\\${id}`), CAP].map((k) => `[-${k}]\n`);
  for (const [kind, [id]] of Object.entries(IDS)) for (const e of exts[kind]) out.push(`[${C}\\.${e}\\OpenWithProgids]`, `${q(id)}=-`, '');
  out.push('[HKEY_CURRENT_USER\\Software\\RegisteredApplications]', '"NView"=-', '');
  return wrap(out);
}
const wrap = (lines) => `\ufeff${['Windows Registry Editor Version 5.00', '', ...lines].join('\n').replace(/\n/g, '\r\n')}\r\n`;

const stamp = (exe, exts, menu) => [REV, exe, exts.image.length, exts.video.length, menu].join('|');
// dir: nơi để tệp .reg; tệp go-dang-ky.reg để lại cho lúc gỡ cài đặt
function register(dir, exe, icon, exts, menu) {
  const f = path.join(dir, 'dang-ky.reg');
  fs.writeFileSync(path.join(dir, 'go-dang-ky.reg'), undoText(exts), 'utf16le');
  fs.writeFileSync(f, regText(exe, icon, exts, menu), 'utf16le');
  return new Promise((done, fail) => execFile('reg', ['import', f], { windowsHide: true, timeout: 20000 }, (e) => { fs.rm(f, () => {}); if (e) fail(new Error('Windows không cho ghi thiết lập này.')); else done(); }));
}
module.exports = { register, stamp, regText, undoText };
