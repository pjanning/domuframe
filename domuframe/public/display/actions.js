/*
 * DomuFrame display client — action buttons (ACTIONS.md).
 * Sends only the action ID, a random request ID (replay suppression) and,
 * for toggles, the desired state. Confirmation uses a one-time server
 * challenge. Feedback reflects the HTTP outcome; the real state comes from
 * the next data refresh, never from an optimistic guess.
 */
(function (DF) {
  'use strict';

  var pendingConfirm = null;

  function requestId() {
    var s = '';
    while (s.length < 24) s += Math.random().toString(36).slice(2);
    return s.slice(0, 24);
  }

  function actionUrl(id, suffix) {
    return DF.data('aapi') + encodeURIComponent(id) + (suffix || '');
  }

  function feedback(btn, name) {
    DF.setClass(btn, 'pending', false);
    DF.setClass(btn, name, true);
    setTimeout(function () {
      DF.setClass(btn, name, false);
    }, 2500);
  }

  function send(btn, id, desired, challenge) {
    var body = { requestId: requestId() };
    if (desired !== null) body.desired = desired;
    if (challenge) body.challenge = challenge;
    DF.setClass(btn, 'pending', true);
    btn.disabled = true;
    DF.postJson(actionUrl(id, ''), body, function (err, status) {
      btn.disabled = false;
      if (status === 401) {
        window.location.reload();
        return;
      }
      feedback(btn, status === 202 || status === 200 ? 'ok' : 'err');
      // Show the state reported by Home Assistant, not a guess.
      setTimeout(function () {
        DF.view.request();
      }, 1500);
    });
  }

  function openConfirm(btn, id, desired) {
    DF.setClass(btn, 'pending', true);
    DF.postJson(actionUrl(id, '/challenge'), {}, function (err, status, data) {
      var text = DF.byId('cf-t');
      DF.setClass(btn, 'pending', false);
      if (status !== 200 || !data || !data.challenge) {
        feedback(btn, 'err');
        return;
      }
      pendingConfirm = { btn: btn, id: id, desired: desired, challenge: data.challenge };
      if (text) {
        text.innerHTML = '';
        text.appendChild(document.createTextNode(DF.data('l-confirm').replace('{label}', btn.textContent)));
      }
      DF.setClass(DF.body, 'cf-open', true);
    });
  }

  DF.actions = {
    run: function (btn) {
      var type = btn.getAttribute('data-type');
      var id = btn.getAttribute('data-v');
      var desired = null;
      if (type === 'navigation') {
        DF.setMode(btn.getAttribute('data-target'));
        return;
      }
      if (type === 'toggle') desired = btn.getAttribute('aria-pressed') !== 'true';
      if (btn.getAttribute('data-confirm') === '1') openConfirm(btn, id, desired);
      else send(btn, id, desired, null);
    },
    confirm: function (yes) {
      var p = pendingConfirm;
      pendingConfirm = null;
      DF.setClass(DF.body, 'cf-open', false);
      if (yes && p) send(p.btn, p.id, p.desired, p.challenge);
    }
  };
}(DF));
