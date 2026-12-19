/* node --test tests/wheel-motion.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const {createWheelMotion, WHEEL_TIMING} = require('../client/wheel-motion.js');

function clock(start = 1000) {
  let value = start;
  return {now: () => value, advance: ms => { value += ms; }};
}

test('wheel hides the result during rotation and suspense, then reveals it once', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now, spinDuration: 2400, suspenseDuration: 800});
  motion.start(0, 1440, {sector: '500', pendingValue: 500});
  assert.equal(motion.resultVisible(), false);
  assert.equal(motion.status(), 'spinning');
  time.advance(1200);
  assert.equal(motion.resultVisible(), false);
  assert.ok(motion.angle() > 0 && motion.angle() < 1440);
  time.advance(1200);
  assert.equal(motion.status(), 'suspense');
  assert.equal(motion.angle(), 1440);
  assert.equal(motion.resultVisible(), false);
  time.advance(799);
  assert.equal(motion.resultVisible(), false);
  time.advance(1);
  const update = motion.update();
  assert.equal(update.finished, true);
  assert.equal(motion.resultVisible(), true);
  assert.equal(motion.status(), 'idle');
});

test('wheel easing finishes at the server target and duplicate starts do not restart it', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now, spinDuration: 1000, suspenseDuration: 500});
  motion.start(100, 1100, {sector: '200'});
  time.advance(400);
  const angle = motion.angle();
  assert.equal(motion.start(angle, 1100, {sector: '200'}), false);
  time.advance(600);
  assert.equal(motion.angle(), 1100);
  assert.equal(motion.status(), 'suspense');
});

test('reduced motion skips the long rotation but retains a short result hold', () => {
  const time = clock();
  const motion = createWheelMotion({now: time.now, reducedMotion: true, spinDuration: 2400, suspenseDuration: 800});
  motion.start(0, 720, {sector: '100'});
  assert.equal(motion.angle(), 720);
  assert.equal(motion.status(), 'suspense');
  time.advance(800);
  assert.equal(motion.update().finished, true);
});

test('default timing is deliberate but bounded', () => {
  assert.equal(WHEEL_TIMING.spinDuration, 2400);
  assert.equal(WHEEL_TIMING.suspenseDuration, 800);
});
