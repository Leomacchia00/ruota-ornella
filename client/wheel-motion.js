'use strict';

(function (root) {
  var freeze = Object.freeze || function (value) { return value; };
  var WHEEL_TIMING = freeze({spinDuration: 2400, suspenseDuration: 800});

  function createWheelMotion(options) {
    options = options || {};
    var now = options.now || function () { return Date.now(); };
    var reducedMotion = Boolean(options.reducedMotion);
    var spinDuration = reducedMotion ? 0 : options.spinDuration === undefined ? WHEEL_TIMING.spinDuration : Math.max(0, options.spinDuration);
    var suspenseDuration = options.suspenseDuration === undefined ? WHEEL_TIMING.suspenseDuration : Math.max(0, options.suspenseDuration);
    var state = {active: false, phase: 'idle', fromAngle: 0, targetAngle: 0, startedAt: 0, result: null};

    function angle() {
      if (!state.active) return state.targetAngle;
      if (state.phase === 'suspense' || reducedMotion) return state.targetAngle;
      var elapsed = Math.max(0, now() - state.startedAt);
      var progress = spinDuration ? Math.min(1, elapsed / spinDuration) : 1;
      var eased = 1 - Math.pow(1 - progress, 3);
      return state.fromAngle + (state.targetAngle - state.fromAngle) * eased;
    }

    function start(fromAngle, targetAngle, result) {
      if (state.active && state.targetAngle === targetAngle) return false;
      var currentAngle = state.active ? angle() : Number(fromAngle) || 0;
      state.active = true;
      state.phase = reducedMotion ? 'suspense' : 'spinning';
      state.fromAngle = currentAngle;
      state.targetAngle = Number(targetAngle) || 0;
      state.startedAt = now();
      state.result = result || null;
      return true;
    }

    function cancel() {
      state.active = false;
      state.phase = 'idle';
      state.result = null;
    }

    function update() {
      if (!state.active) return {active: false, phase: 'idle', finished: false};
      var elapsed = Math.max(0, now() - state.startedAt);
      if (state.phase === 'spinning' && elapsed >= spinDuration) state.phase = 'suspense';
      if (elapsed >= spinDuration + suspenseDuration) {
        var result = state.result;
        state.active = false;
        state.phase = 'idle';
        return {active: false, phase: 'idle', finished: true, result: result};
      }
      return {active: true, phase: state.phase, finished: false};
    }

    function resultVisible() {
      return !state.active;
    }

    function status() {
      if (!state.active) return 'idle';
      var elapsed = Math.max(0, now() - state.startedAt);
      return state.phase === 'spinning' && elapsed >= spinDuration ? 'suspense' : state.phase;
    }

    function getState() {
      return {
        active: state.active,
        phase: state.phase,
        fromAngle: state.fromAngle,
        targetAngle: state.targetAngle,
        startedAt: state.startedAt,
        result: state.result
      };
    }

    return freeze({
      start: start,
      cancel: cancel,
      update: update,
      angle: angle,
      resultVisible: resultVisible,
      status: status,
      getState: getState
    });
  }

  var api = freeze({createWheelMotion: createWheelMotion, WHEEL_TIMING: WHEEL_TIMING});
  root.RuotaWheelMotion = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
