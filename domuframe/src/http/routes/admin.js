/**
 * Admin routes, registered only on the ingress listener. Mutations (device
 * enrolment and revocation, configuration editing) require the CSRF header,
 * JSON bodies and size limits.
 * @module http/routes/admin
 */
import { HttpError } from '../errors.js';
import { send, sendJson } from '../respond.js';
import { sanitizeSettings } from '../../config/loader.js';
import { renderAdminPage } from '../../views/admin.js';
import { createCsrfCheck, readJson } from '../body.js';
import { qrSvg } from '../../lib/qr.js';

const NO_STORE = 'no-store';

/**
 * @typedef {object} AdminRouteDeps
 * @property {import('../assets.js').Assets} assets
 * @property {import('../../i18n.js').I18n} i18n
 * @property {() => import('../../services/status.js').Status} status
 * @property {import('../../config/loader.js').LoadResult} config
 * @property {ReturnType<typeof import('../../services/entities.js').createEntityDirectory> | null} entities
 * @property {import('../../services/enrolment.js').Enrolment | null} enrolment
 * @property {string} csrfToken per-process secret embedded in the admin page
 * @property {import('../../services/config-editor.js').ConfigEditor} editor
 * @property {import('../../services/audit.js').AuditLog} audit
 */

const MAX_EDITOR_BODY = 300 * 1024;

/**
 * @param {import('../router.js').Router} router
 * @param {AdminRouteDeps} deps
 */
export function registerAdminRoutes(router, deps) {
  const page = (/** @type {import('../router.js').RequestContext} */ { req, res }) => {
    const html = renderAdminPage(deps.status(), deps.i18n, {
      css: `assets/${deps.assets.admin.css.name}`,
      js: `assets/${deps.assets.admin.js.name}`,
      csrf: deps.csrfToken,
    });
    send(req, res, 200, html, { type: 'text/html; charset=utf-8', cacheControl: NO_STORE });
  };
  // Ingress opens the app at "/"; "/admin" is the documented alias.
  router.add('GET', '/', page);
  router.add('GET', '/admin', page);

  router.add('GET', '/assets/:file', ({ req, res, params }) => {
    const asset = deps.assets.adminIndex.get(params.file);
    if (!asset) throw new HttpError(404, 'not found');
    send(req, res, 200, asset.body, { type: asset.type, gzipped: asset.gzipped, cacheControl: 'private, max-age=31536000, immutable' });
  });

  router.add('GET', '/api/v1/admin/status', ({ req, res }) => {
    sendJson(req, res, 200, deps.status(), { cacheControl: NO_STORE });
  });

  // Entity discovery for configuration (admin only, filtered, never on displays).
  router.add('GET', '/api/v1/admin/entities', async ({ req, res, url }) => {
    if (!deps.entities) throw new HttpError(503, 'not configured', { code: 'not_configured' });
    const domain = url.searchParams.get('domain') ?? undefined;
    const q = url.searchParams.get('q') ?? undefined;
    if ((q?.length ?? 0) > 64) throw new HttpError(400, 'query too long');
    const result = await deps.entities.search({ domain, q });
    if (!result.ok) {
      if (result.error === 'invalid_domain') throw new HttpError(400, 'invalid domain');
      throw new HttpError(503, 'Home Assistant unavailable', { code: `ha_${result.error}` });
    }
    sendJson(req, res, 200, { results: result.results, truncated: result.truncated }, { cacheControl: NO_STORE });
  });

  const csrf = createCsrfCheck(deps.csrfToken);
  const enrolment = () => {
    if (!deps.enrolment) throw new HttpError(503, 'not configured', { code: 'not_configured' });
    return deps.enrolment;
  };

  router.add('GET', '/api/v1/admin/audit', ({ req, res }) => {
    sendJson(req, res, 200, { entries: deps.audit.recent() }, { cacheControl: NO_STORE });
  });

  // QR code for enrolment links (admin only). Accepts only http(s) URLs.
  router.add('GET', '/api/v1/admin/qr', ({ req, res, url }) => {
    const data = url.searchParams.get('data') ?? '';
    if (data.length > 200 || !/^https?:\/\/[^\s<>"']+$/.test(data)) throw new HttpError(400, 'invalid QR data');
    send(req, res, 200, qrSvg(data), { type: 'image/svg+xml; charset=utf-8', cacheControl: NO_STORE });
  });

  router.add('GET', '/api/v1/admin/devices', ({ req, res }) => {
    sendJson(req, res, 200, enrolment().list(), { cacheControl: NO_STORE });
  });

  router.add('POST', '/api/v1/admin/displays/:id/enrolment', async ({ req, res, params }) => {
    csrf(req);
    await readJson(req, 1024);
    try {
      const { code, expiresAt } = enrolment().createCode(params.id);
      sendJson(req, res, 201, { display: params.id, code, expiresAt: new Date(expiresAt).toISOString(), path: '/enrol' }, { cacheControl: NO_STORE });
    } catch (err) {
      if (err instanceof RangeError) throw new HttpError(404, 'display not found');
      throw err;
    }
  });

  router.add('POST', '/api/v1/admin/devices/:id/revoke', async ({ req, res, params }) => {
    csrf(req);
    await readJson(req, 1024);
    if (!(await enrolment().revoke(params.id))) throw new HttpError(404, 'device not found');
    sendJson(req, res, 200, { revoked: params.id }, { cacheControl: NO_STORE });
  });

  // Settings editor (ADR 0010). Never writes or activates invalid content.
  router.add('GET', '/api/v1/admin/config/raw', async ({ req, res }) => {
    const { text, hash } = await deps.editor.read();
    sendJson(req, res, 200, { yaml: text, hash }, { cacheControl: NO_STORE });
  });

  // Backup: the settings file as a download (contains no secrets; device
  // credentials in /data/displays.json are deliberately not exported).
  router.add('GET', '/api/v1/admin/config/export', async ({ req, res }) => {
    const { text } = await deps.editor.read();
    const day = new Date().toISOString().slice(0, 10);
    send(req, res, 200, text, {
      type: 'application/yaml; charset=utf-8',
      cacheControl: NO_STORE,
      headers: { 'Content-Disposition': `attachment; filename="domuframe-settings-${day}.yaml"` },
    });
  });

  router.add('POST', '/api/v1/admin/config/validate', async ({ req, res }) => {
    csrf(req);
    const body = await readJson(req, MAX_EDITOR_BODY);
    const result = deps.editor.check(body.yaml);
    sendJson(req, res, 200, result.ok ? { ok: true, errors: [] } : { ok: false, errors: result.errors }, { cacheControl: NO_STORE });
  });

  router.add('PUT', '/api/v1/admin/config', async ({ req, res }) => {
    csrf(req);
    const body = await readJson(req, MAX_EDITOR_BODY);
    const result = await deps.editor.save(body.yaml, body.baseHash);
    if (result.ok) {
      sendJson(req, res, 200, { ok: true, hash: result.hash }, { cacheControl: NO_STORE });
    } else if ('conflict' in result) {
      sendJson(req, res, 409, { error: { code: 'conflict', message: 'settings changed since loading' }, hash: result.hash }, { cacheControl: NO_STORE });
    } else {
      sendJson(req, res, 422, { error: { code: 'invalid_config', message: 'configuration invalid' }, errors: result.errors }, { cacheControl: NO_STORE });
    }
  });

  router.add('POST', '/api/v1/admin/config/reload', async ({ req, res }) => {
    csrf(req);
    await readJson(req, 1024);
    const result = await deps.editor.reload();
    if (result.ok) sendJson(req, res, 200, { ok: true, hash: result.hash }, { cacheControl: NO_STORE });
    else sendJson(req, res, 422, { error: { code: 'invalid_config', message: 'configuration invalid' }, errors: result.errors }, { cacheControl: NO_STORE });
  });

  router.add('GET', '/api/v1/admin/config', ({ req, res }) => {
    if (!deps.config.ok) {
      sendJson(req, res, 503, { error: { code: 'invalid_config', message: 'configuration invalid' }, errors: deps.config.errors }, { cacheControl: NO_STORE });
      return;
    }
    sendJson(req, res, 200, sanitizeSettings(deps.config.settings), { cacheControl: NO_STORE });
  });
}
