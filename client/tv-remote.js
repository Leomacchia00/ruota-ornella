'use strict';

(function (root) {
  const ACTIVATION_KEYS = new Set(['Enter', ' ', 'NumpadEnter', 'Select', 'Accept', 'Go']);

  function isSpinActivation(event) {
    if (!event || event.repeat) return false;
    return ACTIVATION_KEYS.has(event.key) || event.keyCode === 13 || event.keyCode === 32;
  }

  function routeRemoteSpin(event, button, activeElement, trigger) {
    if (!isSpinActivation(event) || !button || button.disabled) return false;
    if (event.target && typeof event.target.matches === 'function' && event.target.matches('input,textarea,select')) return false;
    const nativeButtonKey = ['Enter', ' ', 'NumpadEnter'].includes(event.key) || [13, 32].includes(event.keyCode);
    if (activeElement === button && nativeButtonKey) return false;
    event.preventDefault();
    trigger();
    return true;
  }

  const api = Object.freeze({isSpinActivation: isSpinActivation, routeRemoteSpin: routeRemoteSpin});
  root.RuotaTvRemote = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
