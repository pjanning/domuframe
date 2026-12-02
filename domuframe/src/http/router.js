/**
 * Tiny explicit router. Each listener owns its own router instance, so
 * admin and display routes can never be registered on the wrong port by
 * shared middleware (ARCHITECTURE.md, SECURITY.md).
 * @module http/router
 */

/**
 * @typedef {object} RequestContext
 * @property {import('node:http').IncomingMessage} req
 * @property {import('node:http').ServerResponse} res
 * @property {URL} url
 * @property {Record<string, string>} params
 */

/** @typedef {(ctx: RequestContext) => Promise<void> | void} Handler */

const PARAM_RE = /^[A-Za-z0-9_.-]{1,64}$/;

export function createRouter() {
  /** @type {Array<{method: string, parts: string[], handler: Handler}>} */
  const routes = [];

  return {
    /**
     * @param {'GET' | 'POST' | 'PUT'} method
     * @param {string} pattern e.g. `/display/:id`
     * @param {Handler} handler
     */
    add(method, pattern, handler) {
      routes.push({ method, parts: pattern.split('/').slice(1), handler });
    },

    /**
     * HEAD is served by GET routes.
     * @param {string} method
     * @param {string} pathname
     * @returns {{handler: Handler, params: Record<string, string>} | {allow: string[]} | null}
     */
    match(method, pathname) {
      const parts = pathname.split('/').slice(1);
      const effective = method === 'HEAD' ? 'GET' : method;
      /** @type {Set<string>} */
      const allow = new Set();
      for (const route of routes) {
        if (route.parts.length !== parts.length) continue;
        /** @type {Record<string, string>} */
        const params = {};
        let ok = true;
        for (let i = 0; i < parts.length; i += 1) {
          const expected = route.parts[i];
          if (expected.startsWith(':')) {
            let value;
            try {
              value = decodeURIComponent(parts[i]);
            } catch {
              ok = false;
              break;
            }
            if (!PARAM_RE.test(value)) {
              ok = false;
              break;
            }
            params[expected.slice(1)] = value;
          } else if (expected !== parts[i]) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        if (route.method === effective) return { handler: route.handler, params };
        allow.add(route.method);
      }
      return allow.size ? { allow: [...allow] } : null;
    },
  };
}

/** @typedef {ReturnType<typeof createRouter>} Router */
