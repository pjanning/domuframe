/**
 * Deterministic short hashes for IDs, ETags and region fingerprints.
 * @module lib/hash
 */
import { createHash } from 'node:crypto';

/**
 * @param {string | Buffer} input
 * @param {number} [length]
 * @returns {string} url-safe base64 prefix of SHA-256
 */
export function shortHash(input, length = 16) {
  return createHash('sha256').update(input).digest('base64url').slice(0, length);
}

/**
 * JSON serialization with sorted object keys so equal data hashes equally.
 * @param {unknown} value
 * @returns {string}
 */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}
