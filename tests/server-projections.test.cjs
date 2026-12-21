/* node --test tests/server-projections.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {ROUNDS, REVEAL_TEXT} = require('../server/game-data.js');
const Rules = require('../wheel-rules.js');
const {projectRegiaSnapshot, projectTvSnapshot} = require('../server/projections.js');

const clientAssets = [
  '../index.html',
  '../board-engine.js',
  '../wheel-rules.js',
  '../client/session-client.js',
  '../client/board-flips.js',
  '../client/wheel-motion.js',
  '../client/boot.js',
  '../client/tv-legacy.js',
  '../client/tv-remote.js',
  '../client/game-client.js',
  '../diagnostic.html',
  '../diagnostic.js',
  '../tv-legacy.html',
  '../video-placeholder.html'
].map(file => fs.readFileSync(path.join(__dirname, file), 'utf8'));

function roundState(index, overrides = {}) {
  return Object.assign({
    index,
    scene: 'board',
    letters: [],
    solved: false,
    score: 0,
    angle: 0,
    sector: '',
    pendingValue: 0,
    remaining: 45000,
    eliminated: false
  }, overrides);
}

function collectHiddenCells(node, hidden = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectHiddenCells(item, hidden);
  } else if (node && typeof node === 'object') {
    if (node.visible === false) hidden.push(node);
    for (const value of Object.values(node)) collectHiddenCells(value, hidden);
  }
  return hidden;
}

function allKeys(node, keys = []) {
  if (Array.isArray(node)) {
    for (const item of node) allKeys(item, keys);
  } else if (node && typeof node === 'object') {
    keys.push(...Object.keys(node));
    for (const value of Object.values(node)) allKeys(value, keys);
  }
  return keys;
}

test('all canonical rounds exist only in server game data, not public client assets', () => {
  assert.equal(ROUNDS.length, 13);
  for (const [, , phrase] of ROUNDS) {
    assert.ok(!clientAssets.some(source => source.includes(phrase)), 'Client bundle contains answer: ' + phrase);
  }
  assert.ok(!clientAssets.some(source => source.includes(REVEAL_TEXT)), 'Client bundle contains the final surprise');
  assert.ok(clientAssets[0].includes('./client/boot.js'));
  assert.ok(clientAssets[0].includes('./client/wheel-motion.js') === false);
  assert.ok(!clientAssets[0].includes('./game.js'));
});

test('regia snapshot contains canonical phrase and scoring control data', () => {
  const snapshot = projectRegiaSnapshot(roundState(0));
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.round.phrase, ROUNDS[0][2]);
  assert.deepEqual(snapshot.letters, []);
  assert.equal(snapshot.score, 0);
});

test('TV snapshot omits the unrevealed standard-board answer from values and field names', () => {
  const snapshot = projectTvSnapshot(roundState(0, {hostSecret: ROUNDS[0][2], message: ROUNDS[0][2]}));
  const serialized = JSON.stringify(snapshot);
  assert.equal(snapshot.round.title, ROUNDS[0][0]);
  assert.equal(snapshot.round.hint, ROUNDS[0][1]);
  assert.ok(!serialized.includes(ROUNDS[0][2]));
  assert.ok(!allKeys(snapshot).some(key => /answer|solution|phrase/i.test(key)));
  assert.ok(!JSON.stringify(snapshot).includes('hostSecret'));
  const hidden = collectHiddenCells(snapshot.board.rows);
  assert.ok(hidden.length > 0);
  assert.ok(hidden.every(cell => cell.value === null));
});

test('TV snapshot reveals only called letters plus punctuation on standard boards', () => {
  const phrase = ROUNDS[0][2];
  const snapshot = projectTvSnapshot(roundState(0, {letters: ['C']}));
  const cells = snapshot.board.rows.flat(2);
  const revealedLetters = cells.filter(cell => cell.visible && cell.isLetter).map(cell => cell.value);
  const hidden = cells.filter(cell => cell.visible === false);
  assert.ok(revealedLetters.length > 0);
  assert.ok(revealedLetters.every(char => char === 'C'));
  assert.ok(hidden.every(cell => cell.value === null));
  assert.ok(!JSON.stringify(snapshot).includes(phrase));
});

test('TV projection exposes musical playback state without the answer', () => {
  const snapshot = projectTvSnapshot(roundState(4, {media: 'playing'}));
  assert.equal(snapshot.media, 'playing');
  assert.ok(!JSON.stringify(snapshot).includes(ROUNDS[4][2]));
});

test('TV snapshot builds a redacted crossword projection without answer strings', () => {
  const snapshot = projectTvSnapshot(roundState(8));
  assert.equal(snapshot.board.mode, 'crossword');
  assert.ok(snapshot.board.rows.length > 0);
  assert.ok(collectHiddenCells(snapshot.board.rows).length > 0);
  assert.ok(!JSON.stringify(snapshot).includes(ROUNDS[8][2]));
  assert.ok(!allKeys(snapshot).some(key => /answer|solution|phrase/i.test(key)));
});

test('bonus edge-board TV projection exposes only word edges before solve', () => {
  const snapshot = projectTvSnapshot(roundState(11));
  assert.equal(snapshot.board.mode, 'edges');
  assert.ok(collectHiddenCells(snapshot.board.rows).length > 0);
  assert.ok(!JSON.stringify(snapshot).includes(ROUNDS[11][2]));
});

test('solved TV projection reveals cells only after explicit solved state', () => {
  const snapshot = projectTvSnapshot(roundState(0, {solved: true}));
  assert.equal(collectHiddenCells(snapshot.board.rows).length, 0);
  const visibleText = snapshot.board.rows.flat(2).map(cell => cell.value || '').join('');
  assert.ok(visibleText.includes('CONILMATCHA'));
});

test('the final surprise enters the TV projection only after the reveal scene starts', () => {
  const before = projectTvSnapshot(roundState(12));
  const after = projectTvSnapshot(roundState(12, {scene: 'video', finalSolvedCorrect: true}));
  assert.equal(before.revealText, '');
  assert.equal(after.revealText, REVEAL_TEXT);
});

test('video projection exposes playback state and timing without leaking round data', () => {
  const state = roundState(12, {
    scene: 'video',
    videoSlide: 'disney',
    videoRevision: 7,
    videoSlideStartedAt: 104000,
    videoTransitionStartedAt: 100000,
    videoReady: {rapunzel: true, fuoco: false, disney: true},
    videoStarted: true,
    videoPlaying: false,
    videoPausedAt: 100500,
    videoTransportRevision: 4,
    videoStarts: {rapunzel: 100000, fuoco: 101000, disney: 104000},
    serverTime: 101000,
    hostSecret: ROUNDS[12][2]
  });
  const tv = projectTvSnapshot(state, Rules.getConfig());
  assert.equal(tv.video.slide, 'disney');
  assert.equal(tv.video.revision, 7);
  assert.equal(tv.video.slideStartedAt, 104000);
  assert.equal(tv.video.transitionStartedAt, 100000);
  assert.deepEqual(tv.video.ready, {rapunzel: true, fuoco: false, disney: true});
  assert.equal(tv.video.started, true);
  assert.equal(tv.video.playing, false);
  assert.equal(tv.video.pausedAt, 100500);
  assert.equal(tv.video.transportRevision, 4);
  assert.deepEqual(tv.video.starts, {rapunzel: 100000, fuoco: 101000, disney: 104000});
  assert.equal(tv.video.serverTime, 101000);
  assert.equal(tv.video.timing.disneyStartDelayMs, 4000);
  assert.equal(tv.video.timing.disneyFadeMs, 8000);
  assert.ok(!JSON.stringify(tv).includes(ROUNDS[12][2]));
  assert.ok(!JSON.stringify(tv).includes('hostSecret'));
  assert.equal(projectRegiaSnapshot(state, Rules.getConfig()).video.revision, 7);
});

test('Wonder 1 keeps the TV concealed until Start, then reveals the preselected letters together', () => {
  const selected = ['T', 'H', 'S', 'F', 'P', 'A'];
  const before = projectTvSnapshot(roundState(10, {wonderStageStarted: false, wonderLettersReady: true, letters: selected}));
  assert.equal(before.finalMode, true);
  assert.equal(before.wheel.enabled, false);
  assert.equal(before.score, null);
  assert.equal(before.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter).length, 0);

  const after = projectTvSnapshot(roundState(10, {wonderStageStarted: true, wonderLettersReady: true, letters: selected}));
  const visibleLetters = after.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter).map(cell => cell.value);
  assert.ok(visibleLetters.length > 0);
  assert.ok(visibleLetters.every(letter => selected.includes(letter)));

  const partial = projectTvSnapshot(roundState(10, {wonderStageStarted: true, letters: ['T', 'H', 'S']}));
  const partialVisible = [...new Set(partial.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter).map(cell => cell.value))];
  assert.deepEqual(partialVisible.sort(), ['H', 'S', 'T']);
});

test('Wonder 2 edge letters are hidden before Start and reveal every word edge after it', () => {
  const before = projectTvSnapshot(roundState(11, {wonderStageStarted: false}));
  assert.equal(before.wheel.enabled, false);
  assert.equal(before.board.mode, 'edges');
  assert.equal(before.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter).length, 0);

  const after = projectTvSnapshot(roundState(11, {wonderStageStarted: true}));
  const visible = after.board.rows.flat(2).filter(cell => cell.visible && cell.isLetter);
  assert.ok(visible.length > 0);
  assert.ok(after.board.rows.flat().some(word => word.length === 1));
});

test('Wonder 2 uses the requested phrase and exposes edges of apostrophe-separated words', () => {
  assert.equal(ROUNDS[11][2], "VERSO L'INFINITO E OLTRE!");
  const snapshot = projectTvSnapshot(roundState(11, {wonderStageStarted: true}));
  const pattern = snapshot.board.rows
    .map(line => line.map(word => word.map(cell => cell.value === null ? '.' : cell.value).join('')).join(' '))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  assert.equal(pattern, "V...O L'I......O E O...E!");
});

test('Wonder rounds expose a redacted feedback message; other rounds expose none', () => {
  const wonder = projectTvSnapshot(roundState(12, {message: 'Consonante assente: −1 secondo'}));
  assert.equal(wonder.feedback, 'Consonante assente: −1 secondo');
  const regular = projectTvSnapshot(roundState(0, {message: 'Consonante assente: −100 punti'}));
  assert.equal(regular.feedback, '');
  const regia = projectRegiaSnapshot(roundState(12, {message: 'Consonante assente: −1 secondo'}));
  assert.equal(regia.message, 'Consonante assente: −1 secondo');
});

test('Triplete reveals individual cells in random board order', () => {
  const phrase = 'PAPPA PRONTA';
  const seed = 99;
  const first = Rules.nextAutoCell(phrase, [], seed);
  const state = roundState(5, {tripleteStarted: true, tripleteCells: [first]});
  const tv = projectTvSnapshot(state);
  const visible = tv.board.rows.flat(2).filter(cell => cell.isLetter && cell.visible);
  assert.equal(visible.length, 1);
  assert.ok(visible[0].cellIndex === first);
  assert.notEqual(first, 0);
  const regia = projectRegiaSnapshot(state);
  assert.deepEqual(
    regia.board.rows.flat(2).filter(cell => cell.isLetter && cell.visible).map(cell => cell.cellIndex),
    [first]
  );
  assert.ok(Rules.tripleteRevealOrder(phrase, seed).includes(first));
});

test('TV projection provides row-width metadata for responsive tile sizing', () => {
  const snapshot = projectTvSnapshot(roundState(0));
  assert.ok(Number.isFinite(snapshot.board.columns) && snapshot.board.columns > 0);
  const tvCss = require('node:fs').readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
  const gameClient = require('node:fs').readFileSync(require('node:path').join(__dirname, '../client/game-client.js'), 'utf8');
  assert.match(tvCss, /container-type:\s*inline-size/);
  assert.match(tvCss, /90cqw\s*\/\s*var\(--board-columns\)/);
  assert.match(tvCss, /animation:tile-flip\s+\.6s/);
  assert.match(tvCss, /\.wheel-wrap\.wheel-wrap--tv\{width:min\(100%,29vh,300px\)/);
  assert.match(tvCss, /\.wheel-wrap::before\{[^}]*border-radius:50%;[^}]*box-shadow:/);
  assert.match(tvCss, /\.wheel::before\{[^}]*repeating-conic-gradient/);
  assert.match(tvCss, /\.wheel-spin-overlay\{position:absolute;inset:0/);
  assert.match(tvCss, /\.tv-console--wheel-spinning\{height:100vh;height:100svh;min-height:100svh\}/);
  assert.match(tvCss, /\.wheel-wrap\.wheel-wrap--tv-fullscreen\{width:min\(82vmin,780px\)/);
  assert.match(tvCss, /\.wheel-peg\{position:absolute/);
  assert.match(tvCss, /\.wheel-pointer--hit\{animation:/);
  assert.match(tvCss, /\.board-light\{[^}]*animation:board-light-sequence/);
  assert.match(tvCss, /\.board\{[^}]*var\(--scene-tone\)/);
  assert.match(tvCss, /\.board--puzzle \.tile\{[^}]*var\(--scene-tone\)/);
  assert.match(gameClient, /function positionBoardLights\(\)/);
  assert.match(gameClient, /TICK_MIN_INTERVAL_MS = 40/);
  assert.match(gameClient, /requestAnimationFrame\(tickWheelFrame\)/);
  assert.match(gameClient, /spinTransitionArmed = true/);
  assert.match(gameClient, /element\.style\.transition = transition/);
  assert.doesNotMatch(gameClient, /setInterval\(tickWheelMotion, 50\)/);
  assert.doesNotMatch(gameClient, /querySelectorAll\('\.wheel'\)\.forEach\(element => \{ element\.style\.transform = 'rotate\(' \+ angle/);
  assert.match(gameClient, /if \(role === 'tv'\) \{\s*wheelMotion\.start/);
  assert.match(gameClient, /regiaBusyUntil/);
  assert.match(gameClient, /command === 'spin' && role === 'tv'\) spinPending = true/);
  assert.doesNotMatch(gameClient, /if \(command === 'spin'\) spinPending = true/);
  assert.match(gameClient, /function startWheelFrameLoop\(\)\s*\{[^}]*\}/);
  assert.match(tvCss, /\.tv-console--wheel-spinning \.wheel::before\{filter:none/);
  assert.match(tvCss, /\.tv-console--wheel-spinning \.board-light\{animation:none/);
  assert.match(tvCss, /\.tv-console--wheel-spinning \.wheel-wrap::after\{display:none\}/);
  assert.match(gameClient, /wheelBusy\(\) \? '<p class="muted">La ruota sta girando…<\/p>' : wheelMarkup/);
  assert.match(gameClient, /function positionBoardLights\(\)/);
  assert.match(gameClient, /rotate\(' \+ angle\.toFixed\(2\) \+ 'deg\) translateY\(-' \+ radius \+ 'px\) rotate\(-90deg\)"/);
  assert.doesNotMatch(gameClient, /function labelColor/);
  assert.match(tvCss, /\.wheel-pointer-spring\{/);
  assert.match(tvCss, /\.wheel-pointer-body\{/);
  assert.match(tvCss, /\.wheel-label\{[^}]*#ffd60a|\.wheel-label\{[^}]*text-shadow:[^}]*#101b26/);
  assert.match(gameClient, /wheelResultCard\(lastWheelResult, 'tv'\)/);
  assert.match(tvCss, /\.wheel-result-hero\{position:absolute/);
  assert.match(tvCss, /\.wheel-result-dock--flight-target\{visibility:hidden\}/);
  assert.match(tvCss, /\.wheel-spin-overlay\{position:absolute;inset:0/);
  assert.match(tvCss, /\.wheel-wrap--tv-fullscreen\{width:min\(82vmin,780px\)/);
  assert.match(tvCss, /\.wheel-pointer--hit\{animation:/);
  assert.match(tvCss, /\.tv-console::before\{[^}]*width:200vmax;height:200vmax;[^}]*repeating-conic-gradient/);
  assert.doesNotMatch(tvCss, /\.tv-board-panel::before\{/);
  assert.match(tvCss, /\.tv-console\{[^}]*overflow:hidden/);
  assert.match(tvCss, /\.regia-primary-panel\{order:1\}[^}]*\.regia-keys-panel\{order:2\}[^}]*\.regia-stage-panel\{order:3\}/);
  assert.match(tvCss, /\.layout>section,\.layout>\.right\{display:contents\}/);
  assert.match(gameClient, /Number\(board\.columns\)/);
  assert.doesNotMatch(gameClient, /<span class="tv-round">/);
  assert.doesNotMatch(gameClient, /<span>MONTEPREMI '\s*\+ formatPoints\(snapshot\.score\)/);
  assert.match(gameClient, /class="panel regia-stage-panel"/);
  assert.match(gameClient, /class="panel regia-keys-panel"/);
  assert.match(gameClient, /wheelMarkup\(snapshot\.wheel, 'tv-fullscreen', false\)/);
  assert.match(gameClient, /wheelPegs\(segments\.length, size\)/);
  assert.match(gameClient, /Board\.lights\(\)/);
  assert.match(gameClient, /function wheelPointer\(\)/);
  assert.match(gameClient, /wheelResultCard\(lastWheelResult, 'tv'\)/);
  assert.match(gameClient, /function flyWheelHero\(spinId\)/);
  assert.match(gameClient, /data-action="reset-connections"/);
  assert.match(gameClient, /fetch\('\/api\/session\/reset'/);
  assert.match(gameClient, /button\('Azzera partita', 'reset-match', 'danger'\)/);
  assert.match(gameClient, /AZZERARE L’INTERA PARTITA\?/);
  assert.match(gameClient, /role !== audioOutputRole\(current\)/);
  assert.match(gameClient, /class="panel audio-output-panel"/);
  assert.match(gameClient, /function syncAudioTest\(snapshot\)/);
  assert.match(gameClient, /button\('Prova audio ' \+ outputName, 'audio-test'/);
  assert.doesNotMatch(gameClient, /data-action="enable-sfx"/);
  assert.match(gameClient, /role !== audioOutputRole\(current\)/);
  assert.match(gameClient, /wheelOverlay \? ' tv-console--wheel-spinning'/);
  assert.match(gameClient, /flipOrder\.get\(cell\.cellIndex\)[\s\S]*?\* 600/);
  for (const width of [1280, 1920]) {
    const boardWidth = width * .62;
    const tileWidth = Math.min(boardWidth * .0335, boardWidth * .9 / snapshot.board.columns);
    assert.ok(tileWidth * snapshot.board.columns <= boardWidth * .9);
  }
});

test('TV and regia receive the same compact spin motion only while a value is pending', () => {
  const spinMotion = {id: 4, durationMs: 3400, fromAngle: 0, targetAngle: 1080};
  const spinning = roundState(0, {spinMotion, pendingValue: 200, angle: 1080, sector: '200'});
  assert.deepEqual(projectTvSnapshot(spinning).wheel.motion, spinMotion);
  assert.deepEqual(projectRegiaSnapshot(spinning).wheel.motion, spinMotion);

  const settled = projectTvSnapshot(Object.assign({}, spinning, {pendingValue: 0}));
  assert.equal(settled.wheel.motion, null);
});

test('TV and regia receive the latest pending or resolved wheel result for the value dock', () => {
  const result = {spinId: 7, value: 200, status: 'hit', letter: 'A', occurrences: 3, earned: 600, penalty: 0};
  const state = roundState(0, {lastWheelResult: result, pendingValue: 0, score: 600});
  assert.deepEqual(projectTvSnapshot(state).wheel.lastResult, result);
  assert.deepEqual(projectRegiaSnapshot(state).wheel.lastResult, result);
});

test('TV and regia share the selected audio output, defaulting to TV', () => {
  assert.equal(projectTvSnapshot(roundState(0)).audioOutput, 'tv');
  assert.equal(projectRegiaSnapshot(roundState(0)).audioOutput, 'tv');
  const regiaOutput = roundState(0, {audioOutput: 'regia'});
  assert.equal(projectTvSnapshot(regiaOutput).audioOutput, 'regia');
  assert.equal(projectRegiaSnapshot(regiaOutput).audioOutput, 'regia');
  assert.equal(projectTvSnapshot(roundState(0, {audioTestId: 3})).audioTestId, 3);
  assert.equal(projectRegiaSnapshot(roundState(0, {audioTestId: 3})).audioTestId, 3);
});
