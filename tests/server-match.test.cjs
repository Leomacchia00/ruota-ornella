/* node --test tests/server-match.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Rules = require('../wheel-rules.js');
const {ROUNDS} = require('../server/game-data.js');
const {createMatch, createInitialState} = require('../server/match.js');
const {createPersistence} = require('../server/persistence.js');

function fixture({index = 0, score = 0, bonus = index >= 10, solved = false, finalSolvedCorrect = false, wonderTimerInitialized = false, wonderStageStarted = false, remaining = 0, deadline = 0, now = 100000, config, storage, randomSpin, overrides = {}} = {}) {
  let clock = now;
  const match = createMatch({
    now: () => clock,
    randomSpin: randomSpin || (() => ({index: 0, turns: 4, durationMs: 3000})),
    config: config || Rules.getConfig(),
    storage: storage || null,
    initialState: Object.assign(createInitialState(now), {index, scene: 'board', score, roundStartScore: score, bonus, solved, finalSolvedCorrect, wonderTimerInitialized, wonderStageStarted, remaining, deadline}, overrides)
  });
  return {match, advance: ms => { clock += ms; }, getNow: () => clock};
}

async function command(match, name, payload = {}, role = 'regia') {
  return match.handleCommand(name, payload, {role});
}

async function reportAllVideoReady(match, revision) {
  for (const slide of ['rapunzel', 'fuoco', 'disney']) await command(match, 'video-ready', {slide, revision, ready: true}, 'tv');
}

test('match state starts safe and getState returns an isolated copy', () => {
  const {match} = fixture({score: 125});
  const state = match.getState();
  assert.equal(state.score, 125);
  state.score = 999999;
  assert.equal(match.getState().score, 125);
  assert.equal(match.getState().roundStartScore, 125);
  assert.equal(match.getState().videoSlide, 'rapunzel');
  assert.equal(match.getState().videoRevision, 0);
  assert.equal(match.getState().videoSlideStartedAt, 0);
  assert.equal(match.getState().videoTransitionStartedAt, 0);
  assert.deepEqual(match.getState().videoReady, {rapunzel: false, fuoco: false, disney: false});
  assert.equal(match.getState().videoPlaying, true);
  assert.equal(match.getState().videoStarted, false);
  assert.equal(match.getState().videoPausedAt, 0);
  assert.equal(match.getState().videoTransportRevision, 0);
  assert.deepEqual(match.getState().videoStarts, {rapunzel: 0, fuoco: 0, disney: 0});
});

test('only regia can select rounds, and a new round banks the carried total', async () => {
  const {match} = fixture({score: 800});
  await assert.rejects(command(match, 'select-round', {index: 1}, 'tv'), {statusCode: 403});
  await command(match, 'select-round', {index: 1});
  assert.equal(match.getState().index, 1);
  assert.equal(match.getState().score, 800);
  assert.equal(match.getState().roundStartScore, 800);
  await assert.rejects(command(match, 'select-round', {index: 99}), {statusCode: 400});
});

test('regia can select every round directly and start a directly selected Wonder with a fresh paused timer', async () => {
  const {match, getNow} = fixture({index: 0, bonus: false});
  for (let index = 0; index <= 12; index++) {
    await command(match, 'select-round', {index});
    assert.equal(match.getState().index, index);
    assert.equal(match.getState().scene, 'board');
    if (index >= 10) {
      assert.equal(match.getState().bonus, true);
      assert.equal(match.getState().remaining, 60000);
      assert.equal(match.getState().deadline, 0);
    }
  }
  await command(match, 'select-round', {index: 11});
  await command(match, 'start-wonder');
  assert.equal(match.getState().wonderStageStarted, true);
  assert.equal(match.getState().deadline, getNow() + 60000);
});

test('next advances Wonders without requiring a solve and preserves the shared timer', async () => {
  const {match} = fixture({index: 10, bonus: true, wonderTimerInitialized: true, remaining: 42000});
  await command(match, 'next');
  assert.equal(match.getState().index, 11);
  assert.equal(match.getState().remaining, 42000);
  await command(match, 'next');
  assert.equal(match.getState().index, 12);
  assert.equal(match.getState().remaining, 42000);
});

test('regia can override scene, solved and timeout state with a non-empty solution', async () => {
  const {match} = fixture({index: 12, bonus: true, solved: true, wonderTimerInitialized: true, wonderStageStarted: true, overrides: {scene: 'neutral', wonderFailed: true, wonderTimeoutRevealAt: 103000}});
  await assert.rejects(command(match, 'solve', {solution: '   '}), {statusCode: 400});
  await command(match, 'solve', {solution: ROUNDS[12][2]});
  assert.equal(match.getState().scene, 'neutral');
  assert.equal(match.getState().solved, true);
  assert.equal(match.getState().finalSolvedCorrect, true);
  assert.equal(match.getState().wonderFailed, false);
  assert.equal(match.getState().wonderTimeoutRevealAt, 0);
  await assert.rejects(command(match, 'solve', {solution: ROUNDS[12][2]}, 'tv'), {statusCode: 403});
});

test('server picks a random sector with variable turns, TV can spin and duplicate spins are rejected', async () => {
  const {match} = fixture();
  const segments = Rules.buildWheelSegments();
  await command(match, 'spin', {}, 'tv');
  const expected = segments[0];
  const step = 360 / segments.length;
  const expectedTarget = 0 + 4 * 360 + ((360 - 7.5) % 360);
  assert.equal(match.getState().angle, expectedTarget);
  assert.equal(match.getState().pendingValue, expected.value);
  assert.equal(match.getState().sector, String(expected.value));
  assert.deepEqual(match.getState().lastWheelResult, {
    spinId: match.getState().spinMotion.id,
    value: expected.value,
    status: 'pending',
    letter: '',
    occurrences: 0,
    earned: 0,
    penalty: 0
  });
  assert.equal(match.getState().spinMotion.durationMs, 3000);
  assert.equal(match.getState().spinMotion.fromAngle, 0);
  assert.equal(match.getState().spinMotion.targetAngle, expectedTarget);
  await assert.rejects(command(match, 'select-round', {index: 1}, 'tv'), {statusCode: 403});
  await assert.rejects(command(match, 'spin'), {statusCode: 409});
});

test('variable random spins change turns and duration but always land on the chosen sector', async () => {
  const spins = [
    {index: 3, turns: 3, durationMs: 2600},
    {index: 7, turns: 5, durationMs: 4399}
  ];
  const states = [];
  for (const spin of spins) {
    const match = createMatch({
      now: () => 100000,
      randomSpin: () => spin,
      storage: null,
      initialState: Object.assign(createInitialState(100000), {scene: 'board'})
    });
    await command(match, 'spin');
    states.push(match.getState());
  }

  assert.notEqual(states[0].angle, states[1].angle);
  assert.notEqual(states[0].spinMotion.durationMs, states[1].spinMotion.durationMs);
  assert.equal(states[0].spinMotion.durationMs, 2600);
  assert.equal(states[1].spinMotion.durationMs, 4399);
  const sectorCount = Rules.buildWheelSegments().length;
  assert.equal(Rules.sectorAtAngle(states[0].angle, sectorCount), 3);
  assert.equal(Rules.sectorAtAngle(states[1].angle, sectorCount), 7);
});

test('regia undo restores the preceding authoritative match state', async () => {
  const {match} = fixture();
  await command(match, 'spin');
  assert.ok(match.getState().pendingValue > 0);
  await assert.rejects(command(match, 'undo', {}, 'tv'), {statusCode: 403});
  await command(match, 'undo');
  assert.equal(match.getState().pendingValue, 0);
  assert.equal(match.getState().sector, '');
  await assert.rejects(command(match, 'undo'), {statusCode: 409});
});

test('a called consonant applies the pending sector value to all occurrences once', async () => {
  const {match} = fixture();
  await command(match, 'spin');
  const pendingValue = match.getState().pendingValue;
  const letter = 'C';
  const occurrences = Rules.countOccurrences(ROUNDS[0][2], letter);
  await command(match, 'letter', {letter});
  assert.equal(match.getState().score, pendingValue * occurrences);
  assert.deepEqual(match.getState().lastWheelResult, {
    spinId: match.getState().spinMotion.id,
    value: pendingValue,
    status: 'hit',
    letter: letter,
    occurrences: occurrences,
    earned: pendingValue * occurrences,
    penalty: 0
  });
  assert.equal(match.getState().pendingValue, 0);
  await assert.rejects(command(match, 'letter', {letter}), {statusCode: 409});
});

test('an absent consonant on a normal round deducts points and does not start a penalty timer', async () => {
  const config = Rules.getConfig({scoring: {absentConsonantPenaltyPoints: 75}});
  const {match} = fixture({score: 400, config});
  await command(match, 'spin');
  await command(match, 'letter', {letter: 'X'});
  assert.equal(match.getState().score, 325);
  assert.equal(match.getState().lastWheelResult.status, 'miss');
  assert.equal(match.getState().lastWheelResult.letter, 'X');
  assert.equal(match.getState().lastWheelResult.penalty, 75);
  assert.equal(match.getState().lastWheelResult.earned, 0);
  assert.equal(match.getState().penaltyUntil, 0);
  await command(match, 'spin');
  assert.ok(match.getState().pendingValue > 0);
});

test('CruciRuota and Last Round still use the numeric wheel', async () => {
  for (const index of [8, 9]) {
    const {match} = fixture({index});
    await command(match, 'spin');
    assert.ok(match.getState().pendingValue > 0, 'round ' + index);
  }
  for (const index of [5, 6, 7, 10, 11, 12]) {
    const {match} = fixture({index, bonus: index >= 10});
    await assert.rejects(command(match, 'spin'), {statusCode: 409});
  }
});

test('Express bankruptcy resets the entire accumulated pot', async () => {
  const {match, advance} = fixture({index: 3, score: 1500});
  await command(match, 'letter', {letter: 'A'});
  assert.equal(match.getState().score, 500);
  await command(match, 'spin');
  const hitLetter = 'G';
  await command(match, 'letter', {letter: hitLetter});
  assert.ok(match.getState().score > 500);
  await command(match, 'spin');
  await command(match, 'letter', {letter: 'X'});
  assert.equal(match.getState().score, 0);
  assert.equal(match.getState().lastWheelResult.status, 'bankrupt');
  assert.equal(match.getState().eliminated, true);
  assert.equal(match.getState().pendingValue, 0);
  assert.equal(match.getState().penaltyUntil, 0);
  advance(60000);
  await assert.rejects(command(match, 'spin'), {statusCode: 409});
});

test('vowels spend accumulated points and reject duplicate or unaffordable purchases', async () => {
  const {match} = fixture({score: 1200});
  await command(match, 'letter', {letter: 'A'});
  assert.equal(match.getState().score, 200);
  await assert.rejects(command(match, 'letter', {letter: 'A'}), {statusCode: 409});
  await assert.rejects(command(match, 'letter', {letter: 'E'}), {statusCode: 409});
  assert.equal(match.getState().score, 200);
});

test('correct solution is normalized and awards only the configured bonus once', async () => {
  const config = Rules.getConfig({scoring: {solveBonus: 350}});
  const {match} = fixture({score: 700, config});
  await command(match, 'solve', {solution: ROUNDS[0][2].toLowerCase().replaceAll('à', 'a')});
  assert.equal(match.getState().solved, true);
  assert.equal(match.getState().score, 1050);
  await command(match, 'solve', {solution: ROUNDS[0][2]});
  assert.equal(match.getState().score, 1050);
});

test('regular correct solves award bonus; final boards have no pot and regia reveal gives none', async () => {
  const config = Rules.getConfig({scoring: {solveBonus: 275}});
  const wonder = fixture({index: 10, score: 300, bonus: true, config});
  await assert.rejects(command(wonder.match, 'start-wonder'), {statusCode: 409});
  for (const letter of ['T', 'H', 'S', 'F', 'P', 'A']) await command(wonder.match, 'letter', {letter});
  assert.equal(wonder.match.getState().wonderLettersReady, true);
  await command(wonder.match, 'start-wonder');
  await assert.rejects(command(wonder.match, 'letter', {letter: 'B'}), {statusCode: 409});
  await command(wonder.match, 'solve', {solution: ROUNDS[10][2]});
  assert.equal(wonder.match.getState().score, 0);

  const revealRound = fixture({score: 300, config});
  await command(revealRound.match, 'reveal');
  assert.equal(revealRound.match.getState().solved, true);
  assert.equal(revealRound.match.getState().score, 300);
});

test('CruciRuota accepts every required word in any order with extra punctuation or words', async () => {
  const {match} = fixture({index: 8, score: 200});
  await command(match, 'solve', {solution: 'FERMENTAZIONE, essiccazione! CONGELAMENTO / refrigerazione — sterilizzazione e pastorizzazione'});
  assert.equal(match.getState().solved, true);
  assert.equal(match.getState().score, 700);
});

test('wrong solution deducts configured points and Express bankrupts on wrong solution', async () => {
  const config = Rules.getConfig({scoring: {wrongSolvePenaltyPoints: 125}});
  const normal = fixture({score: 500, config});
  await command(normal.match, 'solve', {solution: 'NOT THE PHRASE'});
  assert.equal(normal.match.getState().score, 375);
  assert.equal(normal.match.getState().penaltyUntil, 0);

  const express = fixture({index: 3, score: 950});
  await command(express.match, 'spin');
  await command(express.match, 'solve', {solution: 'WRONG'});
  assert.equal(express.match.getState().score, 0);
  assert.equal(express.match.getState().lastWheelResult.status, 'bankrupt');
  assert.equal(express.match.getState().eliminated, true);
});

test('wrong Express solution bankrupts the pot after earnings and vowel purchases', async () => {
  const {match} = fixture({index: 3, score: 1500});
  await command(match, 'letter', {letter: 'A'});
  await command(match, 'spin');
  await command(match, 'letter', {letter: 'G'});
  await command(match, 'solve', {solution: 'NOT THE PHRASE'});
  assert.equal(match.getState().score, 0);
  assert.equal(match.getState().eliminated, true);
});

test('Triplete waits for Start, then flips one random board cell every interval', async () => {
  const {match, advance} = fixture({index: 5});
  advance(4999);
  assert.equal(match.tick(), false);
  assert.deepEqual(match.getState().tripleteCells, []);
  await command(match, 'solve', {solution: 'NOT THE PHRASE'});
  assert.equal(match.getState().solved, false);
  await command(match, 'start-triplete');
  const seed = match.getState().superfastSeed;
  assert.ok(Number.isInteger(seed) && seed > 0);
  const expectedOrder = Rules.tripleteRevealOrder(ROUNDS[5][2], seed);
  advance(4999);
  assert.equal(match.tick(), false);
  advance(1);
  assert.equal(match.tick(), true);
  assert.deepEqual(match.getState().tripleteCells, [expectedOrder[0]]);
  assert.deepEqual(match.getState().letters, []);
  assert.equal(match.getState().tripleteExpired, false);
  const totalCells = Rules.letterCellIndexes(ROUNDS[5][2]).length;
  assert.ok(totalCells > 1);
  assert.ok(expectedOrder.includes(0));
  for (let i = 1; i < totalCells; i++) { advance(5000); match.tick(); }
  assert.deepEqual(match.getState().tripleteCells, expectedOrder);
  assert.equal(match.getState().tripleteExpired, true);
  await command(match, 'solve', {solution: ROUNDS[5][2]});
  assert.equal(match.getState().solved, true);
  assert.equal(match.getState().tripleteExpired, false);
});

test('Triplete Superfast previews one cell, closes it and settles individual cells after 20 seconds', async () => {
  const {match, advance} = fixture({index: 7});
  await command(match, 'start-triplete');
  const tv = match.snapshot('tv');
  const regia = match.snapshot('regia');
  const countVisible = snapshot => snapshot.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter).length;
  assert.equal(countVisible(tv), 1);
  assert.equal(regia.superfastPreviewCellIndex, undefined);
  assert.equal(match.getState().letters.length, 0);
  advance(1000);
  assert.equal(countVisible(match.snapshot('tv')), 0);
  advance(1000);
  assert.equal(countVisible(match.snapshot('tv')), 1);
  advance(18000);
  assert.equal(match.tick(), true);
  assert.equal(match.getState().superfastPermanentCells.length, 1);
  assert.equal(countVisible(match.snapshot('tv')), 1);
  advance(2000);
  assert.equal(match.tick(), true);
  assert.equal(match.getState().superfastPermanentCells.length, 2);
  assert.equal(countVisible(match.snapshot('tv')), 2);
});

test('regular rounds do not accept or expose a timer', async () => {
  const {match} = fixture({score: 300});
  assert.equal(match.getState().remaining, 0);
  await assert.rejects(command(match, 'timer'), {statusCode: 400});
  await assert.rejects(command(match, 'set-timer', {seconds: 30}), {statusCode: 400});
});

test('finale timer is initialized once, pauses at stage changes and resumes without reset', async () => {
  const {match, advance} = fixture({index: 9, score: 1800});
  await command(match, 'scene', {scene: 'credits'});
  await command(match, 'next');
  assert.equal(match.getState().index, 10);
  assert.equal(match.getState().score, 0);
  assert.equal(match.getState().wonderTimerInitialized, false);
  assert.equal(match.getState().wonderStageStarted, false);
  assert.equal(match.getState().remaining, 60000);
  assert.equal(match.getState().deadline, 0);
  for (const letter of ['T', 'H', 'S', 'F', 'P', 'A']) await command(match, 'letter', {letter});
  await command(match, 'start-wonder');
  assert.equal(match.getState().score, 0);
  assert.equal(match.getState().remaining, 60000);
  assert.equal(match.getState().deadline, 160000);
  advance(10000);
  assert.equal(match.snapshot('regia').remaining, 50000);
  await command(match, 'stop-timer');
  assert.equal(match.getState().remaining, 50000);
  await command(match, 'solve', {solution: ROUNDS[10][2]});
  await command(match, 'next');
  assert.equal(match.getState().index, 11);
  assert.equal(match.getState().remaining, 50000);
  assert.equal(match.getState().deadline, 0);
  await command(match, 'start-wonder');
  assert.equal(match.getState().remaining, 50000);
  assert.equal(match.getState().deadline, 160000);
  assert.equal(match.getState().wonderStageStarted, true);
});

test('next follows the ordered rounds, finto finale, sigla and Wonders', async () => {
  const {match} = fixture({index: 0, score: 900});
  await command(match, 'scene', {scene: 'intro'});
  await command(match, 'next');
  assert.equal(match.getState().index, 0);
  assert.equal(match.getState().scene, 'board');
  for (let index = 1; index <= 9; index++) {
    await command(match, 'next');
    assert.equal(match.getState().index, index);
    assert.equal(match.getState().scene, 'board');
  }
  await command(match, 'next');
  assert.equal(match.getState().index, 9);
  assert.equal(match.getState().scene, 'congrats');
  await command(match, 'next');
  assert.equal(match.getState().scene, 'credits');
  await command(match, 'next');
  assert.equal(match.getState().index, 10);
  assert.equal(match.getState().scene, 'board');
  assert.equal(match.getState().bonus, true);
});

test('next opens Rapunzel from Wonder 3 even after timeout without a correct solve', async () => {
  const {match} = fixture({index: 12, bonus: true, solved: true, wonderTimerInitialized: true, wonderStageStarted: true, remaining: 0, deadline: 130000, overrides: {wonderFailed: true}});
  await command(match, 'next');
  assert.equal(match.getState().scene, 'video');
  assert.equal(match.getState().videoSlide, 'rapunzel');
  assert.equal(match.getState().videoRevision, 1);
  assert.equal(match.getState().videoSlideStartedAt, 0);
  await command(match, 'video-ready', {slide: 'rapunzel', revision: 1, ready: true}, 'tv');
  assert.equal(match.getState().videoSlideStartedAt, 100000);
  assert.equal(match.getState().deadline, 0);
});

test('next advances all three Wonders and opens the video only on the following command', async () => {
  const {match} = fixture({index: 10, bonus: true, wonderTimerInitialized: true, remaining: 60000});
  for (const letter of ['T', 'H', 'S', 'F', 'P', 'A']) await command(match, 'letter', {letter});
  await command(match, 'start-wonder');
  await command(match, 'solve', {solution: ROUNDS[10][2]});
  await command(match, 'next');
  assert.equal(match.getState().index, 11);
  await command(match, 'start-wonder');
  await command(match, 'solve', {solution: ROUNDS[11][2]});
  await command(match, 'next');
  assert.equal(match.getState().index, 12);
  await command(match, 'start-wonder');
  await command(match, 'solve', {solution: ROUNDS[12][2]});
  assert.equal(match.getState().scene, 'board');
  assert.equal(match.getState().finalSolvedCorrect, true);
  await command(match, 'next');
  assert.equal(match.getState().scene, 'video');
  assert.equal(match.getState().videoSlide, 'rapunzel');
});

test('correct final solve stays on the current scene and stops the shared timer', async () => {
  const {match} = fixture({index: 12, bonus: true, wonderTimerInitialized: true, wonderStageStarted: true, remaining: 30000, deadline: 130000});
  await command(match, 'solve', {solution: ROUNDS[12][2]});
  assert.equal(match.getState().scene, 'board');
  assert.equal(match.getState().finalSolvedCorrect, true);
  assert.equal(match.getState().deadline, 0);
  assert.equal(match.getState().remaining, 30000);
});

test('video commands are regia-only, gated to Wonder 3 and driven by authoritative timestamps', async () => {
  const early = fixture({index: 11, bonus: true});
  await assert.rejects(command(early.match, 'video-open'), {statusCode: 409});

  const config = Rules.getConfig({video: {rapunzelDurationMs: 1000, rapunzelFadeMs: 1500, disneyStartDelayMs: 4000, disneyFadeMs: 8000}});
  const {match, advance} = fixture({index: 12, bonus: true, config});
  await assert.rejects(command(match, 'video-open', {}, 'tv'), {statusCode: 403});
  await command(match, 'video-open');
  await reportAllVideoReady(match, 1);
  await command(match, 'video-play');
  assert.equal(match.getState().scene, 'video');
  assert.equal(match.getState().videoSlide, 'rapunzel');
  assert.equal(match.getState().videoRevision, 1);
  advance(999);
  match.tick();
  assert.equal(match.getState().videoSlide, 'rapunzel');
  advance(1);
  match.tick();
  assert.equal(match.getState().videoSlide, 'fuoco');
  assert.equal(match.getState().videoRevision, 2);
  assert.equal(match.getState().videoSlideStartedAt, 101000);
  await reportAllVideoReady(match, 2);

  await assert.rejects(command(match, 'video-slide', {slide: 'disney'}, 'tv'), {statusCode: 403});
  await command(match, 'video-slide', {slide: 'disney'});
  assert.equal(match.getState().videoSlide, 'disney');
  assert.equal(match.getState().videoTransitionStartedAt, 101000);
  assert.equal(match.getState().videoSlideStartedAt, 105000);
  assert.equal(match.getState().videoRevision, 3);
  await reportAllVideoReady(match, 3);
  advance(7999);
  match.tick();
  assert.equal(match.getState().videoTransitionStartedAt, 101000);
  advance(1);
  match.tick();
  assert.equal(match.getState().videoTransitionStartedAt, 0);
  assert.equal(match.getState().videoRevision, 3);
  assert.equal(match.getState().videoSlideStartedAt, 105000);

  await command(match, 'video-slide', {slide: 'fuoco'});
  assert.equal(match.getState().videoSlide, 'fuoco');
  assert.equal(match.getState().videoTransitionStartedAt, 0);
  assert.equal(match.getState().videoRevision, 4);
  await command(match, 'video-close');
  assert.equal(match.getState().scene, 'board');
  assert.equal(match.getState().videoRevision, 5);
});

test('video transitions wait for current TV readiness and reject stale reports', async () => {
  const config = Rules.getConfig({video: {rapunzelDurationMs: 1000, disneyStartDelayMs: 4000, disneyFadeMs: 8000}});
  const {match, advance} = fixture({index: 12, bonus: true, config});
  await command(match, 'video-open');
  await command(match, 'video-ready', {slide: 'rapunzel', revision: 1, ready: true}, 'tv');
  await command(match, 'video-play');
  advance(1000);
  match.tick();
  assert.equal(match.getState().videoSlide, 'rapunzel');
  await assert.rejects(command(match, 'video-slide', {slide: 'fuoco'}), {statusCode: 409});

  await command(match, 'video-ready', {slide: 'fuoco', revision: 1, ready: true}, 'tv');
  match.tick();
  assert.equal(match.getState().videoSlide, 'fuoco');
  assert.equal(match.getState().videoRevision, 2);
  assert.deepEqual(match.getState().videoReady, {rapunzel: false, fuoco: false, disney: false});
  await assert.rejects(command(match, 'video-slide', {slide: 'disney'}), {statusCode: 409});
  await assert.rejects(command(match, 'video-ready', {slide: 'disney', revision: 1, ready: true}, 'tv'), {statusCode: 409});

  await command(match, 'video-ready', {slide: 'fuoco', revision: 2, ready: true}, 'tv');
  await command(match, 'video-ready', {slide: 'disney', revision: 2, ready: true}, 'tv');
  await command(match, 'video-slide', {slide: 'disney'});
  assert.equal(match.getState().videoSlide, 'disney');
  assert.equal(match.getState().videoTransitionStartedAt, 101000);
  assert.equal(match.getState().videoSlideStartedAt, 105000);
});

test('video opens hidden and paused and starts only after regia Play', async () => {
  const config = Rules.getConfig({video: {rapunzelDurationMs: 1000, disneyStartDelayMs: 4000, disneyFadeMs: 8000}});
  const {match, advance} = fixture({index: 12, bonus: true, config});
  await command(match, 'video-open');
  assert.equal(match.getState().videoStarted, false);
  assert.equal(match.getState().videoPlaying, false);
  assert.equal(match.getState().videoPausedAt, 100000);
  await reportAllVideoReady(match, 1);
  advance(5000);
  match.tick();
  assert.equal(match.getState().videoSlide, 'rapunzel');
  assert.equal(match.getState().videoStarted, false);

  await command(match, 'video-play');
  assert.equal(match.getState().videoStarted, true);
  assert.equal(match.getState().videoPlaying, true);
  assert.equal(match.getState().videoStarts.rapunzel, 105000);
  assert.equal(match.getState().videoSlideStartedAt, 105000);
  assert.equal(match.getState().videoTransportRevision, 1);
  advance(999);
  match.tick();
  assert.equal(match.getState().videoSlide, 'rapunzel');
  advance(1);
  match.tick();
  assert.equal(match.getState().videoSlide, 'fuoco');
});

test('video pause freezes the timeline and resume shifts it without reloading', async () => {
  const config = Rules.getConfig({video: {rapunzelDurationMs: 1000, disneyStartDelayMs: 4000, disneyFadeMs: 8000}});
  const {match, advance} = fixture({index: 12, bonus: true, config});
  await command(match, 'video-open');
  await reportAllVideoReady(match, 1);
  await command(match, 'video-play');
  assert.equal(match.getState().videoStarts.rapunzel, 100000);
  advance(500);
  await command(match, 'video-pause');
  assert.equal(match.getState().videoPlaying, false);
  assert.equal(match.getState().videoPausedAt, 100500);
  assert.equal(match.getState().videoTransportRevision, 2);
  advance(20000);
  match.tick();
  assert.equal(match.getState().videoSlide, 'rapunzel');
  assert.equal(match.getState().videoStarts.rapunzel, 100000);

  await command(match, 'video-play');
  assert.equal(match.getState().videoPlaying, true);
  assert.equal(match.getState().videoPausedAt, 0);
  assert.equal(match.getState().videoStarts.rapunzel, 120000);
  assert.equal(match.getState().videoSlideStartedAt, 120000);
  assert.equal(match.getState().videoTransportRevision, 3);
  advance(499);
  match.tick();
  assert.equal(match.getState().videoSlide, 'rapunzel');
  advance(1);
  match.tick();
  assert.equal(match.getState().videoSlide, 'fuoco');
  assert.equal(match.getState().videoStarts.fuoco, 121000);
});

test('video seek and restart preserve readiness and freeze the Disney transition while paused', async () => {
  const config = Rules.getConfig({video: {rapunzelDurationMs: 60000, disneyStartDelayMs: 4000, disneyFadeMs: 8000}});
  const {match, advance} = fixture({index: 12, bonus: true, config});
  await command(match, 'video-open');
  await reportAllVideoReady(match, 1);
  await command(match, 'video-play');
  await command(match, 'video-slide', {slide: 'fuoco'});
  await reportAllVideoReady(match, 2);
  advance(5000);
  await command(match, 'video-seek', {deltaMs: 2000});
  assert.equal(match.getState().videoStarts.fuoco, 98000);
  assert.equal(match.getState().videoSlideStartedAt, 98000);
  assert.deepEqual(match.getState().videoReady, {rapunzel: true, fuoco: true, disney: true});
  await command(match, 'video-seek', {deltaMs: -1000});
  assert.equal(match.getState().videoStarts.fuoco, 99000);
  await command(match, 'video-pause');
  await command(match, 'video-restart');
  assert.equal(match.getState().videoStarts.fuoco, 105000);
  assert.equal(match.getState().videoPlaying, false);
  await command(match, 'video-play');

  await command(match, 'video-slide', {slide: 'disney'});
  await reportAllVideoReady(match, 3);
  assert.equal(match.getState().videoStarts.fuoco, 105000);
  assert.equal(match.getState().videoStarts.disney, 109000);
  advance(2000);
  await command(match, 'video-pause');
  const pausedTransition = match.getState().videoTransitionStartedAt;
  advance(5000);
  match.tick();
  assert.equal(match.getState().videoTransitionStartedAt, pausedTransition);
  await command(match, 'video-seek', {deltaMs: 1000});
  assert.equal(match.getState().videoTransitionStartedAt, pausedTransition - 1000);
  await command(match, 'video-restart');
  assert.equal(match.getState().videoTransitionStartedAt, 107000);
  assert.equal(match.getState().videoStarts.fuoco, 107000);
  assert.equal(match.getState().videoStarts.disney, 111000);
  assert.deepEqual(match.getState().videoReady, {rapunzel: true, fuoco: true, disney: true});
  await command(match, 'video-play');
  assert.equal(match.getState().videoTransitionStartedAt, 112000);
  assert.equal(match.getState().videoStarts.disney, 116000);
  await assert.rejects(command(match, 'video-pause', {}, 'tv'), {statusCode: 403});
});

test('Disney transition is accepted only from Fuoco', async () => {
  const {match} = fixture({index: 12, bonus: true});
  await command(match, 'video-open');
  await assert.rejects(command(match, 'video-slide', {slide: 'disney'}), {statusCode: 409});
  await reportAllVideoReady(match, 1);
  await command(match, 'video-slide', {slide: 'rapunzel'});
  await assert.rejects(command(match, 'video-slide', {slide: 'unknown'}), {statusCode: 400});
});

test('Wonder 2 TV stays blank until Start, then reveals every word edge', async () => {
  const {match} = fixture({index: 11, score: 0, bonus: true, wonderTimerInitialized: true, remaining: 60000});
  match.getState();
  const before = match.snapshot('tv');
  assert.equal(before.wheel.enabled, false);
  assert.equal(before.board.mode, 'edges');
  assert.equal(before.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter).length, 0);
  await command(match, 'start-wonder');
  const after = match.snapshot('tv');
  assert.equal(after.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter).length > 0, true);
  await assert.rejects(command(match, 'letter', {letter: 'A'}), {statusCode: 409});
});

test('finale timeout shows loss and reveals the active board after three seconds, not the gift', async () => {
  const {match, advance} = fixture({index: 9, score: 1000});
  await command(match, 'scene', {scene: 'credits'});
  await command(match, 'next');
  for (const letter of ['T', 'H', 'S', 'F', 'P', 'A']) await command(match, 'letter', {letter});
  await command(match, 'start-wonder');
  advance(60000);
  assert.equal(match.tick(), true);
  assert.equal(match.getState().wonderFailed, true);
  assert.equal(match.getState().solved, false);
  advance(2999);
  match.tick();
  assert.equal(match.getState().solved, false);
  advance(1);
  match.tick();
  assert.equal(match.getState().solved, true);
  const tv = match.snapshot('tv');
  assert.equal(tv.revealText, '');
});

test('manual PANIC clears pending spin and pauses the finale timer without clearing normal score', async () => {
  const {match, advance} = fixture({index: 9, score: 300});
  await command(match, 'scene', {scene: 'credits'});
  await command(match, 'next');
  for (const letter of ['T', 'H', 'S', 'F', 'P', 'A']) await command(match, 'letter', {letter});
  await command(match, 'start-wonder');
  advance(10000);
  await command(match, 'panic');
  assert.equal(match.getState().scene, 'neutral');
  assert.equal(match.getState().pendingValue, 0);
  assert.equal(match.getState().deadline, 0);
  assert.equal(match.getState().score, 0);
  assert.equal(match.getState().remaining, 50000);
});

test('audio commands are limited to the musical round and stop on round changes or PANIC', async () => {
  const musical = fixture({index: 4});
  await command(musical.match, 'audio-play');
  assert.equal(musical.match.getState().media, 'playing');
  await command(musical.match, 'select-round', {index: 5});
  assert.equal(musical.match.getState().media, 'stopped');

  const otherRound = fixture({index: 0});
  await assert.rejects(command(otherRound.match, 'audio-play'), {statusCode: 409});

  const panic = fixture({index: 4});
  await command(panic.match, 'audio-play');
  await command(panic.match, 'panic');
  assert.equal(panic.match.getState().media, 'stopped');

  const solved = fixture({index: 4});
  await command(solved.match, 'audio-play');
  await command(solved.match, 'reveal');
  assert.equal(solved.match.getState().media, 'stopped');
});

test('restored matches do not resume audio automatically', () => {
  const initialState = Object.assign(createInitialState(100000), {index: 4, scene: 'board', media: 'playing'});
  const match = createMatch({initialState, storage: null, now: () => 100000});
  assert.equal(match.getState().media, 'stopped');
});

test('direct Wonder selection preserves its fresh paused timer after reload', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruota-wonder-select-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const storage = createPersistence(path.join(directory, 'session.json'));
  let clock = 100000;
  const first = createMatch({now: () => clock, storage, initialState: createInitialState(clock)});
  await command(first, 'select-round', {index: 11});
  assert.equal(first.getState().remaining, 60000);
  assert.equal(first.getState().wonderTimerInitialized, false);
  clock += 1000;
  const recovered = createMatch({now: () => clock, storage});
  assert.equal(recovered.getState().remaining, 60000);
  assert.equal(recovered.getState().deadline, 0);
  await command(recovered, 'start-wonder');
  assert.equal(recovered.getState().deadline, clock + 60000);
});

test('video recovery preserves revision and timestamps and catches up authoritative transitions', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruota-video-state-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const storage = createPersistence(path.join(directory, 'session.json'));
  const config = Rules.getConfig({video: {rapunzelDurationMs: 1000, disneyStartDelayMs: 4000, disneyFadeMs: 8000}});
  let clock = 100000;
  const first = createMatch({now: () => clock, storage, config, initialState: Object.assign(createInitialState(clock), {index: 12, bonus: true})});
  await command(first, 'video-open');
  await reportAllVideoReady(first, 1);
  await command(first, 'video-play');
  await command(first, 'video-slide', {slide: 'fuoco'});
  await reportAllVideoReady(first, 2);
  await command(first, 'video-slide', {slide: 'disney'});
  assert.equal(storage.load().videoTransitionStartedAt, 100000);
  assert.equal(storage.load().videoSlideStartedAt, 104000);

  clock = 105000;
  const recovered = createMatch({now: () => clock, storage, config});
  assert.equal(recovered.getState().scene, 'video');
  assert.equal(recovered.getState().videoSlide, 'disney');
  assert.equal(recovered.getState().videoRevision, 3);
  assert.equal(recovered.getState().videoTransitionStartedAt, 100000);
  clock = 109000;
  recovered.tick();
  assert.equal(recovered.getState().videoTransitionStartedAt, 0);
  assert.equal(recovered.getState().videoRevision, 3);

  const rapunzel = createMatch({now: () => 102000, config, storage: null, initialState: Object.assign(createInitialState(100000), {index: 12, scene: 'video', videoSlide: 'rapunzel', videoRevision: 1, videoSlideStartedAt: 100000})});
  await reportAllVideoReady(rapunzel, 1);
  await command(rapunzel, 'video-play');
  rapunzel.tick();
  assert.equal(rapunzel.getState().videoSlide, 'fuoco');
  assert.equal(rapunzel.getState().videoRevision, 2);
  assert.equal(rapunzel.getState().videoSlideStartedAt, 102000);

  const legacy = createMatch({now: () => 100000, storage: null, initialState: Object.assign(createInitialState(100000), {index: 12, scene: 'video'})});
  assert.equal(legacy.getState().videoSlide, 'rapunzel');
  assert.equal(legacy.getState().videoRevision, 1);
  assert.equal(legacy.getState().videoSlideStartedAt, 0);
  await command(legacy, 'video-ready', {slide: 'rapunzel', revision: 1, ready: true}, 'tv');
  assert.equal(legacy.getState().videoSlideStartedAt, 100000);
});

test('Wonder 3 absent consonant can consume the last second and trigger the delayed reveal', async () => {
  const {match, advance} = fixture({index: 12, bonus: true, wonderTimerInitialized: true, wonderStageStarted: true, remaining: 1000, deadline: 101000});
  await command(match, 'letter', {letter: 'X'});
  assert.equal(match.getState().wonderFailed, true);
  assert.equal(match.getState().solved, false);
  advance(3000);
  match.tick();
  assert.equal(match.getState().solved, true);
  assert.equal(match.getState().finalSolvedCorrect, false);
});

test('match reload recovers score, wheel state and a safely paused timer', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruota-match-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const storage = createPersistence(path.join(directory, 'session.json'));
  let clock = 100000;
  const first = createMatch({
    now: () => clock,
    randomSpin: () => ({index: 0, turns: 4, durationMs: 3000}),
    storage,
    initialState: createInitialState(clock)
  });
  await command(first, 'select-round', {index: 0});
  await command(first, 'spin');
  const saved = storage.load();
  assert.equal(saved.deadline, 0);
  assert.equal(saved.remaining, 0);
  assert.ok(saved.pendingValue > 0);

  clock += 15000;
  const recovered = createMatch({now: () => clock, storage});
  assert.equal(recovered.getState().score, first.getState().score);
  assert.equal(recovered.getState().pendingValue, first.getState().pendingValue);
  assert.equal(recovered.getState().spinMotion, null);
  assert.equal(recovered.getState().deadline, 0);
  assert.equal(recovered.getState().remaining, 0);
  await command(recovered, 'letter', {letter: 'C'});
  assert.equal(recovered.getState().lastWheelResult.status, 'hit');
});

test('full match reset returns every game field to the initial state and clears undo history', async () => {
  const {match} = fixture({index: 4, score: 1250});
  await command(match, 'letter', {letter: 'A'});
  await command(match, 'spin');
  await command(match, 'letter', {letter: 'C'});
  await command(match, 'audio-play');
  assert.ok(match.getState().score > 0);

  await command(match, 'reset-match');
  const reset = match.getState();
  assert.equal(reset.index, 0);
  assert.equal(reset.scene, 'intro');
  assert.equal(reset.score, 0);
  assert.deepEqual(reset.letters, []);
  assert.equal(reset.solved, false);
  assert.equal(reset.pendingValue, 0);
  assert.equal(reset.sector, '');
  assert.equal(reset.spinId, 0);
  assert.equal(reset.spinMotion, null);
  assert.equal(reset.lastWheelResult, null);
  assert.equal(reset.media, 'stopped');
  assert.equal(reset.audioOutput, 'tv');
  assert.equal(reset.bonus, false);
  await assert.rejects(command(match, 'undo'), {statusCode: 409});
  await assert.rejects(command(match, 'reset-match', {}, 'tv'), {statusCode: 403});
});

test('audio output defaults to TV and can be changed only by regia', async () => {
  const {match} = fixture();
  assert.equal(match.getState().audioOutput, 'tv');
  await command(match, 'set-audio-output', {output: 'regia'});
  assert.equal(match.getState().audioOutput, 'regia');
  await command(match, 'set-audio-output', {output: 'tv'});
  assert.equal(match.getState().audioOutput, 'tv');
  await assert.rejects(command(match, 'set-audio-output', {output: 'browser'}, 'regia'), {statusCode: 400});
  await assert.rejects(command(match, 'set-audio-output', {output: 'regia'}, 'tv'), {statusCode: 403});
});

test('regia can request an audio test without changing the selected output', async () => {
  const {match} = fixture();
  await command(match, 'audio-test');
  assert.equal(match.getState().audioTestId, 1);
  assert.equal(match.getState().audioOutput, 'tv');
  await command(match, 'audio-test');
  assert.equal(match.getState().audioTestId, 2);
  await assert.rejects(command(match, 'audio-test', {}, 'tv'), {statusCode: 403});
});

test('a failed state persistence write rolls back the command in memory', async () => {
  const state = createInitialState(100000);
  state.scene = 'board';
  const match = createMatch({
    now: () => 100000,
    initialState: state,
    randomSpin: () => ({index: 0, turns: 4, durationMs: 3000}),
    storage: {load: () => null, save: () => { throw new Error('disk unavailable'); }}
  });
  const before = match.getState();
  await assert.rejects(command(match, 'spin'), /disk unavailable/);
  assert.deepEqual(match.getState(), before);
});
