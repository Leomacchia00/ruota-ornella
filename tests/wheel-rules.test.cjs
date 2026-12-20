/* node --test tests/wheel-rules.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../wheel-rules.js');

test('default wheel expands the proposed 24-sector distribution without special sectors', () => {
  const segments = rules.buildWheelSegments();
  assert.equal(segments.length, 24);
  const counts = segments.reduce((acc, segment) => {
    acc[segment.value] = (acc[segment.value] || 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(counts, {'100': 3, '150': 4, '200': 4, '250': 4, '300': 3, '400': 3, '500': 2, '600': 1});
  assert.equal(segments.reduce((total, segment) => total + segment.value, 0) / segments.length, 6400 / 24);
  assert.ok(segments.every(segment => Number.isFinite(segment.value) && /^#[0-9a-f]{6}$/i.test(segment.color)));
  assert.ok(!segments.some(segment => ['Giove', 'Saturno', 'Passa', 'Bancarotta'].includes(segment.label)));
  for (let i = 1; i < segments.length; i++) assert.notEqual(segments[i].value, segments[i - 1].value);
});

test('wheel distribution and values come from configuration', () => {
  const segments = rules.buildWheelSegments({
    wheel: {segments: [{value: 50, count: 2, color: '#111111'}, {value: 999, count: 1, color: '#222222'}]}
  });
  assert.deepEqual(segments.map(segment => segment.value), [50, 999, 50]);
});

test('numeric wheel is enabled for regular rounds, CruciRuota and Last Round only', () => {
  for (const index of [0, 1, 2, 3, 4, 8, 9]) assert.equal(rules.wheelAvailable(index), true);
  for (const index of [5, 6, 7, 10, 11, 12]) assert.equal(rules.wheelAvailable(index), false);
});

test('provisional scoring defaults configure the agreed costs, penalties and 60-second finale', () => {
  assert.equal(rules.DEFAULT_CONFIG.scoring.vowelCost, 1000);
  assert.equal(rules.DEFAULT_CONFIG.scoring.solveBonus, 500);
  assert.equal(rules.DEFAULT_CONFIG.scoring.absentConsonantPenaltyPoints, 200);
  assert.equal(rules.DEFAULT_CONFIG.scoring.wrongSolvePenaltyPoints, 500);
  assert.equal(rules.DEFAULT_CONFIG.finale.seconds, 60);
  assert.equal(rules.DEFAULT_CONFIG.finale.timeoutGraceMs, 3000);
  assert.equal(rules.DEFAULT_CONFIG.triplete.superfastPreviewMs, 20000);
  assert.equal(rules.DEFAULT_CONFIG.triplete.superfastCellIntervalMs, 2000);
  assert.equal(rules.DEFAULT_CONFIG.triplete.superfastCellOpenMs, 1000);
  assert.equal(rules.DEFAULT_CONFIG.triplete.superfastSettleIntervalMs, 2000);
});

test('a present consonant earns the pending wheel value for every occurrence', () => {
  const result = rules.resolveConsonant({
    phrase: 'PAPPA È PRONTA', letter: 'P', pendingValue: 300, score: 1000, roundStartScore: 1000, isExpress: false
  });
  assert.equal(result.outcome, 'hit');
  assert.equal(result.occurrences, 4);
  assert.equal(result.gained, 1200);
  assert.equal(result.score, 2200);
  assert.equal(result.penaltyPoints, 0);
});

test('an absent consonant earns nothing and deducts configurable points', () => {
  const result = rules.resolveConsonant({
    phrase: 'CASA', letter: 'P', pendingValue: 800, score: 1000, roundStartScore: 1000, isExpress: false
  }, {scoring: {absentConsonantPenaltyPoints: 75}});
  assert.equal(result.outcome, 'miss');
  assert.equal(result.gained, 0);
  assert.equal(result.score, 925);
  assert.equal(result.penaltyPoints, 75);
});

test('an absent consonant in Express causes total-pot bankruptcy', () => {
  const result = rules.resolveConsonant({
    phrase: 'CASA', letter: 'P', pendingValue: 800, score: 1600, roundStartScore: 1000, roundGains: 600, isExpress: true
  });
  assert.equal(result.outcome, 'eliminated');
  assert.equal(result.score, 0);
  assert.equal(result.eliminated, true);
  assert.equal(result.bankrupt, true);
});

test('vowels require and deduct the configurable accumulated-score cost', () => {
  const poor = rules.resolveVowel({phrase: 'CASA', letter: 'A', score: 499});
  assert.equal(poor.outcome, 'insufficient');
  assert.equal(poor.score, 499);

  const rich = rules.resolveVowel({phrase: 'PAPPA', letter: 'A', score: 1000});
  assert.equal(rich.outcome, 'purchased');
  assert.equal(rich.occurrences, 2);
  assert.equal(rich.cost, 1000);
  assert.equal(rich.score, 0);
});

test('solve attempts award the configurable bonus or deduct configurable points', () => {
  const correct = rules.resolveSolveAttempt({correct: true, score: 1000, roundStartScore: 1000, isExpress: false});
  assert.equal(correct.outcome, 'correct');
  assert.equal(correct.bonus, 500);
  assert.equal(correct.score, 1500);

  const wrong = rules.resolveSolveAttempt({correct: false, score: 1900, roundStartScore: 1000, isExpress: false});
  assert.equal(wrong.outcome, 'wrong');
  assert.equal(wrong.penaltyPoints, 500);
  assert.equal(wrong.score, 1400);

  const expressWrong = rules.resolveSolveAttempt({correct: false, score: 1900, roundStartScore: 1000, roundGains: 900, isExpress: true});
  assert.equal(expressWrong.outcome, 'eliminated');
  assert.equal(expressWrong.score, 0);
  assert.equal(expressWrong.eliminated, true);
  assert.equal(expressWrong.bankrupt, true);
});

test('Triplete automatic reveal selects one random cell per call, deterministically per seed', () => {
  assert.deepEqual(rules.distinctLettersInOrder("L'È CONTINUA"), ['L', 'E', 'C', 'O', 'N', 'T', 'I', 'U', 'A']);
  assert.deepEqual(rules.letterCellIndexes("L'È CONTINUA"), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  const phrase = 'PAPPA PRONTA';
  const total = rules.letterCellIndexes(phrase).length;
  assert.equal(total, 11);

  const firstOrder = [];
  let revealed = [];
  for (let i = 0; i < total; i++) {
    const cell = rules.nextAutoCell(phrase, revealed, 4242);
    assert.equal(rules.letterCellIndexes(phrase).includes(cell), true);
    firstOrder.push(cell);
    revealed = revealed.concat(cell);
  }
  assert.equal(firstOrder.length, total);
  assert.equal(new Set(firstOrder).size, total);

  const replay = [];
  revealed = [];
  for (let i = 0; i < total; i++) {
    const cell = rules.nextAutoCell(phrase, revealed, 4242);
    replay.push(cell);
    revealed = revealed.concat(cell);
  }
  assert.deepEqual(replay, firstOrder);

  const differentSeed = [];
  revealed = [];
  for (let i = 0; i < total; i++) {
    const cell = rules.nextAutoCell(phrase, revealed, 99);
    differentSeed.push(cell);
    revealed = revealed.concat(cell);
  }
  assert.notDeepEqual(differentSeed, firstOrder);

  assert.equal(rules.nextAutoCell(phrase, rules.letterCellIndexes(phrase), 4242), null);
  assert.equal(rules.nextAutoCell('', [], 4242), null);
});

test('Triplete Superfast selects one random cell per interval and closes it after one second', () => {
  const phrase = 'LA TRACCIABILITÀ CONSENTE';
  const first = rules.superfastCellOrder(phrase, 1234);
  const second = rules.superfastCellOrder(phrase, 1234);
  assert.deepEqual(first, second);
  assert.equal(first.length, [...phrase].filter(char => rules.isLetter(char)).length);
  assert.equal(new Set(first).size, first.length);
  assert.equal(rules.superfastPreviewCell(phrase, 0, 1234), first[0]);
  assert.equal(rules.superfastPreviewCell(phrase, 999, 1234), first[0]);
  assert.equal(rules.superfastPreviewCell(phrase, 1000, 1234), null);
  assert.equal(rules.superfastPreviewCell(phrase, 2000, 1234), first[1]);
  assert.equal(rules.superfastPreviewCell(phrase, 20000, 1234), null);
  assert.equal(rules.superfastPermanentCount(phrase, 19999), 0);
  assert.equal(rules.superfastPermanentCount(phrase, 20000), 1);
  assert.equal(rules.superfastPermanentCount(phrase, 22000), 2);
});
