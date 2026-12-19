'use strict';

(function (root) {
  var VOLUME = 0.22;

  function createSfx(options) {
    var opts = options || {};
    var context = null;
    var master = null;
    var enabled = opts.enabled !== false;
    var reducedMotion = Boolean(opts.reducedMotion);

    function supported() {
      return typeof root.AudioContext === 'function' || typeof root.webkitAudioContext === 'function';
    }

    function ensureContext() {
      if (!supported()) return null;
      if (!context) {
        var Ctor = root.AudioContext || root.webkitAudioContext;
        try { context = new Ctor(); } catch (error) { context = null; }
        if (!context) return null;
        master = context.createGain();
        master.gain.value = VOLUME;
        master.connect(context.destination);
      }
      if (context.state === 'suspended' && context.resume) context.resume();
      return context;
    }

    function unlock() {
      ensureContext();
    }

    function now() {
      return context.currentTime;
    }

    function tone(frequency, start, duration, type, peak, endFrequency) {
      var oscillator = context.createOscillator();
      var gain = context.createGain();
      oscillator.type = type || 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), start + duration);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(master);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    }

    function noise(start, duration, filterFrequency, peak, sweepTo) {
      var length = Math.max(1, Math.floor(context.sampleRate * duration));
      var buffer = context.createBuffer(1, length, context.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      var source = context.createBufferSource();
      source.buffer = buffer;
      var filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(filterFrequency, start);
      if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, start + duration);
      var gain = context.createGain();
      gain.gain.setValueAtTime(peak, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      source.start(start);
      source.stop(start + duration + 0.02);
    }

    var sounds = {
      tick: function () {
        var t = now();
        noise(t, 0.03, 2400, 0.5);
        tone(1900, t, 0.03, 'square', 0.12);
      },
      land: function () {
        var t = now();
        tone(880, t, 0.12, 'triangle', 0.5);
        tone(1318, t + 0.1, 0.35, 'triangle', 0.45);
      },
      hit: function () {
        var t = now();
        tone(1046, t, 0.1, 'triangle', 0.5);
        tone(1568, t + 0.07, 0.22, 'triangle', 0.4);
      },
      hitCascade: function () {
        var t = now();
        var steps = [1046, 1318, 1568, 2093];
        for (var i = 0; i < steps.length; i++) tone(steps[i], t + i * 0.06, 0.16, 'triangle', 0.4);
      },
      miss: function () {
        var t = now();
        tone(196, t, 0.28, 'sawtooth', 0.4, 130);
        noise(t, 0.16, 320, 0.22);
      },
      vowel: function () {
        var t = now();
        tone(1568, t, 0.08, 'square', 0.25);
        tone(2093, t + 0.08, 0.08, 'square', 0.25);
        tone(2637, t + 0.16, 0.2, 'square', 0.22);
      },
      correct: function () {
        var t = now();
        var melody = [523, 659, 784, 1046, 784, 1046];
        for (var i = 0; i < melody.length; i++) {
          tone(melody[i], t + i * 0.11, 0.3, 'triangle', 0.42);
          tone(melody[i] * 2, t + i * 0.11, 0.18, 'sine', 0.18);
        }
        noise(t + 0.45, 1.3, 1600, 0.3, 900);
        noise(t + 0.45, 1.3, 500, 0.2);
      },
      wrong: function () {
        var t = now();
        tone(233, t, 0.18, 'square', 0.4, 180);
        tone(185, t + 0.18, 0.3, 'square', 0.4, 130);
      },
      bankrupt: function () {
        var t = now();
        tone(1400, t, 0.9, 'sine', 0.35, 90);
        noise(t + 0.85, 0.3, 200, 0.5);
        tone(70, t + 0.9, 0.4, 'sine', 0.5, 45);
      },
      beep: function () {
        var t = now();
        tone(1244, t, 0.09, 'square', 0.3);
      },
      tock: function () {
        var t = now();
        tone(1100, t, 0.05, 'square', 0.3);
      },
      buzzer: function () {
        var t = now();
        tone(160, t, 0.9, 'sawtooth', 0.45, 150);
        tone(163, t, 0.9, 'square', 0.25, 148);
      },
      swoosh: function () {
        var t = now();
        noise(t, 0.45, 500, 0.4, 3200);
      }
    };

    function play(name) {
      if (!enabled || reducedMotion) return;
      var sound = sounds[name];
      if (!sound) return;
      if (!ensureContext()) return;
      try { sound(); } catch (error) {}
    }

    function setEnabled(value) {
      enabled = Boolean(value);
      return enabled;
    }

    function isEnabled() {
      return enabled;
    }

    return Object.freeze({
      unlock: unlock,
      play: play,
      setEnabled: setEnabled,
      isEnabled: isEnabled,
      supported: supported
    });
  }

  var api = Object.freeze({createSfx: createSfx});
  root.RuotaSfx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
