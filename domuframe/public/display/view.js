/*
 * DomuFrame display client — data refresh.
 * Polls the view endpoint (default every 30 s) with ETag/304, replaces only
 * regions whose hash changed, keeps the last view on network errors and
 * backs off (30 s → 60 s → 120 s → 300 s) with a visible indicator.
 */
(function (DF) {
  'use strict';

  var etag = null;
  var etagUrl = null;
  var pending = null;
  var pollTimer = null;
  var failures = 0;
  var pollMs = (parseInt(DF.data('poll'), 10) || 30) * 1000;
  var BACKOFF = [1, 2, 4, 10];

  function setOffline(on) {
    var net = DF.byId('net');
    if (on && net && !net.firstChild) net.appendChild(document.createTextNode(DF.data('l-offline')));
    DF.setClass(DF.body, 'offline', on);
  }

  function apply(data) {
    var regions = data.regions || {};
    var key;
    var el;
    var region;
    for (key in regions) {
      if (!Object.prototype.hasOwnProperty.call(regions, key)) continue;
      el = DF.byId('r-' + key);
      region = regions[key];
      if (el && el.getAttribute('data-h') !== region.h) {
        // Server-rendered and escaped HTML (views/display.js).
        el.innerHTML = region.html;
        el.setAttribute('data-h', region.h);
      }
    }
    DF.setClass(DF.body, 'night', !!data.night);
    if (data.nav && DF.onNav) DF.onNav(data.nav);
    DF.clock.sync(null, data.tzo);
    DF.clock.render();
  }

  function schedule() {
    var factor = BACKOFF[Math.min(failures, BACKOFF.length - 1)];
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = setTimeout(function () {
      pollTimer = null;
      DF.view.request();
    }, failures ? Math.min(pollMs * factor, 300000) : pollMs);
  }

  DF.view = {
    /*
     * Loads the current state's view. Navigation requests abort a pending
     * one; any completion reschedules the next poll.
     */
    request: function (onDone) {
      var url = DF.viewUrl();
      if (pending) pending.abort();
      pending = DF.getJson(url, url === etagUrl ? etag : null, function (err, status, data, xhr) {
        pending = null;
        // Revoked or wrong device: reload to show the enrolment page.
        if (status === 401 || status === 403) {
          window.location.reload();
          return;
        }
        if (err) {
          failures += 1;
          setOffline(true);
          if (onDone) onDone(false);
        } else {
          failures = 0;
          setOffline(false);
          DF.clock.sync(xhr.getResponseHeader('Date'));
          if (status === 200 && data) {
            apply(data);
            etag = xhr.getResponseHeader('ETag');
            etagUrl = url;
          }
          if (onDone) onDone(true);
        }
        schedule();
      });
    },
    schedule: schedule
  };
}(DF));
