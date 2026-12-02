/**
 * Adapter error with a closed set of codes. Messages never contain tokens,
 * URLs with credentials or calendar content.
 * @module adapters/errors
 */

export const ADAPTER_ERROR_CODES = /** @type {const} */ ([
  'timeout', 'network', 'unauthorized', 'forbidden', 'not_found', 'rate_limited', 'server_error', 'bad_response', 'aborted',
]);

export class AdapterError extends Error {
  /**
   * @param {typeof ADAPTER_ERROR_CODES[number]} code
   * @param {string} [message]
   */
  constructor(code, message) {
    super(message ?? code);
    this.name = 'AdapterError';
    this.code = code;
  }
}

/**
 * @param {unknown} err
 * @returns {string}
 */
export function errorCode(err) {
  return err instanceof AdapterError ? err.code : 'internal';
}
