/**
 * Display preview for the admin UI (ingress only, ADR 0011). Renders the
 * same server-side views as the display listener, under `/preview/…` on the
 * admin listener. No device enrolment is needed because the admin listener
 * is already restricted to Home Assistant ingress; the display listener and
 * its access policy are unaffected.
 * @module http/routes/preview
 */
import { HttpError } from '../errors.js';
import { send, sendJson } from '../respond.js';
import { shortHash } from '../../lib/hash.js';
import { resolveMode } from '../../domain/profiles.js';
import { NavigationError } from '../../services/snapshots.js';
import { renderPage, renderThemeCss, renderViewJson } from '../../views/display.js';
import { parseNavQuery } from './display.js';

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const NO_STORE = 'no-store';

/**
 * @typedef {object} PreviewDeps
 * @property {import('../assets.js').Assets} assets
 * @property {import('../../i18n.js').I18n} i18n
 * @property {import('../../services/snapshots.js').SnapshotService | null} snapshots current context (mutable)
 * @property {() => Promise<void>} firstCycle
 */

/**
 * @param {import('../router.js').Router} router
 * @param {PreviewDeps} deps
 */
export function registerPreviewRoutes(router, deps) {
  /**
   * @param {string} id
   * @param {{month?: string, week?: string, day?: string, hidden: string[]}} nav
   */
  async function model(id, nav) {
    if (!deps.snapshots) throw new HttpError(503, 'not configured', { code: 'not_configured' });
    if (!ID_RE.test(id)) throw new HttpError(404, 'display not found');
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

  router.add('GET', '/preview/assets/:file', ({ req, res, params }) => {
    const asset = deps.assets.displayIndex.get(params.file);
    if (!asset) throw new HttpError(404, 'not found');
    send(req, res, 200, asset.body, { type: asset.type, gzipped: asset.gzipped, cacheControl: 'private, max-age=31536000, immutable' });
  });

  router.add('GET', '/preview/:id', async ({ req, res, url, params }) => {
    const nav = parseNavQuery(url);
    const m = await model(params.id, nav);
    const html = renderPage(m, deps.i18n, {
      css: `assets/${deps.assets.display.css.name}`,
      js: `assets/${deps.assets.display.js.name}`,
      theme: `${m.profile.id}/theme.css?v=${shortHash(renderThemeCss(m.calendars), 8)}`,
      api: `api/${m.profile.id}/view`,
      pollSeconds: 30,
      mode: resolveMode(m.profile, nav.mode),
    });
    send(req, res, 200, html, { type: 'text/html; charset=utf-8', cacheControl: NO_STORE });
  });

  router.add('GET', '/preview/:id/theme.css', async ({ req, res, params }) => {
    const m = await model(params.id, { hidden: [] });
    send(req, res, 200, renderThemeCss(m.calendars), { type: 'text/css; charset=utf-8', cacheControl: NO_STORE });
  });

  router.add('GET', '/preview/api/:id/view', async ({ req, res, url, params }) => {
    const m = await model(params.id, parseNavQuery(url));
    const body = renderViewJson(m, deps.i18n);
    sendJson(req, res, 200, body, { cacheControl: NO_STORE, etag: `"${shortHash(body, 20)}"` });
  });
}
