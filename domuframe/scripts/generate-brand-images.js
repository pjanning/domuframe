#!/usr/bin/env node
/**
 * Generates icon.png (256×256) and logo.png (250×100) for the Supervisor app
 * store from simple geometry, so the images are reproducible without design
 * tools or fonts. Run after changing the mark: `npm run brand`.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @typedef {[number, number, number, number]} RGBA */
/** @typedef {{x0: number, y0: number, x1: number, y1: number, r: number, color: RGBA}} Shape */

/**
 * @param {string} hex
 * @returns {RGBA}
 */
const rgba = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];

/**
 * The mark in a 256-unit coordinate system: dark tile, calendar card with
 * binder rings and four calendar colours.
 * @type {Shape[]}
 */
const MARK = [
  { x0: 0, y0: 0, x1: 256, y1: 256, r: 56, color: rgba('#10151d') },
  { x0: 40, y0: 58, x1: 216, y1: 214, r: 22, color: rgba('#1b2531') },
  { x0: 40, y0: 58, x1: 216, y1: 96, r: 22, color: rgba('#283442') },
  { x0: 40, y0: 80, x1: 216, y1: 96, r: 0, color: rgba('#283442') },
  { x0: 82, y0: 42, x1: 96, y1: 74, r: 7, color: rgba('#a2afbf') },
  { x0: 160, y0: 42, x1: 174, y1: 74, r: 7, color: rgba('#a2afbf') },
  { x0: 62, y0: 114, x1: 114, y1: 150, r: 8, color: rgba('#60a5fa') },
  { x0: 128, y0: 114, x1: 194, y1: 150, r: 8, color: rgba('#c084fc') },
  { x0: 62, y0: 162, x1: 128, y1: 196, r: 8, color: rgba('#6ee7b7') },
  { x0: 142, y0: 162, x1: 194, y1: 196, r: 8, color: rgba('#e5b96c') },
];

/**
 * @param {Shape} s
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
function inside(s, x, y) {
  if (x < s.x0 || x > s.x1 || y < s.y0 || y > s.y1) return false;
  const cx = Math.min(Math.max(x, s.x0 + s.r), s.x1 - s.r);
  const cy = Math.min(Math.max(y, s.y0 + s.r), s.y1 - s.r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= s.r ** 2;
}

/**
 * Renders the mark into an RGBA buffer with 4×4 supersampling.
 * @param {number} width
 * @param {number} height
 * @param {number} size mark size in pixels
 * @param {number} offsetX
 * @param {number} offsetY
 * @returns {Buffer}
 */
function render(width, height, size, offsetX, offsetY) {
  const out = Buffer.alloc(width * height * 4);
  const scale = 256 / size;
  const N = 4;
  for (let py = 0; py < height; py += 1) {
    for (let px = 0; px < width; px += 1) {
      const acc = [0, 0, 0, 0];
      for (let sy = 0; sy < N; sy += 1) {
        for (let sx = 0; sx < N; sx += 1) {
          const x = (px - offsetX + (sx + 0.5) / N) * scale;
          const y = (py - offsetY + (sy + 0.5) / N) * scale;
          let color = /** @type {RGBA} */ ([0, 0, 0, 0]);
          for (const shape of MARK) if (inside(shape, x, y)) color = shape.color;
          // Premultiplied accumulation keeps antialiased edges clean.
          acc[0] += color[0] * color[3];
          acc[1] += color[1] * color[3];
          acc[2] += color[2] * color[3];
          acc[3] += color[3];
        }
      }
      const i = (py * width + px) * 4;
      const a = acc[3] / (N * N);
      out[i] = a ? Math.round(acc[0] / acc[3]) : 0;
      out[i + 1] = a ? Math.round(acc[1] / acc[3]) : 0;
      out[i + 2] = a ? Math.round(acc[2] / acc[3]) : 0;
      out[i + 3] = Math.round(a);
    }
  }
  return out;
}

/**
 * @param {number} width
 * @param {number} height
 * @param {Buffer} rgbaData
 * @returns {Buffer}
 */
function png(width, height, rgbaData) {
  const chunk = (/** @type {string} */ type, /** @type {Buffer} */ data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgbaData.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

writeFileSync(path.join(APP, 'icon.png'), png(256, 256, render(256, 256, 256, 0, 0)));
writeFileSync(path.join(APP, 'logo.png'), png(250, 100, render(250, 100, 88, 81, 6)));
process.stdout.write('Wrote icon.png (256×256) and logo.png (250×100)\n');
