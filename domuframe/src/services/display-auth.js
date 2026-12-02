/**
 * Display access policy (ADR 0004, ADR 0007).
 *
 * - `open-mock`: synthetic mock data only; displays need no credentials.
 *   An enrolled device cookie is accepted but not required.
 * - `enrolled`: live Home Assistant data; every display request needs a
 *   valid device cookie bound to that display profile.
 * - `deny-all`: no usable configuration or device store; nothing is served.
 *
 * @module services/display-auth
 */

/**
 * @typedef {object} DisplayAccessPolicy
 * @property {'open-mock' | 'enrolled' | 'deny-all'} mode
 * @property {(req: import('node:http').IncomingMessage, displayId: string) => {ok: true} | {ok: false, status: number, code: string}} check
 */

/**
 * @param {{dataSource: string, enrolment?: import('./enrolment.js').Enrolment | null}} opts
 * @returns {DisplayAccessPolicy}
 */
export function createDisplayAccessPolicy(opts) {
  if (opts.dataSource === 'mock') {
    return { mode: 'open-mock', check: () => ({ ok: true }) };
  }
  const enrolment = opts.enrolment;
  if (opts.dataSource !== 'none' && enrolment) {
    return {
      mode: 'enrolled',
      check: (req, displayId) => {
        const verdict = enrolment.verify(req.headers.cookie, displayId);
        return verdict.ok ? { ok: true } : verdict;
      },
    };
  }
  return { mode: 'deny-all', check: () => ({ ok: false, status: 401, code: 'enrolment_required' }) };
}
