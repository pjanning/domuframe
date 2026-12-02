/**
 * Response helpers: security headers, gzip negotiation, ETag handling and
 * HEAD support. Bodies are always strings or Buffers prepared by routes.
 * @module http/respond
 */
import { gzipSync } from 'node:zlib';

/**
 * Display listener headers. Strict CSP without inline scripts or styles and
 * without any external origin. Framing is denied by default; a per-display
 * Cast exception is a documented M3 item (SECURITY.md).
 */
export const DISPLAY_SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
});

/**
 * Admin (ingress) listener headers. Home Assistant embeds ingress panels in
 * an iframe of its own origin, hence `frame-ancestors 'self'`.
 */
export const ADMIN_SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
});

const GZIP_MIN_BYTES = 1024;

/**
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean}
 */
export function acceptsGzip(req) {
  const header = req.headers['accept-encoding'];
  return typeof header === 'string' && /\bgzip\b/.test(header) && !/\bgzip;\s*q=0(\.0+)?\b/.test(header);
}

/**
 * Weak-comparison of If-None-Match against an ETag.
 * @param {import('node:http').IncomingMessage} req
 * @param {string} etag quoted ETag
 * @returns {boolean}
 */
export function etagMatches(req, etag) {
  const header = req.headers['if-none-match'];
  if (typeof header !== 'string' || header.length > 1024) return false;
  const bare = etag.replace(/^W\//, '');
  return header.split(',').some((part) => {
    const candidate = part.trim().replace(/^W\//, '');
    return candidate === '*' || candidate === bare;
  });
}

/**
 * @typedef {object} SendOptions
 * @property {string} [type] Content-Type
 * @property {string} [etag] quoted ETag
 * @property {string} [cacheControl]
 * @property {Record<string, string>} [headers]
 * @property {Buffer} [gzipped] precompressed body
 */

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {string | Buffer} body
 * @param {SendOptions} [opts]
 */
export function send(req, res, status, body, opts = {}) {
  const headers = /** @type {Record<string, string>} */ ({ ...opts.headers });
  if (opts.type) headers['Content-Type'] = opts.type;
  if (opts.cacheControl) headers['Cache-Control'] = opts.cacheControl;
  if (opts.etag) headers.ETag = opts.etag;
  if (opts.etag && status === 200 && etagMatches(req, opts.etag)) {
    delete headers['Content-Type'];
    res.writeHead(304, headers);
    res.end();
    return;
  }
  let payload = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  headers.Vary = 'Accept-Encoding';
  if (acceptsGzip(req) && (opts.gzipped || payload.length >= GZIP_MIN_BYTES)) {
    payload = opts.gzipped ?? gzipSync(payload, { level: 6 });
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = String(payload.length);
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : payload);
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} value
 * @param {Omit<SendOptions, 'type'>} [opts]
 */
export function sendJson(req, res, status, value, opts = {}) {
  send(req, res, status, typeof value === 'string' ? value : JSON.stringify(value), { ...opts, type: 'application/json; charset=utf-8' });
}
