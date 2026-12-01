/**
 * 零依赖 PNG 图标生成器。运行：node scripts/generate-icons.js
 * 画出蓝色圆角方块 + 白色 "U" 形磁铁（寓意磁力/电驴链接吸附补全）。
 */
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function roundedAlpha(x, y, size) {
  const r = size * 0.22;
  const cx = Math.min(Math.max(x, r), size - r);
  const cy = Math.min(Math.max(y, r), size - r);
  const d = Math.hypot(x - cx, y - cy);
  if (d <= r) return 255;
  const edge = r + size * 0.02;
  if (d >= edge) return 0;
  return Math.round(255 * ((edge - d) / (edge - r)));
}

function makeIcon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  let p = 0;
  for (let y = 0; y < size; y++) {
    raw[p++] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const a = roundedAlpha(x, y, size);

      let r = 37,
        g = 99,
        b = 235; // #2563eb
      let rr = r,
        gg = g,
        bb = b,
        aa = a;

      // 白色磁铁 "U"
      const inLeftBar = nx > 0.28 && nx < 0.42 && ny > 0.24 && ny < 0.6;
      const inRightBar = nx > 0.58 && nx < 0.72 && ny > 0.24 && ny < 0.6;
      const dx = nx - 0.5;
      const dy = ny - 0.58;
      const dist = Math.hypot(dx, dy);
      const inArc = ny >= 0.56 && dist > 0.08 && dist < 0.22;
      if ((inLeftBar || inRightBar || inArc) && a > 0) {
        rr = gg = bb = 255;
      }

      raw[p++] = rr;
      raw[p++] = gg;
      raw[p++] = bb;
      raw[p++] = aa;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
[16, 48, 128].forEach(function (size) {
  const file = path.join(outDir, 'icon' + size + '.png');
  fs.writeFileSync(file, makeIcon(size));
  console.log('generated', file);
});
