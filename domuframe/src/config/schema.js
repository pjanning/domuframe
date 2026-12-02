/**
 * Strict validation and normalization of `settings.yaml` (schema version 1).
 *
 * Hand-written on purpose (ADR 0003): the schema is small, errors must carry
 * precise paths, and cross-references (display → calendar IDs) are not
 * expressible in plain JSON Schema without extra tooling.
 *
 * @module config/schema
 */
import { isValidTimeZone, parseHhmm } from '../lib/time.js';
import { FORBIDDEN_DOMAINS, TOGGLE_DOMAINS, TRIGGER_SERVICES, triggerService } from '../domain/actions.js';

export const SCHEMA_VERSION = 1;
export const MODES = /** @type {const} */ (['month', 'week', 'standby']);
export const ICONS = /** @type {const} */ (['info', 'trash', 'clock', 'bolt', 'battery', 'thermometer', 'washer', 'bell', 'moon', 'sun', 'power', 'bulb', 'play', 'home']);
export const ALERT_TYPES = /** @type {const} */ (['waste_tomorrow', 'upcoming_event', 'entity_equals', 'numeric_threshold', 'combined']);
export const HA_MODES = /** @type {const} */ (['mock', 'supervisor', 'standalone']);
export const MAX_DISPLAY_SENSORS = 6;

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const ENTITY_RE = /^[a-z_]{1,32}\.[a-z0-9_]{1,128}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const LOCALE_RE = /^(de|en)(-[A-Z]{2})?$/;

/**
 * @typedef {{path: string, message: string}} ConfigError
 */

/**
 * @typedef {object} CalendarConfig
 * @property {string} id
 * @property {string} entity
 * @property {string} label
 * @property {string} color lower-case #rrggbb
 * @property {'default' | 'waste'} role
 */

/**
 * @typedef {object} SensorConfig
 * @property {string} id
 * @property {string} entity
 * @property {string} label
 * @property {number} decimals
 * @property {string | null} unit override, null = use HA unit
 * @property {string | null} icon
 */

/**
 * @typedef {object} AlertConfig
 * @property {string} id
 * @property {typeof ALERT_TYPES[number]} type
 * @property {number} priority 0-100
 * @property {string | null} title
 * @property {string | null} text
 * @property {string} icon
 * @property {string | null} calendar waste_tomorrow
 * @property {string | null} showAfter waste_tomorrow HH:MM
 * @property {number} withinMinutes upcoming_event
 * @property {string[] | null} calendars upcoming_event restriction
 * @property {string | null} entity entity_equals / numeric_threshold
 * @property {string | null} value entity_equals
 * @property {number | null} above numeric_threshold
 * @property {number | null} below numeric_threshold
 * @property {string | null} unit numeric_threshold expected unit
 * @property {number} maxAgeSeconds ignore source data older than this
 * @property {number} forSeconds minimum duration for state rules (0 = immediately)
 * @property {number} hysteresis numeric_threshold: distance to clear an active alert
 * @property {'all' | 'any'} match combined
 * @property {AlertCondition[] | null} conditions combined
 */

/**
 * @typedef {object} AlertCondition
 * @property {string} entity
 * @property {string | null} value equals (state text) — or numeric bounds below
 * @property {number | null} above
 * @property {number | null} below
 * @property {string | null} unit required for numeric conditions
 */

/**
 * @typedef {object} DisplayConfig
 * @property {string} id
 * @property {'portrait' | 'landscape'} orientation
 * @property {typeof MODES[number]} defaultMode
 * @property {Array<typeof MODES[number]>} allowedModes
 * @property {number} idleSeconds 0 disables automatic standby
 * @property {'dark' | 'light'} theme
 * @property {string[]} calendars
 * @property {string[]} sensors
 * @property {string[]} alerts
 * @property {{start: string, end: string} | null} night
 * @property {{enabled: boolean, mediaPlayer: string | null}} cast
 * @property {number} upcomingLimit
 * @property {string[]} actions action IDs (opt-in per display)
 * @property {boolean} actionsOverHttp allow writes over plain HTTP with live data (explicit risk acceptance)
 * @property {{standby: number, other: number}} maxAlerts
 */

/**
 * @typedef {object} ActionConfig
 * @property {string} id
 * @property {'trigger' | 'toggle' | 'navigation'} type
 * @property {string} label
 * @property {string} icon
 * @property {string | null} entity trigger/toggle target
 * @property {'month' | 'week' | 'standby' | null} target navigation target mode
 * @property {boolean} confirm require a server-side confirmation challenge
 * @property {Array<'month' | 'week'>} modes where the button is shown (never in standby)
 * @property {number} cooldownSeconds minimum time between executions
 * @property {number} maxAgeSeconds target state must be this fresh
 */

/**
 * @typedef {object} Settings
 * @property {number} version
 * @property {{displayPort: number, adminPort: number, locale: string, language: 'de' | 'en', timezone: string, trustedProxies: string[], displayBaseUrl: string | null}} server
 * @property {{mode: typeof HA_MODES[number], polling: {calendarsSeconds: number, sensorsSeconds: number, weatherSeconds: number}, requestTimeoutSeconds: number, maxConcurrency: number, horizonMonths: number}} homeAssistant
 * @property {CalendarConfig[]} calendars
 * @property {{entity: string, forecastDays: number} | null} weather
 * @property {SensorConfig[]} sensors
 * @property {AlertConfig[]} alerts
 * @property {ActionConfig[]} actions
 * @property {Record<string, DisplayConfig>} displays
 */

class Ctx {
  constructor() {
    /** @type {ConfigError[]} */
    this.errors = [];
  }

  /**
   * @param {string} path
   * @param {string} message
   */
  fail(path, message) {
    this.errors.push({ path, message });
  }
}

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {string} path
 * @param {string[]} allowed
 * @returns {Record<string, unknown>}
 */
function obj(ctx, value, path, allowed) {
  if (value === undefined || value === null) return {};
  if (!isObject(value)) {
    ctx.fail(path, 'must be a mapping');
    return {};
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) ctx.fail(`${path}.${key}`, 'unknown key');
  }
  return value;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {string} path
 * @param {{min: number, max: number, def?: number, integer?: boolean}} opts
 * @returns {number}
 */
function num(ctx, value, path, opts) {
  if (value === undefined || value === null) {
    if (opts.def === undefined) ctx.fail(path, 'is required');
    return opts.def ?? opts.min;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    ctx.fail(path, 'must be a number');
    return opts.def ?? opts.min;
  }
  if ((opts.integer ?? true) && !Number.isInteger(value)) ctx.fail(path, 'must be an integer');
  if (value < opts.min || value > opts.max) ctx.fail(path, `must be between ${opts.min} and ${opts.max}`);
  return value;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {string} path
 * @param {{def?: string | null, max?: number, re?: RegExp, reMsg?: string, oneOf?: readonly string[]}} opts
 * @returns {string | null}
 */
function str(ctx, value, path, opts = {}) {
  if (value === undefined || value === null) {
    if (opts.def === undefined) ctx.fail(path, 'is required');
    return opts.def ?? null;
  }
  if (typeof value !== 'string') {
    ctx.fail(path, 'must be a string');
    return opts.def ?? null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) ctx.fail(path, 'must not be empty');
  if (trimmed.length > (opts.max ?? 80)) ctx.fail(path, `must be at most ${opts.max ?? 80} characters`);
  // Control characters are never valid in labels or IDs.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) ctx.fail(path, 'must not contain control characters');
  if (opts.re && !opts.re.test(trimmed)) ctx.fail(path, opts.reMsg ?? 'has an invalid format');
  if (opts.oneOf && !opts.oneOf.includes(trimmed)) ctx.fail(path, `must be one of: ${opts.oneOf.join(', ')}`);
  return trimmed;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {string} path
 * @param {boolean} def
 * @returns {boolean}
 */
function bool(ctx, value, path, def) {
  if (value === undefined || value === null) return def;
  if (typeof value !== 'boolean') {
    ctx.fail(path, 'must be true or false');
    return def;
  }
  return value;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {string} path
 * @param {number} max
 * @returns {unknown[]}
 */
function arr(ctx, value, path, max) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    ctx.fail(path, 'must be a list');
    return [];
  }
  if (value.length > max) ctx.fail(path, `must contain at most ${max} entries`);
  return value.slice(0, max);
}

/**
 * Validates ID uniqueness inside a list.
 * @param {Ctx} ctx
 * @param {Array<{id: string}>} items
 * @param {string} path
 */
function uniqueIds(ctx, items, path) {
  const seen = new Set();
  items.forEach((item, i) => {
    if (seen.has(item.id)) ctx.fail(`${path}[${i}].id`, `duplicate id "${item.id}"`);
    seen.add(item.id);
  });
}

/**
 * @param {Ctx} ctx
 * @param {unknown} value
 * @param {string} path
 * @param {Set<string>} known
 * @param {string[]} def
 * @param {number} max
 * @returns {string[]}
 */
function refs(ctx, value, path, known, def, max) {
  if (value === undefined || value === null) return def;
  const list = arr(ctx, value, path, max);
  /** @type {string[]} */
  const out = [];
  list.forEach((ref, i) => {
    if (typeof ref !== 'string' || !known.has(ref)) {
      ctx.fail(`${path}[${i}]`, `unknown reference "${String(ref)}"`);
    } else if (out.includes(ref)) {
      ctx.fail(`${path}[${i}]`, `duplicate reference "${ref}"`);
    } else {
      out.push(ref);
    }
  });
  return out;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @returns {Settings['server']}
 */
function validateServer(ctx, raw) {
  const s = obj(ctx, raw, 'server', ['displayPort', 'adminPort', 'locale', 'timezone', 'trustedProxies', 'displayBaseUrl']);
  const displayPort = num(ctx, s.displayPort, 'server.displayPort', { min: 1024, max: 65535, def: 8090 });
  const adminPort = num(ctx, s.adminPort, 'server.adminPort', { min: 1024, max: 65535, def: 8099 });
  if (displayPort === adminPort) ctx.fail('server.adminPort', 'must differ from server.displayPort');
  const locale = str(ctx, s.locale, 'server.locale', { def: 'de-DE', re: LOCALE_RE, reMsg: 'must be a German or English locale such as de-DE or en-GB' }) ?? 'de-DE';
  const timezone = str(ctx, s.timezone, 'server.timezone', { def: 'Europe/Berlin', max: 64 }) ?? 'Europe/Berlin';
  if (!isValidTimeZone(timezone)) ctx.fail('server.timezone', 'must be a valid IANA time zone');
  // Reverse proxies terminating TLS in front of the display port. Only their
  // X-Forwarded-Proto is trusted (exact IP match).
  const trustedProxies = arr(ctx, s.trustedProxies, 'server.trustedProxies', 5).map((ip, i) => {
    const value = typeof ip === 'string' ? ip.trim() : '';
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(value) && !/^[0-9a-f:]{2,39}$/i.test(value)) ctx.fail(`server.trustedProxies[${i}]`, 'must be an IPv4 or IPv6 address');
    return value;
  });
  // Where tablets reach the display port (used for enrolment links/QR codes).
  const displayBaseUrl = str(ctx, s.displayBaseUrl, 'server.displayBaseUrl', {
    def: null, max: 120, re: /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$|^https?:\/\/\[[0-9a-fA-F:]+\](:\d{1,5})?$/, reMsg: 'must be http(s)://host[:port] without path',
  });
  return { displayPort, adminPort, locale, language: locale.startsWith('en') ? 'en' : 'de', timezone, trustedProxies, displayBaseUrl };
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @returns {Settings['homeAssistant']}
 */
function validateHomeAssistant(ctx, raw) {
  const h = obj(ctx, raw, 'homeAssistant', ['mode', 'polling', 'requestTimeoutSeconds', 'maxConcurrency', 'horizonMonths']);
  const p = obj(ctx, h.polling, 'homeAssistant.polling', ['calendarsSeconds', 'sensorsSeconds', 'weatherSeconds']);
  return {
    mode: /** @type {typeof HA_MODES[number]} */ (str(ctx, h.mode, 'homeAssistant.mode', { def: 'mock', oneOf: HA_MODES })),
    polling: {
      calendarsSeconds: num(ctx, p.calendarsSeconds, 'homeAssistant.polling.calendarsSeconds', { min: 15, max: 3600, def: 60 }),
      sensorsSeconds: num(ctx, p.sensorsSeconds, 'homeAssistant.polling.sensorsSeconds', { min: 10, max: 3600, def: 30 }),
      weatherSeconds: num(ctx, p.weatherSeconds, 'homeAssistant.polling.weatherSeconds', { min: 60, max: 86400, def: 300 }),
    },
    requestTimeoutSeconds: num(ctx, h.requestTimeoutSeconds, 'homeAssistant.requestTimeoutSeconds', { min: 1, max: 60, def: 10 }),
    maxConcurrency: num(ctx, h.maxConcurrency, 'homeAssistant.maxConcurrency', { min: 1, max: 8, def: 4 }),
    horizonMonths: num(ctx, h.horizonMonths, 'homeAssistant.horizonMonths', { min: 1, max: 24, def: 12 }),
  };
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @returns {CalendarConfig[]}
 */
function validateCalendars(ctx, raw) {
  const list = arr(ctx, raw, 'calendars', 20).map((item, i) => {
    const path = `calendars[${i}]`;
    const c = obj(ctx, item, path, ['id', 'entity', 'label', 'color', 'role']);
    const color = str(ctx, c.color, `${path}.color`, { re: COLOR_RE, reMsg: 'must be a #rrggbb color' }) ?? '#a2afbf';
    return {
      id: str(ctx, c.id, `${path}.id`, { re: ID_RE, reMsg: 'must match [a-z0-9][a-z0-9_-]{0,31}' }) ?? '',
      entity: str(ctx, c.entity, `${path}.entity`, { re: /^calendar\.[a-z0-9_]{1,128}$/, reMsg: 'must be a calendar.* entity id' }) ?? '',
      label: str(ctx, c.label, `${path}.label`, { max: 40 }) ?? '',
      color: COLOR_RE.test(color) ? color.toLowerCase() : '#a2afbf',
      role: /** @type {'default' | 'waste'} */ (str(ctx, c.role, `${path}.role`, { def: 'default', oneOf: ['default', 'waste'] })),
    };
  });
  uniqueIds(ctx, list, 'calendars');
  return list;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @returns {SensorConfig[]}
 */
function validateSensors(ctx, raw) {
  const list = arr(ctx, raw, 'sensors', 20).map((item, i) => {
    const path = `sensors[${i}]`;
    const s = obj(ctx, item, path, ['id', 'entity', 'label', 'decimals', 'unit', 'icon']);
    return {
      id: str(ctx, s.id, `${path}.id`, { re: ID_RE, reMsg: 'must match [a-z0-9][a-z0-9_-]{0,31}' }) ?? '',
      entity: str(ctx, s.entity, `${path}.entity`, { re: ENTITY_RE, reMsg: 'must be an entity id such as sensor.example' }) ?? '',
      label: str(ctx, s.label, `${path}.label`, { max: 40 }) ?? '',
      decimals: num(ctx, s.decimals, `${path}.decimals`, { min: 0, max: 3, def: 1 }),
      unit: str(ctx, s.unit, `${path}.unit`, { def: null, max: 12 }),
      icon: str(ctx, s.icon, `${path}.icon`, { def: null, oneOf: ICONS }),
    };
  });
  uniqueIds(ctx, list, 'sensors');
  return list;
}

/**
 * Action buttons (ACTIONS.md). Only allowlisted domain/service pairs; the
 * optional `service` key exists for readability and must match the
 * allowlist exactly.
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @returns {ActionConfig[]}
 */
function validateActions(ctx, raw) {
  const list = arr(ctx, raw, 'actions', 20).map((item, i) => {
    const path = `actions[${i}]`;
    const a = obj(ctx, item, path, ['id', 'type', 'label', 'icon', 'entity', 'service', 'target', 'confirm', 'modes', 'cooldownSeconds', 'maxAgeSeconds']);
    const type = /** @type {ActionConfig['type']} */ (str(ctx, a.type, `${path}.type`, { oneOf: ['trigger', 'toggle', 'navigation'] }) ?? 'trigger');
    /** @type {ActionConfig} */
    const action = {
      id: str(ctx, a.id, `${path}.id`, { re: ID_RE, reMsg: 'must match [a-z0-9][a-z0-9_-]{0,31}' }) ?? '',
      type,
      label: str(ctx, a.label, `${path}.label`, { max: 24 }) ?? '',
      icon: str(ctx, a.icon, `${path}.icon`, { def: type === 'toggle' ? 'bulb' : 'play', oneOf: ICONS }) ?? 'play',
      entity: null,
      target: null,
      confirm: bool(ctx, a.confirm, `${path}.confirm`, false),
      modes: /** @type {ActionConfig['modes']} */ (a.modes === undefined ? ['month', 'week'] : refs(ctx, a.modes, `${path}.modes`, new Set(['month', 'week']), [], 2)),
      cooldownSeconds: num(ctx, a.cooldownSeconds, `${path}.cooldownSeconds`, { min: 0, max: 3600, def: type === 'toggle' ? 2 : 10 }),
      maxAgeSeconds: num(ctx, a.maxAgeSeconds, `${path}.maxAgeSeconds`, { min: 30, max: 3600, def: 120 }),
    };
    if (type === 'navigation') {
      for (const key of ['entity', 'service', 'confirm', 'cooldownSeconds', 'maxAgeSeconds']) {
        if (a[key] !== undefined) ctx.fail(`${path}.${key}`, 'not allowed for navigation actions');
      }
      action.target = /** @type {ActionConfig['target']} */ (str(ctx, a.target, `${path}.target`, { oneOf: MODES }));
      return action;
    }
    if (a.target !== undefined) ctx.fail(`${path}.target`, 'only allowed for navigation actions');
    action.entity = str(ctx, a.entity, `${path}.entity`, { re: ENTITY_RE, reMsg: 'must be an entity id' });
    const domain = action.entity ? action.entity.split('.')[0] : '';
    if (action.entity && FORBIDDEN_DOMAINS.includes(domain)) {
      ctx.fail(`${path}.entity`, `"${domain}" entities are excluded from action buttons`);
    } else if (action.entity && type === 'trigger' && triggerService(domain) === null) {
      ctx.fail(`${path}.entity`, `trigger actions support ${Object.keys(TRIGGER_SERVICES).join(', ')}`);
    } else if (action.entity && type === 'toggle' && !TOGGLE_DOMAINS.includes(domain)) {
      ctx.fail(`${path}.entity`, `toggle actions support ${TOGGLE_DOMAINS.join(', ')}`);
    }
    if (a.service !== undefined) {
      const expected = type === 'trigger' && triggerService(domain) !== null ? `${domain}.${triggerService(domain)}` : null;
      if (a.service !== expected) ctx.fail(`${path}.service`, expected ? `must be "${expected}" or omitted` : 'not allowed; toggles use turn_on/turn_off');
    }
    return action;
  });
  uniqueIds(ctx, list, 'actions');
  return list;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {CalendarConfig[]} calendars
 * @returns {AlertConfig[]}
 */
function validateAlerts(ctx, raw, calendars) {
  const calendarIds = new Set(calendars.map((c) => c.id));
  const common = ['id', 'type', 'priority', 'title', 'text', 'icon', 'maxAgeSeconds'];
  const timed = ['forSeconds'];
  /** @type {Record<string, string[]>} */
  const perType = {
    waste_tomorrow: ['calendar', 'showAfter'],
    upcoming_event: ['withinMinutes', 'calendars'],
    entity_equals: ['entity', 'value', ...timed],
    numeric_threshold: ['entity', 'above', 'below', 'unit', 'hysteresis', ...timed],
    combined: ['match', 'conditions', ...timed],
  };
  const list = arr(ctx, raw, 'alerts', 50).map((item, i) => {
    const path = `alerts[${i}]`;
    const type = isObject(item) && typeof item.type === 'string' && item.type in perType ? item.type : null;
    if (!type) ctx.fail(`${path}.type`, `must be one of: ${ALERT_TYPES.join(', ')}`);
    const a = obj(ctx, item, path, [...common, ...(type ? perType[type] : [])]);
    /** @type {AlertConfig} */
    const alert = {
      id: str(ctx, a.id, `${path}.id`, { re: ID_RE, reMsg: 'must match [a-z0-9][a-z0-9_-]{0,31}' }) ?? '',
      type: /** @type {AlertConfig['type']} */ (type ?? 'entity_equals'),
      priority: num(ctx, a.priority, `${path}.priority`, { min: 0, max: 100, def: 50 }),
      title: str(ctx, a.title, `${path}.title`, { def: null, max: 60 }),
      text: str(ctx, a.text, `${path}.text`, { def: null, max: 120 }),
      icon: str(ctx, a.icon, `${path}.icon`, { def: defaultIcon(type), oneOf: ICONS }) ?? 'info',
      maxAgeSeconds: num(ctx, a.maxAgeSeconds, `${path}.maxAgeSeconds`, { min: 30, max: 86400, def: 900 }),
      calendar: null,
      showAfter: null,
      withinMinutes: 30,
      calendars: null,
      entity: null,
      value: null,
      above: null,
      below: null,
      unit: null,
      forSeconds: num(ctx, a.forSeconds, `${path}.forSeconds`, { min: 0, max: 86400, def: 0 }),
      hysteresis: 0,
      match: 'all',
      conditions: null,
    };
    if (type === 'waste_tomorrow') {
      alert.calendar = str(ctx, a.calendar, `${path}.calendar`);
      if (alert.calendar && !calendarIds.has(alert.calendar)) ctx.fail(`${path}.calendar`, `unknown calendar "${alert.calendar}"`);
      alert.showAfter = str(ctx, a.showAfter, `${path}.showAfter`, { def: '17:00' });
      if (parseHhmm(alert.showAfter) === null) ctx.fail(`${path}.showAfter`, 'must be HH:MM');
    } else if (type === 'upcoming_event') {
      alert.withinMinutes = num(ctx, a.withinMinutes, `${path}.withinMinutes`, { min: 1, max: 1440, def: 30 });
      alert.calendars = a.calendars === undefined ? null : refs(ctx, a.calendars, `${path}.calendars`, calendarIds, [], 20);
    } else if (type === 'entity_equals') {
      alert.entity = str(ctx, a.entity, `${path}.entity`, { re: ENTITY_RE, reMsg: 'must be an entity id' });
      alert.value = str(ctx, a.value, `${path}.value`, { max: 255 });
      if (!alert.title) ctx.fail(`${path}.title`, 'is required for entity_equals');
    } else if (type === 'numeric_threshold') {
      alert.entity = str(ctx, a.entity, `${path}.entity`, { re: ENTITY_RE, reMsg: 'must be an entity id' });
      alert.above = a.above === undefined ? null : num(ctx, a.above, `${path}.above`, { min: -1e9, max: 1e9, integer: false });
      alert.below = a.below === undefined ? null : num(ctx, a.below, `${path}.below`, { min: -1e9, max: 1e9, integer: false });
      if (alert.above === null && alert.below === null) ctx.fail(path, 'numeric_threshold requires "above" or "below"');
      alert.unit = str(ctx, a.unit, `${path}.unit`, { max: 12 });
      if (!alert.title) ctx.fail(`${path}.title`, 'is required for numeric_threshold');
      alert.hysteresis = num(ctx, a.hysteresis, `${path}.hysteresis`, { min: 0, max: 1e9, def: 0, integer: false });
    } else if (type === 'combined') {
      alert.match = /** @type {'all' | 'any'} */ (str(ctx, a.match, `${path}.match`, { def: 'all', oneOf: ['all', 'any'] }));
      const conditions = arr(ctx, a.conditions, `${path}.conditions`, 5);
      if (conditions.length === 0) ctx.fail(`${path}.conditions`, 'requires 1 to 5 conditions');
      alert.conditions = conditions.map((item, j) => validateCondition(ctx, item, `${path}.conditions[${j}]`));
      if (!alert.title) ctx.fail(`${path}.title`, 'is required for combined');
    }
    return alert;
  });
  uniqueIds(ctx, list, 'alerts');
  return list;
}

/**
 * One condition of a combined rule: either `value` (state equals) or
 * `above`/`below` with an explicit `unit`.
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {string} path
 * @returns {AlertCondition}
 */
function validateCondition(ctx, raw, path) {
  const c = obj(ctx, raw, path, ['entity', 'value', 'above', 'below', 'unit']);
  const condition = {
    entity: str(ctx, c.entity, `${path}.entity`, { re: ENTITY_RE, reMsg: 'must be an entity id' }) ?? '',
    value: c.value === undefined ? null : str(ctx, typeof c.value === 'number' ? String(c.value) : c.value, `${path}.value`, { max: 255 }),
    above: c.above === undefined ? null : num(ctx, c.above, `${path}.above`, { min: -1e9, max: 1e9, integer: false }),
    below: c.below === undefined ? null : num(ctx, c.below, `${path}.below`, { min: -1e9, max: 1e9, integer: false }),
    unit: c.unit === undefined ? null : str(ctx, c.unit, `${path}.unit`, { max: 12 }),
  };
  const numeric = condition.above !== null || condition.below !== null;
  if (condition.value !== null && numeric) ctx.fail(path, 'use either "value" or "above"/"below"');
  if (condition.value === null && !numeric) ctx.fail(path, 'requires "value" or "above"/"below"');
  if (numeric && condition.unit === null) ctx.fail(`${path}.unit`, 'is required for numeric conditions');
  return condition;
}

/**
 * @param {string | null} type
 * @returns {string}
 */
function defaultIcon(type) {
  if (type === 'waste_tomorrow') return 'trash';
  if (type === 'upcoming_event') return 'clock';
  if (type === 'numeric_threshold') return 'bolt';
  return 'info';
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {{calendars: CalendarConfig[], sensors: SensorConfig[], alerts: AlertConfig[], actions: ActionConfig[]}} refsIn
 * @returns {Record<string, DisplayConfig>}
 */
function validateDisplays(ctx, raw, refsIn) {
  /** @type {Record<string, DisplayConfig>} */
  const out = {};
  if (!isObject(raw) || Object.keys(raw).length === 0) {
    ctx.fail('displays', 'must define at least one display profile');
    return out;
  }
  const ids = Object.keys(raw);
  if (ids.length > 20) ctx.fail('displays', 'must contain at most 20 profiles');
  const calendarIds = new Set(refsIn.calendars.map((c) => c.id));
  const sensorIds = new Set(refsIn.sensors.map((s) => s.id));
  const alertIds = new Set(refsIn.alerts.map((a) => a.id));
  const actionIds = new Set(refsIn.actions.map((a) => a.id));
  for (const id of ids.slice(0, 20)) {
    const path = `displays.${id}`;
    if (!ID_RE.test(id)) ctx.fail(path, 'display id must match [a-z0-9][a-z0-9_-]{0,31}');
    if (id === 'api' || id === 'assets') ctx.fail(path, `"${id}" is reserved`);
    const d = obj(ctx, raw[id], path, ['orientation', 'defaultMode', 'allowedModes', 'idleSeconds', 'theme', 'calendars', 'sensors', 'alerts', 'actions', 'night', 'cast', 'upcomingLimit', 'maxAlerts', 'actionsOverHttp']);
    const allowedModes = /** @type {DisplayConfig['allowedModes']} */ (
      d.allowedModes === undefined ? [...MODES] : refs(ctx, d.allowedModes, `${path}.allowedModes`, new Set(MODES), [], 3)
    );
    if (allowedModes.length === 0) ctx.fail(`${path}.allowedModes`, 'must contain at least one mode');
    const defaultMode = /** @type {DisplayConfig['defaultMode']} */ (str(ctx, d.defaultMode, `${path}.defaultMode`, { def: allowedModes[0] ?? 'month', oneOf: MODES }));
    if (!allowedModes.includes(defaultMode)) ctx.fail(`${path}.defaultMode`, 'must be one of allowedModes');
    let idleSeconds = 120;
    if (d.idleSeconds === 0) idleSeconds = 0;
    else idleSeconds = num(ctx, d.idleSeconds, `${path}.idleSeconds`, { min: 5, max: 86400, def: 120 });
    out[id] = {
      id,
      orientation: /** @type {DisplayConfig['orientation']} */ (str(ctx, d.orientation, `${path}.orientation`, { def: 'portrait', oneOf: ['portrait', 'landscape'] })),
      defaultMode,
      allowedModes,
      idleSeconds,
      theme: /** @type {DisplayConfig['theme']} */ (str(ctx, d.theme, `${path}.theme`, { def: 'dark', oneOf: ['dark', 'light'] })),
      calendars: refs(ctx, d.calendars, `${path}.calendars`, calendarIds, [...calendarIds], 20),
      sensors: refs(ctx, d.sensors, `${path}.sensors`, sensorIds, [], MAX_DISPLAY_SENSORS),
      alerts: refs(ctx, d.alerts, `${path}.alerts`, alertIds, [], 50),
      night: validateNight(ctx, d.night, `${path}.night`),
      cast: validateCast(ctx, d.cast, `${path}.cast`),
      upcomingLimit: num(ctx, d.upcomingLimit, `${path}.upcomingLimit`, { min: 1, max: 12, def: 5 }),
      actions: refs(ctx, d.actions, `${path}.actions`, actionIds, [], 8),
      actionsOverHttp: bool(ctx, d.actionsOverHttp, `${path}.actionsOverHttp`, false),
      maxAlerts: validateMaxAlerts(ctx, d.maxAlerts, `${path}.maxAlerts`),
    };
  }
  return out;
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {string} path
 * @returns {{start: string, end: string} | null}
 */
function validateNight(ctx, raw, path) {
  if (raw === undefined || raw === null) return null;
  const n = obj(ctx, raw, path, ['start', 'end']);
  const start = str(ctx, n.start, `${path}.start`) ?? '';
  const end = str(ctx, n.end, `${path}.end`) ?? '';
  const s = parseHhmm(start);
  const e = parseHhmm(end);
  if (s === null) ctx.fail(`${path}.start`, 'must be HH:MM');
  if (e === null) ctx.fail(`${path}.end`, 'must be HH:MM');
  if (s !== null && s === e) ctx.fail(path, 'start and end must differ');
  return { start, end };
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {string} path
 * @returns {{enabled: boolean, mediaPlayer: string | null}}
 */
function validateCast(ctx, raw, path) {
  const c = obj(ctx, raw, path, ['enabled', 'mediaPlayer']);
  const enabled = bool(ctx, c.enabled, `${path}.enabled`, false);
  const mediaPlayer = str(ctx, c.mediaPlayer, `${path}.mediaPlayer`, { def: null, re: /^media_player\.[a-z0-9_]{1,128}$/, reMsg: 'must be a media_player.* entity id' });
  if (enabled && !mediaPlayer) ctx.fail(`${path}.mediaPlayer`, 'is required when cast is enabled');
  return { enabled, mediaPlayer };
}

/**
 * @param {Ctx} ctx
 * @param {unknown} raw
 * @param {string} path
 * @returns {{standby: number, other: number}}
 */
function validateMaxAlerts(ctx, raw, path) {
  const m = obj(ctx, raw, path, ['standby', 'other']);
  return {
    standby: num(ctx, m.standby, `${path}.standby`, { min: 0, max: 2, def: 2 }),
    other: num(ctx, m.other, `${path}.other`, { min: 0, max: 5, def: 3 }),
  };
}

/**
 * Validates an already-migrated settings document.
 * @param {unknown} doc
 * @returns {{ok: true, value: Settings} | {ok: false, errors: ConfigError[]}}
 */
export function validateSettings(doc) {
  const ctx = new Ctx();
  const root = obj(ctx, doc, '$', ['version', 'server', 'homeAssistant', 'calendars', 'weather', 'sensors', 'alerts', 'actions', 'displays']);
  if (!isObject(doc)) return { ok: false, errors: ctx.errors };
  if (root.version !== SCHEMA_VERSION) ctx.fail('version', `must be ${SCHEMA_VERSION}`);
  const server = validateServer(ctx, root.server);
  const homeAssistant = validateHomeAssistant(ctx, root.homeAssistant);
  const calendars = validateCalendars(ctx, root.calendars);
  const sensors = validateSensors(ctx, root.sensors);
  const alerts = validateAlerts(ctx, root.alerts, calendars);
  let weather = null;
  if (root.weather !== undefined && root.weather !== null) {
    const w = obj(ctx, root.weather, 'weather', ['entity', 'forecastDays']);
    const entity = str(ctx, w.entity, 'weather.entity', { re: /^weather\.[a-z0-9_]{1,128}$/, reMsg: 'must be a weather.* entity id' });
    const forecastDays = num(ctx, w.forecastDays, 'weather.forecastDays', { min: 0, max: 5, def: 3 });
    weather = entity ? { entity, forecastDays } : null;
  }
  const actions = validateActions(ctx, root.actions);
  const displays = validateDisplays(ctx, root.displays, { calendars, sensors, alerts, actions });
  for (const d of Object.values(displays)) {
    // Cast profiles stay read-only (ACTIONS.md); writes need an enrolled device.
    if (d.cast.enabled && d.actions.length > 0) ctx.fail(`displays.${d.id}.actions`, 'cast profiles are read-only; remove actions or disable cast');
  }
  if (ctx.errors.length > 0) return { ok: false, errors: ctx.errors };
  return { ok: true, value: { version: SCHEMA_VERSION, server, homeAssistant, calendars, weather, sensors, alerts, actions, displays } };
}
