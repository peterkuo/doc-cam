// Minimalist MUJI-style document camera icon: warm charcoal frame, paper sheet, corner marks.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([number(data.length), input, number(crc32(input))]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const bg = 0x1f1e1c;
  const paper = 0xeae6dc;
  const line = 0x7b766c;
  const corner = 0xf5f3ee;

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      let color = bg;

      // Viewfinder corner brackets
      const m = 0.14, bLen = 0.14, bThick = 0.032;
      const inLeft = u >= m && u <= m + bThick;
      const inRight = u <= 1 - m && u >= 1 - m - bThick;
      const inTop = v >= m && v <= m + bThick;
      const inBot = v <= 1 - m && v >= 1 - m - bThick;
      const nearH = u <= m + bLen || u >= 1 - m - bLen;
      const nearV = v <= m + bLen || v >= 1 - m - bLen;
      if (((inTop || inBot) && nearH && u >= m && u <= 1 - m) ||
          ((inLeft || inRight) && nearV && v >= m && v <= 1 - m)) {
        color = corner;
      }

      // Centered minimalist document sheet
      const px0 = 0.28, px1 = 0.72, py0 = 0.24, py1 = 0.76;
      if (u >= px0 && u <= px1 && v >= py0 && v <= py1) {
        color = paper;
        // Subtle text lines on document
        const inTextX = u >= 0.35 && u <= 0.65;
        const inShortX = u >= 0.35 && u <= 0.55;
        const lineH = 0.026;
        if ((inTextX && Math.abs(v - 0.37) < lineH / 2) ||
            (inTextX && Math.abs(v - 0.47) < lineH / 2) ||
            (inTextX && Math.abs(v - 0.57) < lineH / 2) ||
            (inShortX && Math.abs(v - 0.66) < lineH / 2)) {
          color = line;
        }
      }
      data.writeUIntBE(color, y * (n * 3 + 1) + 1 + x * 3, 3);
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(n), number(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
