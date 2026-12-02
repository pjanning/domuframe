/*
 * DomuFrame display client — diagnostics overlay (?diag=1), for the
 * hardware compatibility matrix (ROADMAP M1/M5). Shows browser/WebView,
 * viewport, load timing and feature support, and measures mode switches.
 * Everything stays on the device; nothing is sent to the server.
 */
(function (DF) {
  'use strict';

  if (DF.data('diag') !== '1') return;

  var box = document.createElement('div');
  var out = document.createElement('pre');
  var run = document.createElement('button');
  var lines = [];

  function add(label, value) {
    lines.push(label + ': ' + value);
    out.innerHTML = '';
    out.appendChild(document.createTextNode(lines.join('\n')));
  }

  function loadTime() {
    var t = window.performance && window.performance.timing;
    if (!t || !t.navigationStart) return 'n/a (no Navigation Timing)';
    var dcl = t.domContentLoadedEventEnd ? t.domContentLoadedEventEnd - t.navigationStart : -1;
    var load = t.loadEventEnd ? t.loadEventEnd - t.navigationStart : -1;
    return 'DOMContentLoaded ' + dcl + ' ms, load ' + (load >= 0 ? load + ' ms' : 'pending');
  }

  function storageWorks() {
    try {
      window.localStorage.setItem('domuframe.diag', '1');
      var ok = window.localStorage.getItem('domuframe.diag') === '1';
      window.localStorage.removeItem('domuframe.diag');
      return ok ? 'y' : 'n';
    } catch (e) {
      return 'n';
    }
  }

  function features() {
    var el = document.createElement('div');
    var list = [];
    list.push('flex:' + (('flex' in el.style) || ('webkitFlex' in el.style) ? 'y' : 'n'));
    list.push('grid:' + ('grid' in el.style ? 'y' : 'n'));
    list.push('cssVars:' + (window.CSS && window.CSS.supports && window.CSS.supports('--a', '0') ? 'y' : 'n'));
    list.push('promise:' + (typeof window.Promise === 'function' ? 'y' : 'n'));
    list.push('fetch:' + (typeof window.fetch === 'function' ? 'y' : 'n'));
    list.push('touch:' + ('ontouchstart' in window ? 'y' : 'n'));
    list.push('localStorage:' + storageWorks());
    return list.join(' ');
  }

  function measure() {
    var modes = ['week', 'month'];
    var times = [];
    var i;
    var t0;
    for (i = 0; i < 20; i += 1) {
      t0 = new Date().getTime();
      DF.setMode(modes[i % 2]);
      // Force layout so the measurement includes style recalculation.
      void document.body.offsetHeight;
      times.push(new Date().getTime() - t0);
    }
    times.sort(function (a, b) { return a - b; });
    add('Mode switch (20x)', 'median ' + times[10] + ' ms, p95 ' + times[18] + ' ms, max ' + times[19] + ' ms');
  }

  box.className = 'diag';
  run.className = 'btn';
  run.appendChild(document.createTextNode('Measure mode switch'));
  box.appendChild(out);
  box.appendChild(run);
  document.body.appendChild(box);
  DF.on(run, 'click', function (ev) {
    ev.stopPropagation();
    measure();
  });

  add('User agent', navigator.userAgent);
  add('Viewport', window.innerWidth + 'x' + window.innerHeight + ' CSS px, DPR ' + (window.devicePixelRatio || 1) + ', screen ' + screen.width + 'x' + screen.height);
  add('Features', features());
  setTimeout(function () {
    add('Load', loadTime());
  }, 1500);
}(DF));
