'use strict';

const crypto = require('node:crypto');
const Rules = require('../wheel-rules.js');
const {ROUNDS, getRound} = require('./game-data.js');
const {projectRegiaSnapshot, projectTvSnapshot} = require('./projections.js');
const {createPersistence, defaultStatePath} = require('./persistence.js');

const EXPRESS_INDEX = 3;
const TRIPLETE_INDEXES = new Set([5, 6, 7]);
const SUPERFAST_INDEX = 7;
const WONDER_INDEXES = new Set([10, 11, 12]);
const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
const ALPHABET = /^[A-Z]$/;
const VALID_SCENES = new Set(['intro', 'board', 'congrats', 'credits', 'bonus', 'video', 'reveal', 'neutral']);
const MAX_SCORE = 1_000_000_000;
const HISTORY_LIMIT = 40;

function createInitialState(now = Date.now()) {
  return {
    index: 0,
    scene: 'intro',
    letters: [],
    solved: false,
    score: 0,
    roundStartScore: 0,
    roundGains: 0,
    pendingValue: 0,
    eliminated: false,
    penaltyUntil: 0,
    solveBonusAwarded: false,
    autoStartedAt: 0,
    autoNextAt: 0,
    tripleteExpired: false,
    tripleteStarted: false,
    tripleteCells: [],
    superfastSeed: 0,
    superfastPermanentCells: [],
    superfastAllOpen: false,
    wonderTimerInitialized: false,
    wonderStageStarted: false,
    wonderLettersReady: false,
    wonderFailed: false,
    wonderTimeoutRevealAt: 0,
    wonderTimeoutRevealed: false,
    finalSolvedCorrect: false,
    videoSlide: 'rapunzel',
    videoRevision: 0,
    videoSlideStartedAt: 0,
    videoTransitionStartedAt: 0,
    videoReady: {rapunzel: false, fuoco: false, disney: false},
    videoStarted: false,
    videoPlaying: true,
    videoPausedAt: 0,
    videoTransportRevision: 0,
    videoStarts: {rapunzel: 0, fuoco: 0, disney: 0},
    remaining: 0,
    deadline: 0,
    bonus: false,
    angle: 0,
    sector: '',
    spinId: 0,
    spinMotion: null,
    lastWheelResult: null,
    audioOutput: 'tv',
    audioTestId: 0,
    message: '',
    media: 'stopped',
    updatedAt: now
  };
}

function stateError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeState(saved, now) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Saved match state is invalid');
  if (!Number.isInteger(saved.index) || saved.index < 0 || saved.index >= ROUNDS.length) throw new Error('Saved match round is invalid');
  if (!Number.isFinite(saved.score) || saved.score < 0 || saved.score > MAX_SCORE) throw new Error('Saved match score is invalid');
  if (!Number.isFinite(saved.roundStartScore) || saved.roundStartScore < 0 || saved.roundStartScore > MAX_SCORE) throw new Error('Saved match round score is invalid');
  if (!Number.isFinite(saved.roundGains) || saved.roundGains < 0 || saved.roundGains > MAX_SCORE) throw new Error('Saved match round gains are invalid');
  if (!Array.isArray(saved.letters) || saved.letters.some(letter => typeof letter !== 'string' || !ALPHABET.test(Rules.normalize(letter)))) {
    throw new Error('Saved match letters are invalid');
  }
  const merged = Object.assign(createInitialState(now), saved);
  merged.letters = Array.from(new Set(merged.letters.map(Rules.normalize)));
  merged.penaltyUntil = 0;
  merged.media = 'stopped';
  merged.spinMotion = null;
  if (merged.scene === 'video') {
    if (merged.deadline > now) merged.remaining = Math.max(0, merged.deadline - now);
    merged.deadline = 0;
    if (!merged.videoRevision) merged.videoRevision = 1;
  } else {
    merged.videoTransitionStartedAt = 0;
  }
  if (!['rapunzel', 'fuoco', 'disney'].includes(merged.videoSlide)) throw new Error('Saved video slide is invalid');
  if (!Number.isInteger(merged.videoRevision) || merged.videoRevision < 0) throw new Error('Saved video revision is invalid');
  if (!Number.isFinite(merged.videoSlideStartedAt) || merged.videoSlideStartedAt < 0 || !Number.isFinite(merged.videoTransitionStartedAt) || merged.videoTransitionStartedAt < 0) {
    throw new Error('Saved video timing is invalid');
  }
  if (merged.videoSlide !== 'disney') merged.videoTransitionStartedAt = 0;
  merged.videoReady = {rapunzel: false, fuoco: false, disney: false};
  merged.videoStarted = merged.videoStarted === true;
  merged.videoPlaying = merged.videoPlaying !== false;
  if (!Number.isFinite(merged.videoPausedAt) || merged.videoPausedAt < 0) merged.videoPausedAt = 0;
  if (!merged.videoPlaying && !merged.videoPausedAt) merged.videoPausedAt = now;
  if (merged.scene !== 'video') {
    merged.videoStarted = false;
    merged.videoPlaying = true;
    merged.videoPausedAt = 0;
  } else if (!merged.videoStarted) {
    merged.videoPlaying = false;
    if (!merged.videoPausedAt) merged.videoPausedAt = now;
  }
  if (!Number.isInteger(merged.videoTransportRevision) || merged.videoTransportRevision < 0) throw new Error('Saved video transport revision is invalid');
  const videoStarts = merged.videoStarts && typeof merged.videoStarts === 'object' ? merged.videoStarts : {};
  merged.videoStarts = {
    rapunzel: Number.isFinite(videoStarts.rapunzel) && videoStarts.rapunzel >= 0 ? videoStarts.rapunzel : 0,
    fuoco: Number.isFinite(videoStarts.fuoco) && videoStarts.fuoco >= 0 ? videoStarts.fuoco : 0,
    disney: Number.isFinite(videoStarts.disney) && videoStarts.disney >= 0 ? videoStarts.disney : 0
  };
  if (!Number.isInteger(merged.spinId) || merged.spinId < 0) throw new Error('Saved wheel spin id is invalid');
  if (merged.audioOutput !== 'tv' && merged.audioOutput !== 'regia') throw new Error('Saved audio output is invalid');
  if (!Number.isInteger(merged.audioTestId) || merged.audioTestId < 0) throw new Error('Saved audio test id is invalid');
  if (merged.lastWheelResult !== null) {
    const result = merged.lastWheelResult;
    if (!result || typeof result !== 'object' || !Number.isInteger(result.spinId) || result.spinId < 1 ||
        !Number.isFinite(result.value) || result.value <= 0 || !['pending', 'hit', 'miss', 'bankrupt'].includes(result.status) ||
        typeof result.letter !== 'string' || (result.letter && !ALPHABET.test(result.letter)) ||
        !Number.isInteger(result.occurrences) || result.occurrences < 0 ||
        !Number.isFinite(result.earned) || result.earned < 0 || !Number.isFinite(result.penalty) || result.penalty < 0) {
      throw new Error('Saved wheel result is invalid');
    }
  }
  if (!VALID_SCENES.has(merged.scene)) throw new Error('Saved match scene is invalid');
  if (!Number.isFinite(merged.angle) || !Number.isFinite(merged.pendingValue) || merged.pendingValue < 0) throw new Error('Saved wheel state is invalid');
  if (!Number.isFinite(merged.remaining) || merged.remaining < 0) throw new Error('Saved timer state is invalid');
  if (!Array.isArray(merged.superfastPermanentCells) || merged.superfastPermanentCells.some(index => !Number.isInteger(index) || index < 0)) {
    throw new Error('Saved Superfast cell state is invalid');
  }
  if (!Array.isArray(merged.tripleteCells) || merged.tripleteCells.some(index => !Number.isInteger(index) || index < 0)) {
    throw new Error('Saved Triplete cell state is invalid');
  }
  if (!WONDER_INDEXES.has(merged.index)) {
    merged.remaining = 0;
    merged.deadline = 0;
    merged.wonderTimerInitialized = false;
  } else {
    merged.score = 0;
    merged.roundStartScore = 0;
    merged.roundGains = 0;
    if (!merged.wonderTimerInitialized) merged.deadline = 0;
  }
  if (TRIPLETE_INDEXES.has(merged.index) && merged.tripleteStarted && !merged.autoStartedAt) {
    merged.autoStartedAt = now;
    merged.autoNextAt = now + (merged.index === SUPERFAST_INDEX ? Rules.DEFAULT_CONFIG.triplete.superfastPreviewMs : Rules.DEFAULT_CONFIG.triplete.autoRevealIntervalMs);
  }
  return merged;
}

function phraseKey(text) {
  return Array.from(String(text || '')).map(Rules.normalize).filter(Rules.isLetter).join('');
}

function phraseWords(text) {
  const words = [];
  let word = '';
  for (const char of String(text || '')) {
    const normalized = Rules.normalize(char);
    if (Rules.isLetter(normalized)) word += normalized;
    else if (word) { words.push(word); word = ''; }
  }
  if (word) words.push(word);
  return words;
}

function solutionMatches(index, attempt, answer) {
  if (index !== 8) return phraseKey(attempt) === phraseKey(answer);
  const required = new Map();
  for (const word of phraseWords(answer)) required.set(word, (required.get(word) || 0) + 1);
  const actual = new Map();
  for (const word of phraseWords(attempt)) actual.set(word, (actual.get(word) || 0) + 1);
  return Array.from(required).every(([word, count]) => (actual.get(word) || 0) >= count);
}

function createMatch(options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const config = Rules.getConfig(options.config);
  const storage = Object.hasOwn(options, 'storage')
    ? options.storage
    : options.storageFile === false ? null : createPersistence(options.storageFile || defaultStatePath());
  const randomSpin = typeof options.randomSpin === 'function'
    ? options.randomSpin
    : size => ({
      index: crypto.randomInt(size),
      turns: 3 + crypto.randomInt(3),
      durationMs: crypto.randomInt(2800, 4400)
    });
  const history = [];
  const restored = options.initialState || (storage && storage.load());
  let state = restored ? normalizeState(restored, now()) : createInitialState(now());
  const seenCommandIds = new Set();

  function persist() {
    state.updatedAt = now();
    if (storage) {
      const recovered = cloneState();
      if (recovered.deadline > now()) {
        recovered.remaining = recovered.deadline - now();
        recovered.deadline = 0;
      }
      storage.save(recovered);
    }
  }

  function cloneState() {
    return structuredClone(state);
  }

  function currentPhrase() {
    return getRound(state.index).phrase;
  }

  function ensurePlayable() {
    if (state.scene !== 'board') throw stateError('The match is not on an active board', 409);
    if (state.solved || state.eliminated || state.tripleteExpired || state.wonderFailed) throw stateError('This round is no longer active', 409);
    if (WONDER_INDEXES.has(state.index) && !state.wonderStageStarted) throw stateError('Start this Wonder before playing', 409);
    if (TRIPLETE_INDEXES.has(state.index) && !state.tripleteStarted) throw stateError('Start this Triplete before playing', 409);
  }

  function bumpVideoRevision() {
    state.videoRevision += 1;
    state.videoReady = {rapunzel: false, fuoco: false, disney: false};
  }

  function videoCommandTime() {
    return state.videoPlaying === false && state.videoPausedAt ? state.videoPausedAt : now();
  }

  function shiftVideoTimeline(deltaMs) {
    for (const slide of ['rapunzel', 'fuoco', 'disney']) {
      if (state.videoStarts[slide] > 0) state.videoStarts[slide] += deltaMs;
    }
    if (state.videoSlideStartedAt > 0) state.videoSlideStartedAt += deltaMs;
    if (state.videoTransitionStartedAt > 0) state.videoTransitionStartedAt += deltaMs;
  }

  function resetVideoTransportState() {
    state.videoStarted = false;
    state.videoPlaying = true;
    state.videoPausedAt = 0;
    state.videoStarts = {rapunzel: 0, fuoco: 0, disney: 0};
  }

  function beginRound(index, sameRound = false) {
    const leavingVideo = state.scene === 'video';
    const sharedWonder = state.bonus && WONDER_INDEXES.has(state.index) && WONDER_INDEXES.has(index);
    if (sharedWonder) {
      if (state.deadline > now()) state.remaining = Math.max(0, state.deadline - now());
      state.deadline = 0;
    } else {
      state.deadline = 0;
      state.remaining = 0;
      state.wonderTimerInitialized = false;
    }
    if (!sameRound) state.roundStartScore = state.score;
    else state.score = state.roundStartScore;
    state.roundGains = 0;
    state.lastWheelResult = null;
    if (WONDER_INDEXES.has(index)) {
      state.score = 0;
      state.roundStartScore = 0;
    }
    state.index = index;
    state.scene = 'board';
    if (leavingVideo) {
      bumpVideoRevision();
      state.videoTransitionStartedAt = 0;
      resetVideoTransportState();
    }
    state.letters = [];
    state.solved = false;
    state.pendingValue = 0;
    state.eliminated = false;
    state.penaltyUntil = 0;
    state.solveBonusAwarded = false;
    state.tripleteExpired = false;
    state.tripleteStarted = false;
    state.tripleteCells = [];
    state.sector = '';
    state.message = '';
    state.autoStartedAt = 0;
    state.autoNextAt = 0;
    state.superfastSeed = 0;
    state.superfastPermanentCells = [];
    state.superfastAllOpen = false;
    state.wonderStageStarted = false;
    state.wonderLettersReady = false;
    state.wonderFailed = false;
    state.wonderTimeoutRevealAt = 0;
    state.wonderTimeoutRevealed = false;
    state.finalSolvedCorrect = false;
    state.media = 'stopped';
  }

  function selectRound(index) {
    beginRound(index);
    if (!WONDER_INDEXES.has(index)) return;
    state.bonus = true;
    state.score = 0;
    state.roundStartScore = 0;
    state.roundGains = 0;
    state.remaining = config.finale.seconds * 1000;
    state.deadline = 0;
    state.wonderTimerInitialized = false;
    state.wonderStageStarted = false;
    state.wonderFailed = false;
    state.wonderTimeoutRevealAt = 0;
    state.wonderTimeoutRevealed = false;
    state.message = 'Meraviglia ' + (index - 9) + ' pronta: Start avvia il timer';
  }

  function addSolveBonus() {
    if (state.solveBonusAwarded) return 0;
    const bonus = Math.max(0, Math.trunc(Number(config.scoring.solveBonus) || 0));
    state.score = Math.min(MAX_SCORE, state.score + bonus);
    state.solveBonusAwarded = true;
    return bonus;
  }

  function allLettersRevealed() {
    return Rules.distinctLettersInOrder(currentPhrase()).every(letter => state.letters.includes(letter));
  }

  function applyLetter(letter) {
    if (state.index === 10) {
      if (state.scene !== 'board') throw stateError('The match is not on an active board', 409);
      if (state.solved || state.wonderFailed) throw stateError('This round is no longer active', 409);
      if (state.wonderStageStarted) throw stateError('Le lettere di Meraviglia 1 si scelgono prima di Start', 409);
    } else {
      ensurePlayable();
    }
    const normalized = Rules.normalize(letter);
    if (!ALPHABET.test(normalized)) throw stateError('Choose one alphabetic letter');
    if (state.letters.includes(normalized)) throw stateError('That letter has already been called', 409);
    if (TRIPLETE_INDEXES.has(state.index)) throw stateError('Triplete letters reveal automatically', 409);

    if (state.index === 10) {
      const vowelCount = state.letters.filter(value => VOWELS.has(value)).length;
      const consonantCount = state.letters.length - vowelCount;
      if ((VOWELS.has(normalized) && vowelCount >= 1) || (!VOWELS.has(normalized) && consonantCount >= 5)) {
        throw stateError('Wonder 1 needs five consonants and one vowel', 409);
      }
      state.letters.push(normalized);
      state.wonderLettersReady = state.letters.filter(value => !VOWELS.has(value)).length === 5 &&
        state.letters.filter(value => VOWELS.has(value)).length === 1;
      state.message = state.wonderLettersReady ? 'Wonder 1 letters ready to reveal' : 'Wonder 1 letter selected';
      return;
    }

    if (state.index === 12) {
      if (VOWELS.has(normalized) && state.letters.some(value => VOWELS.has(value))) {
        throw stateError('Only one vowel may be selected in Wonder 3', 409);
      }
      const occurrences = Rules.countOccurrences(currentPhrase(), normalized);
      state.letters.push(normalized);
      if (!occurrences && !VOWELS.has(normalized)) {
        const currentTime = now();
        if (state.deadline > currentTime) state.deadline = Math.max(currentTime, state.deadline - 1000);
        else state.remaining = Math.max(0, state.remaining - 1000);
        if ((state.deadline && state.deadline <= currentTime) || (!state.deadline && !state.remaining)) triggerWonderTimeout(currentTime);
        state.message = state.wonderFailed ? 'Hai perso, niente regalo pappappero' : 'Consonante assente: −1 secondo';
      } else {
        state.message = occurrences ? 'Lettera rivelata' : 'Vocale rivelata';
      }
      return;
    }

    if (VOWELS.has(normalized)) {
      const result = Rules.resolveVowel({phrase: currentPhrase(), letter: normalized, score: state.score}, config);
      if (result.outcome === 'insufficient') throw stateError('Not enough points to buy this vowel', 409);
      state.letters.push(normalized);
      state.score = result.score;
      state.pendingValue = 0;
      state.sector = '';
      if (state.lastWheelResult && state.lastWheelResult.status === 'pending') state.lastWheelResult = null;
      state.message = 'Vowel purchased';
    } else if (Rules.wheelAvailable(state.index, config)) {
      if (!state.pendingValue) throw stateError('Spin the wheel before choosing a consonant', 409);
      const result = Rules.resolveConsonant({
        phrase: currentPhrase(), letter: normalized, pendingValue: state.pendingValue,
        score: state.score, roundStartScore: state.roundStartScore,
        roundGains: state.roundGains, isExpress: state.index === EXPRESS_INDEX
      }, config);
      state.letters.push(normalized);
      state.score = result.score;
      if (result.outcome === 'hit') state.roundGains = Math.min(MAX_SCORE, state.roundGains + result.gained);
      state.lastWheelResult = {
        spinId: state.lastWheelResult ? state.lastWheelResult.spinId : state.spinId,
        value: state.pendingValue,
        status: result.bankrupt ? 'bankrupt' : result.outcome,
        letter: normalized,
        occurrences: result.occurrences,
        earned: result.gained,
        penalty: result.penaltyPoints
      };
      state.pendingValue = 0;
      state.sector = '';
      state.eliminated = result.eliminated;
      state.message = result.bankrupt ? 'Express: Bancarotta, montepremi perso' :
        result.penaltyPoints ? 'Consonante assente: −' + result.penaltyPoints + ' punti' : result.outcome;
    } else {
      throw stateError('The numeric wheel is required for this round', 409);
    }

    if (!state.eliminated && !WONDER_INDEXES.has(state.index) && allLettersRevealed()) {
      state.solved = true;
      state.pendingValue = 0;
      state.sector = '';
      if (state.index < 10) {
        const bonus = addSolveBonus();
        state.message = bonus ? 'Solved by letters; bonus awarded' : 'Solved by letters';
      }
    }
  }

  function spin() {
    ensurePlayable();
    if (!Rules.wheelAvailable(state.index, config)) throw stateError('The wheel is not used in this round', 409);
    if (state.pendingValue) throw stateError('A wheel value is already waiting for a consonant', 409);
    const segments = Rules.buildWheelSegments(config);
    if (!segments.length) throw stateError('The configured wheel has no segments', 500);
    const random = randomSpin(segments.length);
    if (!Number.isInteger(random.index) || random.index < 0 || random.index >= segments.length ||
        !Number.isInteger(random.turns) || random.turns < 1 ||
        !Number.isFinite(random.durationMs) || random.durationMs < 800) {
      throw stateError('Wheel random source returned an invalid spin', 500);
    }
    const step = 360 / segments.length;
    const startAngle = state.angle;
    const currentMod = ((startAngle % 360) + 360) % 360;
    const targetMod = (360 - (random.index * step + step / 2)) % 360;
    const targetAngle = startAngle + random.turns * 360 + ((targetMod - currentMod + 360) % 360);
    const segment = segments[random.index];
    state.angle = targetAngle;
    state.spinId = (Number.isInteger(state.spinId) ? state.spinId : 0) + 1;
    state.spinMotion = {
      id: state.spinId,
      durationMs: random.durationMs,
      fromAngle: startAngle,
      targetAngle: targetAngle
    };
    state.pendingValue = segment.value;
    state.sector = String(segment.value);
    state.lastWheelResult = {
      spinId: state.spinId,
      value: segment.value,
      status: 'pending',
      letter: '',
      occurrences: 0,
      earned: 0,
      penalty: 0
    };
    state.message = 'Wheel spin complete';
  }

  function solve(solution) {
    if (typeof solution !== 'string' || !solution.trim()) throw stateError('A solution is required');
    const correct = solutionMatches(state.index, solution, currentPhrase());
    if (correct) {
      state.solved = true;
      state.eliminated = false;
      state.tripleteExpired = false;
      state.penaltyUntil = 0;
      state.wonderFailed = false;
      state.wonderTimeoutRevealAt = 0;
      state.wonderTimeoutRevealed = false;
      state.media = 'stopped';
      state.pendingValue = 0;
      state.sector = '';
      if (state.lastWheelResult && state.lastWheelResult.status === 'pending') state.lastWheelResult = null;
      if (state.index === 12) {
        state.finalSolvedCorrect = true;
        pauseWonderTimer();
        state.message = 'Soluzione corretta: premi Avanti per il video';
      } else if (WONDER_INDEXES.has(state.index)) {
        state.message = 'Correct solution';
      } else {
        const bonus = addSolveBonus();
        state.message = bonus ? 'Correct solution; bonus awarded' : 'Correct solution';
      }
      return;
    }
    if (state.index === EXPRESS_INDEX) {
      state.score = 0;
      state.eliminated = true;
      state.pendingValue = 0;
      state.sector = '';
      if (state.lastWheelResult && state.lastWheelResult.status === 'pending') {
        state.lastWheelResult = Object.assign({}, state.lastWheelResult, {status: 'bankrupt'});
      }
      state.message = 'Express: Bancarotta, montepremi perso';
      return;
    }
    if (WONDER_INDEXES.has(state.index)) {
      if (correct) {
        // Soluzione corretta: +10 secondi
        const currentTime = now();
        if (state.deadline) {
          state.deadline += 10000;
        } else if (state.remaining) {
          state.remaining += 10;
        }
        state.message = 'Soluzione corretta! +10 secondi';
      } else {
        // Soluzione errata: -1 secondo
        const currentTime = now();
        if (state.deadline > currentTime) {
          state.deadline = Math.max(currentTime, state.deadline - 1000);
        } else {
          state.remaining = Math.max(0, state.remaining - 1);
        }
        if ((state.deadline && state.deadline <= currentTime) || (!state.deadline && !state.remaining)) {
          triggerWonderTimeout(currentTime);
        }
        state.message = 'Soluzione non corretta! -1 secondo';
      }
      return;
    }
    const result = Rules.resolveSolveAttempt({correct: false, score: state.score}, config);
    state.score = result.score;
    state.message = 'Soluzione errata: −' + result.penaltyPoints + ' punti';
  }

  function startWonder() {
    const currentTime = now();
    if (!state.bonus || !WONDER_INDEXES.has(state.index)) throw stateError('La Ruota delle Meraviglie non è attiva', 409);
    if (state.wonderFailed || state.solved) throw stateError('La finale è terminata', 409);
    if (state.index === 10 && !state.wonderLettersReady) throw stateError('Inserisci 5 consonanti e 1 vocale prima di Start', 409);
    if (!state.wonderTimerInitialized) {
      state.wonderTimerInitialized = true;
      if (!state.remaining) state.remaining = config.finale.seconds * 1000;
    }
    if (!state.remaining && !state.deadline) {
      triggerWonderTimeout(currentTime);
      return;
    }
    state.wonderStageStarted = true;
    state.scene = 'board';
    if (!state.deadline) state.deadline = currentTime + state.remaining;
    state.message = state.index === 10
      ? 'Meraviglia 1 avviata: lettere rivelate'
      : 'Meraviglia ' + (state.index - 9) + ' avviata';
  }

  function stopWonderTimer() {
    if (!WONDER_INDEXES.has(state.index) || !state.wonderTimerInitialized) throw stateError('Timer finale non attivo', 409);
    if (state.deadline > now()) state.remaining = Math.max(0, state.deadline - now());
    state.deadline = 0;
    if (!state.remaining) triggerWonderTimeout(now());
    else state.message = 'Timer finale in pausa';
  }

  function startTriplete() {
    if (!TRIPLETE_INDEXES.has(state.index) || state.scene !== 'board') throw stateError('Start Triplete non disponibile in questo round', 409);
    if (state.tripleteStarted || state.tripleteExpired) throw stateError('Triplete già avviato o terminato', 409);
    state.tripleteStarted = true;
    state.autoStartedAt = now();
    state.superfastSeed = crypto.randomBytes(4).readUInt32BE(0);
    state.superfastPermanentCells = [];
    state.superfastAllOpen = false;
    state.autoNextAt = state.autoStartedAt + (state.index === SUPERFAST_INDEX
      ? config.triplete.superfastPreviewMs
      : config.triplete.autoRevealIntervalMs);
    state.message = 'Triplete avviato';
  }

  function triggerWonderTimeout(currentTime) {
    if (state.wonderFailed || !WONDER_INDEXES.has(state.index)) return;
    state.remaining = 0;
    state.deadline = 0;
    state.wonderFailed = true;
    state.wonderTimeoutRevealAt = currentTime + config.finale.timeoutGraceMs;
    state.wonderTimeoutRevealed = false;
    state.message = 'Hai perso, niente regalo pappappero';
  }

  function tick() {
    const beforeTick = cloneState();
    const currentTime = now();
    let changed = false;
    if (state.scene === 'video' && state.index === 12) {
      if (state.videoSlide === 'rapunzel' && state.videoStarted && state.videoPlaying !== false && state.videoReady.rapunzel && state.videoReady.fuoco && state.videoSlideStartedAt && currentTime - state.videoSlideStartedAt >= config.video.rapunzelDurationMs) {
        state.videoSlide = 'fuoco';
        bumpVideoRevision();
        state.videoSlideStartedAt = currentTime;
        state.videoStarts.fuoco = currentTime;
        state.videoTransitionStartedAt = 0;
        state.message = 'Fuoco in loop: premi Disney quando vuoi';
        changed = true;
      }
      if (state.videoSlide === 'disney' && state.videoStarted && state.videoPlaying !== false && state.videoTransitionStartedAt && currentTime - state.videoTransitionStartedAt >= config.video.disneyFadeMs) {
        state.videoTransitionStartedAt = 0;
        state.message = 'Disney';
        changed = true;
      }
    }
    if (WONDER_INDEXES.has(state.index) && state.wonderTimerInitialized && state.deadline && currentTime >= state.deadline) {
      triggerWonderTimeout(currentTime);
      changed = true;
    }
    if (state.wonderFailed && !state.wonderTimeoutRevealed && state.wonderTimeoutRevealAt && currentTime >= state.wonderTimeoutRevealAt) {
      state.wonderTimeoutRevealed = true;
      state.solved = true;
      changed = true;
    }
    if (TRIPLETE_INDEXES.has(state.index) && state.scene === 'board' && state.tripleteStarted &&
        !state.solved && !state.tripleteExpired && state.autoNextAt && currentTime >= state.autoNextAt) {
      if (state.index === SUPERFAST_INDEX) {
        const order = Rules.superfastCellOrder(currentPhrase(), state.superfastSeed, state.letters);
        const nextCell = order.find(cell => !state.superfastPermanentCells.includes(cell));
        if (nextCell === undefined) {
          state.superfastAllOpen = true;
          state.autoNextAt = 0;
        } else {
          state.superfastPermanentCells.push(nextCell);
          state.autoNextAt = currentTime + config.triplete.superfastSettleIntervalMs;
        }
      } else {
        const nextCell = Rules.nextAutoCell(currentPhrase(), state.tripleteCells, state.superfastSeed);
        if (nextCell === null) state.tripleteExpired = true;
        else {
          state.tripleteCells.push(nextCell);
          state.autoNextAt = currentTime + config.triplete.autoRevealIntervalMs;
          if (state.tripleteCells.length >= Rules.letterCellIndexes(currentPhrase()).length) state.tripleteExpired = true;
        }
      }
      changed = true;
    }
    if (changed) {
      try { persist(); }
      catch (error) { state = beforeTick; throw error; }
    }
    return changed;
  }

  function failIfFinalTimerEmpty(currentTime) {
    if (WONDER_INDEXES.has(state.index) && state.wonderTimerInitialized && !state.deadline && !state.remaining) {
      triggerWonderTimeout(currentTime);
    }
  }

  function beginWonderOne() {
    state.bonus = true;
    state.score = 0;
    state.roundStartScore = 0;
    state.roundGains = 0;
    beginRound(10);
    state.remaining = config.finale.seconds * 1000;
    state.wonderTimerInitialized = false;
    state.wonderStageStarted = false;
    state.deadline = 0;
    state.message = 'Meraviglia 1 pronta: Start avvia il timer';
  }

  function pauseWonderTimer() {
    const currentTime = now();
    if (state.deadline > currentTime) state.remaining = Math.max(0, state.deadline - currentTime);
    state.deadline = 0;
  }

  function enterFinalVideo() {
    if (state.index !== 12) throw stateError('Il video è disponibile solo dalla Meraviglia 3', 409);
    pauseWonderTimer();
    state.scene = 'video';
    state.media = 'stopped';
    state.pendingValue = 0;
    state.sector = '';
    state.videoSlide = 'rapunzel';
    bumpVideoRevision();
    resetVideoTransportState();
    state.videoPlaying = false;
    state.videoPausedAt = now();
    state.videoSlideStartedAt = 0;
    state.videoTransitionStartedAt = 0;
    state.message = 'Rapunzel in preload';
  }

  function leaveFinalVideo(scene = 'board') {
    if (state.scene !== 'video') throw stateError('La scena video non è attiva', 409);
    bumpVideoRevision();
    state.videoTransitionStartedAt = 0;
    resetVideoTransportState();
    state.scene = scene;
    state.media = 'stopped';
    state.message = '';
  }

  function selectVideoSlide(slide) {
    if (!['rapunzel', 'fuoco', 'disney'].includes(slide)) throw stateError('Slide video non valida', 400);
    if (state.scene !== 'video' || state.index !== 12) throw stateError('La scena video non è attiva', 409);
    if (slide === 'disney' && state.videoSlide !== 'fuoco') throw stateError('Disney può iniziare solo da Fuoco', 409);
    if (!state.videoReady[slide] || (slide === 'disney' && !state.videoReady.fuoco)) throw stateError('Slide non ancora preconcaricata sulla TV', 409);
    const currentTime = videoCommandTime();
    if (slide === 'disney') {
      state.videoSlide = 'disney';
      state.videoTransitionStartedAt = currentTime;
      state.videoStarts.disney = currentTime + config.video.disneyStartDelayMs;
      state.videoSlideStartedAt = state.videoStarts.disney;
      state.message = 'Dissolvenza Fuoco → Disney';
    } else {
      state.videoSlide = slide;
      state.videoStarts[slide] = currentTime;
      state.videoSlideStartedAt = currentTime;
      state.videoTransitionStartedAt = 0;
      state.message = slide === 'fuoco' ? 'Fuoco in loop' : 'Rapunzel';
    }
    bumpVideoRevision();
    state.media = 'stopped';
  }

  function reportVideoReady(payload) {
    if (state.scene !== 'video' || state.index !== 12) throw stateError('La scena video non è attiva', 409);
    const slide = payload.slide;
    if (!['rapunzel', 'fuoco', 'disney'].includes(slide)) throw stateError('Slide video non valida', 400);
    if (Number(payload.revision) !== state.videoRevision) throw stateError('Readiness video non aggiornato', 409);
    if (typeof payload.ready !== 'boolean') throw stateError('Readiness video non valida', 400);
    state.videoReady[slide] = payload.ready;
    if (payload.ready && !state.videoSlideStartedAt && slide === 'rapunzel' && state.videoSlide === 'rapunzel') {
      state.videoSlideStartedAt = videoCommandTime();
      state.videoStarts.rapunzel = state.videoSlideStartedAt;
    }
  }

  function pauseVideo() {
    if (state.scene !== 'video' || state.index !== 12) throw stateError('La scena video non è attiva', 409);
    if (!state.videoPlaying) return;
    state.videoPlaying = false;
    state.videoPausedAt = now();
    state.videoTransportRevision += 1;
    state.message = 'Video in pausa';
  }

  function playVideo() {
    if (state.scene !== 'video' || state.index !== 12) throw stateError('La scena video non è attiva', 409);
    if (state.videoPlaying) return;
    const currentTime = now();
    const pausedAt = state.videoPausedAt || currentTime;
    shiftVideoTimeline(Math.max(0, currentTime - pausedAt));
    state.videoStarted = true;
    state.videoPlaying = true;
    state.videoPausedAt = 0;
    state.videoTransportRevision += 1;
    state.message = 'Video in riproduzione';
  }

  function seekVideo(deltaMs) {
    if (state.scene !== 'video' || state.index !== 12) throw stateError('La scena video non è attiva', 409);
    const delta = Number(deltaMs);
    if (!Number.isFinite(delta) || Math.abs(delta) > 300000) throw stateError('Seek video non valido', 400);
    shiftVideoTimeline(-delta);
    state.videoTransportRevision += 1;
    state.message = delta >= 0 ? 'Avanti nel video' : 'Indietro nel video';
  }

  function restartVideo() {
    if (state.scene !== 'video' || state.index !== 12) throw stateError('La scena video non è attiva', 409);
    const currentTime = videoCommandTime();
    if (state.videoSlide === 'disney' && state.videoTransitionStartedAt) {
      state.videoStarts.fuoco = currentTime;
      state.videoTransitionStartedAt = currentTime;
      state.videoStarts.disney = currentTime + config.video.disneyStartDelayMs;
      state.videoSlideStartedAt = state.videoStarts.disney;
    } else {
      state.videoStarts[state.videoSlide] = currentTime;
      state.videoSlideStartedAt = currentTime;
      if (state.videoSlide === 'disney') state.videoTransitionStartedAt = 0;
    }
    state.videoTransportRevision += 1;
    state.message = 'Slide dall\'inizio';
  }

  function nextRound() {
    if (state.scene === 'intro') {
      beginRound(0);
      return;
    }
    if (state.scene === 'neutral') {
      state.scene = 'board';
      state.media = 'stopped';
      state.message = '';
      return;
    }
    if (state.scene === 'congrats') {
      state.scene = 'credits';
      state.media = 'stopped';
      return;
    }
    if (state.scene === 'credits') {
      beginWonderOne();
      return;
    }
    if (state.scene === 'video') return;
    if (WONDER_INDEXES.has(state.index)) {
      if (state.index === 12) {
        enterFinalVideo();
        return;
      }
      beginRound(state.index + 1);
      return;
    }
    if (state.index === 9) {
      state.scene = 'congrats';
      state.media = 'stopped';
      state.message = 'Finto finale';
      return;
    }
    if (state.index < 9) {
      beginRound(state.index + 1);
      return;
    }
    throw stateError('Nessuna manche successiva disponibile', 409);
  }

  async function handleCommand(command, payload = {}, context = {}) {
    const role = context.role;
    const tvAllowed = new Set(['spin', 'video-ready']);
    if (role !== 'regia' && role !== 'tv') throw stateError('Unknown client role', 403);
    if (role === 'tv' && !tvAllowed.has(command)) throw stateError('Command not allowed for TV role', 403);
    if (role === 'regia' && !REGIA_ACTIONS.has(command)) throw stateError('Unknown regia command', 400);

    if (command === 'reset-match') {
      const previousState = state;
      const previousHistory = history.slice();
      state = createInitialState(now());
      history.length = 0;
      try { persist(); }
      catch (error) {
        state = previousState;
        history.push(...previousHistory);
        throw error;
      }
      return {accepted: true, command: command, state: cloneState()};
    }

    if (command !== 'video-ready') tick();
    if (command === 'undo') {
      if (!history.length) throw stateError('There is no game action to undo', 409);
      const current = cloneState();
      state = history.pop();
      state.updatedAt = now();
      try { persist(); }
      catch (error) { state = current; history.push(current); throw error; }
      return {accepted: true, command: command, state: cloneState()};
    }
    const beforeCommand = cloneState();
    try {
      switch (command) {
        case 'spin': spin(); break;
        case 'letter': applyLetter(payload.letter); break;
        case 'solve': solve(payload.solution); break;
        case 'select-round': {
          const index = Number(payload.index);
          if (!Number.isInteger(index) || index < 0 || index >= ROUNDS.length) throw stateError('Unknown round', 400);
          selectRound(index);
          break;
        }
        case 'score': {
          if (WONDER_INDEXES.has(state.index)) throw stateError('Il montepremi non si usa nella Ruota delle Meraviglie', 409);
          const score = Number(payload.score);
          if (!Number.isFinite(score) || score < 0 || score > MAX_SCORE) throw stateError('Score is outside the allowed range');
          state.score = Math.trunc(score);
          if (state.scene === 'board' && !state.solved && !state.eliminated) {
            state.roundStartScore = state.score;
            state.roundGains = 0;
          }
          state.message = 'Score corrected by regia';
          break;
        }
        case 'set-audio-output': {
          if (payload.output !== 'tv' && payload.output !== 'regia') throw stateError('Audio output must be TV or regia');
          state.audioOutput = payload.output;
          state.message = 'Audio output set to ' + payload.output;
          break;
        }
        case 'audio-test':
          state.audioTestId = (Number.isInteger(state.audioTestId) ? state.audioTestId : 0) + 1;
          state.message = 'Audio test requested';
          break;
        case 'start-triplete': startTriplete(); break;
        case 'start-wonder': startWonder(); break;
        case 'stop-timer': stopWonderTimer(); break;
        case 'panic':
          if (state.deadline > now()) state.remaining = Math.max(0, state.deadline - now());
          state.deadline = 0;
          state.pendingValue = 0;
          state.sector = '';
          state.lastWheelResult = null;
          if (state.scene === 'video') {
            bumpVideoRevision();
            resetVideoTransportState();
          }
          state.videoTransitionStartedAt = 0;
          state.scene = 'neutral';
          state.media = 'stopped';
          state.message = 'PANIC';
          break;
        case 'reveal':
          state.solved = true;
          state.media = 'stopped';
          state.pendingValue = 0;
          state.sector = '';
          state.lastWheelResult = null;
          state.message = 'Solution revealed by regia';
          break;
        case 'reset-round':
          beginRound(state.index, true);
          break;
        case 'next':
          nextRound();
          break;
        case 'scene': {
          if (!VALID_SCENES.has(payload.scene)) throw stateError('Unknown scene');
          if (payload.scene === 'video') enterFinalVideo();
          else if (state.scene === 'video') leaveFinalVideo(payload.scene);
          else {
            state.scene = payload.scene;
            state.media = 'stopped';
          }
          break;
        }
        case 'video-open': enterFinalVideo(); break;
        case 'video-slide': selectVideoSlide(payload.slide); break;
        case 'video-close': leaveFinalVideo('board'); break;
        case 'video-ready': reportVideoReady(payload); break;
        case 'video-play': playVideo(); break;
        case 'video-pause': pauseVideo(); break;
        case 'video-seek': seekVideo(payload.deltaMs); break;
        case 'video-restart': restartVideo(); break;
        case 'audio-play':
          if (state.index !== 4 || state.scene !== 'board') throw stateError('Audio disponibile solo nel Round Musicale', 409);
          state.media = 'playing';
          break;
        case 'audio-stop': state.media = 'stopped'; break;
        default: throw stateError('Unknown command', 400);
      }

      state.updatedAt = now();
      persist();
      history.push(beforeCommand);
      if (history.length > HISTORY_LIMIT) history.shift();
      return {accepted: true, command: command, state: cloneState()};
    } catch (error) {
      state = beforeCommand;
      throw error;
    }
  }

  function snapshot(role) {
    tick();
    const snapshotState = cloneState();
    const currentTime = now();
    snapshotState.now = currentTime;
    snapshotState.serverTime = currentTime;
    snapshotState.penaltyRemaining = 0;
    snapshotState.timeoutRevealRemaining = snapshotState.wonderFailed && snapshotState.wonderTimeoutRevealAt
      ? Math.max(0, snapshotState.wonderTimeoutRevealAt - currentTime)
      : 0;
    snapshotState.remaining = WONDER_INDEXES.has(snapshotState.index)
      ? snapshotState.deadline > currentTime ? snapshotState.deadline - currentTime : snapshotState.remaining
      : 0;
    if (snapshotState.deadline && currentTime >= snapshotState.deadline) snapshotState.deadline = 0;
    snapshotState.canSpin = Rules.wheelAvailable(snapshotState.index, config) && snapshotState.scene === 'board' &&
      !snapshotState.solved && !snapshotState.eliminated && !snapshotState.tripleteExpired &&
      snapshotState.pendingValue === 0;
    if (snapshotState.index === SUPERFAST_INDEX && snapshotState.tripleteStarted && !snapshotState.solved && !snapshotState.tripleteExpired) {
      snapshotState.superfastPreviewCellIndex = Rules.superfastPreviewCell(
        currentPhrase(), currentTime - snapshotState.autoStartedAt, snapshotState.superfastSeed,
        snapshotState.letters, snapshotState.superfastPermanentCells, config
      );
    }
    if (role === 'regia') return projectRegiaSnapshot(snapshotState, config);
    if (role !== 'tv') throw stateError('Unknown client role', 403);
    return projectTvSnapshot(snapshotState, config);
  }

  return Object.freeze({
    getState: cloneState,
    handleCommand: handleCommand,
    snapshot: snapshot,
    tick: tick,
    getNow: now,
    config: config,
    storage: storage
  });
}

const REGIA_ACTIONS = new Set([
  'spin', 'letter', 'solve', 'select-round', 'score', 'start-triplete', 'start-wonder', 'stop-timer', 'undo',
  'panic', 'reveal', 'reset-round', 'reset-match', 'next', 'scene', 'video-open', 'video-slide', 'video-close',
  'video-play', 'video-pause', 'video-seek', 'video-restart', 'audio-play', 'audio-stop', 'set-audio-output', 'audio-test'
]);

module.exports = Object.freeze({createInitialState: createInitialState, createMatch: createMatch});
