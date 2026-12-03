// Cast receiver page (ADR 0015), exercised against a fake receiver framework.
// Real device behaviour (idle timeout, cookies, touch) is a hardware spike.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parse } from 'acorn';
import { APP_ROOT } from '../helpers.js';

const RECEIVER = path.join(APP_ROOT, '..', 'cast', 'receiver');
const receiver = createRequire(import.meta.url)(path.join(RECEIVER, 'receiver.js'));

function element() {
  /** @type {Record<string, string>} */
  const attrs = {};
  return {
    attrs,
    textContent: '',
    setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = v; },
    removeAttribute: (/** @type {string} */ k) => { delete attrs[k]; },
  };
}

function fakeCast() {
  /** @type {any[]} */ const sent = [];
  /** @type {any[]} */ const loads = [];
  /** @type {any} */ let listener = null;
  /** @type {any} */ let started = null;
  const context = {
    getPlayerManager: () => ({ load: (/** @type {any} */ r) => loads.push(r) }),
    addCustomMessageListener: (/** @type {string} */ ns, /** @type {any} */ fn) => { assert.equal(ns, receiver.NAMESPACE); listener = fn; },
    sendCustomMessage: (/** @type {string} */ ns, /** @type {string} */ id, /** @type {any} */ data) => sent.push({ ns, id, data }),
    start: (/** @type {any} */ o) => { started = o; },
  };
  function Ctor() {}
  const cast = {
    framework: {
      CastReceiverContext: { getInstance: () => context },
      CastReceiverOptions: Ctor,
      messages: { LoadRequestData: Ctor, MediaInformation: Ctor },
    },
  };
  const els = { frame: element(), status: element(), message: element() };
  els.frame.attrs.hidden = '';
  const doc = { getElementById: (/** @type {'frame'|'status'|'message'} */ id) => els[id] };
  /** @type {any[]} */ const timers = [];
  const env = {
    location: { href: 'https://example.github.io/domuframe/receiver/?x=1' },
    setTimeout: (/** @type {any} */ fn, /** @type {number} */ ms) => { timers.push(ms); return timers.length; },
    clearTimeout: () => {},
  };
  receiver.start(cast, doc, env);
  return { sent, loads, els, timers, started: () => started, send: (/** @type {any} */ data) => listener({ senderId: 's1', data }) };
}

test('receiver scripts are ES5 and the page loads only the Google SDK externally', () => {
  parse(readFileSync(path.join(RECEIVER, 'receiver.js'), 'utf8'), { ecmaVersion: 5 });
  const html = readFileSync(path.join(RECEIVER, 'index.html'), 'utf8');
  const external = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(external, ['https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js']);
  assert.doesNotMatch(html, /<script>(?!<\/script>)|style="/, 'no inline scripts or styles');
});

test('only plain https URLs are accepted', () => {
  for (const ok of ['https://frame.example.org/display/flur', 'https://a.example:8443/display/x?cast=1']) {
    assert.equal(receiver.isAllowedUrl(ok), true, ok);
  }
  for (const bad of ['http://192.168.1.2:8090/display/flur', 'javascript:alert(1)', 'https://user:pw@example.org/',
    'https://example.org/a b', 'https://example.org/\n', '', 42, null, `https://example.org/${'a'.repeat(2100)}`]) {
    assert.equal(receiver.isAllowedUrl(bad), false, String(bad).slice(0, 40));
  }
});

test('receiver starts without idle timeout and shows a valid URL with keep-alive', () => {
  const r = fakeCast();
  assert.equal(r.started().disableIdleTimeout, true);
  assert.equal(r.started().touchScreenOptimizedApp, true);
  assert.equal(r.started().customNamespaces[receiver.NAMESPACE], 'JSON');

  r.send({ type: 'ping' });
  assert.deepEqual(r.sent.pop().data, { type: 'status', state: 'waiting' });

  r.send({ type: 'show', url: 'https://frame.example.org/display/flur' });
  assert.equal(r.els.frame.attrs.src, 'https://frame.example.org/display/flur');
  assert.equal(r.els.frame.attrs.hidden, undefined);
  assert.equal(r.els.status.attrs.hidden, '');
  assert.deepEqual(r.sent.pop().data, { type: 'status', state: 'showing', url: 'https://frame.example.org/display/flur' });
  assert.equal(r.loads.length, 1);
  assert.equal(r.loads[0].media.contentId, 'https://example.github.io/domuframe/receiver/keepalive.png');
  assert.deepEqual(r.timers, [9 * 60 * 1000]);
});

test('invalid URLs are rejected and never replace the current page', () => {
  const r = fakeCast();
  r.send({ type: 'show', url: 'http://192.168.1.2:8090/display/flur' });
  assert.deepEqual(r.sent.pop().data, { type: 'status', state: 'rejected' });
  assert.equal(r.els.frame.attrs.src, undefined);
  assert.match(r.els.message.textContent, /https only/);

  r.send({ type: 'show', url: 'https://frame.example.org/display/flur' });
  r.send({ type: 'show', url: 'javascript:alert(1)' });
  assert.deepEqual(r.sent.pop().data, { type: 'status', state: 'rejected' });
  assert.equal(r.els.frame.attrs.src, 'https://frame.example.org/display/flur');

  r.send('not an object');
  r.send({ type: 'unknown' });
  assert.equal(r.sent.length, 1, 'no replies to unknown messages');
});
