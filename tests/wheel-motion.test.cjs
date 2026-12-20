/* node --test tests/wheel-motion.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const {createWheelMotion} = require('../client/wheel-motion.js');

function clock() {
  let current = 1000000;
  return {
    now: () => current,
    advance: ms => { current += ms; }
  };
}

test('simulated motion eases from start to the physics target and reveals the result at rest', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now});
  motion.start(100, 1100, {sector: '500', pendingValue: 500}, {id: 8, durationMs: 1000});

  assert.equal(motion.status(), 'spinning');
  assert.equal(motion.resultVisible(), false);
  time.advance(250);
  const quarter = motion.angle();
  assert.ok(quarter > 100 && quarter < 1100);
  assert.equal(motion.update().finished, false);
  time.advance(500);
  const threeQuarters = motion.angle();
  assert.ok(threeQuarters > quarter);
  assert.equal(motion.resultVisible(), false);
  time.advance(250);
  const update = motion.update();
  assert.equal(update.finished, true);
  assert.equal(update.result.pendingValue, 500);
  assert.equal(motion.angle(), 1100);
  assert.equal(motion.resultVisible(), true);
  assert.equal(motion.status(), 'idle');
});

test('simulated deceleration moves fast early and slow late', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now});
  motion.start(0, 1200, {sector: '200'}, {id: 2, durationMs: 1000});
  time.advance(250);
  const firstQuarterAngle = motion.angle();
  time.advance(500);
  const midAngle = motion.angle();
  assert.ok(firstQuarterAngle - 0 > 1200 - midAngle);
});

test('duplicate spin ids do not restart motion, and a new id starts a new path', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now});
  motion.start(100, 1100, {sector: '200'}, {id: 1, durationMs: 1000});
  time.advance(400);
  const angle = motion.angle();
  assert.equal(motion.start(angle, 1100, {sector: '200'}, {id: 1, durationMs: 1000}), false);
  assert.equal(motion.start(angle, 2000, {sector: '600'}, {id: 2, durationMs: 500}), true);
  time.advance(500);
  assert.equal(motion.update().finished, true);
  assert.equal(motion.angle(), 2000);
  assert.equal(motion.status(), 'idle');
});

test('reduced motion snaps to the physics result immediately', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now, reducedMotion: true});
  motion.start(0, 720, {sector: '100'}, {id: 3, durationMs: 2400});
  assert.equal(motion.angle(), 720);
  assert.equal(motion.update().finished, true);
  assert.equal(motion.resultVisible(), true);
});

test('simulated motions require an id and a duration', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now});
  assert.throws(() => motion.start(0, 720, {sector: '100'}, {durationMs: 2400}));
  assert.throws(() => motion.start(0, 720, {sector: '100'}, {id: 4}));
  assert.throws(() => motion.start(0, 720, {sector: '100'}, null));
  motion.start(0, 720, {sector: '100'}, {id: 4, durationMs: 2400});
  assert.equal(motion.status(), 'spinning');
});
