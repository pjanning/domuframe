/*
 * DomuFrame display client — core helpers.
 * ES5 only: var/function, XMLHttpRequest, no Promise/fetch/classList
 * (verified by scripts/check-legacy.js). Files are concatenated in the order
 * core, clock, view, app and served as one asset.
 */
var DF = window.DF || {};
window.DF = DF;

(function (DF) {
  'use strict';

  var body = document.body;
  DF.body = body;

  DF.byId = function (id) {
    return document.getElementById(id);
  };

  DF.data = function (name) {
    return body.getAttribute('data-' + name) || '';
  };

  DF.hasClass = function (el, name) {
    return (' ' + el.className + ' ').indexOf(' ' + name + ' ') >= 0;
  };

  DF.setClass = function (el, name, on) {
    var has = DF.hasClass(el, name);
    if (on && !has) {
      el.className = el.className ? el.className + ' ' + name : name;
    } else if (!on && has) {
      el.className = (' ' + el.className + ' ').replace(' ' + name + ' ', ' ').replace(/^\s+|\s+$/g, '');
    }
  };

  DF.on = function (el, type, fn) {
    el.addEventListener(type, fn, false);
  };

  DF.now = function () {
    return new Date().getTime();
  };

  DF.setText = function (el, text) {
    el.innerHTML = '';
    var p = document.createElement('p');
    p.className = 'emp';
    p.appendChild(document.createTextNode(text));
    el.appendChild(p);
  };

  /*
   * POST JSON with the custom request header the action API requires.
   * cb(error, status, data).
   */
  DF.postJson = function (url, body, cb) {
    var xhr = new XMLHttpRequest();
    var done = false;
    var timer = setTimeout(function () {
      if (done) return;
      done = true;
      xhr.abort();
      cb('timeout', 0, null);
    }, 20000);
    xhr.open('POST', url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('X-DomuFrame-Request', '1');
    xhr.onreadystatechange = function () {
      var data = null;
      if (xhr.readyState !== 4 || done) return;
      done = true;
      clearTimeout(timer);
      try {
        data = JSON.parse(xhr.responseText);
      } catch (e) {
        data = null;
      }
      cb(xhr.status >= 200 && xhr.status < 300 ? null : 'http', xhr.status, data);
    };
    xhr.send(JSON.stringify(body));
  };

  DF.store = {
    get: function (key) {
      try {
        return window.localStorage ? window.localStorage.getItem(key) : null;
      } catch (e) {
        return null;
      }
    },
    set: function (key, value) {
      try {
        if (window.localStorage) window.localStorage.setItem(key, value);
      } catch (e) {
        // Storage may be disabled in kiosk browsers; state then lives in memory only.
      }
    }
  };

  /*
   * GET JSON with optional If-None-Match. cb(error, status, data, xhr).
   * Returns a handle with abort(); an aborted request never calls back.
   */
  DF.getJson = function (url, etag, cb) {
    var xhr = new XMLHttpRequest();
    var done = false;
    var timer = setTimeout(function () {
      if (done) return;
      done = true;
      xhr.abort();
      cb('timeout', 0, null, xhr);
    }, 15000);
    xhr.open('GET', url, true);
    if (etag) xhr.setRequestHeader('If-None-Match', etag);
    xhr.onreadystatechange = function () {
      var data;
      if (xhr.readyState !== 4 || done) return;
      done = true;
      clearTimeout(timer);
      if (xhr.status === 304) {
        cb(null, 304, null, xhr);
      } else if (xhr.status === 200) {
        try {
          data = JSON.parse(xhr.responseText);
        } catch (e) {
          cb('parse', 200, null, xhr);
          return;
        }
        cb(null, 200, data, xhr);
      } else {
        cb('http', xhr.status, null, xhr);
      }
    };
    xhr.send(null);
    return {
      abort: function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        xhr.abort();
      }
    };
  };
}(DF));
