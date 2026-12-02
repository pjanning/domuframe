/**
 * Display listener routes: server-rendered page, per-display theme, view
 * fragments, JSON snapshot and static display assets. No admin route and no
 * generic Home Assistant proxy exists on this listener.
 * @module http/routes/display
 */
import { HttpError } from '../errors.js';
import { send, sendJson } from '../respond.js';
import { shortHash } from '../../lib/hash.js';
import { resolveMode } from '../../domain/profiles.js';
import { NavigationError } from '../../services/snapshots.js';
import { renderEnrolPage, renderErrorPage, renderPage, renderThemeCss, renderViewJson } from '../../views/display.js';
import { readBody } from '../body.js';
import { COOKIE_NAME, normalizeCode } from '../../services/enrolment.js';

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const NAV_KEYS = ['month', 'week', 'day', 'hide', 'mode', 'diag'];
const PRIVATE = 'private, no-cache';

/**
 * @typedef {object} DisplayRouteDeps
 * @property {import('../assets.js').Assets} assets
 * @property {import('../../i18n.js').I18n} i18n
 * @property {import('../../services/snapshots.js').SnapshotService | null} snapshots null when misconfigured
 * @property {import('../../services/display-auth.js').DisplayAccessPolicy} access
 * @property {() => Promise<void>} firstCycle resolves after the initial poll
 * @property {number} pollSeconds client refresh interval
 * @property {import('../../services/enrolment.js').Enrolment | null} enrolment
 * @property {{take: (key: string) => {ok: boolean, retryAfterSeconds: number}}} enrolLimiter
 */

/**
 * Parses and validates navigation query parameters.
 * @param {URL} url
 * @returns {{month?: string, week?: string, day?: string, hidden: string[], mode?: string, diag?: boolean}}
 */
export function parseNavQuery(url) {
  /** @type {Record<string, string>} */
  const raw = {};
  for (const key of NAV_KEYS) {
    const values = url.searchParams.getAll(key);
    if (values.length > 1) throw new HttpError(400, `duplicate parameter: ${key}`);
    if (values.length === 1) {
      if (values[0].length > 400) throw new HttpError(400, `parameter too long: ${key}`);
      raw[key] = values[0];
    }
  }
  const hidden = raw.hide ? raw.hide.split(',') : [];
  if (hidden.length > 20 || !hidden.every((id) => ID_RE.test(id))) throw new HttpError(400, 'invalid calendar filter');
  return { month: raw.month, week: raw.week, day: raw.day, hidden, mode: raw.mode, ...(raw.diag === '1' ? { diag: true } : {}) };
}

/**
 * @param {import('../router.js').Router} router
 * @param {DisplayRouteDeps} deps
 */
export function registerDisplayRoutes(router, deps) {
  const { assets, i18n } = deps;

  /**
   * Resolves the display model or throws the matching HttpError.
   * @param {import('../router.js').RequestContext} ctx
   * @param {{month?: string, week?: string, day?: string, hidden: string[]}} nav
   */
  async function model(ctx, nav) {
    if (!deps.snapshots) throw new HttpError(503, 'not configured', { code: 'not_configured' });
    const id = ctx.params.id;
    if (!ID_RE.test(id)) throw new HttpError(404, 'display not found');
    const verdict = deps.access.check(ctx.req, id);
    if (!verdict.ok) throw new HttpError(verdict.status, 'display access denied', { code: verdict.code });
    await deps.firstCycle();
    try {
      const m = await deps.snapshots.build(id, nav);
      if (!m) throw new HttpError(404, 'display not found');
      return m;
    } catch (err) {
      if (err instanceof NavigationError) throw new HttpError(400, err.message, { code: 'invalid_navigation' });
      throw err;
    }
  }

  router.add('GET', '/display/assets/:file', ({ req, res, params }) => {
    const asset = assets.displayIndex.get(params.file);
    if (!asset) throw new HttpError(404, 'not found');
    send(req, res, 200, asset.body, { type: asset.type, gzipped: asset.gzipped, cacheControl: 'public, max-age=31536000, immutable' });
  });

  router.add('GET', '/display/:id', async (ctx) => {
    const { req, res, url } = ctx;
    try {
      const nav = parseNavQuery(url);
      const m = await model(ctx, nav);
      const html = renderPage(m, i18n, {
        css: `assets/${assets.display.css.name}`,
        js: `assets/${assets.display.js.name}`,
        theme: `${m.profile.id}/theme.css?v=${shortHash(renderThemeCss(m.calendars), 8)}`,
        api: `../api/v1/displays/${m.profile.id}/view`,
        pollSeconds: deps.pollSeconds,
        mode: resolveMode(m.profile, nav.mode),
        diag: nav.diag === true,
      });
      send(req, res, 200, html, { type: 'text/html; charset=utf-8', cacheControl: PRIVATE });
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      /** @type {Record<number, string>} */
      const messages = { 401: i18n.t('error.notEnrolled'), 403: i18n.t('error.wrongDisplay'), 404: i18n.t('error.notFound'), 503: i18n.t('error.notConfigured') };
      const link = err.status === 401 || err.status === 403 ? { href: '../enrol', text: i18n.t('error.enrolLink') } : undefined;
      send(req, res, err.status, renderErrorPage(i18n, messages[err.status] ?? err.message, `assets/${assets.display.css.name}`, link), {
        type: 'text/html; charset=utf-8',
        cacheControl: 'no-store',
      });
    }
  });

  router.add('GET', '/display/:id/theme.css', async (ctx) => {
    const m = await model(ctx, { hidden: [] });
    const css = renderThemeCss(m.calendars);
    send(ctx.req, ctx.res, 200, css, { type: 'text/css; charset=utf-8', cacheControl: PRIVATE, etag: `"${shortHash(css, 16)}"` });
  });

  router.add('GET', '/api/v1/displays/:id/view', async (ctx) => {
    const m = await model(ctx, parseNavQuery(ctx.url));
    const body = renderViewJson(m, i18n);
    sendJson(ctx.req, ctx.res, 200, body, { cacheControl: PRIVATE, etag: `"${shortHash(body, 20)}"` });
  });

  router.add('GET', '/api/v1/displays/:id/snapshot', async (ctx) => {
    const nav = parseNavQuery(ctx.url);
    const m = await model(ctx, { month: nav.month, hidden: nav.hidden });
    const snap = /** @type {import('../../services/snapshots.js').SnapshotService} */ (deps.snapshots).toSnapshot(m);
    sendJson(ctx.req, ctx.res, 200, snap.body, { cacheControl: PRIVATE, etag: `"${snap.revision}"` });
  });

  const enrolCss = () => `display/assets/${assets.display.css.name}`;

  router.add('GET', '/enrol', ({ req, res, url }) => {
    if (!deps.enrolment) throw new HttpError(503, 'not configured', { code: 'not_configured' });
    const code = normalizeCode(url.searchParams.get('code') ?? '') ?? '';
    send(req, res, 200, renderEnrolPage(i18n, { css: enrolCss(), code, error: null }), { type: 'text/html; charset=utf-8', cacheControl: 'no-store' });
  });

  router.add('POST', '/enrol', async ({ req, res }) => {
    if (!deps.enrolment) throw new HttpError(503, 'not configured', { code: 'not_configured' });
    const source = req.socket.remoteAddress ?? '';
    const verdict = deps.enrolLimiter.take(source);
    if (!verdict.ok) throw new HttpError(429, 'too many enrolment attempts', { headers: { 'Retry-After': String(verdict.retryAfterSeconds) } });
    if (!/^application\/x-www-form-urlencoded\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'form required', { code: 'unsupported_media_type' });
    const form = new URLSearchParams(await readBody(req, 1024));
    const result = await deps.enrolment.redeem(form.get('code'), form.get('label') ?? '');
    if (!result.ok) {
      const error = i18n.t(result.reason === 'full' ? 'enrol.full' : 'enrol.invalid');
      send(req, res, 400, renderEnrolPage(i18n, { css: enrolCss(), code: '', error }), { type: 'text/html; charset=utf-8', cacheControl: 'no-store' });
      return;
    }
    // Long-lived, HttpOnly, same-site only. "Secure" is omitted because the
    // display port is plain HTTP; behind a TLS proxy the cookie stays scoped.
    res.writeHead(303, {
      Location: `display/${result.display}`,
      'Set-Cookie': `${COOKIE_NAME}=${result.cookieValue}; Path=/; HttpOnly; SameSite=Strict; Max-Age=315360000`,
      'Cache-Control': 'no-store',
      'Content-Length': '0',
    });
    res.end();
  });

  router.add('GET', '/favicon.ico', ({ res }) => {
    res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
    res.end();
  });
}
