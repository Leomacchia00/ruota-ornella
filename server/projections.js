'use strict';

require('../board-engine.js');
const Board = globalThis.RuotaBoard;
const Rules = require('../wheel-rules.js');
const {getRound, listRoundSummaries, REVEAL_TEXT} = require('./game-data.js');
const TV_SCENES = new Set(['intro', 'board', 'congrats', 'credits', 'bonus', 'video', 'reveal', 'neutral']);
const WONDER_ROUNDS = new Set([10, 11, 12]);
const VIDEO_SLIDES = new Set(['rapunzel', 'fuoco', 'disney']);

function projectVideo(current, wheelConfig) {
  const timing = Rules.getConfig(wheelConfig).video;
  return {
    slide: VIDEO_SLIDES.has(current.videoSlide) ? current.videoSlide : 'rapunzel',
    revision: Number.isInteger(current.videoRevision) && current.videoRevision >= 0 ? current.videoRevision : 0,
    slideStartedAt: Number.isFinite(current.videoSlideStartedAt) ? Math.max(0, current.videoSlideStartedAt) : 0,
    transitionStartedAt: Number.isFinite(current.videoTransitionStartedAt) ? Math.max(0, current.videoTransitionStartedAt) : 0,
    serverTime: Number.isFinite(current.serverTime) ? current.serverTime : Date.now(),
    timing: {
      rapunzelDurationMs: timing.rapunzelDurationMs,
      rapunzelFadeMs: timing.rapunzelFadeMs,
      disneyStartDelayMs: timing.disneyStartDelayMs,
      disneyFadeMs: timing.disneyFadeMs
    },
    available: {rapunzel: false, fuoco: false, disney: false},
    ready: {
      rapunzel: Boolean(current.videoReady && current.videoReady.rapunzel),
      fuoco: Boolean(current.videoReady && current.videoReady.fuoco),
      disney: Boolean(current.videoReady && current.videoReady.disney)
    },
    started: current.videoStarted === true,
    playing: current.videoStarted === true && current.videoPlaying !== false,
    pausedAt: Number.isFinite(current.videoPausedAt) ? Math.max(0, current.videoPausedAt) : 0,
    transportRevision: Number.isInteger(current.videoTransportRevision) && current.videoTransportRevision >= 0 ? current.videoTransportRevision : 0,
    starts: {
      rapunzel: Number.isFinite(current.videoStarts && current.videoStarts.rapunzel) ? Math.max(0, current.videoStarts.rapunzel) : 0,
      fuoco: Number.isFinite(current.videoStarts && current.videoStarts.fuoco) ? Math.max(0, current.videoStarts.fuoco) : 0,
      disney: Number.isFinite(current.videoStarts && current.videoStarts.disney) ? Math.max(0, current.videoStarts.disney) : 0
    }
  };
}

if (!Board) throw new Error('board-engine.js must initialize before server projections');

function normalizeLetters(letters) {
  return new Set((Array.isArray(letters) ? letters : []).map(Rules.normalize));
}

function makeCell(char, position, wordLength, cellIndex, letters, solved, mode, options) {
  const letter = Rules.isLetter(char);
  const config = options || {};
  let visible = !letter || solved || letters.has(Rules.normalize(char)) ||
    (mode === 'edges' && config.edgeVisible) ||
    (config.revealedCellIndexes && config.revealedCellIndexes.has(cellIndex));
  if (letter && config.forceMask && !solved) visible = false;
  if (letter && mode === 'superfast' && !solved) {
    visible = letters.has(Rules.normalize(char)) || config.permanentCellIndexes.has(cellIndex) || config.previewCellIndex === cellIndex;
  }
  return Object.freeze({value: visible ? char : null, visible: visible, isLetter: letter, cellIndex: letter ? cellIndex : null});
}

function projectWords(phrase, letters, solved, mode, options) {
  const layout = Board.layout(phrase, 23);
  let cellIndex = 0;
  return layout.lines.map(function (line) {
    return line.map(function (word) {
      const chars = Array.from(word);
      const edgePositions = new Set();
      if (mode === 'edges') {
        for (let i = 0; i < chars.length; i++) {
          if (!Rules.isLetter(chars[i])) continue;
          if (i === 0 || !Rules.isLetter(chars[i - 1])) edgePositions.add(i);
          if (i === chars.length - 1 || !Rules.isLetter(chars[i + 1])) edgePositions.add(i);
        }
      }
      return chars.map(function (char, index) {
        const thisCellIndex = Rules.isLetter(char) ? cellIndex++ : null;
        return makeCell(char, index, chars.length, thisCellIndex, letters, solved, mode, Object.assign({}, options, {
          edgeVisible: edgePositions.has(index)
        }));
      });
    });
  });
}

function crosswordCells(phrase, letters, solved) {
  const cells = new Map();
  const placed = [];
  function put(word, x, y, vertical) {
    for (let i = 0; i < word.length; i++) cells.set((x + (vertical ? 0 : i)) + ',' + (y + (vertical ? i : 0)), word[i]);
    placed.push({word: word, x: x, y: y, vertical: vertical});
  }
  const words = phrase.split(' ');
  put(words[0], 0, 0, false);
  for (const word of words.slice(1)) {
    let choice = null;
    for (const parent of placed) {
      const vertical = !parent.vertical;
      for (let i = 0; i < word.length; i++) for (let j = 0; j < parent.word.length; j++) {
        if (word[i] !== parent.word[j]) continue;
        const x = parent.x + (parent.vertical ? 0 : j) - (vertical ? 0 : i);
        const y = parent.y + (parent.vertical ? j : 0) - (vertical ? i : 0);
        let valid = true;
        let overlap = 0;
        for (let k = 0; k < word.length; k++) {
          const xx = x + (vertical ? 0 : k);
          const yy = y + (vertical ? k : 0);
          const at = cells.get(xx + ',' + yy);
          if (at && at !== word[k]) valid = false;
          if (at) overlap++;
          if (!at && (cells.has((xx + (vertical ? 1 : 0)) + ',' + (yy + (vertical ? 0 : 1))) ||
              cells.has((xx - (vertical ? 1 : 0)) + ',' + (yy - (vertical ? 0 : 1))))) valid = false;
        }
        if (cells.has((x - (vertical ? 0 : 1)) + ',' + (y - (vertical ? 1 : 0))) ||
            cells.has((x + (vertical ? 0 : word.length)) + ',' + (y + (vertical ? word.length : 0)))) valid = false;
        const score = Math.abs(x) + Math.abs(y);
        if (valid && overlap === 1 && (!choice || score < choice.score)) choice = {x: x, y: y, vertical: vertical, score: score};
      }
    }
    if (choice) put(word, choice.x, choice.y, choice.vertical);
  }
  const coords = Array.from(cells.keys(), function (key) { return key.split(',').map(Number); });
  const minX = Math.min(...coords.map(point => point[0]));
  const maxX = Math.max(...coords.map(point => point[0]));
  const minY = Math.min(...coords.map(point => point[1]));
  const maxY = Math.max(...coords.map(point => point[1]));
  const rows = [];
  let cellIndex = 0;
  for (let y = minY; y <= maxY; y++) {
    const row = [];
    for (let x = minX; x <= maxX; x++) {
      const char = cells.get(x + ',' + y);
      row.push(char
        ? makeCell(char, 1, 1, cellIndex++, letters, solved, 'normal', {})
        : Object.freeze({value: null, visible: false, isLetter: false, empty: true}));
    }
    rows.push(row);
  }
  return rows;
}

function projectTvSnapshot(state, wheelConfig) {
  const current = state || {};
  const round = getRound(current.index);
  if (!round) throw new RangeError('Unknown round index');
  const finalMode = WONDER_ROUNDS.has(round.index);
  const selectedLetters = Array.isArray(current.letters) ? current.letters : [];
  const wonder1Ready = round.index !== 10 || Boolean(current.wonderStageStarted);
  const wonderStageStarted = !finalMode || Boolean(current.wonderStageStarted);
  const letters = normalizeLetters(wonder1Ready ? selectedLetters : []);
  const solved = Boolean(current.solved);
  const mode = current.index === 8 ? 'crossword' : current.index === 11 ? 'edges' : current.index === 7 ? 'superfast' : 'normal';
  const projectionOptions = {
    forceMask: finalMode && !wonderStageStarted,
    permanentCellIndexes: new Set(Array.isArray(current.superfastPermanentCells) ? current.superfastPermanentCells : []),
    revealedCellIndexes: new Set(Array.isArray(current.tripleteCells) ? current.tripleteCells : []),
    previewCellIndex: Number.isInteger(current.superfastPreviewCellIndex) ? current.superfastPreviewCellIndex : null
  };
  const rows = mode === 'crossword'
    ? crosswordCells(round.phrase, letters, solved)
    : projectWords(round.phrase, letters, solved, mode, projectionOptions);
  const columns = Math.max(1, ...rows.map(line => mode === 'crossword'
    ? line.length
    : line.reduce((units, word) => units + word.length, 0) + Math.max(0, line.length - 1) * 1.5));
  return {
    version: 1,
    role: 'tv',
    audioOutput: current.audioOutput === 'regia' ? 'regia' : 'tv',
    audioTestId: Number.isInteger(current.audioTestId) ? current.audioTestId : 0,
    index: round.index,
    scene: TV_SCENES.has(current.scene) ? current.scene : 'board',
    round: {title: round.title, hint: round.hint},
    feedback: finalMode && typeof current.message === 'string' ? current.message : '',
    revealText: current.scene === 'video' && current.finalSolvedCorrect ? REVEAL_TEXT : '',
    board: {
      mode: mode,
      rows: rows,
      columns: columns,
      previewCellIndex: projectionOptions.previewCellIndex,
      permanentCellIndexes: Array.from(projectionOptions.permanentCellIndexes)
    },
    letters: Array.from(letters),
    score: finalMode ? null : Number.isFinite(current.score) ? current.score : 0,
    finalMode: finalMode,
    media: current.media === 'playing' ? 'playing' : 'stopped',
    wheel: {
      enabled: Rules.wheelAvailable(round.index, wheelConfig),
      segments: Rules.buildWheelSegments(wheelConfig),
      angle: Number.isFinite(current.angle) ? current.angle : 0,
      sector: /^\d+$/.test(String(current.sector || '')) ? String(current.sector) : '',
      pendingValue: Number.isFinite(current.pendingValue) ? current.pendingValue : 0,
      motion: current.pendingValue > 0 && current.spinMotion ? current.spinMotion : null,
      lastResult: current.lastWheelResult || null,
      canSpin: Boolean(current.canSpin)
    },
    timer: {
      enabled: finalMode,
      remaining: finalMode && Number.isFinite(current.remaining) ? Math.max(0, current.remaining) : 0,
      running: finalMode && Boolean(current.deadline),
      serverTime: Number.isFinite(current.serverTime) ? current.serverTime : Date.now()
    },
      status: {
        solved: solved,
        eliminated: Boolean(current.eliminated),
        trileteExpired: Boolean(current.tripleteExpired),
        penaltyRemaining: Number.isFinite(current.penaltyRemaining) ? Math.max(0, current.penaltyRemaining) : 0,
        wonderStageStarted: Boolean(current.wonderStageStarted),
        wonderLettersReady: Boolean(current.wonderLettersReady),
        wonderFailed: Boolean(current.wonderFailed),
        timeoutRevealRemaining: Number.isFinite(current.timeoutRevealRemaining) ? Math.max(0, current.timeoutRevealRemaining) : 0,
        connected: true
      },
      video: projectVideo(current, wheelConfig)
    };
  }

function projectRegiaSnapshot(state, wheelConfig) {
  const current = state || {};
  const round = getRound(current.index);
  if (!round) throw new RangeError('Unknown round index');
  return {
    version: 1,
    role: 'regia',
    audioOutput: current.audioOutput === 'regia' ? 'regia' : 'tv',
    audioTestId: Number.isInteger(current.audioTestId) ? current.audioTestId : 0,
    serverTime: Number.isFinite(current.serverTime) ? current.serverTime : Date.now(),
    index: round.index,
    scene: typeof current.scene === 'string' ? current.scene : 'board',
    round: {title: round.title, hint: round.hint, phrase: round.phrase},
    revealText: current.scene === 'video' && current.finalSolvedCorrect ? REVEAL_TEXT : '',
    rounds: listRoundSummaries(),
    board: projectTvSnapshot(current, wheelConfig).board,
    letters: Array.isArray(current.letters) ? current.letters.slice() : [],
    score: Number.isFinite(current.score) ? current.score : 0,
    roundStartScore: Number.isFinite(current.roundStartScore) ? current.roundStartScore : 0,
    roundGains: Number.isFinite(current.roundGains) ? current.roundGains : 0,
    wheel: {
      enabled: Rules.wheelAvailable(round.index, wheelConfig),
      segments: Rules.buildWheelSegments(wheelConfig),
      pendingValue: Number.isFinite(current.pendingValue) ? current.pendingValue : 0,
      angle: Number.isFinite(current.angle) ? current.angle : 0,
      sector: /^\d+$/.test(String(current.sector || '')) ? String(current.sector) : '',
      motion: current.pendingValue > 0 && current.spinMotion ? current.spinMotion : null,
      lastResult: current.lastWheelResult || null,
      canSpin: Boolean(current.canSpin)
    },
    scoring: {
      vowelCost: Rules.getConfig(wheelConfig).scoring.vowelCost,
      solveBonus: Rules.getConfig(wheelConfig).scoring.solveBonus,
      absentConsonantPenaltyPoints: Rules.getConfig(wheelConfig).scoring.absentConsonantPenaltyPoints,
      wrongSolvePenaltyPoints: Rules.getConfig(wheelConfig).scoring.wrongSolvePenaltyPoints
    },
    serverTime: Number.isFinite(current.serverTime) ? current.serverTime : Date.now(),
    penaltyRemaining: Number.isFinite(current.penaltyRemaining) ? Math.max(0, current.penaltyRemaining) : 0,
    canSpin: Boolean(current.canSpin),
    remaining: Number.isFinite(current.remaining) ? Math.max(0, current.remaining) : 0,
    deadline: Number.isFinite(current.deadline) ? current.deadline : 0,
    solved: Boolean(current.solved),
    eliminated: Boolean(current.eliminated),
    bonus: Boolean(current.bonus),
    tripleteExpired: Boolean(current.tripleteExpired),
    tripleteStarted: Boolean(current.tripleteStarted),
    wonderTimerInitialized: Boolean(current.wonderTimerInitialized),
    wonderStageStarted: Boolean(current.wonderStageStarted),
    wonderLettersReady: Boolean(current.wonderLettersReady),
    wonderFailed: Boolean(current.wonderFailed),
    timeoutRevealRemaining: Number.isFinite(current.timeoutRevealRemaining) ? Math.max(0, current.timeoutRevealRemaining) : 0,
    finalSolvedCorrect: Boolean(current.finalSolvedCorrect),
    penaltyUntil: Number.isFinite(current.penaltyUntil) ? current.penaltyUntil : 0,
      media: current.media === 'playing' ? 'playing' : 'stopped',
      message: typeof current.message === 'string' ? current.message : '',
      video: projectVideo(current, wheelConfig)
    };
  }

module.exports = Object.freeze({projectRegiaSnapshot: projectRegiaSnapshot, projectTvSnapshot: projectTvSnapshot});
