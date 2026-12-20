'use strict';

(function () {
  function text(id, value) { document.getElementById(id).textContent = value; }
  function feature(name, supported) {
    var item = document.createElement('li');
    item.className = supported ? 'ok' : 'no';
    item.textContent = name + ': ' + (supported ? 'supportato' : 'non supportato');
    document.getElementById('features').appendChild(item);
  }
  try {
    text('ua', navigator.userAgent || 'non disponibile');
    text('platform', navigator.platform || 'non disponibile');
    text('language', navigator.language || navigator.userLanguage || 'non disponibile');
    text('screen', window.screen ? (window.screen.width + ' × ' + window.screen.height) : 'non disponibile');
    document.getElementById('features').innerHTML = '';
    feature('Promise', typeof window.Promise === 'function');
    feature('fetch', typeof window.fetch === 'function');
    feature('XMLHttpRequest', typeof window.XMLHttpRequest === 'function');
    feature('EventSource (SSE)', typeof window.EventSource === 'function');
    feature('Set', typeof window.Set === 'function');
    feature('Map', typeof window.Map === 'function');
    feature('Object.assign', typeof Object.assign === 'function');
    feature('Object.values', typeof Object.values === 'function');
    feature('Array.includes', !!(Array.prototype && Array.prototype.includes));
    feature('String.padStart', !!(String.prototype && String.prototype.padStart));
    feature('Element.closest', !!(window.Element && Element.prototype && Element.prototype.closest));
    feature('requestAnimationFrame', typeof window.requestAnimationFrame === 'function');
    feature('HTMLAudio (effetti sonori)', typeof window.Audio === 'function' || Boolean(window.HTMLAudioElement));
    feature('Web Audio (opzionale, non richiesto)', typeof window.AudioContext === 'function' || typeof window.webkitAudioContext === 'function');
    feature('CSS custom properties', !!(window.CSS && CSS.supports && CSS.supports('color', 'var(--test)')));
    feature('CSS grid', !!(window.CSS && CSS.supports && CSS.supports('display', 'grid')));
    feature('conic-gradient', !!(window.CSS && CSS.supports && CSS.supports('background', 'conic-gradient(red, blue)')));
    feature('container query units (cqw)', !!(window.CSS && CSS.supports && CSS.supports('width', '1cqw')));
  } catch (error) {
    text('error', 'Errore durante la diagnostica: ' + error.message);
  }
}());
