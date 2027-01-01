// Gom các biểu tượng Lucide cần dùng thành một tệp cho giao diện.
const fs = require('fs');
const path = require('path');
const names = 'folder-open file-plus image film play pause chevron-left chevron-right volume-2 volume-x maximize minimize zoom-in zoom-out rotate-cw flip-vertical-2 info trash-2 scissors combine arrow-left x plus camera repeat presentation search folder clock grip-vertical check copy save sun moon external-link step-back step-forward images clapperboard list-plus circle-alert keyboard chevron-up chevron-down corner-left-up link download globe tv house arrow-right circle-user undo-2 redo-2 arrow-left-to-line arrow-right-to-line copy-plus'.split(' ');
const dir = path.join(path.dirname(require.resolve('lucide-static/package.json')), 'icons');
const out = {};
for (const n of names) {
  out[n] = fs.readFileSync(path.join(dir, n + '.svg'), 'utf8').replace(/<!--.*?-->/s, '').replace(/^[\s\S]*?<svg[\s\S]*?>/, '').replace('</svg>', '').replace(/\s+/g, ' ').trim();
}
fs.writeFileSync(path.join(__dirname, '../src/ui/icons.js'), '// Tạo bởi scripts/icons.js. Biểu tượng Lucide, giấy phép ISC.\nwindow.ICONS = ' + JSON.stringify(out, null, 1) + ';\n');
