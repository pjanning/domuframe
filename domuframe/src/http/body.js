/**
 * Bounded request body reading and CSRF validation for the few mutating
 * routes. GET routes never read bodies.
 * @module http/body
 */
import { timingSafeEqual } from 'node:crypto';
import { HttpError } from './errors.js';

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit bytes
 * @returns {Promise<string>}
 */
export function readBody(req, limit) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    req.resume();
    return Promise.reject(new HttpError(413, 'payload too large'));
  }
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let total = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      total += chunk.length;
      if (total > limit) {
        failed = true;
        reject(new HttpError(413, 'payload too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', () => {
      if (!failed) reject(new HttpError(400, 'invalid body'));
    });
  });
}

/**
 * Parses a JSON object body with content-type check.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJson(req, limit) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'JSON required', { code: 'unsupported_media_type' });
  const text = await readBody(req, limit);
  let value;
  try {
    value = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'JSON object required');
  return value;
}

/**
 * CSRF defence for admin mutations: a per-process secret in a custom header
 * (cross-site requests cannot set it without a CORS preflight, which this
 * server never grants) plus Fetch Metadata when the browser provides it.
 * @param {string} secret
 * @returns {(req: import('node:http').IncomingMessage) => void}
 */
export function createCsrfCheck(secret) {
  const expected = Buffer.from(secret);
  return (req) => {
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin') throw new HttpError(403, 'cross-site request', { code: 'csrf' });
    const header = req.headers['x-domuframe-csrf'];
    const presented = Buffer.from(typeof header === 'string' ? header : '');
    if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) {
      throw new HttpError(403, 'missing or invalid CSRF token', { code: 'csrf' });
    }
  };
}
