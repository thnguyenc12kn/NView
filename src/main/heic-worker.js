'use strict';
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
(async () => {
  let lib = require('libheif-js/wasm-bundle');
  if (typeof lib === 'function') lib = await lib();
  if (lib.ready) await lib.ready;
  const images = new lib.HeifDecoder().decode(fs.readFileSync(workerData));
  if (!images.length) throw new Error('Tệp HEIC không có ảnh.');
  const img = images.find((i) => i.is_primary?.()) || images[0];
  const width = img.get_width(), height = img.get_height();
  const data = new Uint8ClampedArray(width * height * 4);
  await new Promise((res, rej) => img.display({ data, width, height }, (r) => (r ? res() : rej(new Error('Không giải mã được ảnh HEIC.')))));
  parentPort.postMessage({ data, width, height }, [data.buffer]);
})().catch((e) => parentPort.postMessage({ error: e.message }));
