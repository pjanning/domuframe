/**
 * HTML escaping for server-side templates. Every interpolated value in views
 * must pass through `esc` (text and attributes alike).
 * @module lib/html
 */

const ESCAPES = /** @type {Record<string, string>} */ ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
});

/**
 * @param {unknown} value
 * @returns {string}
 */
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"'`]/g, (ch) => ESCAPES[ch]);
}

/**
 * Builds a class attribute value from a list, dropping falsy entries.
 * Callers pass only internally generated class names.
 * @param {...(string | false | null | undefined)} names
 * @returns {string}
 */
export function cls(...names) {
  return names.filter(Boolean).join(' ');
}
