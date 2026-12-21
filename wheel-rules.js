/* Configurable wheel and scoring rules.
   Pure logic only: no DOM, storage, timers or network.
   Numeric values below are the proposed defaults supplied for the game; they can be
   changed here without modifying the resolution functions or the UI flow. */
(function (root) {
  'use strict';

  const DEFAULT_CONFIG = Object.freeze({
    provisional: true,
    wheel: Object.freeze({
      segments: Object.freeze([
        Object.freeze({value: 100, count: 3, color: '#f77f00'}),
        Object.freeze({value: 150, count: 4, color: '#ef476f'}),
        Object.freeze({value: 200, count: 4, color: '#8338ec'}),
        Object.freeze({value: 250, count: 4, color: '#ffd60a'}),
        Object.freeze({value: 300, count: 3, color: '#118ab2'}),
        Object.freeze({value: 400, count: 3, color: '#06d6a0'}),
        Object.freeze({value: 500, count: 2, color: '#d1495b'}),
        Object.freeze({value: 600, count: 1, color: '#a7c957'})
      ]),
      roundIndexes: Object.freeze([0, 1, 2, 3, 4, 8, 9])
    }),
    scoring: Object.freeze({
      vowelCost: 1000,
      solveBonus: 500,
      absentConsonantPenaltyPoints: 200,
      wrongSolvePenaltyPoints: 500
    }),
    finale: Object.freeze({seconds: 60, timeoutGraceMs: 3000}),
    video: Object.freeze({
      rapunzelDurationMs: 42333,
      rapunzelFadeMs: 1500,
      disneyStartDelayMs: 4000,
      disneyFadeMs: 8000
    }),
    triplete: Object.freeze({
      autoRevealIntervalMs: 5000,
      superfastPreviewMs: 20000,
      superfastCellIntervalMs: 2000,
      superfastCellOpenMs: 1000,
      superfastSettleIntervalMs: 2000
    })
  });

  function finite(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function normalize(char) {
    return String(char).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  }

  function isLetter(char) {
    const letter = normalize(char);
    return letter.length === 1 && letter >= 'A' && letter <= 'Z';
  }

  function getConfig(override) {
    const supplied = override || {};
    return {
      provisional: supplied.provisional !== undefined ? Boolean(supplied.provisional) : DEFAULT_CONFIG.provisional,
      wheel: {
        segments: supplied.wheel && Array.isArray(supplied.wheel.segments)
          ? supplied.wheel.segments
          : DEFAULT_CONFIG.wheel.segments,
        roundIndexes: supplied.wheel && Array.isArray(supplied.wheel.roundIndexes)
          ? supplied.wheel.roundIndexes
          : DEFAULT_CONFIG.wheel.roundIndexes
      },
      scoring: Object.assign({}, DEFAULT_CONFIG.scoring, supplied.scoring || {}),
      finale: Object.assign({}, DEFAULT_CONFIG.finale, supplied.finale || {}),
      video: Object.assign({}, DEFAULT_CONFIG.video, supplied.video || {}),
      triplete: Object.assign({}, DEFAULT_CONFIG.triplete, supplied.triplete || {})
    };
  }

  function wheelAvailable(roundIndex, override) {
    return getConfig(override).wheel.roundIndexes.includes(Number(roundIndex));
  }

  function normalizeSegments(segments) {
    return (Array.isArray(segments) ? segments : []).flatMap(function (segment) {
      const value = Math.trunc(finite(segment && segment.value, 0));
      const count = Math.trunc(finite(segment && segment.count, 0));
      if (value <= 0 || count <= 0) return [];
      const color = segment && /^#[0-9a-f]{6}$/i.test(String(segment.color || ''))
        ? String(segment.color).toLowerCase()
        : '#d4b36b';
      return [{value: value, count: count, color: color, remaining: count}];
    });
  }

  /** Expand a configurable distribution and interleave values so equal values are not adjacent when possible. */
  function buildWheelSegments(override) {
    const buckets = normalizeSegments(getConfig(override).wheel.segments);
    const result = [];
    let lastValue = null;

    while (buckets.some(function (bucket) { return bucket.remaining > 0; })) {
      let choice = null;
      for (const bucket of buckets) {
        if (!bucket.remaining || bucket.value === lastValue) continue;
        if (!choice || bucket.remaining > choice.remaining ||
            (bucket.remaining === choice.remaining && bucket.value > choice.value)) {
          choice = bucket;
        }
      }
      if (!choice) choice = buckets.find(function (bucket) { return bucket.remaining > 0; });
      choice.remaining--;
      lastValue = choice.value;
      result.push(Object.freeze({value: choice.value, color: choice.color, label: String(choice.value)}));
    }
    return result;
  }

  function distinctLettersInOrder(phrase) {
    const seen = new Set();
    const letters = [];
    for (const char of String(phrase || '')) {
      const letter = normalize(char);
      if (!isLetter(letter) || seen.has(letter)) continue;
      seen.add(letter);
      letters.push(letter);
    }
    return letters;
  }

  function countOccurrences(phrase, letter) {
    const target = normalize(letter);
    if (!isLetter(target)) return 0;
    let count = 0;
    for (const char of String(phrase || '')) if (normalize(char) === target) count++;
    return count;
  }

  function tripleteRevealOrder(phrase, seed) {
    const indexes = letterCellIndexes(phrase);
    const random = mulberry32(Number.isFinite(Number(seed)) ? Number(seed) : 0);
    for (let i = indexes.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const held = indexes[i];
      indexes[i] = indexes[j];
      indexes[j] = held;
    }
    return indexes;
  }

  function nextAutoCell(phrase, revealedCellIndexes, seed) {
    const revealed = new Set(revealedCellIndexes || []);
    const next = tripleteRevealOrder(phrase, seed).find(cellIndex => !revealed.has(cellIndex));
    return next === undefined ? null : next;
  }

  function resolveConsonant(input, override) {
    const config = getConfig(override);
    const data = input || {};
    const score = finite(data.score, 0);
    const pendingValue = Math.max(0, Math.trunc(finite(data.pendingValue, 0)));
    const occurrences = countOccurrences(data.phrase, data.letter);

    if (!pendingValue) {
      return {outcome: 'no-pending', occurrences: occurrences, gained: 0, score: score, penaltyPoints: 0, eliminated: false, bankrupt: false};
    }
    if (occurrences > 0) {
      const gained = pendingValue * occurrences;
      return {outcome: 'hit', occurrences: occurrences, gained: gained, score: score + gained, penaltyPoints: 0, eliminated: false, bankrupt: false};
    }
    if (data.isExpress) {
      return {
        outcome: 'eliminated', occurrences: 0, gained: 0,
        score: 0, penaltyPoints: 0, eliminated: true, bankrupt: true
      };
    }
    const penaltyPoints = Math.max(0, Math.trunc(finite(config.scoring.absentConsonantPenaltyPoints, 0)));
    return {
      outcome: 'miss', occurrences: 0, gained: 0, score: Math.max(0, score - penaltyPoints),
      penaltyPoints: penaltyPoints, eliminated: false, bankrupt: false
    };
  }

  function resolveVowel(input, override) {
    const config = getConfig(override);
    const data = input || {};
    const score = finite(data.score, 0);
    const cost = Math.max(0, Math.trunc(finite(config.scoring.vowelCost, 0)));
    if (score < cost) {
      return {outcome: 'insufficient', occurrences: 0, cost: 0, gained: 0, score: score, penaltyPoints: 0, eliminated: false, bankrupt: false};
    }
    return {
      outcome: 'purchased', occurrences: countOccurrences(data.phrase, data.letter),
      cost: cost, gained: 0, score: score - cost, penaltyPoints: 0, eliminated: false, bankrupt: false
    };
  }

  function resolveSolveAttempt(input, override) {
    const config = getConfig(override);
    const data = input || {};
    const score = finite(data.score, 0);
    if (data.correct) {
      const bonus = Math.max(0, Math.trunc(finite(config.scoring.solveBonus, 0)));
      return {outcome: 'correct', bonus: bonus, gained: bonus, score: score + bonus, penaltyPoints: 0, eliminated: false, bankrupt: false};
    }
    if (data.isExpress) {
      return {
        outcome: 'eliminated', bonus: 0, gained: 0,
        score: 0, penaltyPoints: 0, eliminated: true, bankrupt: true
      };
    }
    const penaltyPoints = Math.max(0, Math.trunc(finite(config.scoring.wrongSolvePenaltyPoints, 0)));
    return {
      outcome: 'wrong', bonus: 0, gained: 0, score: Math.max(0, score - penaltyPoints),
      penaltyPoints: penaltyPoints, eliminated: false, bankrupt: false
    };
  }

  function mulberry32(seed) {
    let state = seed >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function letterCellIndexes(phrase, revealedLetters) {
    const revealed = new Set((revealedLetters || []).map(normalize));
    const indexes = [];
    let cellIndex = 0;
    for (const char of String(phrase || '')) {
      if (!isLetter(char)) continue;
      if (!revealed.has(normalize(char))) indexes.push(cellIndex);
      cellIndex++;
    }
    return indexes;
  }

  function superfastCellOrder(phrase, seed, revealedLetters, excludedCellIndexes) {
    const excluded = new Set(Array.isArray(excludedCellIndexes) ? excludedCellIndexes : []);
    const indexes = letterCellIndexes(phrase, revealedLetters).filter(index => !excluded.has(index));
    const random = mulberry32(Number.isFinite(Number(seed)) ? Number(seed) : 0);
    for (let i = indexes.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const held = indexes[i];
      indexes[i] = indexes[j];
      indexes[j] = held;
    }
    return indexes;
  }

  /** A single transient cell before 20s; permanence is advanced by the server ticker. */
  function superfastPreviewCell(phrase, elapsedMs, seed, revealedLetters, excludedCellIndexes, override) {
    const config = getConfig(override);
    const elapsed = Math.max(0, finite(elapsedMs, 0));
    const previewMs = Math.max(0, finite(config.triplete.superfastPreviewMs, 30000));
    if (elapsed >= previewMs) return null;
    const interval = Math.max(100, finite(config.triplete.superfastCellIntervalMs, 2000));
    const openMs = Math.max(1, Math.min(interval, finite(config.triplete.superfastCellOpenMs, 1000)));
    if (elapsed % interval >= openMs) return null;
    const order = superfastCellOrder(phrase, seed, revealedLetters, excludedCellIndexes);
    if (!order.length) return null;
    return order[Math.floor(elapsed / interval) % order.length];
  }

  function superfastPermanentCount(phrase, elapsedMs, override) {
    const config = getConfig(override);
    const elapsed = Math.max(0, finite(elapsedMs, 0));
    const previewMs = Math.max(0, finite(config.triplete.superfastPreviewMs, 20000));
    const interval = Math.max(100, finite(config.triplete.superfastSettleIntervalMs, 2000));
    if (elapsed < previewMs) return 0;
    const count = 1 + Math.floor((elapsed - previewMs) / interval);
    return Math.min(letterCellIndexes(phrase).length, count);
  }

  function sectorAtAngle(angle, sectorCount) {
    if (!Number.isFinite(angle) || !Number.isInteger(sectorCount) || sectorCount < 1) {
      throw new RangeError('A finite angle and positive sector count are required');
    }
    const step = 360 / sectorCount;
    const rotation = ((angle % 360) + 360) % 360;
    return Math.min(sectorCount - 1, Math.floor(((360 - rotation) % 360) / step));
  }

  const api = Object.freeze({
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    defaultConfig: DEFAULT_CONFIG,
    getConfig: getConfig,
    wheelAvailable: wheelAvailable,
    buildWheelSegments: buildWheelSegments,
    sectorAtAngle: sectorAtAngle,
    normalize: normalize,
    isLetter: isLetter,
    distinctLettersInOrder: distinctLettersInOrder,
    countOccurrences: countOccurrences,
    tripleteRevealOrder: tripleteRevealOrder,
    nextAutoCell: nextAutoCell,
    resolveConsonant: resolveConsonant,
    resolveVowel: resolveVowel,
    resolveSolveAttempt: resolveSolveAttempt,
    letterCellIndexes: letterCellIndexes,
    superfastCellOrder: superfastCellOrder,
    superfastPreviewCell: superfastPreviewCell,
    superfastPermanentCount: superfastPermanentCount
  });

  root.RuotaRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
