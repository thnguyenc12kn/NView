'use strict';
// Đọc tệp zip (không mã hoá, không zip64)
const zlib = require('zlib');
function* unzip(b) {
  const end = b.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0) throw new Error('Tệp nén bị hỏng.');
  let cd = b.readUInt32LE(end + 16);
  for (let n = b.readUInt16LE(end + 10); n > 0; n--) {
    const method = b.readUInt16LE(cd + 10), size = b.readUInt32LE(cd + 20), at = b.readUInt32LE(cd + 42);
    const nl = b.readUInt16LE(cd + 28);
    const name = b.toString('utf8', cd + 46, cd + 46 + nl);
    yield { name, data: () => {
      const from = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
      const raw = b.subarray(from, from + size);
      return method === 0 ? raw : zlib.inflateRawSync(raw);
    } };
    cd += 46 + nl + b.readUInt16LE(cd + 30) + b.readUInt16LE(cd + 32);
  }
}
module.exports = { unzip };
