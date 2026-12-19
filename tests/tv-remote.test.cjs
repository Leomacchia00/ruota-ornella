/* node --test tests/tv-remote.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const remote = require('../client/tv-remote.js');

function event(key, options = {}) {
  return Object.assign({key, keyCode: 0, repeat: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }}, options);
}

test('TV remote activation accepts center/OK aliases but ignores key repeat', () => {
  for (const key of ['Enter', ' ', 'NumpadEnter', 'Select', 'Accept', 'Go']) {
    assert.equal(remote.isSpinActivation(event(key)), true, key);
  }
  assert.equal(remote.isSpinActivation(event('Enter', {repeat: true})), false);
  assert.equal(remote.isSpinActivation(event('ArrowRight')), false);
  assert.equal(remote.isSpinActivation(event('Unidentified', {keyCode: 13})), true);
});

test('focused semantic button uses native Enter/Space click without duplicate manual dispatch', () => {
  const button = {disabled: false};
  let calls = 0;
  const keyEvent = event('Enter', {target: button});
  assert.equal(remote.routeRemoteSpin(keyEvent, button, button, () => calls++), false);
  assert.equal(calls, 0);
  assert.equal(keyEvent.defaultPrevented, false);
});

test('nonstandard remote OK triggers one manual action and suppresses its default', () => {
  const button = {disabled: false};
  let calls = 0;
  const keyEvent = event('Select', {target: {}});
  assert.equal(remote.routeRemoteSpin(keyEvent, button, button, () => calls++), true);
  assert.equal(calls, 1);
  assert.equal(keyEvent.defaultPrevented, true);
});

test('remote keys cannot spin from a text input or a disabled wheel', () => {
  const button = {disabled: false};
  const input = {matches: selector => selector === 'input,textarea,select'};
  let calls = 0;
  assert.equal(remote.routeRemoteSpin(event('Enter', {target: input}), button, input, () => calls++), false);
  button.disabled = true;
  assert.equal(remote.routeRemoteSpin(event('Select'), button, null, () => calls++), false);
  assert.equal(calls, 0);
});
