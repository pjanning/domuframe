/*
 * DomuFrame display client — state, navigation, standby and gestures.
 * Mode switches are local class changes on <body> (all regions are already
 * rendered), so they need no network round trip.
 */
(function (DF) {
  'use strict';

  var body = DF.body;
  var MODES = ['month', 'week', 'standby'];
  var ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
  var allowedModes = DF.data('modes').split(',');
  var idleMs = (parseInt(DF.data('idle'), 10) || 0) * 1000;
  var storeKey = 'domuframe.hidden.' + DF.data('display');
  var idleTimer = null;
  var touchX = null;
  var touchY = null;

  var nav = {
    mprev: DF.data('mprev'), mnext: DF.data('mnext'), mcur: DF.data('mcur'),
    wprev: DF.data('wprev'), wnext: DF.data('wnext'), wcur: DF.data('wcur')
  };

  var state = {
    mode: DF.data('mode'),
    lastCal: DF.data('mode') === 'standby' ? (DF.data('fallback') || null) : DF.data('mode'),
    month: DF.data('month'),
    week: DF.data('week'),
    day: null,
    hidden: []
  };

  function allowed(mode) {
    var i;
    for (i = 0; i < allowedModes.length; i += 1) {
      if (allowedModes[i] === mode) return true;
    }
    return false;
  }

  DF.viewUrl = function () {
    var url = DF.data('api') + '?month=' + state.month + '&week=' + state.week;
    if (state.day) url += '&day=' + state.day;
    if (state.hidden.length) url += '&hide=' + encodeURIComponent(state.hidden.join(','));
    return url;
  };

  function updateNavButtons() {
    var buttons = document.querySelectorAll('[data-act=prev],[data-act=next]');
    var i;
    var btn;
    var target;
    var isPrev;
    for (i = 0; i < buttons.length; i += 1) {
      btn = buttons[i];
      isPrev = btn.getAttribute('data-act') === 'prev';
      if (state.mode === 'week') target = isPrev ? nav.wprev : nav.wnext;
      else target = isPrev ? nav.mprev : nav.mnext;
      btn.disabled = !target;
      btn.setAttribute('aria-label', DF.data('l-' + (isPrev ? 'p' : 'n') + (state.mode === 'week' ? 'w' : 'm')));
    }
  }

  DF.onNav = function (next) {
    nav = next;
    if (next.month) state.month = next.month;
    if (next.week) state.week = next.week;
    updateNavButtons();
  };

  function resetIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    if (idleMs > 0 && state.mode !== 'standby' && allowed('standby')) {
      idleTimer = setTimeout(function () {
        idleTimer = null;
        closeDay();
        setMode('standby');
      }, idleMs);
    }
  }

  function setMode(mode) {
    var i;
    var buttons;
    if (!allowed(mode)) return;
    state.mode = mode;
    if (mode !== 'standby') state.lastCal = mode;
    for (i = 0; i < MODES.length; i += 1) DF.setClass(body, 'mode-' + MODES[i], MODES[i] === mode);
    buttons = document.querySelectorAll('[data-act=mode]');
    for (i = 0; i < buttons.length; i += 1) {
      buttons[i].setAttribute('aria-pressed', buttons[i].getAttribute('data-v') === mode ? 'true' : 'false');
    }
    if (mode === 'standby') closeDay();
    updateNavButtons();
    resetIdle();
  }

  function go(direction) {
    var target;
    if (state.mode === 'month') {
      target = direction === 'prev' ? nav.mprev : direction === 'next' ? nav.mnext : nav.mcur;
      if (!target || target === state.month) return;
      state.month = target;
    } else if (state.mode === 'week') {
      target = direction === 'prev' ? nav.wprev : direction === 'next' ? nav.wnext : nav.wcur;
      if (!target || target === state.week) return;
      state.week = target;
    } else {
      return;
    }
    DF.view.request();
  }

  function openDay(day) {
    var region = DF.byId('r-day');
    state.day = day;
    region.setAttribute('data-h', '');
    DF.setText(region, DF.data('l-loading'));
    DF.setClass(body, 'ov-open', true);
    DF.view.request(function (ok) {
      if (!ok && state.day === day) DF.setText(region, DF.data('l-error'));
    });
  }

  function closeDay() {
    if (!state.day) return;
    state.day = null;
    DF.setClass(body, 'ov-open', false);
  }

  function toggleCalendar(id) {
    var list = [];
    var found = false;
    var i;
    if (!ID_RE.test(id)) return;
    for (i = 0; i < state.hidden.length; i += 1) {
      if (state.hidden[i] === id) found = true;
      else list.push(state.hidden[i]);
    }
    if (!found) list.push(id);
    state.hidden = list;
    DF.store.set(storeKey, list.join(','));
    DF.view.request();
  }

  function wake() {
    var target = state.lastCal || DF.data('fallback');
    if (target && allowed(target)) setMode(target);
  }

  DF.setMode = setMode;

  function handle(action, value, el) {
    if (action === 'mode') setMode(value);
    else if (action === 'action') DF.actions.run(el);
    else if (action === 'cf-yes') DF.actions.confirm(true);
    else if (action === 'cf-no') DF.actions.confirm(false);
    else if (action === 'prev' || action === 'next' || action === 'today') go(action);
    else if (action === 'day' && state.mode !== 'standby') openDay(value);
    else if (action === 'close') closeDay();
    else if (action === 'cal') toggleCalendar(value);
    else if (action === 'wake') wake();
    // 'stop' swallows clicks inside the overlay panel.
  }

  DF.on(document, 'click', function (ev) {
    var el = ev.target;
    var action;
    while (el && el !== document) {
      action = el.getAttribute ? el.getAttribute('data-act') : null;
      if (action) {
        handle(action, el.getAttribute('data-v'), el);
        return;
      }
      el = el.parentNode;
    }
  });

  DF.on(document, 'keydown', function (ev) {
    var key = ev.keyCode;
    resetIdle();
    if (key === 27) closeDay();
    else if (state.day) return;
    else if (key === 37) go('prev');
    else if (key === 39) go('next');
  });

  DF.on(document, 'mousedown', resetIdle);

  DF.on(document, 'touchstart', function (ev) {
    resetIdle();
    if (ev.touches && ev.touches.length === 1) {
      touchX = ev.touches[0].clientX;
      touchY = ev.touches[0].clientY;
    } else {
      touchX = null;
    }
  });

  DF.on(document, 'touchend', function (ev) {
    var t;
    var dx;
    var dy;
    if (touchX === null || !ev.changedTouches || !ev.changedTouches.length) return;
    t = ev.changedTouches[0];
    dx = t.clientX - touchX;
    dy = t.clientY - touchY;
    touchX = null;
    // Swipe is a supplement to the visible buttons, never the only control.
    if (state.mode !== 'standby' && !state.day && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) {
      go(dx < 0 ? 'next' : 'prev');
    }
  });

  (function init() {
    var stored = DF.store.get(storeKey);
    var parts = stored ? stored.split(',') : [];
    var i;
    for (i = 0; i < parts.length; i += 1) {
      if (ID_RE.test(parts[i])) state.hidden.push(parts[i]);
    }
    DF.clock.start();
    updateNavButtons();
    resetIdle();
    if (state.hidden.length) DF.view.request();
    else DF.view.schedule();
  }());
}(DF));
