/**
 * Admin (ingress) page. All URLs are relative so the page works under the
 * Supervisor ingress prefix (`/api/hassio_ingress/<token>/`).
 * @module views/admin
 */
import { esc } from '../lib/html.js';

/**
 * @param {import('../services/status.js').Status} status
 * @param {import('../i18n.js').I18n} i18n
 * @param {{css: string, js: string, csrf?: string}} assets relative URLs and CSRF token
 * @returns {string}
 */
export function renderAdminPage(status, i18n, assets) {
  const t = (/** @type {string} */ k) => esc(i18n.t(k));
  const row = (/** @type {string} */ label, /** @type {string} */ value) => `<tr><th>${label}</th><td>${value}</td></tr>`;
  const configCell = status.config.ok
    ? `<span class="ok">${t('admin.configOk')}</span>`
    : `<span class="bad">${t('admin.configInvalid')}</span><ul class="errors">${(status.config.errors ?? []).map((e) => `<li><code>${esc(e.path)}</code> ${esc(e.message)}</li>`).join('')}</ul>`;
  const access = /** @type {Record<string, string>} */ ({ 'open-mock': 'admin.accessOpen', enrolled: 'admin.accessEnrolled', 'deny-all': 'admin.accessDenied' })[status.displayAccess] ?? 'admin.accessDenied';
  const notices = [
    status.dataSource === 'mock' ? `<p class="notice">${t('admin.mockNotice')}</p>` : '',
    `<p class="notice">${t(access)}</p>`,
    `<p class="notice muted">${t('admin.readOnly')}</p>`,
  ].join('');
  const clientText = esc(JSON.stringify(Object.fromEntries(['admin.revoke', 'admin.revokeConfirm', 'admin.noDevices', 'admin.lastSeen', 'admin.created',
    'admin.display', 'admin.device', 'admin.enrolCode', 'admin.enrolHint', 'admin.actionFailed', 'admin.never', 'admin.noResults', 'admin.truncated',
    'admin.checkOk', 'admin.invalid', 'admin.imported', 'admin.qrHint', 'admin.qrBase', 'admin.noAudit', 'admin.time', 'admin.action', 'admin.outcome', 'admin.saved', 'admin.conflict', 'admin.reloaded', 'admin.unsaved'].map((k) => [k, i18n.t(k)]))));
  const displays = status.displays.map((d) => `<tr><td><code>${esc(d.id)}</code></td><td><code>${esc(d.path)}</code></td><td>${esc(d.orientation)}</td><td>${esc(d.allowedModes.join(', '))}</td><td>${esc(d.calendars)}</td>`
    + `<td><button type="button" class="act" data-enrol="${esc(d.id)}">${t('admin.enrol')}</button></td></tr>`).join('');
  const polling = status.polling.map((j) => `<tr data-job="${esc(j.name)}"><td>${esc(j.name)}</td><td>${esc(j.intervalSeconds)} s</td>`
    + `<td class="ts">${esc(j.lastSuccessAt ?? i18n.t('admin.never'))}</td><td>${esc(j.lastError ?? i18n.t('admin.none'))}</td><td>${esc(j.consecutiveFailures)}</td></tr>`).join('');
  return '<!DOCTYPE html>'
    + `<html lang="${i18n.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="referrer" content="no-referrer"><meta name="domuframe-csrf" content="${esc(assets.csrf ?? '')}"><title>${t('admin.title')}</title><link rel="stylesheet" href="${esc(assets.css)}"></head>`
    + `<body><main data-text="${clientText}" data-display-base="${esc(status.displayBaseUrl ?? '')}" data-display-port="${esc(status.displayPort)}"><h1>${t('admin.title')}</h1>${notices}`
    + `<section><table class="kv">${row(t('admin.version'), esc(status.version))}${row(t('admin.runtime'), esc(status.runtime))}`
    + `${row(t('admin.dataSource'), esc(status.dataSource ?? '–'))}${row(t('admin.settingsFile'), `<code>${esc(status.settingsFile)}</code>`)}`
    + `${row(t('admin.config'), configCell)}${row(t('admin.displayPort'), `${esc(status.displayPort)}<div class="muted">${t('admin.displayPortHint')}</div>`)}`
    + `${row(t('admin.memory'), `<span id="rss">${esc(Math.round(status.process.rssBytes / 1048576))} MiB</span>`)}</table></section>`
    + `<section><h2>${t('admin.displays')}</h2><table class="grid"><thead><tr><th>ID</th><th>${t('admin.displayUrl')}</th><th></th><th>${t('admin.modes')}</th><th>${t('admin.calendars')}</th><th></th></tr></thead><tbody>${displays}</tbody></table>`
    + '<div id="enrol-result" class="notice" hidden></div></section>'
    + `<section><h2>${t('admin.preview')}</h2><p class="muted">${t('admin.previewHint')}</p><div class="toolbar">`
    + `<select id="pv-display" aria-label="${t('admin.displays')}">${status.displays.map((d) => `<option>${esc(d.id)}</option>`).join('')}</select>`
    + `<select id="pv-size" aria-label="${t('admin.preview')}"><option value="600x960">${t('admin.sizePortrait')}</option><option value="800x1280">${t('admin.sizeLarge')}</option>`
    + `<option value="1024x600">${t('admin.sizeHub')}</option><option value="1280x800">${t('admin.sizeLandscape')}</option></select>`
    + `<select id="pv-mode" aria-label="${t('admin.modes')}"><option value="">${t('admin.modeDefault')}</option>`
    + `${['month', 'week', 'standby'].map((m) => `<option value="${m}">${t(`mode.${m}`)}</option>`).join('')}</select></div>`
    + '<div class="pv-box" id="pv-box"><iframe id="pv" title="Preview"></iframe></div></section>'
    + `<section><h2>${t('admin.devices')}</h2><div id="devices"></div></section>`
    + `<section><h2>${t('admin.audit')}</h2><p class="muted">${t('admin.auditHint')}</p><div id="audit"></div></section>`
    + `<section><h2>${t('admin.entities')}</h2><p class="muted">${t('admin.entitiesHint')}</p><form id="entity-search" class="search">`
    + `<select name="domain"><option value="">${t('admin.allDomains')}</option>${['calendar', 'weather', 'sensor', 'binary_sensor'].map((d) => `<option>${d}</option>`).join('')}</select>`
    + `<input name="q" maxlength="64" autocomplete="off"><button type="submit" class="act">${t('admin.search')}</button></form><div id="entities"></div></section>`
    + `<section><h2>${t('admin.editor')}</h2><p class="muted">${t('admin.editorHint')}</p>`
    + '<textarea id="editor" spellcheck="false" autocapitalize="off" autocomplete="off" rows="24" aria-label="settings.yaml"></textarea>'
    + `<div class="toolbar"><button type="button" class="act" id="ed-check">${t('admin.check')}</button>`
    + `<button type="button" class="act primary" id="ed-save">${t('admin.save')}</button>`
    + `<button type="button" class="act" id="ed-reload">${t('admin.reloadFile')}</button>`
    + `<a class="act" href="api/v1/admin/config/export" download>${t('admin.export')}</a>`
    + `<label class="act">${t('admin.import')}<input type="file" id="ed-import" accept=".yaml,.yml,text/yaml" hidden></label>`
    + `<span id="ed-dirty" class="muted" hidden>${t('admin.unsaved')}</span></div>`
    + '<div id="ed-result" class="notice" hidden></div></section>'
    + `<section><h2>${t('admin.polling')}</h2><table class="grid" id="polling"><thead><tr><th>${t('admin.job')}</th><th></th><th>${t('admin.lastSuccess')}</th><th>${t('admin.lastError')}</th><th>${t('admin.failures')}</th></tr></thead><tbody>${polling}</tbody></table></section>`
    + `</main><script src="${esc(assets.js)}"></script></body></html>`;
}
