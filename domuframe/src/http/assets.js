/**
 * Static assets, loaded once at startup. Display scripts are concatenated
 * in a fixed order without transformation (no bundler, reproducible), named
 * by content hash and precompressed. Display and admin assets are separate
 * sets served by separate listeners.
 * @module http/assets
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { shortHash } from '../lib/hash.js';

export const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');
export const DISPLAY_SCRIPTS = Object.freeze(['core.js', 'clock.js', 'view.js', 'actions.js', 'app.js', 'diag.js']);

/**
 * @typedef {object} Asset
 * @property {string} name hashed file name
 * @property {string} type
 * @property {Buffer} body
 * @property {Buffer} gzipped
 */

/**
 * @param {string} stem
 * @param {string} ext
 * @param {string} type
 * @param {Buffer} body
 * @returns {Asset}
 */
function makeAsset(stem, ext, type, body) {
  return { name: `${stem}-${shortHash(body, 10)}.${ext}`, type, body, gzipped: gzipSync(body, { level: 9 }) };
}

/**
 * @param {string} [publicDir]
 */
export function loadAssets(publicDir = PUBLIC_DIR) {
  const read = (/** @type {string} */ rel) => readFileSync(path.join(publicDir, rel));
  const displayJs = Buffer.concat(DISPLAY_SCRIPTS.map((f) => Buffer.concat([read(path.join('display', f)), Buffer.from('\n')])));
  const display = {
    js: makeAsset('app', 'js', 'text/javascript; charset=utf-8', displayJs),
    css: makeAsset('styles', 'css', 'text/css; charset=utf-8', read(path.join('display', 'styles.css'))),
  };
  const admin = {
    js: makeAsset('admin', 'js', 'text/javascript; charset=utf-8', read(path.join('admin', 'admin.js'))),
    css: makeAsset('admin', 'css', 'text/css; charset=utf-8', read(path.join('admin', 'admin.css'))),
  };
  /**
   * @param {Record<string, Asset>} set
   * @returns {Map<string, Asset>}
   */
  const index = (set) => new Map(Object.values(set).map((a) => [a.name, a]));
  return { display, admin, displayIndex: index(display), adminIndex: index(admin) };
}

/** @typedef {ReturnType<typeof loadAssets>} Assets */
