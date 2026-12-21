'use strict';

(function (root) {
  function createSessionClient(options) {
    options = options || {};
    var fetchImpl = options.fetchImpl || (typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
    var EventSourceImpl = options.EventSourceImpl === undefined ? root.EventSource : options.EventSourceImpl;
    var setIntervalImpl = options.setIntervalImpl || root.setInterval.bind(root);
    var clearIntervalImpl = options.clearIntervalImpl || root.clearInterval.bind(root);
    var source = null;
    var pollTimer = null;
    var sequence = 0;

    function idFactory() {
      if (typeof options.idFactory === 'function') return options.idFactory();
      if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
      sequence++;
      return 'cmd-' + Date.now().toString(36) + '-' + sequence.toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    }

    function xhrRequest(url, method, body) {
      return new Promise(function (resolve, reject) {
        var XHR = options.xhrImpl || root.XMLHttpRequest;
        if (typeof XHR !== 'function') {
          reject(new Error('Questo browser non supporta fetch né XMLHttpRequest'));
          return;
        }
        var xhr = new XHR();
        xhr.open(method, url, true);
        xhr.withCredentials = true;
        if (body !== undefined) xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.onload = function () {
          var result = {};
          try { result = JSON.parse(xhr.responseText || '{}'); } catch (error) {}
          resolve({
            ok: xhr.status >= 200 && xhr.status < 300,
            status: xhr.status,
            json: function () { return Promise.resolve(result); }
          });
        };
        xhr.onerror = function () { reject(new Error('Richiesta di rete non riuscita')); };
        xhr.send(body === undefined ? null : JSON.stringify(body));
      });
    }

    function request(url, method, body) {
      var pending = fetchImpl ? fetchImpl(url, {
        method: method,
        credentials: 'same-origin',
        headers: body === undefined ? undefined : {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)
      }) : xhrRequest(url, method, body);
      return Promise.resolve(pending).then(function (response) {
        return Promise.resolve().then(function () { return response.json(); }).catch(function () { return {}; }).then(function (result) {
          if (response.status === 401 && url === '/api/session') return null;
          if (!response.ok) {
            var error = new Error(result.error || ('Request failed (' + response.status + ')'));
            error.status = response.status;
            throw error;
          }
          return result;
        });
      });
    }

    function connect(onSnapshot, onStatus, onReset) {
      var resetHandled = false;
      function handleReset() {
        if (resetHandled) return;
        resetHandled = true;
        if (typeof onReset === 'function') onReset();
        else if (typeof onStatus === 'function') onStatus(false, 'Session reset');
      }
      if (typeof EventSourceImpl === 'function') {
        if (source) source.close();
        source = new EventSourceImpl('/api/events');
        source.addEventListener('session-reset', handleReset);
        source.addEventListener('snapshot', function (event) {
          try { onSnapshot(JSON.parse(event.data)); }
          catch (error) { if (typeof onStatus === 'function') onStatus(false, 'Invalid server snapshot'); }
        });
        source.onopen = function () { if (typeof onStatus === 'function') onStatus(true, 'Connected'); };
        source.onerror = function () {
          if (resetHandled) return;
          request('/api/session', 'GET').then(function (session) {
            if (session === null) handleReset();
            else if (typeof onStatus === 'function') onStatus(false, 'Reconnecting');
          }).catch(function () {
            if (!resetHandled && typeof onStatus === 'function') onStatus(false, 'Reconnecting');
          });
        };
        return function close() {
          resetHandled = true;
          if (source) source.close();
          source = null;
        };
      }

      var stopped = false;
      var inFlight = false;
      function poll() {
        if (stopped || inFlight) return;
        inFlight = true;
        request('/api/snapshot', 'GET').then(function (snapshot) {
          if (stopped) return;
          onSnapshot(snapshot);
          if (typeof onStatus === 'function') onStatus(true, 'Connected');
        }).catch(function (error) {
          if (error.status === 401) {
            stopped = true;
            if (pollTimer !== null) clearIntervalImpl(pollTimer);
            pollTimer = null;
            handleReset();
          } else if (!stopped && typeof onStatus === 'function') onStatus(false, error.message || 'Reconnecting');
        }).then(function () { inFlight = false; });
      }
      poll();
      pollTimer = setIntervalImpl(poll, options.pollInterval || 1000);
      return function close() {
        stopped = true;
        resetHandled = true;
        if (pollTimer !== null) clearIntervalImpl(pollTimer);
        pollTimer = null;
      };
    }

    function identifyOrClaim(role) {
      if (role !== 'regia' && role !== 'tv') return Promise.reject(new Error('Invalid session role'));
      return request('/api/session/open', 'POST', {role: role});
    }

    function close() {
      if (source) source.close();
      source = null;
      if (pollTimer !== null) clearIntervalImpl(pollTimer);
      pollTimer = null;
    }

    return Object.freeze({
      identify: function () { return request('/api/session', 'GET'); },
      identifyOrClaim: identifyOrClaim,
      claimRegia: function () { return request('/api/session/claim', 'POST', {}); },
      joinTv: function () { return request('/api/session/join-tv', 'POST', {}); },
      connect: connect,
      command: function (command, payload) {
        payload = payload || {};
        return request('/api/commands', 'POST', Object.assign({}, payload, {command: command, commandId: idFactory()}));
      },
      close: close
    });
  }

  root.RuotaSessionClient = Object.freeze({createSessionClient: createSessionClient});
  if (typeof module !== 'undefined' && module.exports) module.exports = root.RuotaSessionClient;
})(typeof window !== 'undefined' ? window : globalThis);
