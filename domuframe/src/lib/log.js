/**
 * Minimal structured logger with redaction. Calendar content and credentials
 * must never be passed as fields; redaction is a second line of defence.
 * @module lib/log
 */

const LEVELS = /** @type {const} */ ({ debug: 10, info: 20, warn: 30, error: 40, silent: 100 });
const SENSITIVE_KEY = /token|secret|password|authorization|cookie|credential|title|summary|description|location/i;

/** @typedef {keyof typeof LEVELS} LogLevel */
/**
 * @typedef {object} Logger
 * @property {(msg: string, fields?: Record<string, unknown>) => void} debug
 * @property {(msg: string, fields?: Record<string, unknown>) => void} info
 * @property {(msg: string, fields?: Record<string, unknown>) => void} warn
 * @property {(msg: string, fields?: Record<string, unknown>) => void} error
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
function formatValue(value) {
  if (value instanceof Error) return JSON.stringify(value.message);
  if (typeof value === 'string') return /^[\w./:@-]+$/.test(value) ? value : JSON.stringify(value);
  return JSON.stringify(value);
}

/**
 * @param {Record<string, unknown>} fields
 * @returns {string}
 */
export function formatFields(fields) {
  return Object.keys(fields)
    .map((key) => `${key}=${SENSITIVE_KEY.test(key) ? '[redacted]' : formatValue(fields[key])}`)
    .join(' ');
}

/**
 * @param {{level?: string, write?: (line: string) => void}} [options]
 * @returns {Logger}
 */
export function createLogger(options = {}) {
  const levelName = /** @type {LogLevel} */ (options.level && options.level in LEVELS ? options.level : 'info');
  const threshold = LEVELS[levelName];
  const write = options.write ?? ((line) => process.stdout.write(`${line}\n`));
  /**
   * @param {LogLevel} level
   * @returns {(msg: string, fields?: Record<string, unknown>) => void}
   */
  const emit = (level) => (msg, fields) => {
    if (LEVELS[level] < threshold) return;
    const suffix = fields && Object.keys(fields).length ? ` ${formatFields(fields)}` : '';
    write(`${new Date().toISOString()} ${level.toUpperCase()} ${msg}${suffix}`);
  };
  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') };
}
