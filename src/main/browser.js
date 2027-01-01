'use strict';
// Mở YouTube bằng trình duyệt mặc định, nơi người dùng đã đăng nhập sẵn.
// Trình duyệt họ Chrome mở được dạng cửa sổ riêng, không có tab và thanh địa chỉ.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const KNOWN = [
  [/^Chrome/i, 'Google/Chrome/Application/chrome.exe'],
  [/^MSEdge/i, 'Microsoft/Edge/Application/msedge.exe'],
  [/^CocCoc/i, 'CocCoc/Browser/Application/browser.exe'],
  [/^Brave/i, 'BraveSoftware/Brave-Browser/Application/brave.exe'],
];
function find(progId, env = process.env, exists = fs.existsSync) {
  const rel = KNOWN.find(([re]) => re.test(progId))?.[1];
  if (!rel) return null;
  return [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, rel)).find((p) => exists(p)) || null;
}
const parse = (out) => /ProgId\s+REG_SZ\s+(\S+)/i.exec(out)?.[1] || '';
const progId = () => new Promise((done) => {
  if (process.platform !== 'win32') return done('');
  execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'], { windowsHide: true, timeout: 4000 }, (_e, out) => done(parse(String(out || ''))));
});
// Trả về false nếu không mở được dạng cửa sổ riêng
async function openApp(url) {
  const exe = find(await progId());
  if (!exe) return false;
  return new Promise((done) => {
    const c = spawn(exe, [`--app=${url}`], { detached: true, stdio: 'ignore' });
    c.once('error', () => done(false));
    c.once('spawn', () => { c.unref(); done(true); });
  });
}
module.exports = { find, parse, openApp };
