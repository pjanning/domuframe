/*
 * DomuFrame Cast receiver (ADR 0015). Static page published on GitHub Pages
 * and registered as a Google Cast Web Receiver app.
 *
 * Protocol on the custom namespace (JSON):
 *   sender  -> receiver  { "type": "show", "url": "https://…" }
 *   sender  -> receiver  { "type": "ping" }
 *   receiver -> sender   { "type": "status", "state": "waiting" | "showing", "url"?: string }
 *                        { "type": "status", "state": "rejected" }  (invalid URL; current page stays)
 * Only https: URLs are shown. The page stores nothing and sends no data
 * anywhere except replies to the connected sender.
 *
 * ES5 on purpose: older smart displays (e.g. Lenovo, no updates since 2023).
 */
(function (root) {
  'use strict';

  var NAMESPACE = 'urn:x-cast:io.github.pjanning.domuframe';
  var MAX_URL_LENGTH = 2048;
  // Nest Hub ends idle receivers after about 10 minutes; replaying a tiny
  // image through the media player keeps the session active.
  var KEEPALIVE_MS = 9 * 60 * 1000;
  var KEEPALIVE_IMAGE = 'keepalive.png';

  /**
   * @param {unknown} value
   * @returns {boolean}
   */
  function isAllowedUrl(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_URL_LENGTH) return false;
    // https, a host, no credentials, no whitespace or control characters.
    return /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[^\s\u0000-\u001f\u007f]*)?$/.test(value);
  }

  /**
   * @param {any} cast the Cast receiver framework namespace (window.cast)
   * @param {Document} doc
   * @param {{ setTimeout: Function, clearTimeout: Function, location: { href: string } }} env
   */
  function start(cast, doc, env) {
    var framework = cast.framework;
    var context = framework.CastReceiverContext.getInstance();
    var playerManager = context.getPlayerManager();
    var frame = doc.getElementById('frame');
    var status = doc.getElementById('status');
    var message = doc.getElementById('message');
    var state = { current: 'waiting', url: '', timer: null };

    function reply(senderId) {
      var payload = { type: 'status', state: state.current };
      if (state.url) payload.url = state.url;
      if (senderId) context.sendCustomMessage(NAMESPACE, senderId, payload);
    }

    function show(url) {
      if (!isAllowedUrl(url)) {
        if (!state.url) message.textContent = 'Display address rejected (https only).';
        return false;
      }
      if (url !== state.url) {
        frame.setAttribute('src', url);
        state.url = url;
      }
      frame.removeAttribute('hidden');
      status.setAttribute('hidden', '');
      state.current = 'showing';
      return true;
    }

    function keepAlive() {
      var request = new framework.messages.LoadRequestData();
      request.autoplay = true;
      request.media = new framework.messages.MediaInformation();
      request.media.contentId = env.location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '') + KEEPALIVE_IMAGE;
      request.media.contentType = 'image/png';
      request.media.streamType = 'NONE';
      request.requestId = 0;
      playerManager.load(request);
      if (state.timer) env.clearTimeout(state.timer);
      state.timer = env.setTimeout(keepAlive, KEEPALIVE_MS);
    }

    context.addCustomMessageListener(NAMESPACE, function (event) {
      var data = event && event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'show') {
        if (show(data.url)) {
          keepAlive();
          reply(event.senderId);
        } else {
          context.sendCustomMessage(NAMESPACE, event.senderId, { type: 'status', state: 'rejected' });
        }
      } else if (data.type === 'ping') {
        reply(event.senderId);
      }
    });

    var options = new framework.CastReceiverOptions();
    options.disableIdleTimeout = true;
    options.touchScreenOptimizedApp = true;
    options.customNamespaces = {};
    options.customNamespaces[NAMESPACE] = 'JSON';
    context.start(options);
    return { show: show, state: state };
  }

  var api = { NAMESPACE: NAMESPACE, isAllowedUrl: isAllowedUrl, start: start };
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else if (root && root.cast && root.cast.framework) {
    start(root.cast, root.document, root);
  }
})(typeof window === 'undefined' ? null : window);
