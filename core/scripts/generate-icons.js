/*
 * Pure-Node PNG generator for the Jarvis/Elsey lettermark app icons.
 * No image libraries — hand-rolled bitmap font + PNG encoder (zlib only).
 * Run: node generate-icons.js
 * Regenerate if a persona's theme color or letter changes.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256;
const CORNER_RADIUS = 46;

// 5x7 bold block font, 1 = filled pixel
const FONT = {
  J: [
    '00111',
    '00010',
    '00010',
    '00010',
    '00010',
    '10010',
    '01100',
  ],
  E: [
    '11111',
    '10000',
    '10000',
    '11110',
    '10000',
    '10000',
    '11111',
  ],
};

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function insideRoundedRect(x, y, size, radius) {
  const cx = Math.min(Math.max(x, radius), size - radius);
  const cy = Math.min(Math.max(y, radius), size - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function buildImage(letter, bgHex) {
  const [br, bg_, bb] = hexToRgb(bgHex);
  const glyph = FONT[letter];
  const glyphRows = glyph.length;
  const glyphCols = glyph[0].length;

  // Letter occupies a centered box, scaled up with square "pixels"
  const letterBoxW = SIZE * 0.5;
  const letterBoxH = SIZE * 0.68;
  const cell = Math.min(letterBoxW / glyphCols, letterBoxH / glyphRows);
  const drawW = cell * glyphCols;
  const drawH = cell * glyphRows;
  const offsetX = (SIZE - drawW) / 2;
  const offsetY = (SIZE - drawH) / 2;

  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  let pos = 0;
  for (let y = 0; y < SIZE; y++) {
    raw[pos++] = 0; // filter type 0 (none) for this scanline
    for (let x = 0; x < SIZE; x++) {
      let r = br, g = bg_, b = bb, a = 255;

      if (!insideRoundedRect(x + 0.5, y + 0.5, SIZE, CORNER_RADIUS)) {
        r = g = b = 0;
        a = 0;
      } else {
        // slightly darker edge ring for depth
        const edge = !insideRoundedRect(x + 0.5, y + 0.5, SIZE, CORNER_RADIUS - 3) ? true : false;
        if (edge) {
          r = Math.max(0, r - 18);
          g = Math.max(0, g - 18);
          b = Math.max(0, b - 18);
        }

        const gx = x - offsetX;
        const gy = y - offsetY;
        if (gx >= 0 && gy >= 0 && gx < drawW && gy < drawH) {
          const col = Math.floor(gx / cell);
          const row = Math.floor(gy / cell);
          if (glyph[row] && glyph[row][col] === '1') {
            r = 255; g = 255; b = 255;
          }
        }
      }

      raw[pos++] = r;
      raw[pos++] = g;
      raw[pos++] = b;
      raw[pos++] = a;
    }
  }
  return raw;
}

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(rawWithFilterBytes, width, height) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8;  // bit depth
  ihdrData[9] = 6;  // color type RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace
  const ihdr = chunk('IHDR', ihdrData);
  const idat = chunk('IDAT', zlib.deflateSync(rawWithFilterBytes));
  const iend = chunk('IEND', Buffer.alloc(0));
  return Buffer.concat([signature, ihdr, idat, iend]);
}

function writeIcon(letter, bgHex, outPath) {
  const raw = buildImage(letter, bgHex);
  const png = encodePng(raw, SIZE, SIZE);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
  console.log('wrote', outPath);
}

const targets = [
  { letter: 'J', color: '#2F6FED', out: path.join(__dirname, '../../apps/jarvis/assets/icon.png') },
  { letter: 'E', color: '#A21CAF', out: path.join(__dirname, '../../apps/elsey/assets/icon.png') },
];

for (const t of targets) writeIcon(t.letter, t.color, t.out);
