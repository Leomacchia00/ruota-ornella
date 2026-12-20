/* node --test tests/sfx.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const {createSfx} = require('../client/sfx.js');

function fakeHtmlAudioEnvironment() {
  const previousAudio = globalThis.Audio;
  const previousAudioContext = globalThis.AudioContext;
  const plays = [];
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
      this.preload = '';
      plays.push({src, played: 0});
    }
    play() {
      this.paused = false;
      const entry = plays.find(item => item.src === this.src);
      entry.played++;
      return Promise.resolve();
    }
    pause() { this.paused = true; }
  }
  globalThis.Audio = FakeAudio;
  globalThis.AudioContext = undefined;
  return {
    plays,
    restore() {
      if (previousAudio === undefined) delete globalThis.Audio;
      else globalThis.Audio = previousAudio;
      if (previousAudioContext === undefined) delete globalThis.AudioContext;
      else globalThis.AudioContext = previousAudioContext;
    }
  };
}

test('HTMLAudio WAV effects are the single engine, unlocked by an explicit gesture', async () => {
  const env = fakeHtmlAudioEnvironment();
  try {
    const sfx = createSfx();
    assert.equal(sfx.supported(), true);
    assert.equal(sfx.play('hit'), false);
    assert.equal(await sfx.unlock(true), true);
    assert.equal(sfx.isReady(), true);
    assert.equal(sfx.play('hit'), true);
    assert.ok(env.plays.some(item => item.src.includes('/api/sfx/hit.wav') && item.played > 0));
  } finally { env.restore(); }
});

test('reduced motion does not mute effects', async () => {
  const env = fakeHtmlAudioEnvironment();
  try {
    const sfx = createSfx({reducedMotion: true});
    await sfx.unlock(true);
    assert.equal(sfx.play('hit'), true);
  } finally { env.restore(); }
});

test('a remote unlock cannot authorize effects without a local gesture', async () => {
  const env = fakeHtmlAudioEnvironment();
  try {
    const sfx = createSfx();
    await sfx.unlock(false);
    assert.equal(sfx.isReady(), false);
    assert.equal(sfx.play('test'), false);
    assert.equal(env.plays.length, 0);
  } finally { env.restore(); }
});

test('all HTMLAudio voices are unlocked synchronously inside the gesture', async () => {
  const env = fakeHtmlAudioEnvironment();
  try {
    const sfx = createSfx();
    const pending = sfx.unlock(true);
    assert.ok(env.plays.length > 1);
    assert.equal(await pending, true);
  } finally { env.restore(); }
});

test('explicit mute suppresses effects after unlock', async () => {
  const env = fakeHtmlAudioEnvironment();
  try {
    const sfx = createSfx();
    await sfx.unlock(true);
    sfx.setEnabled(false);
    const before = env.plays.reduce((sum, item) => sum + item.played, 0);
    assert.equal(sfx.play('hit'), false);
    assert.equal(env.plays.reduce((sum, item) => sum + item.played, 0), before);
  } finally { env.restore(); }
});
