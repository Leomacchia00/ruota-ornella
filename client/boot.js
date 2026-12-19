'use strict';

(function () {
  var scripts = [
    './board-engine.js',
    './client/board-flips.js',
    './client/wheel-motion.js',
    './client/sfx.js',
    './wheel-rules.js',
    './client/session-client.js',
    './client/tv-remote.js',
    './client/game-client.js'
  ];
  var failed = false;

  function appElement() { return document.getElementById('app') || document.body; }

  function showError(message) {
    if (failed) return;
    failed = true;
    appElement().innerHTML = '<main style="padding:24px;font-family:Arial,sans-serif;background:#142338;color:#f5f1e5;min-height:100vh">' +
      '<h1 style="color:#d4b36b">Browser non compatibile</h1><p>' + message + '</p>' +
      '<p><a style="color:#d4b36b" href="/diagnostic.html">Apri la diagnostica del browser</a></p>' +
      '<p><a style="color:#d4b36b" href="/tv-legacy.html#tv">Prova la versione TV legacy</a></p></main>';
  }

  function hasModernApis() {
    return typeof window.Promise === 'function' &&
      typeof window.Map === 'function' && typeof window.Set === 'function' &&
      typeof Object.assign === 'function' && typeof Object.values === 'function' &&
      !!(Array.prototype && Array.prototype.includes) &&
      !!(String.prototype && String.prototype.padStart) &&
      !!(window.Element && Element.prototype && Element.prototype.closest) &&
      typeof window.requestAnimationFrame === 'function';
  }

  function loadScript(index) {
    if (index >= scripts.length) return;
    var script = document.createElement('script');
    script.src = scripts[index];
    script.async = false;
    script.onload = function () { loadScript(index + 1); };
    script.onerror = function () {
      if (window.location.hash === '#tv') window.location.replace('/tv-legacy.html#tv');
      else showError('Impossibile caricare il client. Apri la diagnostica per verificare il browser.');
    };
    document.body.appendChild(script);
  }

  window.onerror = function (message) {
    if (!failed) showError('Errore JavaScript: ' + message + '. Apri la diagnostica per conoscere le capacità del browser.');
  };

  if (!hasModernApis()) {
    if (window.location.hash === '#tv' || window.location.hash === '') {
      window.location.replace('/tv-legacy.html' + (window.location.hash === '#tv' ? '#tv' : ''));
    } else {
      showError('Questo browser non supporta alcune funzioni richieste dal client moderno.');
    }
    return;
  }
  loadScript(0);
}());
