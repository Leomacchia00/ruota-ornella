'use strict';

(function (root) {
  var freeze = Object.freeze || function (value) { return value; };

  function validMotion(motion) {
    return motion && Number.isInteger(motion.id) && motion.id > 0 &&
      Number.isFinite(motion.durationMs) && motion.durationMs > 0;
  }

  function easeOutCubic(progress) {
    return 1 - Math.pow(1 - progress, 3);
  }

  function createWheelMotion(options) {
    options = options || {};
    var now = options.now || function () { return Date.now(); };
    var reducedMotion = Boolean(options.reducedMotion);
    var state = {
      active: false,
      phase: 'idle',
      fromAngle: 0,
      targetAngle: 0,
      startedAt: 0,
      durationMs: 0,
      result: null,
      motionId: 0
    };

    function elapsedMs() {
      return state.active ? Math.max(0, now() - state.startedAt) : 0;
    }

    function angle() {
      if (!state.active || reducedMotion) return state.targetAngle;
      var progress = Math.min(1, elapsedMs() / state.durationMs);
      return state.fromAngle + (state.targetAngle - state.fromAngle) * easeOutCubic(progress);
    }

    function start(fromAngle, targetAngle, result, motion) {
      if (!validMotion(motion)) throw new TypeError('A simulated motion id and duration are required');
      if (state.active && state.motionId === motion.id) return false;
      state.active = true;
      state.phase = 'spinning';
      state.fromAngle = Number(fromAngle) || 0;
      state.targetAngle = Number(targetAngle) || 0;
      state.startedAt = now();
      state.durationMs = motion.durationMs;
      state.result = result || null;
      state.motionId = motion.id;
      return true;
    }

    function cancel() {
      state.active = false;
      state.phase = 'idle';
      state.result = null;
      state.durationMs = 0;
      state.motionId = 0;
    }

    function update() {
      if (!state.active) return {active: false, phase: 'idle', finished: false};
      if (reducedMotion || elapsedMs() >= state.durationMs) {
        var result = state.result;
        state.active = false;
        state.phase = 'idle';
        return {active: false, phase: 'idle', finished: true, result: result};
      }
      return {active: true, phase: 'spinning', finished: false};
    }

    function resultVisible() {
      return !state.active;
    }

    function status() {
      return state.active ? 'spinning' : 'idle';
    }

    function getState() {
      return {
        active: state.active,
        phase: state.phase,
        fromAngle: state.fromAngle,
        targetAngle: state.targetAngle,
        startedAt: state.startedAt,
        durationMs: state.durationMs,
        motionId: state.motionId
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

  var api = freeze({createWheelMotion: createWheelMotion});
  root.RuotaWheelMotion = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
