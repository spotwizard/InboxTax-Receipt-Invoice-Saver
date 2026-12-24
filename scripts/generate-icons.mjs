import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const r = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Rounded square mask
      const dx = Math.max(r - x, 0, x - (size - 1 - r));
      const dy = Math.max(r - y, 0, y - (size - 1 - r));
      const inRoundedRect = dx * dx + dy * dy <= r * r;

      if (!inRoundedRect) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Deep emerald-teal background gradient
      const t = (x + y) / (2 * size);
      let R = Math.round(13 + t * 8);
      let G = Math.round(148 - t * 30);
      let B = Math.round(136 - t * 20);
      let A = 255;

      // White receipt document silhouette in center
      const nx = x / size;
      const ny = y / size;
      const inDoc = nx >= 0.25 && nx <= 0.75 && ny >= 0.18 && ny <= 0.82;
      if (inDoc) {
        // Subtle zigzag bottom edge for receipt look
        const zigzag = ny > 0.76 ? Math.abs(((nx - 0.25) * 10) % 1 - 0.5) * 0.12 : 0;
        if (ny <= 0.82 - zigzag) {
          R = 255;
          G = 255;
          B = 255;
          // Horizontal receipt lines + bottom total bar
          const inLine1 = nx >= 0.34 && nx <= 0.66 && ny >= 0.31 && ny <= 0.37;
          const inLine2 = nx >= 0.34 && nx <= 0.58 && ny >= 0.44 && ny <= 0.50;
          const inTotal = nx >= 0.34 && nx <= 0.66 && ny >= 0.60 && ny <= 0.68;
          if (inLine1 || inLine2) {
            R = 148;
            G = 163;
            B = 184;
          } else if (inTotal) {
            R = 15;
            G = 118;
            B = 110;
          }
        }
      }

      raw[px] = R;
      raw[px + 1] = G;
      raw[px + 2] = B;
      raw[px + 3] = A;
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

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve(process.cwd(), 'public/icons');
fs.mkdirSync(outDir, { recursive: true });

for (const size of [16, 48, 128]) {
  const png = createIconPng(size);
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
}
console.log('Generated PNG icons: 16x16, 48x48, 128x128 in public/icons/');
