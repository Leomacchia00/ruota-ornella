/* node --test tests/sfx-audio.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const {SOUND_NAMES, isSfxName, renderSfx} = require('../server/sfx-audio.js');

test('every game sound is a high-quality local PCM WAV', () => {
  assert.ok(SOUND_NAMES.includes('tick'));
  assert.ok(SOUND_NAMES.includes('test'));
  for (const name of SOUND_NAMES) {
    assert.equal(isSfxName(name), true);
    const wav = renderSfx(name);
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
    assert.equal(wav.readUInt16LE(20), 1);
    assert.equal(wav.readUInt16LE(22), 1);
    assert.equal(wav.readUInt16LE(34), 16);
    assert.equal(wav.readUInt32LE(24), 44100);
    assert.ok(wav.length > 44);
  }
  assert.equal(isSfxName('not-a-sound'), false);
  assert.throws(() => renderSfx('not-a-sound'));
});

test('rendered sounds are cached and contain audible non-silent content', () => {
  const first = renderSfx('correct');
  const second = renderSfx('correct');
  assert.equal(first, second);
  let sumSquares = 0;
  let samples = 0;
  for (let i = 0; i < (first.length - 44) / 2; i++) {
    const value = first.readInt16LE(44 + i * 2) / 32768;
    sumSquares += value * value;
    samples++;
  }
  const rms = Math.sqrt(sumSquares / samples);
  assert.ok(rms > 0.02, 'expected audible RMS, got ' + rms);
});

test('the wheel tick is short enough to stay crisp at high repeat rates', () => {
  const wav = renderSfx('tick');
  const durationMs = (wav.length - 44) / 2 / 44100 * 1000;
  assert.ok(durationMs <= 60, 'tick is ' + durationMs + 'ms long');
  assert.equal(wav.readUInt32LE(24), 44100);
});

test('every rendered sound ends in silence to avoid clicks', () => {
  for (const name of SOUND_NAMES) {
    const wav = renderSfx(name);
    const lastSample = wav.readInt16LE(wav.length - 2) / 32768;
    assert.ok(Math.abs(lastSample) < 0.001, name + ' ends at ' + lastSample);
  }
});
