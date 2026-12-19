/* node --test tests/server-projections.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {ROUNDS, REVEAL_TEXT} = require('../server/game-data.js');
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

test('TV projection provides row-width metadata for responsive tile sizing', () => {
  const snapshot = projectTvSnapshot(roundState(0));
  assert.ok(Number.isFinite(snapshot.board.columns) && snapshot.board.columns > 0);
  const tvCss = require('node:fs').readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
  const gameClient = require('node:fs').readFileSync(require('node:path').join(__dirname, '../client/game-client.js'), 'utf8');
  assert.match(tvCss, /container-type:\s*inline-size/);
  assert.match(tvCss, /90cqw\s*\/\s*var\(--board-columns\)/);
  assert.match(tvCss, /animation:tile-flip\s+\.6s/);
  assert.match(tvCss, /\.wheel-wrap\.wheel-wrap--tv\{width:min\(100%,26vh,270px\)/);
  assert.match(gameClient, /Number\(board\.columns\)/);
  assert.match(gameClient, /flipOrder\.get\(cell\.cellIndex\)[\s\S]*?\* 600/);
  for (const width of [1280, 1920]) {
    const boardWidth = width * .62;
    const tileWidth = Math.min(boardWidth * .0335, boardWidth * .9 / snapshot.board.columns);
    assert.ok(tileWidth * snapshot.board.columns <= boardWidth * .9);
  }
});
