'use strict';

(function (root) {
  var VOLUME = 0.3;
  var SOUND_NAMES = ['tick', 'land', 'hit', 'hitCascade', 'miss', 'vowel', 'correct', 'wrong', 'bankrupt', 'beep', 'tock', 'buzzer', 'test', 'swoosh'];

  function createSfx(options) {
    var opts = options || {};
    var enabled = opts.enabled !== false;
    var gestureUnlocked = false;
    var pools = Object.create(null);
    var lastError = '';

    function supported() {
      return typeof root.Audio === 'function' || Boolean(root.HTMLAudioElement && root.document);
    }

    function makeAudio(name) {
      var url = '/api/sfx/' + name + '.wav';
      if (typeof root.Audio === 'function') return new root.Audio(url);
      if (root.HTMLAudioElement && root.document) {
        var element = root.document.createElement('audio');
        element.src = url;
        return element;
      }
      return null;
    }

    function ensurePools() {
      if (!supported()) return false;
      for (var i = 0; i < SOUND_NAMES.length; i++) {
        var name = SOUND_NAMES[i];
        if (pools[name]) continue;
        var voices = name === 'tick' ? 3 : 1;
        var pool = [];
        for (var j = 0; j < voices; j++) {
          var element = makeAudio(name);
          if (!element) return false;
          element.preload = 'auto';
          element.volume = VOLUME;
          pool.push({element: element});
        }
        pool.next = 0;
        pools[name] = pool;
      }
      return true;
    }

    function unlockRemaining() {
      Object.keys(pools).forEach(function (name) {
        if (name === 'test') return;
        pools[name].forEach(function (voice) {
          var element = voice.element;
          var previousVolume = element.volume;
          element.volume = 0.001;
          try {
            var result = element.play();
            Promise.resolve(result).then(function () {
              element.pause();
              try { element.currentTime = 0; } catch (error) {}
              element.volume = previousVolume;
            }, function () { element.volume = previousVolume; });
          } catch (error) { element.volume = previousVolume; }
        });
      });
    }

    function unlock(userGesture) {
      if (userGesture !== true) return Promise.resolve(gestureUnlocked);
      if (gestureUnlocked) return Promise.resolve(true);
      if (!ensurePools()) return Promise.resolve(false);
      var element = pools.test[0].element;
      var previousVolume = element.volume;
      element.volume = 0.001;
      var result;
      try {
        result = element.play();
        unlockRemaining();
      }
      catch (error) {
        element.volume = previousVolume;
        lastError = 'Audio play rejected';
        return Promise.resolve(false);
      }
      return Promise.resolve(result).then(function () {
        element.pause();
        try { element.currentTime = 0; } catch (error) {}
        element.volume = previousVolume;
        gestureUnlocked = true;
        lastError = '';
        return true;
      }, function () {
        element.volume = previousVolume;
        lastError = 'Audio play rejected';
        return false;
      });
    }

    function play(name) {
      if (!enabled || !gestureUnlocked || SOUND_NAMES.indexOf(name) === -1 || !ensurePools()) return false;
      var pool = pools[name];
      var voice = pool[pool.next % pool.length];
      pool.next = (pool.next + 1) % pool.length;
      var element = voice.element;
      try {
        element.currentTime = 0;
        element.volume = VOLUME;
        var result = element.play();
        if (result && typeof result.catch === 'function') result.catch(function () { lastError = 'Audio play rejected'; });
        return true;
      } catch (error) {
        lastError = 'Audio play rejected';
        return false;
      }
    }

    function isReady() {
      return gestureUnlocked;
    }

    function setEnabled(value) {
      enabled = Boolean(value);
      return enabled;
    }

    function isEnabled() {
      return enabled;
    }

    function getLastError() {
      return lastError;
    }

    return Object.freeze({
      unlock: unlock,
      play: play,
      isReady: isReady,
      setEnabled: setEnabled,
      isEnabled: isEnabled,
      supported: supported,
      getLastError: getLastError
    });
  }

  var api = Object.freeze({createSfx: createSfx});
  root.RuotaSfx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
