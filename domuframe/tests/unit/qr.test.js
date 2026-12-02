// QR encoder verified with an independent decoder (jsQR).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { encodeQr, MAX_QR_BYTES, qrSvg, reedSolomon } from '../../src/lib/qr.js';

/**
 * Rasterizes the module matrix (4 px per module, quiet zone) and decodes it.
 * @param {string} text
 * @returns {{decoded: string | null, version: number}}
 */
function roundTrip(text) {
  const { size, modules, version } = encodeQr(text);
  const scale = 4;
  const full = (size + 8) * scale;
  const rgba = new Uint8ClampedArray(full * full * 4).fill(255);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!modules[y][x]) continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const i = (((y + 4) * scale + dy) * full + (x + 4) * scale + dx) * 4;
          rgba[i] = 0;
          rgba[i + 1] = 0;
          rgba[i + 2] = 0;
        }
      }
    }
  }
  const result = jsQR(rgba, full, full);
  return { decoded: result ? result.data : null, version };
}

test('Reed-Solomon matches the ISO 18004 worked example', () => {
  // Version 1-M data codewords for "01234567" from the standard's annex.
  const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  assert.deepEqual(reedSolomon(data, 10), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
});

test('enrolment URLs decode correctly', () => {
  for (const url of ['http://192.0.2.10:8090/enrol?code=K7QM2XPA', 'https://display.example.org/enrol?code=ABCDEFGH', 'http://homeassistant.local:8090/enrol?code=Z9Z9Z9Z9']) {
    const { decoded } = roundTrip(url);
    assert.equal(decoded, url);
  }
});

test('all versions 1-10 decode, including multi-block and version-info symbols', () => {
  const seen = new Set();
  for (const length of [1, 14, 15, 26, 41, 42, 61, 62, 83, 84, 105, 106, 121, 151, 177, 213]) {
    const text = `${'a'.repeat(length - 1)}z`;
    const { decoded, version } = roundTrip(text);
    assert.equal(decoded, text, `length ${length} (version ${version})`);
    seen.add(version);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('UTF-8 text round-trips', () => {
  assert.equal(roundTrip('Küche – Gerät').decoded, 'Küche – Gerät');
});

test('too long payloads are rejected; SVG has a quiet zone and no scripts', () => {
  assert.throws(() => encodeQr('x'.repeat(MAX_QR_BYTES + 1)), RangeError);
  const svg = qrSvg('http://192.0.2.10:8090/enrol?code=K7QM2XPA');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  assert.equal(/<script|on\w+=/.test(svg), false);
});
