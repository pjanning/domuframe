/**
 * Server-side rendering of the display UI. Output targets legacy Android
 * WebViews: table/block layout, no inline scripts or styles (strict CSP),
 * every dynamic value escaped with `esc`.
 *
 * The page is split into named regions. The client replaces a region only
 * when its hash changes (targeted DOM updates, PRODUCT.md §9).
 *
 * @module views/display
 */
import { cls, esc } from '../lib/html.js';
import { shortHash } from '../lib/hash.js';
import { addDays, formatHhmm, weekdayIndex } from '../lib/time.js';
import { formatNumber } from '../domain/sensors.js';
import { weatherIcon } from '../domain/weather.js';
import { icon } from './icons.js';

/**
 * @typedef {import('../services/snapshots.js').DisplayModel} DisplayModel
 * @typedef {import('../i18n.js').I18n} I18n
 * @typedef {import('../domain/calendar.js').DayItem} DayItem
 */

export const REGION_KEYS = /** @type {const} */ (['header', 'title', 'month', 'week', 'legend', 'alerts', 'upcoming', 'sensors', 'actions', 'standby', 'day']);
export const WEEK_ROW_LIMIT = 4;

/**
 * @param {number} weeks
 * @returns {number} labels per month cell, including the "+N" line
 */
export function cellLimit(weeks) {
  return weeks <= 4 ? 4 : 3;
}

/**
 * @param {DisplayModel} model
 * @param {string} calendarId
 * @returns {string}
 */
function calClass(model, calendarId) {
  const index = model.indexOf.get(calendarId);
  return index === undefined ? 'cx' : `c${index}`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @param {import('../domain/calendar.js').CalendarEvent} event
 * @returns {string}
 */
function title(model, i18n, event) {
  return esc(event.title || i18n.t('event.untitled'));
}

/**
 * Time label for an event on a given day part.
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @param {DayItem} item
 * @param {boolean} withEnd
 * @returns {string} plain text (caller escapes)
 */
function timeLabel(model, i18n, item, withEnd) {
  const e = item.event;
  if (item.fullDay) return i18n.t('event.allDay');
  const start = formatHhmm(e.startMs, model.timeZone);
  const end = formatHhmm(e.endMs, model.timeZone);
  if (item.part === 'end') return i18n.t('event.until', { time: end });
  if (item.part === 'start') return `${start} →`;
  return withEnd && e.endMs > e.startMs ? `${start}–${end}` : start;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @param {string} day
 * @returns {string}
 */
function relativeDay(model, i18n, day) {
  if (day === model.today) return i18n.t('day.today');
  if (day === addDays(model.today, 1)) return i18n.t('day.tomorrow');
  return i18n.shortDate(day);
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
function weatherHtml(model, i18n) {
  const w = model.weather;
  if (!w.available) return `<div class="wx na">${icon('unknown')}<span class="wt">${esc(i18n.t('weather.unavailable'))}</span></div>`;
  const temp = w.temperature === null ? '' : `${formatNumber(w.temperature, 0, i18n.language)}${w.unit ? `\u00a0${w.unit}` : ''}`;
  const today = w.forecast.find((f) => f.day === model.today);
  const range = today ? ` · ${highLow(today, i18n)}` : '';
  return `<div class="wx">${icon(weatherIcon(w.condition))}<span class="wt">${esc(temp)}</span><span class="wc">${esc(i18n.t(`weather.${w.condition}`) + range)}</span></div>`;
}

/**
 * @param {import('../domain/weather.js').ForecastDay} f
 * @param {I18n} i18n
 * @returns {string} plain text, e.g. "8° / 2°"
 */
function highLow(f, i18n) {
  const deg = (/** @type {number | null} */ v) => (v === null ? '–' : `${formatNumber(v, 0, i18n.language)}°`);
  return `${deg(f.high)} / ${deg(f.low)}`;
}

/**
 * Compact daily forecast (standby). Empty when no forecast is available.
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
function forecastHtml(model, i18n) {
  const days = model.weather.forecast;
  if (!model.weather.available || days.length === 0) return '';
  const cells = days.map((f) => `<td><span class="fd">${esc(f.day === model.today ? i18n.t('day.today') : i18n.weekdayShort(weekdayIndex(f.day)))}</span>`
    + `${icon(weatherIcon(f.condition))}<span class="fh">${esc(highLow(f, i18n))}</span>`
    + `${f.precipitation !== null && f.precipitation >= 20 ? `<span class="fp">${esc(f.precipitation)} %</span>` : ''}</td>`).join('');
  return `<table class="fc"><tr>${cells}</tr></table>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
function freshnessHtml(model, i18n) {
  const f = model.freshness;
  /** @type {string[]} */
  const notes = [];
  if (f.status === 'unavailable') notes.push(i18n.t('fresh.unavailable'));
  else if (f.status === 'stale') {
    notes.push(f.since === null ? i18n.t('fresh.stale') : `${i18n.t('fresh.stale')} (${formatHhmm(f.since, model.timeZone)})`);
  }
  if (f.partial) notes.push(i18n.t('fresh.partial'));
  return notes.length ? `<div class="fr">${esc(notes.join(' · '))}</div>` : '';
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderHeader(model, i18n) {
  return `<div class="hl"><div class="clk">${esc(formatHhmm(model.now, model.timeZone))}</div><div class="dt">${esc(i18n.longDate(model.today))}</div></div>`
    + `<div class="hr">${weatherHtml(model, i18n)}${freshnessHtml(model, i18n)}</div>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderTitle(model, i18n) {
  const wk = i18n.weekTitle(model.week.start, addDays(model.week.end, -1));
  return `<h1 class="tt-m">${esc(i18n.monthTitle(model.month.year, model.month.month))}</h1>`
    + `<h1 class="tt-w">${esc(wk.title)} <small>${esc(wk.range)}</small></h1>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @param {DayItem} item
 * @returns {string}
 */
function monthLabel(model, i18n, item) {
  const e = item.event;
  const filled = item.fullDay || item.part === 'middle' || item.part === 'end';
  const time = filled ? '' : `<span class="tm">${esc(formatHhmm(e.startMs, model.timeZone))}</span>`;
  return `<div class="${cls('ev', calClass(model, e.calendarId), filled && 'ad', item.part !== 'single' && item.part !== 'start' && 'ct')}">${time}${title(model, i18n, e)}</div>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderMonth(model, i18n) {
  const limit = cellLimit(model.month.weeks);
  const head = [0, 1, 2, 3, 4, 5, 6].map((i) => `<th class="${i >= 5 ? 'we' : ''}">${esc(i18n.weekdayShort(i))}</th>`).join('');
  let rows = '';
  for (let w = 0; w < model.month.weeks; w += 1) {
    let cells = '';
    for (let d = 0; d < 7; d += 1) {
      const day = addDays(model.month.start, w * 7 + d);
      const items = model.dayMap.get(day) ?? [];
      const outside = day.slice(0, 7) !== model.month.key;
      const shown = items.length > limit ? items.slice(0, limit - 1) : items;
      const more = items.length - shown.length;
      const label = esc(`${i18n.longDate(day)}: ${items.length}`);
      cells += `<td class="${cls('d', d >= 5 && 'we', outside && 'out', day === model.today && 'td')}" data-act="day" data-v="${day}" aria-label="${label}">`
        + `<div class="dn">${Number(day.slice(8, 10))}</div>`
        + shown.map((item) => monthLabel(model, i18n, item)).join('')
        + (more > 0 ? `<div class="more">${esc(i18n.t('event.more', { count: more }))}</div>` : '')
        + '</td>';
    }
    rows += `<tr>${cells}</tr>`;
  }
  return `<table class="${cls('mg', `w${model.month.weeks}`)}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderLegend(model, i18n) {
  if (model.calendars.length === 0) return '';
  const buttons = model.calendars.map((c) => `<button type="button" class="${cls('lg', `c${c.index}`, c.hidden && 'off')}" data-act="cal" data-v="${esc(c.id)}" aria-pressed="${c.hidden ? 'false' : 'true'}"><span class="dot"></span>${esc(c.label)}</button>`).join('');
  return `<div class="lgd" role="group" aria-label="${esc(i18n.t('nav.calendars'))}">${buttons}</div>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @param {DayItem} item
 * @param {string} tag
 * @param {string} baseClass
 * @returns {string}
 */
function listItem(model, i18n, item, tag, baseClass) {
  const e = item.event;
  return `<${tag} class="${cls(baseClass, calClass(model, e.calendarId), item.fullDay && 'ad')}"><span class="tm">${esc(timeLabel(model, i18n, item, true))}</span>`
    + `<span class="tt">${title(model, i18n, e)}</span><span class="cn">${esc(model.labelOf.get(e.calendarId) ?? '')}</span></${tag}>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderWeek(model, i18n) {
  let rows = '';
  for (let d = 0; d < 7; d += 1) {
    const day = addDays(model.week.start, d);
    const items = model.dayMap.get(day) ?? [];
    const shown = items.length > WEEK_ROW_LIMIT ? items.slice(0, WEEK_ROW_LIMIT - 1) : items;
    const more = items.length - shown.length;
    const body = items.length === 0
      ? `<div class="emp">${esc(i18n.t('day.empty'))}</div>`
      : shown.map((item) => listItem(model, i18n, item, 'div', 'wi')).join('')
        + (more > 0 ? `<button type="button" class="more" data-act="day" data-v="${day}">${esc(i18n.t('event.moreLong', { count: more }))}</button>` : '');
    rows += `<tr class="${cls(day === model.today && 'td', d >= 5 && 'we')}"><th data-act="day" data-v="${day}"><span class="wd">${esc(i18n.weekdayShort(weekdayIndex(day)))}</span>`
      + `<span class="wn">${Number(day.slice(8, 10))}</span></th><td>${body}</td></tr>`;
  }
  return `<table class="wk"><tbody>${rows}</tbody></table>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderUpcoming(model, i18n) {
  let html = `<h2 class="sh">${esc(i18n.t('upcoming.title'))}</h2>`;
  if (model.upcoming.length === 0) return `${html}<div class="emp">${esc(i18n.t('upcoming.empty'))}</div>`;
  html += '<ul class="ul">';
  for (const group of model.upcoming) {
    html += `<li class="uh">${esc(relativeDay(model, i18n, group.day))}</li>`;
    for (const { event, ongoing } of group.items) {
      const time = event.allDay ? i18n.t('event.allDay') : ongoing ? i18n.t('event.now') : formatHhmm(event.startMs, model.timeZone);
      html += `<li class="${cls('ui', calClass(model, event.calendarId))}"><span class="tm">${esc(time)}</span>`
        + `<span class="tt">${title(model, i18n, event)}</span><span class="cn">${esc(model.labelOf.get(event.calendarId) ?? '')}</span></li>`;
    }
  }
  return `${html}</ul>`;
}

/**
 * @param {import('../domain/alerts.js').AlertCard[]} cards
 * @returns {string}
 */
function alertCards(cards) {
  return cards.map((a) => `<div class="${cls('al', a.priority >= 75 && 'hi')}">${icon(a.icon)}<div class="ab"><b>${esc(a.title)}</b>${a.text ? `<span>${esc(a.text)}</span>` : ''}</div></div>`).join('');
}

/**
 * @param {DisplayModel} model
 * @returns {string}
 */
export function renderAlerts(model) {
  return alertCards(model.alerts.slice(0, model.profile.maxAlerts.other));
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderSensors(model, i18n) {
  if (model.sensors.length === 0) return '';
  const cells = model.sensors.map((s) => {
    let value;
    if (!s.available) value = `<span class="sv na">${esc(i18n.t('sensor.unavailable'))}</span>`;
    else if (s.value !== null) value = `<span class="sv">${esc(formatNumber(s.value, s.decimals, i18n.language))}${s.unit ? `<small>\u00a0${esc(s.unit)}</small>` : ''}</span>`;
    else value = `<span class="sv">${esc(s.text)}</span>`;
    return `<td>${s.icon ? icon(s.icon) : ''}<span class="sl">${esc(s.label)}</span>${value}</td>`;
  });
  const perRow = cells.length === 4 ? 2 : 3;
  let html = '';
  // One table per row keeps equal cell widths with fixed table layout.
  for (let i = 0; i < cells.length; i += perRow) html += `<table class="sn"><tr>${cells.slice(i, i + perRow).join('')}</tr></table>`;
  return html;
}

/**
 * Action buttons. Visibility per mode via classes (am-month/am-week); the
 * client only sends the action ID (and the desired state for toggles).
 * @param {DisplayModel} model
 * @returns {string}
 */
export function renderActions(model) {
  if (model.actions.length === 0) return '';
  const buttons = model.actions.map((a) => {
    const classes = cls('btn', 'ab', ...a.modes.map((m) => `am-${m}`), a.state === true && 'on', !a.available && 'na');
    const pressed = a.type === 'toggle' ? ` aria-pressed="${a.state === true ? 'true' : 'false'}"` : '';
    const extra = (a.confirm ? ' data-confirm="1"' : '') + (a.target ? ` data-target="${esc(a.target)}"` : '');
    return `<button type="button" class="${classes}" data-act="action" data-v="${esc(a.id)}" data-type="${a.type}"${pressed}${extra}${a.available ? '' : ' disabled'}>`
      + `${icon(a.icon)}<span>${esc(a.label)}</span></button>`;
  }).join('');
  return `<div class="acts">${buttons}</div>`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderStandby(model, i18n) {
  const next = model.next;
  let nextHtml = `<div class="nx emp">${esc(i18n.t('standby.none'))}</div>`;
  if (next) {
    let when = `${relativeDay(model, i18n, next.firstDay)} ${formatHhmm(next.startMs, model.timeZone)}`;
    if (next.startMs <= model.now) when = i18n.t('event.now');
    else if (next.allDay) when = `${relativeDay(model, i18n, next.firstDay)} · ${i18n.t('event.allDay')}`;
    nextHtml = `<div class="${cls('nx', calClass(model, next.calendarId))}"><span class="tm">${esc(when)}</span><span class="tt">${title(model, i18n, next)}</span></div>`;
  }
  let agenda = '';
  for (const day of [model.today, addDays(model.today, 1)]) {
    const items = (model.dayMap.get(day) ?? []).filter((item) => item.event.endMs > model.now).slice(0, 4);
    agenda += `<div class="sh">${esc(relativeDay(model, i18n, day))}</div>`;
    agenda += items.length
      ? `<ul class="ul">${items.map((item) => listItem(model, i18n, item, 'li', 'ui')).join('')}</ul>`
      : `<div class="emp">${esc(i18n.t('day.empty'))}</div>`;
  }
  return `<div class="sb-a"><div class="sb-clk clk">${esc(formatHhmm(model.now, model.timeZone))}</div><div class="sb-dt">${esc(i18n.longDate(model.today))}</div>${weatherHtml(model, i18n)}${forecastHtml(model, i18n)}</div>`
    + `<div class="sb-b"><div class="sh">${esc(i18n.t('standby.next'))}</div>${nextHtml}<div class="sb-ag">${agenda}</div>`
    + `<div class="sb-al">${alertCards(model.alerts.slice(0, model.profile.maxAlerts.standby))}</div></div>`
    + `<div class="sb-s">${renderSensors(model, i18n)}</div>${freshnessHtml(model, i18n)}`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderDay(model, i18n) {
  if (!model.day) return '';
  const items = model.dayMap.get(model.day) ?? [];
  const list = items.length
    ? `<ul class="ul dl">${items.map((item) => listItem(model, i18n, item, 'li', 'ui')).join('')}</ul>`
    : `<div class="emp">${esc(i18n.t('day.empty'))}</div>`;
  return `<h2 class="dh">${esc(i18n.longDate(model.day))}</h2>${list}`;
}

/**
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {Record<typeof REGION_KEYS[number], {h: string, html: string}>}
 */
export function renderRegions(model, i18n) {
  const html = {
    header: renderHeader(model, i18n),
    title: renderTitle(model, i18n),
    month: renderMonth(model, i18n),
    week: renderWeek(model, i18n),
    legend: renderLegend(model, i18n),
    alerts: renderAlerts(model),
    upcoming: renderUpcoming(model, i18n),
    sensors: renderSensors(model, i18n),
    actions: renderActions(model),
    standby: renderStandby(model, i18n),
    day: renderDay(model, i18n),
  };
  /** @type {Record<string, {h: string, html: string}>} */
  const out = {};
  for (const key of REGION_KEYS) out[key] = { h: shortHash(html[key], 10), html: html[key] };
  return /** @type {Record<typeof REGION_KEYS[number], {h: string, html: string}>} */ (out);
}

/**
 * Navigation state shared by the page and the view API.
 * @param {DisplayModel} model
 * @returns {Record<string, string | null>}
 */
export function navState(model) {
  return {
    month: model.month.key,
    mprev: model.month.prev,
    mnext: model.month.next,
    mcur: model.month.current,
    week: model.week.key,
    wprev: model.week.prev,
    wnext: model.week.next,
    wcur: model.week.current,
  };
}

/**
 * JSON body of `GET /api/v1/displays/:id/view`. Contains no volatile
 * timestamps so the ETag only changes with visible content.
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @returns {string}
 */
export function renderViewJson(model, i18n) {
  return JSON.stringify({
    night: model.night,
    tzo: model.tzOffset,
    nav: navState(model),
    regions: renderRegions(model, i18n),
  });
}

/**
 * @param {{css: string, js: string, theme: string}} assets relative URLs
 * @returns {string}
 */
function headHtml(assets) {
  return '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">'
    + '<meta name="referrer" content="no-referrer"><meta name="format-detection" content="telephone=no"><meta name="robots" content="noindex">'
    + `<title>DomuFrame</title><link rel="stylesheet" href="${esc(assets.css)}">${assets.theme ? `<link rel="stylesheet" href="${esc(assets.theme)}">` : ''}`;
}

/**
 * Full initial page. The HTML already contains every region so the display
 * is useful before (or without) JavaScript.
 * @param {DisplayModel} model
 * @param {I18n} i18n
 * @param {{css: string, js: string, theme: string, api: string, pollSeconds: number, mode: string, diag?: boolean}} opts
 * @returns {string}
 */
export function renderPage(model, i18n, opts) {
  const regions = renderRegions(model, i18n);
  const p = model.profile;
  const nav = navState(model);
  const t = (/** @type {string} */ k) => esc(i18n.t(k));
  const region = (/** @type {typeof REGION_KEYS[number]} */ key, /** @type {string} */ className = '') => `<div id="r-${key}"${className ? ` class="${className}"` : ''} data-h="${regions[key].h}">${regions[key].html}</div>`;
  const data = {
    display: p.id,
    api: opts.api,
    mode: opts.mode,
    fallback: model.calendarFallback ?? '',
    modes: p.allowedModes.join(','),
    idle: String(p.idleSeconds),
    poll: String(opts.pollSeconds),
    tzo: String(model.tzOffset),
    now: String(model.now),
    'l-pm': i18n.t('nav.prev.month'),
    'l-nm': i18n.t('nav.next.month'),
    'l-pw': i18n.t('nav.prev.week'),
    'l-nw': i18n.t('nav.next.week'),
    'l-loading': i18n.t('status.loading'),
    'l-confirm': i18n.t('action.confirm'),
    aapi: opts.api.replace(/view$/, 'actions/'),
    diag: opts.diag ? '1' : '',
    'l-failed': i18n.t('action.failed'),
    'l-error': i18n.t('status.error'),
    'l-offline': i18n.t('fresh.offline'),
    ...Object.fromEntries(Object.entries(nav).map(([k, v]) => [k, v ?? ''])),
  };
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  const modeButtons = p.allowedModes.map((m) => `<button type="button" class="btn sm-${m}" data-act="mode" data-v="${m}" aria-pressed="${m === opts.mode ? 'true' : 'false'}">${t(`mode.${m}`)}</button>`).join('');
  const navDisabled = (/** @type {string | null} */ v) => (v ? '' : ' disabled');
  return '<!DOCTYPE html>'
    + `<html lang="${i18n.language}"><head>${headHtml(opts)}</head>`
    + `<body class="${cls(`t-${p.theme}`, `mode-${opts.mode}`, model.night && 'night', `o-${p.orientation}`)}"${attrs}>`
    + region('header', 'hd')
    + '<div class="bar"><div class="bar-r">'
    + `<span class="nav"><button type="button" class="btn ic" data-act="prev" aria-label="${t('nav.prev.month')}"${navDisabled(nav.mprev)}>${icon('left')}</button>`
    + `<button type="button" class="btn" data-act="today">${t('nav.today')}</button>`
    + `<button type="button" class="btn ic" data-act="next" aria-label="${t('nav.next.month')}"${navDisabled(nav.mnext)}>${icon('right')}</button></span>`
    + `<span class="seg" role="group" aria-label="${t('nav.modes')}">${modeButtons}</span>`
    + `</div>${region('title', 'bar-l')}</div>`
    + '<div class="cols"><div class="main">'
    + `${region('month', 'v-month')}${region('week', 'v-week')}`
    + `</div><div class="side">${region('legend')}<div class="sd-t">${region('alerts', 'als')}${region('upcoming', 'upc')}</div>${region('sensors', 'sns')}${region('actions', 'acr')}</div></div>`
    + `<div id="sb" class="v-standby" data-act="wake">${region('standby', 'sb')}<div class="sb-hint">${t('standby.touch')}</div></div>`
    + `<div id="ov" class="ov" data-act="close"><div class="ov-p" data-act="stop"><button type="button" class="btn ic ov-x" data-act="close" aria-label="${t('nav.close')}">${icon('close')}</button>${region('day')}</div></div>`
    + `<div id="cf" class="cfo" data-act="cf-no"><div class="cf-p" data-act="stop"><p id="cf-t"></p>`
    + `<button type="button" class="btn" data-act="cf-no">${t('action.cancel')}</button><button type="button" class="btn pri" data-act="cf-yes">${t('action.run')}</button></div></div>`
    + '<div id="net" class="net"></div>'
    + `<script src="${esc(opts.js)}"></script>`
    + '</body></html>';
}

/**
 * Minimal error page (no private data, no scripts).
 * @param {I18n} i18n
 * @param {string} message
 * @param {string} css
 * @param {{href: string, text: string}} [link] relative link, e.g. to enrolment
 * @returns {string}
 */
export function renderErrorPage(i18n, message, css, link) {
  const action = link ? `<p><a class="btn lnk" href="${esc(link.href)}">${esc(link.text)}</a></p>` : '';
  return `<!DOCTYPE html><html lang="${i18n.language}"><head>${headHtml({ css, js: '', theme: '' })}</head>`
    + `<body class="t-dark err"><div class="errbox">${icon('info')}<p>${esc(message)}</p>${action}</div></body></html>`;
}

/**
 * Enrolment form: plain HTML form POST, works without JavaScript.
 * @param {I18n} i18n
 * @param {{css: string, code: string, error: string | null}} opts
 * @returns {string}
 */
export function renderEnrolPage(i18n, opts) {
  const t = (/** @type {string} */ k) => esc(i18n.t(k));
  return `<!DOCTYPE html><html lang="${i18n.language}"><head>${headHtml({ css: opts.css, js: '', theme: '' })}</head>`
    + '<body class="t-dark err"><form class="errbox enrol" method="post" action="enrol" autocomplete="off">'
    + `<h1>${t('enrol.title')}</h1><p>${t('enrol.hint')}</p>`
    + (opts.error ? `<p class="fr">${esc(opts.error)}</p>` : '')
    + `<label for="code">${t('enrol.code')}</label><input id="code" name="code" maxlength="12" autocapitalize="characters" spellcheck="false" value="${esc(opts.code)}" required>`
    + `<label for="label">${t('enrol.label')}</label><input id="label" name="label" maxlength="40">`
    + `<button class="btn" type="submit">${t('enrol.submit')}</button></form></body></html>`;
}

/**
 * @param {string} hex #rrggbb (validated by the schema)
 * @returns {string}
 */
function rgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

/**
 * Per-display calendar colours. Served as a stylesheet because the CSP
 * forbids inline styles; values come only from validated `#rrggbb`.
 * @param {DisplayModel['calendars']} calendars
 * @returns {string}
 */
export function renderThemeCss(calendars) {
  return calendars.map((c) => {
    if (!/^#[0-9a-f]{6}$/.test(c.color)) return '';
    const n = `c${c.index}`;
    return `.${n}{border-left-color:${c.color}}.${n} .dot,.nx.${n}:before{background:${c.color}}`
      + `.ad.${n}{background:rgba(${rgb(c.color)},.26)}.t-light .ad.${n}{background:rgba(${rgb(c.color)},.22)}`;
  }).join('\n');
}
