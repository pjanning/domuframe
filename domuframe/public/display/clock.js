/*
 * DomuFrame display client — clock.
 * The tablet's own clock is not trusted: time = device time + server skew,
 * shifted by the server-provided zone offset (no client Intl needed).
 * Updates once per minute, aligned to the minute boundary.
 */
(function (DF) {
  'use strict';

  var skew = 0;
  var tzo = parseInt(DF.data('tzo'), 10) || 0;
  var timer = null;
  var serverNow = parseInt(DF.data('now'), 10);

  if (!isNaN(serverNow)) skew = serverNow - DF.now();

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function text() {
    var d = new Date(DF.now() + skew + tzo * 60000);
    return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }

  function render() {
    var list = document.querySelectorAll('.clk');
    var value = text();
    var i;
    for (i = 0; i < list.length; i += 1) {
      if (list[i].textContent !== value) list[i].textContent = value;
    }
  }

  function tick() {
    var t = DF.now() + skew;
    render();
    timer = setTimeout(tick, 60000 - (t % 60000) + 50);
  }

  function start() {
    if (timer) clearTimeout(timer);
    tick();
  }

  DF.clock = {
    start: start,
    render: render,
    /* dateHeader: HTTP Date of a fresh response; offset: zone offset in minutes. */
    sync: function (dateHeader, offset) {
      var ms = dateHeader ? Date.parse(dateHeader) : NaN;
      var changed = false;
      if (!isNaN(ms)) {
        // Date has second precision; +500 ms halves the expected error.
        var next = ms + 500 - DF.now();
        if (Math.abs(next - skew) > 1500) changed = true;
        skew = next;
      }
      if (typeof offset === 'number' && offset !== tzo) {
        tzo = offset;
        changed = true;
      }
      if (changed) start();
    }
  };
}(DF));
