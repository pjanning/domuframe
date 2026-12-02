/**
 * HTTP errors as a closed set of JSON responses:
 * `{"error": {"code": "...", "message": "..."}}`. Messages are generic and
 * never echo request data, paths with credentials or internals.
 * @module http/errors
 */

/** @type {Record<number, string>} */
const DEFAULT_CODES = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  413: 'payload_too_large',
  414: 'uri_too_long',
  429: 'rate_limited',
  500: 'internal_error',
  503: 'unavailable',
};

export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} [message]
   * @param {{code?: string, headers?: Record<string, string>}} [opts]
   */
  constructor(status, message, opts = {}) {
    super(message ?? DEFAULT_CODES[status] ?? 'error');
    this.name = 'HttpError';
    this.status = status;
    this.code = opts.code ?? DEFAULT_CODES[status] ?? 'error';
    this.headers = opts.headers ?? {};
  }
}

/**
 * @param {unknown} err
 * @returns {{status: number, body: string, headers: Record<string, string>}}
 */
export function errorResponse(err) {
  if (err instanceof HttpError) {
    return {
      status: err.status,
      headers: err.headers,
      body: JSON.stringify({ error: { code: err.code, message: err.message } }),
    };
  }
  return { status: 500, headers: {}, body: JSON.stringify({ error: { code: 'internal_error', message: 'internal error' } }) };
}
