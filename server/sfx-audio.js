'use strict';

const SAMPLE_RATE = 44100;
const SOUND_NAMES = Object.freeze([
  'tick', 'land', 'hit', 'hitCascade', 'miss', 'vowel', 'correct', 'wrong',
  'bankrupt', 'beep', 'tock', 'buzzer', 'test', 'swoosh'
]);
const DURATIONS = Object.freeze({
  tick: 0.055, land: 0.62, hit: 0.4, hitCascade: 0.65, miss: 0.55,
  vowel: 0.5, correct: 1.9, wrong: 0.6, bankrupt: 1.5, beep: 0.14,
  tock: 0.09, buzzer: 1.05, test: 0.5, swoosh: 0.55
});
const cache = new Map();

function envelope(t, start, duration, attack, curve) {
  const progress = (t - start) / duration;
  const attackLevel = Math.min(1, (t - start) / attack);
  return attackLevel * Math.pow(1 - progress, curve);
}

function tone(t, frequency, start, duration, options) {
  if (t < start || t > start + duration) return 0;
  const settings = options || {};
  const peak = settings.peak === undefined ? 0.25 : settings.peak;
  const attack = settings.attack === undefined ? 0.006 : settings.attack;
  const curve = settings.curve === undefined ? 2.6 : settings.curve;
  const progress = (t - start) / duration;
  const current = settings.end ? frequency + (settings.end - frequency) * progress : frequency;
  const phase = 2 * Math.PI * current * (t - start);
  let wave = Math.sin(phase);
  const type = settings.type || 'sine';
  if (type === 'triangle') wave = 2 * Math.abs(2 * ((current * (t - start)) % 1) - 1) - 1;
  if (type === 'square') wave = Math.sin(phase) >= 0 ? 0.55 : -0.55;
  if (type === 'saw') wave = 1 - 2 * ((current * (t - start)) % 1);
  return wave * peak * envelope(t, start, duration, attack, curve);
}

function noise(t, start, duration, options) {
  if (t < start || t > start + duration) return 0;
  const settings = options || {};
  const peak = settings.peak === undefined ? 0.18 : settings.peak;
  const seed = settings.seed === undefined ? 1 : settings.seed;
  const smoothing = settings.smoothing === undefined ? 0 : settings.smoothing;
  const sampleAt = offset => {
    const n = Math.floor((t - offset) * SAMPLE_RATE) * 12.9898 + seed * 78.233;
    const raw = Math.sin(n) * 43758.5453;
    return (raw - Math.floor(raw)) * 2 - 1;
  };
  let sample = sampleAt(0);
  if (smoothing) {
    const previous = sampleAt(1 / SAMPLE_RATE);
    sample = sample * (1 - smoothing) + previous * smoothing;
  }
  return sample * peak * envelope(t, start, duration, settings.attack || 0.005, settings.curve || 2.8);
}

function chord(t, start, duration, notes, options) {
  const base = options || {};
  return notes.reduce((sum, note, index) => {
    const detune = base.detune ? 1 + (index % 2 ? base.detune : -base.detune) : 1;
    let value = tone(t, note * detune, start + index * (base.spread || 0), duration, Object.assign({}, base, {peak: base.peak / (1 + (notes.length - 1) * 0.4)}));
    if (base.octave) value += tone(t, note * 2 * detune, start + index * (base.spread || 0), duration, {peak: base.peak * 0.25, attack: 0.01, curve: 3});
    return sum + value;
  }, 0);
}

function melody(t, notes, options) {
  const settings = options || {};
  const gap = settings.gap === undefined ? 0.11 : settings.gap;
  return notes.reduce((sum, note, index) => sum + chord(t, index * gap, settings.noteDuration || 0.3, [note], {peak: settings.peak || 0.22, octave: true}), 0);
}

const recipes = {
  tick: t => tone(t, 2100, 0, 0.05, {type: 'sine', peak: 0.14, curve: 3.4}) +
    tone(t, 660, 0, 0.055, {peak: 0.1, curve: 3}) +
    noise(t, 0, 0.04, {peak: 0.16, seed: 2, smoothing: 0.45}),
  land: t => chord(t, 0, 0.5, [880, 1108.7], {peak: 0.26, spread: 0.1, curve: 2.2}) +
    tone(t, 2637, 0.12, 0.3, {peak: 0.07, curve: 2.4}),
  hit: t => chord(t, 0, 0.34, [1046.5, 1568], {peak: 0.24, spread: 0.07, curve: 2.4}),
  hitCascade: t => melody(t, [1046.5, 1318.5, 1568, 2093], {peak: 0.18, gap: 0.08, noteDuration: 0.26}),
  miss: t => tone(t, 196, 0, 0.3, {type: 'saw', peak: 0.16, end: 130, curve: 1.8}) +
    tone(t, 185, 0.18, 0.3, {type: 'saw', peak: 0.14, end: 122, curve: 1.8}) +
    noise(t, 0, 0.22, {peak: 0.1, seed: 3, smoothing: 0.7, curve: 3.4}),
  vowel: t => melody(t, [1568, 2093, 2637], {peak: 0.15, gap: 0.08, noteDuration: 0.2}),
  correct: t => melody(t, [523.25, 659.25, 784, 1046.5, 784, 1046.5], {peak: 0.2, gap: 0.11, noteDuration: 0.32}) +
    noise(t, 0.5, 1.35, {peak: 0.085, seed: 4, smoothing: 0.62, curve: 1.7}) +
    noise(t, 0.5, 1.35, {peak: 0.05, seed: 9, smoothing: 0.25, curve: 1.7}),
  wrong: t => tone(t, 233, 0, 0.2, {type: 'square', peak: 0.17, end: 180, curve: 1.6}) +
    tone(t, 185, 0.18, 0.34, {type: 'square', peak: 0.17, end: 128, curve: 1.6}),
  bankrupt: t => tone(t, 1250, 0, 0.95, {peak: 0.22, end: 85, curve: 1.15}) +
    noise(t, 0.9, 0.35, {peak: 0.2, seed: 6, smoothing: 0.72, curve: 2.2}) +
    tone(t, 65, 0.95, 0.45, {peak: 0.3, end: 42, curve: 1.6}),
  beep: t => tone(t, 1244, 0, 0.11, {type: 'triangle', peak: 0.2, curve: 2}),
  tock: t => tone(t, 1180, 0, 0.06, {peak: 0.14, curve: 3.2}) + noise(t, 0, 0.035, {peak: 0.12, seed: 7, smoothing: 0.5}),
  buzzer: t => tone(t, 160, 0, 0.95, {type: 'saw', peak: 0.15, end: 150, curve: 0.9}) +
    tone(t, 163.5, 0, 0.95, {type: 'saw', peak: 0.13, end: 154, curve: 0.9}) +
    tone(t, 80, 0, 0.95, {peak: 0.08, curve: 1}),
  test: t => chord(t, 0, 0.4, [880, 1320], {peak: 0.22, spread: 0.14, curve: 2.2}),
  swoosh: t => noise(t, 0, 0.5, {peak: 0.16, seed: 5, smoothing: 0.82, curve: 1.9}) +
    tone(t, 280, 0, 0.5, {peak: 0.04, end: 950, curve: 1.6})
};

function isSfxName(name) {
  return Object.prototype.hasOwnProperty.call(recipes, name);
}

function renderSfx(name) {
  if (!isSfxName(name)) throw new RangeError('Unknown sound effect');
  if (cache.has(name)) return cache.get(name);
  const duration = DURATIONS[name];
  const sampleCount = Math.ceil(duration * SAMPLE_RATE);
  const dataLength = sampleCount * 2;
  const wav = Buffer.alloc(44 + dataLength);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataLength, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataLength, 40);
  for (let i = 0; i < sampleCount; i++) {
    const t = i / SAMPLE_RATE;
    let sample = recipes[name](t);
    sample = Math.tanh(sample * 1.4) * 0.9;
    const fadeOut = Math.min(1, (sampleCount - i) / 128);
    wav.writeInt16LE(Math.round(sample * 32767 * fadeOut), 44 + i * 2);
  }
  cache.set(name, wav);
  return wav;
}

module.exports = Object.freeze({SOUND_NAMES, isSfxName, renderSfx});
