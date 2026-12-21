'use strict';

(function () {
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const Board = window.RuotaBoard;
  const BoardFlips = window.RuotaBoardFlips;
  const WheelMotion = window.RuotaWheelMotion;
  const Rules = window.RuotaRules;
  const Session = window.RuotaSessionClient;
  const Remote = window.RuotaTvRemote;
  const SfxModule = window.RuotaSfx;
  const WHEEL_RESULT_HERO_MS = 1400;
  const TICK_MIN_INTERVAL_MS = 40;
  const app = document.getElementById('app');
  if (!Board || !BoardFlips || !WheelMotion || !Rules || !Session || !Remote || !app) throw new Error('Client modules must load before game-client.js');

  const client = Session.createSessionClient();
  const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wheelMotion = WheelMotion.createWheelMotion({reducedMotion: reducedMotion});
  let mode = '';
  let role = '';
  let state = null;
  let connection = null;
  let connected = false;
  let sessionChecked = false;
  let pairingMessage = '';
  let localMessage = '';
  let lastSnapshotAt = Date.now();
  let spinPending = false;
  let wheelFinishTimer = null;
  let wheelHeroTimer = null;
  let wheelHero = null;
  let wheelResultFlyerSpinId = 0;
  let wheelResultFlyer = null;
  let wheelResultFlyerAnimation = null;
  let wheelResultFlyerDock = null;
  let wheelResultFlyerTimer = null;
  let mobileRoundsOpen = false;
  let lastRenderedScene = '';
  let previousBoardKey = '';
  let previousVisibleCellIndexes = new Set();
  let previousSolved = false;
  let previousWonderStage = false;
  let flipCellIndexes = new Set();
  let flipOrder = new Map();
  let flipTogether = false;
  let flipDirection = 'rtl';
  let olaTimer = null;
  let audio = null;
  let audioRound = -1;
  let audioMediaState = 'stopped';
  let audioError = '';
  let audioUnlockNeeded = false;
  let lastAudioTestId = null;
  const sfx = SfxModule ? SfxModule.createSfx({reducedMotion: reducedMotion}) : null;
  let sfxPrevious = null;
  let lastTockSecond = -1;
  let previousScore = null;
  let lastTickPlayedAt = 0;
  let wheelFrameScheduled = false;
  let lastWheelSectorIndex = -1;
  let spinTransitionArmed = false;
  let videoControllerKey = '';
  let videoTransportRevision = -1;
  let videoControllerContainer = null;
  let videoSnapshot = null;
  let videoClockOffset = 0;
  let videoFrame = 0;
  let videoLayers = {};
  let videoLayerStarts = {};
  let videoReadyReported = {};
  let videoPlayBlocked = {};

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function runSceneWipe(previous, current) {
    if (reducedMotion) return;
    if (!previous || !current || current.scene !== 'board') return;
    if (previous && previous.index === current.index && previous.scene === 'board') return;
    const wipe = document.createElement('div');
    wipe.className = 'scene-wipe';
    wipe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(wipe);
    setTimeout(() => wipe.remove(), 1000);
  }

  function vowelIn(letterSet, letter) {
    return 'AEIOU'.indexOf(Rules.normalize(letter)) !== -1;
  }

  function audioOutputRole(snapshot) {
    return snapshot && snapshot.audioOutput === 'regia' ? 'regia' : 'tv';
  }

  function reportAudioStatus(ready) {
    if (!role) return;
    fetch('/api/audio-status', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ready: Boolean(ready)})
    }).catch(() => {});
  }

  function unlockLocalAudio() {
    if (!sfx || !role || !state || role !== audioOutputRole(state)) return;
    sfx.unlock(true).then(ready => {
      reportAudioStatus(ready);
      if (state) render();
    });
  }

  function syncAudioTest(snapshot) {
    if (!snapshot || !sfx) return;
    const testId = Number.isInteger(snapshot.audioTestId) ? snapshot.audioTestId : 0;
    if (lastAudioTestId === null) {
      lastAudioTestId = testId;
      reportAudioStatus(sfx.isReady());
      return;
    }
    if (testId === lastAudioTestId) return;
    if (testId < lastAudioTestId) {
      lastAudioTestId = testId;
      return;
    }
    lastAudioTestId = testId;
    if (role !== audioOutputRole(snapshot)) return;
    sfx.unlock(false).then(() => {
      const ready = sfx.isReady();
      reportAudioStatus(ready);
      if (ready) sfx.play('test');
    });
  }

  function syncSfx(previous, current) {
    if (!sfx || !previous || !current || role !== audioOutputRole(current)) return;
    const previousLetters = new Set(previous && Array.isArray(previous.letters) ? previous.letters : []);
    const currentLetters = Array.isArray(current.letters) ? current.letters : [];
    const newLetter = currentLetters.find(letter => !previousLetters.has(letter)) || '';
    const previousVisible = previous ? visibleCellIndexes(previous.board) : new Set();
    const currentVisible = visibleCellIndexes(current.board);
    const newVisible = Array.from(currentVisible).filter(index => !previousVisible.has(index)).length;
    const previousStatus = previous && previous.status ? previous.status : {};
    const currentStatus = current.status || {};
    if (current.index !== (previous && previous.index)) {
      sfx.play('swoosh');
      lastTockSecond = -1;
    }
    if (newLetter) {
      if (newVisible > 0) sfx.play(current.index === 5 || current.index === 6 || current.index === 7 ? 'beep' : 'hit');
      else if (vowelIn(currentLetters, newLetter)) sfx.play('vowel');
      else sfx.play('miss');
    } else if (newVisible > 0 && !solvedIn(current) && (current.index === 5 || current.index === 6 || current.index === 7)) {
      sfx.play('beep');
    }
    if (!previousStatus.solved && currentStatus.solved) sfx.play('correct');
    if (!previousStatus.penaltyRemaining && currentStatus.penaltyRemaining) sfx.play('wrong');
    if (!previousStatus.eliminated && currentStatus.eliminated) sfx.play('bankrupt');
    if (!previousStatus.wonderFailed && currentStatus.wonderFailed) sfx.play('buzzer');
  }

  function sfxTock() {
    if (!sfx || !state || role !== audioOutputRole(state) || !state.timer || !state.timer.running) { lastTockSecond = -1; return; }
    const remaining = Math.ceil(state.timer.remaining / 1000);
    if (remaining <= 10 && remaining > 0 && remaining !== lastTockSecond) {
      lastTockSecond = remaining;
      sfx.play('tock');
    }
  }

  function sfxScoreCountUp() {
    if (role !== 'tv' || !state || !Number.isFinite(state.score)) { previousScore = null; return; }
    const element = document.querySelector('.tv-score strong');
    if (!element) { previousScore = state.score; return; }
    const target = state.score;
    if (previousScore === null || previousScore === target) { previousScore = target; return; }
    const from = previousScore;
    previousScore = target;
    if (reducedMotion || from >= target || target - from > 3000) { element.textContent = formatPoints(target); return; }
    const startedAt = performance.now();
    const duration = Math.min(900, 250 + (target - from) / 2);
    function step(now) {
      const progress = Math.min(1, (now - startedAt) / duration);
      element.textContent = formatPoints(from + (target - from) * progress);
      if (progress < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function formatPoints(value) {
    return Math.round(Number(value) || 0).toLocaleString('it-IT');
  }

  function formatTime(milliseconds) {
    const seconds = Math.ceil(Math.max(0, milliseconds) / 1000);
    return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  }

  function currentRoute() {
    const fragment = location.hash.slice(1);
    return fragment === 'regia' || fragment === 'tv' ? fragment : 'home';
  }

  function closeConnection() {
    if (connection) connection();
    connection = null;
    client.close();
    wheelMotion.cancel();
    spinPending = false;
    stopVideoSequence();
    stopSharedAudio();
    lastAudioTestId = null;
  }

  function stopSharedAudio() {
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    audioMediaState = 'stopped';
    audioUnlockNeeded = false;
    audioError = '';
  }

  function ensureSharedAudio(snapshot) {
    if (!snapshot || snapshot.index !== 4 || !snapshot.audioAvailable) {
      stopSharedAudio();
      audioRound = -1;
      return null;
    }
    if (!audio || audioRound !== 4) {
      if (audio) audio.pause();
      audio = new Audio('/api/musical-audio');
      audio.preload = 'auto';
      audioRound = 4;
      audioMediaState = 'stopped';
      audioError = '';
      audioUnlockNeeded = false;
    }
    return audio;
  }

  function playSharedAudio(force) {
    if (!force && (!state || role !== audioOutputRole(state))) return;
    const element = ensureSharedAudio(state);
    if (!element) return;
    audioError = '';
    audioUnlockNeeded = false;
    audioMediaState = 'playing';
    const playback = element.play();
    if (playback && typeof playback.catch === 'function') {
      playback.catch(() => {
        audioUnlockNeeded = true;
        audioError = 'Il browser ha bloccato l’autoplay. Premi “Attiva audio”.';
        render();
      });
    }
  }

  function syncSharedAudio(snapshot) {
    if (!snapshot) return;
    if (role !== audioOutputRole(snapshot)) {
      stopSharedAudio();
      return;
    }
    const element = ensureSharedAudio(snapshot);
    if (!element) return;
    const nextState = snapshot.media === 'playing' ? 'playing' : 'stopped';
    if (nextState === audioMediaState) return;
    audioMediaState = nextState;
    if (nextState === 'playing') playSharedAudio();
    else stopSharedAudio();
  }

  function mediaStatus(snapshot) {
    if (!snapshot || snapshot.index !== 4) return '';
    if (!snapshot.audioAvailable) return 'Brano non trovato sul computer host.';
    if (audioError) return audioError;
    const output = audioOutputRole(snapshot) === 'tv' ? 'TV' : 'Regia';
    return snapshot.media === 'playing' ? 'Brano in riproduzione su ' + output + '.' : 'Brano pronto; uscita audio su ' + output + '.';
  }

  function mediaPanel(snapshot, tv = false) {
    if (!snapshot || snapshot.index !== 4) return '';
    const unlock = audioUnlockNeeded || (tv && audioOutputRole(snapshot) === 'tv' && snapshot.media === 'playing' && audio && audio.paused)
      ? button('Attiva audio', 'audio-unlock', 'gold', !connected)
      : '';
    if (tv) {
      return '<div class="tv-media-strip"><span class="media-kicker">ROUND MUSICALE</span>' +
        '<strong>Viva la pappa col pomodoro</strong><span class="tv-media-status" role="status">' + escapeHtml(mediaStatus(snapshot)) + '</span>' + unlock + '</div>';
    }
    return '<div class="panel media-panel"><h3>ROUND MUSICALE</h3><p class="media-title">Rita Pavone · Viva la pappa col pomodoro</p>' +
      '<p class="muted">File locale Official Audio · verificare la versione autorizzata prima della festa.</p>' +
      '<p class="status" role="status">' + escapeHtml(mediaStatus(snapshot)) + '</p><div class="actions">' +
      button('Play condiviso', 'audio-play', 'gold', !connected || !snapshot.audioAvailable) + button('Stop', 'audio-stop', '', !connected) +
      unlock + '</div></div>';
  }

  function penaltyRemaining(snapshot = state) {
    if (!snapshot) return 0;
    const amount = role === 'tv'
      ? Number(snapshot.status && snapshot.status.penaltyRemaining)
      : Number(snapshot.penaltyRemaining);
    return Math.max(0, amount - Math.max(0, Date.now() - lastSnapshotAt));
  }

  function isFinal(snapshot = state) {
    return Boolean(snapshot) && [10, 11, 12].includes(snapshot.index);
  }

  function isTripleteRound(snapshot = state) {
    return Boolean(snapshot) && [5, 6, 7].includes(snapshot.index);
  }

  function remaining() {
    if (!state || !isFinal()) return 0;
    const amount = role === 'tv' ? state.timer.remaining : state.remaining;
    const running = role === 'tv' ? state.timer.running : Boolean(state.deadline);
    return Math.max(0, Number(amount) - (running ? Math.max(0, Date.now() - lastSnapshotAt) : 0));
  }

  function formatRemoteStatus(snapshot) {
    if (!snapshot) return '';
    if (snapshot.wonderFailed || snapshot.status && snapshot.status.wonderFailed) return 'Hai perso, niente regalo pappapero';
    if (snapshot.eliminated) return 'Manche persa';
    if (snapshot.tripleteExpired) return 'Tabellone completato prima della soluzione';
    if (snapshot.solved) return 'Tabellone completato';
    return snapshot.message || '';
  }

  function semanticKey(snapshot) {
    if (!snapshot) return '';
    const value = JSON.parse(JSON.stringify(snapshot));
    const timerActive = role === 'regia' ? Boolean(value.deadline) : Boolean(value.timer && value.timer.running);
    delete value.serverTime;
    delete value.deadline;
    delete value.remaining;
    delete value.penaltyRemaining;
    if (value.timer) { delete value.timer.remaining; delete value.timer.serverTime; }
    if (value.video) delete value.video.serverTime;
    if (value.status) delete value.status.penaltyRemaining;
    value.timerActive = timerActive;
    value.penaltyActive = penaltyRemaining(snapshot) > 0;
    return JSON.stringify(value);
  }

  function button(label, action, style = '', disabled = false, ariaLabel = '') {
    return '<button type="button" class="' + style + '" data-action="' + escapeHtml(action) + '"' +
      (ariaLabel ? ' aria-label="' + escapeHtml(ariaLabel) + '"' : '') + (disabled ? ' disabled' : '') + '>' + escapeHtml(label) + '</button>';
  }

  function pairingPage(nextMode) {
    const isRegia = nextMode === 'regia';
    app.id = isRegia ? 'app' : 'tv';
    app.innerHTML = '<main class="pair-shell"><header class="home-header"><span class="home-seal">RUOTA / SPECIALE ORNELLA</span><span class="home-confidential">Rete locale</span></header>' +
      '<section class="pair-panel panel"><p class="eyebrow">' + (isRegia ? 'Regia' : 'Schermo TV') + '</p>' +
      '<h1>' + (sessionChecked ? 'Connessione non riuscita' : 'Collegamento in corso') + '</h1>' +
      '<p class="muted" role="status">' + escapeHtml(pairingMessage) + '</p>' +
      (sessionChecked ? button('Riprova', 'retry', 'gold') : '') +
      '<p class="muted">Apri l’indirizzo LAN stampato dal server su entrambi i dispositivi e usa la stessa Wi-Fi. La scelta Home assegna automaticamente il ruolo; non servono codici.</p>' +
      '<p><a href="/diagnostic.html">Diagnostica browser TV</a> · <a href="/tv-legacy.html#tv">Versione TV legacy</a></p>' +
      button('Torna alla home', 'home') + '</section></main>';
  }

  function loadingPage(nextMode) {
    app.id = nextMode === 'tv' ? 'tv' : 'app';
    app.innerHTML = '<main class="pair-shell"><section class="pair-panel panel"><p class="eyebrow">' + (nextMode === 'tv' ? 'Schermo TV' : 'Regia') +
      '</p><h1>Sincronizzazione partita</h1><p class="muted" role="status">' + escapeHtml(pairingMessage || 'In attesa dello stato dal server locale…') +
      '</p>' + button('Riprova', 'retry') + '</section></main>';
  }

  function roleMismatchPage() {
    app.id = 'app';
    app.innerHTML = '<main class="pair-shell"><section class="pair-panel panel"><p class="eyebrow">Vista già collegata</p>' +
      '<h1>Usa un browser separato</h1><p class="muted">' + escapeHtml(pairingMessage) + '</p>' +
      '<p>La regia va aperta sul telefono e la TV nel browser del televisore. Se un ruolo è rimasto bloccato dopo una chiusura, riavvia il server host per liberare i ruoli.</p>' +
      button('Torna alla home', 'home') + '</section></main>';
  }

  function visibleCellIndexes(board) {
    const indexes = new Set();
    function visit(node) {
      if (Array.isArray(node)) { node.forEach(visit); return; }
      if (!node || typeof node !== 'object') return;
      if (node.isLetter && node.visible && Number.isInteger(node.cellIndex)) {
        if (!(board.mode === 'superfast' && node.cellIndex === board.previewCellIndex)) indexes.add(node.cellIndex);
      }
      Object.values(node).forEach(visit);
    }
    if (board && Array.isArray(board.rows)) visit(board.rows);
    return indexes;
  }

  function stageStartedIn(snapshot) {
    return Boolean(snapshot && (snapshot.wonderStageStarted || snapshot.status && snapshot.status.wonderStageStarted));
  }

  function solvedIn(snapshot) {
    return Boolean(snapshot && (snapshot.solved !== undefined ? snapshot.solved : snapshot.status && snapshot.status.solved));
  }

  function scheduleOla(delay) {
    if (reducedMotion) return;
    if (olaTimer) clearTimeout(olaTimer);
    olaTimer = setTimeout(runOla, delay);
  }

  function runOla() {
    olaTimer = null;
    document.querySelectorAll('.board, .cross').forEach(board => {
      const tiles = board.querySelectorAll('.tile.open');
      if (!tiles.length) return;
      board.classList.add('board--ola');
      tiles.forEach((tile, order) => tile.style.setProperty('--wave-delay', (order * 28) + 'ms'));
      setTimeout(() => board.classList.remove('board--ola'), tiles.length * 28 + 700);
    });
  }

  function applyTogetherFlips(newlyVisible) {
    flipTogether = true;
    flipCellIndexes = new Set(newlyVisible);
    flipOrder = new Map(newlyVisible.map((cellIndex, order) => [cellIndex, order]));
  }

  function prepareFlips(snapshot) {
    flipCellIndexes = new Set();
    flipOrder = new Map();
    flipTogether = false;
    if (!snapshot || snapshot.scene !== 'board' || !snapshot.board) {
      previousBoardKey = '';
      previousVisibleCellIndexes = new Set();
      previousSolved = false;
      previousWonderStage = false;
      return;
    }
    const currentVisible = visibleCellIndexes(snapshot.board);
    const boardKey = role + ':' + snapshot.index + ':' + snapshot.board.mode;
    const stageStarted = stageStartedIn(snapshot);
    if (boardKey !== previousBoardKey) {
      previousBoardKey = boardKey;
      previousVisibleCellIndexes = currentVisible;
      previousSolved = solvedIn(snapshot);
      previousWonderStage = stageStarted;
      flipDirection = 'rtl';
      return;
    }
    const newlyVisible = Array.from(currentVisible).filter(index => !previousVisibleCellIndexes.has(index));
    const nowSolved = solvedIn(snapshot);
    const becameSolved = nowSolved && !previousSolved;
    const becameStarted = stageStarted && !previousWonderStage;
    if (becameSolved) {
      applyTogetherFlips(newlyVisible);
      scheduleOla((newlyVisible.length ? 600 : 0) + 60);
    } else if (becameStarted) {
      applyTogetherFlips(newlyVisible);
    } else if (newlyVisible.length) {
      const sequence = BoardFlips.sequenceNewCells(Array.from(previousVisibleCellIndexes), Array.from(currentVisible), flipDirection, nowSolved);
      flipDirection = sequence.direction;
      flipCellIndexes = new Set(sequence.cellIndexes);
      flipOrder = new Map(sequence.cellIndexes.map((cellIndex, order) => [cellIndex, order]));
    }
    previousVisibleCellIndexes = currentVisible;
    previousSolved = nowSolved;
    previousWonderStage = stageStarted;
  }

  function cellMarkup(cell, board) {
    if (cell.empty) return '<span class="tile empty" aria-hidden="true"></span>';
    const visible = Boolean(cell.visible);
    const value = visible && cell.value ? escapeHtml(cell.value) : '';
    const isPreview = board && board.mode === 'superfast' && cell.cellIndex === board.previewCellIndex;
    const flip = visible && !isPreview && Number.isInteger(cell.cellIndex) && flipCellIndexes.has(cell.cellIndex);
    return '<span class="tile' + (visible ? ' open' : '') + (flip ? ' tile--flip' : '') + '" aria-label="' + (visible ? escapeHtml(cell.value || '') : 'lettera nascosta') + '"' +
      (flip ? ' style="--flip-delay:' + ((flipTogether ? 0 : (flipOrder.get(cell.cellIndex) || 0) * 600)) + 'ms"' : '') + '>' + value + '</span>';
  }

  function projectedBoard(board, solved) {
    if (!board) return '';
    const solvedClass = solved ? ' board--solved' : '';
    if (board.mode === 'crossword') {
      const width = Math.max(1, ...board.rows.map(row => row.length));
      const cells = board.rows.map(row => row.map(cell => cellMarkup(cell, board)).join('')).join('');
      return '<div class="board' + solvedClass + '">' + Board.lights() + '<div class="cross" style="--cross-columns:' + width + ';grid-template-columns:repeat(' + width + ',auto)">' + cells + '</div></div>';
    }
    const lines = board.rows.map(line => '<div class="line">' + line.map(word => '<span class="word">' + word.map(cell => cellMarkup(cell, board)).join('') + '</span>').join('') + '</div>').join('');
    const columns = Math.max(1, Number(board.columns) || 23);
    return '<div class="board board--puzzle' + solvedClass + '" style="--board-columns:' + columns + '">' + Board.lights() + lines + '</div>';
  }

  function crosswordForRegia(phrase, letters, solved) {
    const cells = new Map();
    const placed = [];
    function put(word, x, y, vertical) {
      for (let i = 0; i < word.length; i++) cells.set((x + (vertical ? 0 : i)) + ',' + (y + (vertical ? i : 0)), word[i]);
      placed.push({word, x, y, vertical});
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
          if (valid && overlap === 1 && (!choice || score < choice.score)) choice = {x, y, vertical, score};
        }
      }
      if (choice) put(word, choice.x, choice.y, choice.vertical);
    }
    const coords = [...cells.keys()].map(key => key.split(',').map(Number));
    const minX = Math.min(...coords.map(point => point[0]));
    const maxX = Math.max(...coords.map(point => point[0]));
    const minY = Math.min(...coords.map(point => point[1]));
    const maxY = Math.max(...coords.map(point => point[1]));
    const grid = [];
    for (let y = minY; y <= maxY; y++) {
      let row = '';
      for (let x = minX; x <= maxX; x++) {
        const char = cells.get(x + ',' + y);
        if (!char) row += '<span class="tile empty"></span>';
        else {
          const open = solved || !Rules.isLetter(char) || letters.includes(Rules.normalize(char));
          row += '<span class="tile' + (open ? ' open' : '') + '" aria-label="' + (open ? escapeHtml(char) : 'lettera nascosta') + '">' + (open ? escapeHtml(char) : '') + '</span>';
        }
      }
      grid.push(row);
    }
    return '<div class="board">' + Board.lights() + '<div class="cross" style="grid-template-columns:repeat(' + (maxX - minX + 1) + ',auto)">' + grid.join('') + '</div></div>';
  }

  function roundBoard(snapshot, view) {
    if (snapshot.board) return projectedBoard(snapshot.board, solvedIn(snapshot));
    if (view === 'tv') return '';
    if (snapshot.index === 8) return crosswordForRegia(snapshot.round.phrase, snapshot.letters || [], snapshot.solved);
    return Board.render(snapshot.round.phrase, {
      letters: snapshot.letters || [],
      solved: Boolean(snapshot.solved),
      mode: snapshot.index === 11 ? 'edges' : 'normal',
      flipIndexes: Array.from(flipCellIndexes),
      flipTogether: flipTogether,
      flipDirection: flipDirection
    });
  }

  function sceneLabel(scene, revealText, snapshot) {
    if (scene === 'intro') return '<h1>LA RUOTA DELLA FORTUNA</h1><h2>SPECIALE LAUREA ORNELLA</h2>';
    if (scene === 'congrats') return '<h1>COMPLIMENTI DOTTORESSA!</h1><h2>ORNELLA, DOTTORESSA IN TECNOLOGIE ALIMENTARI!</h2>';
    if (scene === 'credits') return '<h1>SIGLA</h1><div class="credits-lines"><span>TITOLI DI CODA</span><span>Una puntata speciale per Ornella</span><span>Grazie a chi ha condiviso questo traguardo</span><span>La Ruota delle Meraviglie sta per iniziare…</span></div>';
    if (scene === 'bonus') return '<h1>LA RUOTA DELLE MERAVIGLIE</h1><h2>LA RICETTA DEI SOGNI</h2>';
    if (scene === 'reveal') return '<h2>IL TUO SOGNO TI ASPETTA</h2><h1>' + escapeHtml(revealText || '') + '</h1><h2>PREPARATI A PARTIRE!</h2>';
    if (scene === 'neutral') return '';
    return '';
  }

  function instruction(snapshot) {
    if (snapshot.wonderFailed || snapshot.status && snapshot.status.wonderFailed) return 'HAI PERSO, NIENTE REGALO PAPPAPERO';
    if (snapshot.eliminated) return 'MANCHE PERSA';
    if (snapshot.tripleteExpired || snapshot.status && snapshot.status.tripleteExpired) return 'TABELLONE COMPLETATO';
    if (snapshot.index === 3) return 'CONSONANTE ASSENTE = MANCHE PERSA';
    if (snapshot.index === 4) return 'INDOVINA LA FRASE · MUSICA SOLO SOTTOFONDO';
    if (snapshot.index === 5 || snapshot.index === 6) return 'LETTERE AUTOMATICHE OGNI 5 SECONDI';
    if (snapshot.index === 7) return 'SUPERFAST · LE LETTERE LAMPEGGIANO, POI SI FISSANO';
    if (snapshot.index === 10) return '5 CONSONANTI + 1 VOCALE';
    if (snapshot.index === 11) return 'PRIMA E ULTIMA LETTERA';
    if (snapshot.index === 12) return 'CONSONANTI LIBERE + 1 VOCALE';
    if (snapshot.index === 8) return 'Pronuncia le parole senza usare la congiunzione E';
    return 'ORNELLA';
  }

  function wheelResultCard(result, view) {
    if (!result) return '';
    const viewClass = view === 'tv' ? ' tv-result-dock' : ' regia-wheel-result-dock';
    if (result.status === 'pending') {
      return '<div class="wheel-result-dock' + viewClass + ' wheel-result-dock--pending" role="status" aria-live="polite" aria-atomic="true">' +
        '<span class="wheel-result-label">PUNTI IN GIOCO</span><strong>' + formatPoints(result.value) + '</strong><span>in attesa di consonante</span></div>';
    }
    if (result.status === 'hit') {
      return '<div class="wheel-result-dock' + viewClass + ' wheel-result-dock--hit" role="status" aria-live="polite" aria-atomic="true">' +
        '<span class="wheel-result-label">CONSONANTE ' + escapeHtml(result.letter) + ' · ' + result.occurrences + ' ' + (result.occurrences === 1 ? 'LETTERA' : 'LETTERE') + '</span>' +
        '<strong>' + formatPoints(result.value) + ' × ' + result.occurrences + ' = ' + formatPoints(result.earned) + '</strong><span>punti guadagnati</span></div>';
    }
    if (result.status === 'bankrupt') {
      return '<div class="wheel-result-dock' + viewClass + ' wheel-result-dock--bankrupt" role="status" aria-live="polite" aria-atomic="true">' +
        '<span class="wheel-result-label">EXPRESS</span><strong>BANCAROTTA</strong><span>montepremi azzerato</span></div>';
    }
    return '<div class="wheel-result-dock' + viewClass + ' wheel-result-dock--miss" role="status" aria-live="polite" aria-atomic="true">' +
      '<span class="wheel-result-label">CONSONANTE ' + escapeHtml(result.letter) + ' ASSENTE</span><strong>−' + formatPoints(result.penalty) + '</strong><span>punti di penalità</span></div>';
  }

  function wheelResultHero(result) {
    return '<div class="wheel-result-hero" data-wheel-result-hero><span>È USCITO</span><strong>' + formatPoints(result.value) + '</strong><small>PUNTI</small></div>';
  }

  function videoSequenceKey(snapshot) {
    return snapshot && snapshot.scene === 'video' && snapshot.video ? 'video:' + snapshot.video.revision : '';
  }

  function videoNow() {
    const data = videoData();
    if (data.playing === false && data.pausedAt) return data.pausedAt;
    return Date.now() + videoClockOffset;
  }

  function videoData() {
    return videoSnapshot && videoSnapshot.video ? videoSnapshot.video : {};
  }

  function videoLayerWanted(slide) {
    const data = videoData();
    const timing = data.timing || {};
    const now = videoNow();
    if (slide === 'rapunzel') return data.slide === 'rapunzel';
    if (slide === 'fuoco') return data.slide === 'fuoco' || Boolean(data.slide === 'disney' && data.transitionStartedAt && now - data.transitionStartedAt < (timing.disneyFadeMs || 8000));
    if (slide === 'disney') return data.slide === 'disney' && now >= data.slideStartedAt;
    return false;
  }

  function removeVideoLayer(slide) {
    const video = videoLayers[slide];
    if (video) {
      video.pause();
      video.remove();
    }
    delete videoLayers[slide];
    delete videoLayerStarts[slide];
  }

  function alignVideoLayer(slide, force) {
    const video = videoLayers[slide];
    if (!video || video.readyState < 1 || !Number.isFinite(video.duration) || video.duration <= 0) return;
    prepareVideoLayer(slide);
    const data = videoData();
    const startedAt = videoLayerStarts[slide] || data.slideStartedAt || videoNow();
    const elapsed = Math.max(0, (videoNow() - startedAt) / 1000);
    const target = slide === 'fuoco' ? elapsed % video.duration : Math.min(elapsed, Math.max(0, video.duration - 0.05));
    if (force || Math.abs(video.currentTime - target) > 1.25) {
      try { video.currentTime = target; } catch {}
    }
  }

  function playVideoLayer(slide) {
    const video = videoLayers[slide];
    if (!video) return;
    const data = videoData();
    if (data.started === false) {
      video.pause();
      return;
    }
    if (data.playing === false) {
      video.pause();
      return;
    }
    if (data.available && data.available[slide] === false) {
      video.pause();
      return;
    }
    if (!videoLayerWanted(slide)) {
      video.pause();
      return;
    }
    if (video.readyState < 3 || (video.ended && slide !== 'fuoco') || !video.paused) return;
    const key = data.revision + ':' + data.transportRevision + ':' + slide;
    if (videoPlayBlocked[key]) return;
    videoPlayBlocked[key] = true;
    try {
      const playback = video.play();
      if (playback && typeof playback.then === 'function') playback.then(() => {
        delete videoPlayBlocked[key];
      }, () => {});
      else delete videoPlayBlocked[key];
    } catch {}
  }

  function reportVideoReady(slide) {
    const video = videoLayers[slide];
    const data = videoData();
    if (!video || video.readyState < 3 || !data.revision) return;
    const key = data.revision + ':' + slide;
    if (videoReadyReported[key]) return;
    videoReadyReported[key] = true;
    client.command('video-ready', {slide, revision: data.revision, ready: true}).catch(() => {
      delete videoReadyReported[key];
    });
  }

  function prepareVideoLayer(slide) {
    if (videoLayerStarts[slide]) return;
    const data = videoData();
    const serverStart = Number(data.starts && data.starts[slide]);
    videoLayerStarts[slide] = Number.isFinite(serverStart) && serverStart > 0 ? serverStart : slide === 'fuoco' && data.slide === 'disney' ? data.transitionStartedAt : data.slideStartedAt;
  }

  function ensureVideoLayer(slide) {
    if (videoLayers[slide] || !videoControllerContainer) return;
    const data = videoData();
    if (data.available && data.available[slide] === false) return;
    const stages = videoControllerContainer.querySelector('#video-stages');
    if (!stages) return;
    const video = document.createElement('video');
    video.className = 'video-layer video-layer--' + slide;
    video.dataset.slide = slide;
    video.src = '/api/video/' + slide;
    video.preload = 'auto';
    video.autoplay = false;
    video.loop = slide === 'fuoco';
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-label', slide === 'disney' ? 'Disney' : slide === 'fuoco' ? 'Fuoco' : 'Rapunzel');
    videoLayerStarts[slide] = slide === 'fuoco' && data.slide === 'disney' ? data.transitionStartedAt : slide === data.slide ? data.slideStartedAt : 0;
    video.addEventListener('canplay', () => reportVideoReady(slide));
    video.addEventListener('canplaythrough', () => reportVideoReady(slide));
    video.addEventListener('loadedmetadata', () => {
      if (videoLayerWanted(slide)) {
        prepareVideoLayer(slide);
        alignVideoLayer(slide, true);
        playVideoLayer(slide);
      }
      reportVideoReady(slide);
    });
    video.addEventListener('error', () => {});
    videoLayers[slide] = video;
    stages.appendChild(video);
    video.load();
    reportVideoReady(slide);
    if (videoLayerWanted(slide)) {
      prepareVideoLayer(slide);
      alignVideoLayer(slide, true);
      playVideoLayer(slide);
    }
  }

  function resetVideoPlaybackForRevision(preserveOutgoingFuoco) {
    const data = videoData();
    Object.keys(videoLayers).forEach(slide => {
      const video = videoLayers[slide];
      video.style.opacity = '0';
      if (slide === 'fuoco' && data.slide === 'disney') {
        videoLayerStarts.fuoco = videoLayerStarts.fuoco || data.transitionStartedAt;
        video.style.opacity = '1';
        playVideoLayer(slide);
        return;
      }
      video.pause();
      if (slide === data.slide) {
        videoLayerStarts[slide] = data.slideStartedAt;
        if (slide !== 'disney') {
          alignVideoLayer(slide, true);
        }
      } else {
        videoLayerStarts[slide] = 0;
        if (slide === 'disney') {
          try { video.currentTime = 0; } catch {}
        }
      }
    });
    ['rapunzel', 'fuoco', 'disney'].forEach(slide => {
      if (!videoLayerWanted(slide)) return;
      prepareVideoLayer(slide);
      if (preserveOutgoingFuoco && slide === 'fuoco' && data.slide === 'disney' && data.transitionStartedAt) {
        playVideoLayer(slide);
        return;
      }
      alignVideoLayer(slide, false);
      playVideoLayer(slide);
    });
  }

  function syncVideoLayerStarts() {
    const data = videoData();
    if (!data.starts) return;
    for (const slide of ['rapunzel', 'fuoco', 'disney']) {
      const start = Number(data.starts[slide]);
      if (Number.isFinite(start) && start > 0) videoLayerStarts[slide] = start;
    }
  }

  function resetVideoTransport() {
    const data = videoData();
    Object.keys(videoLayers).forEach(slide => {
      const video = videoLayers[slide];
      if (videoLayerWanted(slide)) {
        prepareVideoLayer(slide);
        if (slide === 'fuoco' && data.slide === 'disney' && data.transitionStartedAt) {
          playVideoLayer(slide);
          return;
        }
        alignVideoLayer(slide, true);
        playVideoLayer(slide);
      } else if (!video.paused) video.pause();
    });
    updateVideoVisibility();
  }

  function updateVideoVisibility() {
    if (!videoControllerContainer) return;
    const started = videoData().started === true;
    const stages = videoControllerContainer.querySelector('#video-stages');
    if (stages) stages.style.visibility = started ? 'visible' : 'hidden';
  }

  function videoTick() {
    videoFrame = 0;
    if (!videoSnapshot || !videoControllerContainer || !document.contains(videoControllerContainer)) {
      stopVideoSequence();
      return;
    }
    const data = videoData();
    const timing = data.timing || {};
    const now = videoNow();
    ['rapunzel', 'fuoco', 'disney'].forEach(slide => {
      ensureVideoLayer(slide);
      reportVideoReady(slide);
    });
    if (data.started === false) {
      Object.keys(videoLayers).forEach(slide => {
        const video = videoLayers[slide];
        if (!video.paused) video.pause();
        video.style.opacity = '0';
      });
      updateVideoVisibility();
      videoFrame = requestAnimationFrame(videoTick);
      return;
    }
    const rapunzel = videoLayers.rapunzel;
    if (rapunzel) {
      if (!videoLayerWanted('rapunzel')) rapunzel.style.opacity = '0';
      else {
        const startedAt = videoLayerStarts.rapunzel || data.slideStartedAt || now;
        const elapsed = Math.max(0, now - startedAt);
        rapunzel.style.opacity = String(reducedMotion ? 1 : Math.min(1, elapsed / (timing.rapunzelFadeMs || 1500)));
      }
    }
    const fuoco = videoLayers.fuoco;
    if (fuoco) {
      if (data.slide === 'disney' && data.transitionStartedAt) {
        const elapsed = Math.max(0, now - data.transitionStartedAt);
        const fade = timing.disneyFadeMs || 8000;
        fuoco.style.opacity = String(reducedMotion ? (elapsed >= fade ? 0 : 1) : Math.max(0, 1 - elapsed / fade));
      } else fuoco.style.opacity = data.slide === 'fuoco' ? '1' : '0';
    }
    const disney = videoLayers.disney;
    if (disney) disney.style.opacity = videoLayerWanted('disney') ? '1' : '0';
    Object.keys(videoLayers).forEach(slide => {
      const video = videoLayers[slide];
      if (!videoLayerWanted(slide) || (data.available && data.available[slide] === false)) {
        if (!video.paused) video.pause();
        video.style.opacity = '0';
        return;
      }
      prepareVideoLayer(slide);
      playVideoLayer(slide);
    });
    updateVideoVisibility();
    videoFrame = requestAnimationFrame(videoTick);
  }

  function stopVideoSequence() {
    if (videoFrame) cancelAnimationFrame(videoFrame);
    videoFrame = 0;
    Object.keys(videoLayers).forEach(removeVideoLayer);
    videoLayers = {};
    videoLayerStarts = {};
    videoReadyReported = {};
    videoPlayBlocked = {};
    videoControllerKey = '';
    videoTransportRevision = -1;
    videoControllerContainer = null;
    videoSnapshot = null;
  }

  function syncVideoSequence(snapshot) {
    if (role !== 'tv' || !snapshot || snapshot.scene !== 'video' || !snapshot.video) {
      stopVideoSequence();
      return;
    }
    const container = document.getElementById('video-sequence');
    if (!container) {
      stopVideoSequence();
      return;
    }
    const key = videoSequenceKey(snapshot);
    const containerChanged = container !== videoControllerContainer;
    const revisionChanged = key !== videoControllerKey;
    const transportChanged = Number(snapshot.video.transportRevision) !== videoTransportRevision;
    if (containerChanged) {
      stopVideoSequence();
      videoControllerKey = key;
      videoControllerContainer = container;
    } else if (revisionChanged) videoControllerKey = key;
    videoSnapshot = snapshot;
    videoTransportRevision = Number(snapshot.video.transportRevision);
    videoClockOffset = Number(snapshot.video.serverTime) - Date.now();
    syncVideoLayerStarts();
    ['rapunzel', 'fuoco', 'disney'].forEach(ensureVideoLayer);
    if (containerChanged || revisionChanged) resetVideoPlaybackForRevision(!containerChanged);
    else if (transportChanged) resetVideoTransport();
    updateVideoVisibility();
    if (!videoFrame) videoFrame = requestAnimationFrame(videoTick);
  }

  function videoPlayerMarkup(snapshot) {
    const reveal = snapshot.revealText ? '<h1 class="video-reveal-title">' + escapeHtml(snapshot.revealText) + '</h1>' : '';
    return '<div class="video-sequence" id="video-sequence"><div class="video-stages" id="video-stages"></div></div>' + reveal;
  }

  function stage(snapshot, view) {
    const scene = snapshot.scene || 'board';
    const key = scene + ':' + snapshot.index + ':' + view;
    const entering = key !== lastRenderedScene;
    lastRenderedScene = key;
    let content = scene === 'video'
      ? view === 'tv' ? videoPlayerMarkup(snapshot) : '<div class="video-placeholder"><h2>Video finale sulla TV</h2><p>Controlla Rapunzel, Fuoco e Disney dal pannello Video.</p></div>' + (snapshot.revealText ? '<h1>' + escapeHtml(snapshot.revealText) + '</h1>' : '')
      : sceneLabel(scene, snapshot.revealText, snapshot);
    if (scene === 'board') {
      const timerText = isFinal(snapshot) ? ' · <span class="time">' + formatTime(remaining()) + '</span>' : '';
      const feedback = view === 'tv' && snapshot.feedback ? ' · <span class="tv-feedback">' + escapeHtml(snapshot.feedback) + '</span>' : '';
      const wheelResult = view === 'regia' && snapshot.wheel && snapshot.wheel.lastResult
        ? wheelResultCard(snapshot.wheel.lastResult, 'regia')
        : '';
      content = '<h1>' + escapeHtml(snapshot.round.title) + '</h1><h2>' + escapeHtml(snapshot.round.hint) + '</h2>' + roundBoard(snapshot, view) +
        (wheelResult || '<p>' + escapeHtml(instruction(snapshot)) + feedback + timerText + '</p>');
    }
    const roundClass = scene === 'board' ? ' stage--round-' + snapshot.index : '';
    return '<section class="stage stage--' + escapeHtml(scene) + roundClass + (entering ? ' stage-enter' : '') + '" aria-live="polite">' + content + '</section>';
  }

  function button(label, action, style = '', disabled = false, ariaLabel = '') {
    return '<button type="button" class="' + style + '" data-action="' + escapeHtml(action) + '"' +
      (ariaLabel ? ' aria-label="' + escapeHtml(ariaLabel) + '"' : '') + (disabled ? ' disabled' : '') + '>' + escapeHtml(label) + '</button>';
  }

  function renderHome() {
    app.id = 'app';
    app.innerHTML = '<main class="home-shell"><header class="home-header"><span class="home-seal">RUOTA / SPECIALE ORNELLA</span><span class="home-confidential">Edizione riservata</span></header><section class="home-content" aria-labelledby="home-title"><p class="eyebrow">Tecnologie Alimentari · Università di Firenze</p><h1 id="home-title">LA RUOTA<br><span>DELLA FORTUNA</span></h1><p class="home-subtitle">Una puntata speciale per Ornella</p><p class="home-context">La festa di laurea diventa una serata da quiz.</p><div class="home-actions"><button class="home-card home-card--primary" data-action="open-regia"><span class="home-number" aria-hidden="true">01</span><span class="home-card-copy"><strong>Apri la regia</strong><small>Prepara e conduci la partita</small></span><span class="home-arrow" aria-hidden="true">→</span></button><button class="home-card" data-action="open-tv"><span class="home-number" aria-hidden="true">02</span><span class="home-card-copy"><strong>Apri lo schermo TV</strong><small>Collega il browser TV alla partita</small></span><span class="home-arrow" aria-hidden="true">→</span></button></div></section><footer class="home-footer"><span>Regia e TV condividono la partita sulla Wi-Fi locale.</span><span>Progetto privato · Non pubblicare su Pages</span><div class="home-recovery"><small>Sblocca ruoli rimasti sospesi senza azzerare la partita.</small><button type="button" class="home-reset-button" data-action="reset-connections">Resetta connessioni</button></div></footer></main>';
  }

  async function resetConnections() {
    if (!window.confirm('Scollegare tutti i browser Regia e TV? La partita e il punteggio resteranno invariati; dovrete riaprire i ruoli dai dispositivi.')) return;
    const resetButton = document.querySelector('[data-action="reset-connections"]');
    if (resetButton) resetButton.disabled = true;
    try {
      const response = await fetch('/api/session/reset', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({confirm: true})
      });
      const result = await response.json();
      if (!response.ok || !result.reset) throw new Error(result.error || 'Reset connessioni non riuscito');
      window.alert('Connessioni azzerate. Riapri Regia sul telefono e TV sugli schermi. La partita è rimasta invariata.');
    } catch (error) {
      window.alert('Impossibile resettare le connessioni: ' + (error && error.message || 'server non raggiungibile'));
    } finally {
      if (resetButton) resetButton.disabled = false;
    }
  }

  let regiaBusyUntil = 0;
  let regiaHoldAngle = null;
  let regiaSpinTimer = null;

  function wheelBusy() {
    if (role === 'tv') return spinPending || wheelMotion.getState().active;
    return Date.now() < regiaBusyUntil;
  }

  function wheelStatusText(wheel) {
    if (wheelBusy()) {
      if (role === 'tv') {
        const motionState = wheelMotion.getState();
        return motionState.phase === 'suspense' ? 'Il risultato sta arrivando…' : 'La ruota sta girando…';
      }
      return 'La ruota sta girando…';
    }
    if (spinPending) return 'In attesa del risultato…';
    if (wheel && wheel.pendingValue) return formatPoints(wheel.pendingValue) + ' punti in attesa';
    if (wheel && wheel.sector) return formatPoints(wheel.sector) + ' punti';
    return 'Pronta';
  }

  function wheelPresentation(wheel) {
    const busy = wheelBusy();
    const motionState = wheelMotion.getState();
    const angle = role === 'tv'
      ? (motionState.active ? wheelMotion.angle() : Number(wheel.angle) || 0)
      : (busy && regiaHoldAngle !== null ? regiaHoldAngle : Number(wheel.angle) || 0);
    return {
      angle: angle,
      pendingValue: busy ? 0 : wheel.pendingValue,
      sector: busy ? '' : wheel.sector,
      busy: busy
    };
  }

  function syncWheelMotion(previousWheel, nextWheel) {
    if (!nextWheel || !nextWheel.enabled) {
      wheelMotion.cancel();
      spinPending = false;
      regiaBusyUntil = 0;
      regiaHoldAngle = null;
      if (regiaSpinTimer) clearTimeout(regiaSpinTimer);
      regiaSpinTimer = null;
      if (wheelFinishTimer) clearTimeout(wheelFinishTimer);
      wheelFinishTimer = null;
      return;
    }
    const motionState = wheelMotion.getState();
    if (motionState.active && (!nextWheel.pendingValue || motionState.targetAngle !== nextWheel.angle)) {
      wheelMotion.cancel();
      spinPending = false;
      if (wheelFinishTimer) clearTimeout(wheelFinishTimer);
      wheelFinishTimer = null;
    }
    if (previousWheel && nextWheel.angle > previousWheel.angle && nextWheel.pendingValue && nextWheel.motion) {
      if (role === 'tv') {
        wheelMotion.start(previousWheel.angle, nextWheel.angle, {sector: nextWheel.sector, pendingValue: nextWheel.pendingValue}, nextWheel.motion);
        lastWheelSectorIndex = -1;
        spinTransitionArmed = false;
        spinPending = true;
        startWheelFrameLoop();
        return;
      }
      regiaHoldAngle = previousWheel.angle;
      regiaBusyUntil = Date.now() + nextWheel.motion.durationMs + 150;
      if (regiaSpinTimer) clearTimeout(regiaSpinTimer);
      regiaSpinTimer = setTimeout(() => {
        regiaSpinTimer = null;
        regiaBusyUntil = 0;
        regiaHoldAngle = null;
        render();
      }, nextWheel.motion.durationMs + 150);
    }
  }

  function animatePegHit(hit) {
    const deflection = hit ? Math.min(14, 4 + Math.max(0, Number(hit.speedBefore) || 0) / 260) : 9;
    document.querySelectorAll('.wheel-pointer').forEach(pointer => {
      pointer.style.setProperty('--peg-deflection', deflection + 'deg');
      pointer.classList.remove('wheel-pointer--hit');
      void pointer.offsetWidth;
      pointer.classList.add('wheel-pointer--hit');
    });
  }

  function syncWheelHero(snapshot) {
    const result = snapshot && snapshot.wheel && snapshot.wheel.lastResult;
    if (wheelHero && result && result.spinId === wheelHero.spinId && result.status === 'pending') return;
    if (!wheelHero && wheelResultFlyer && result && result.spinId === wheelResultFlyerSpinId && result.status === 'pending') return;
    if (wheelHeroTimer) clearTimeout(wheelHeroTimer);
    if (wheelResultFlyerTimer) clearTimeout(wheelResultFlyerTimer);
    wheelHeroTimer = null;
    wheelResultFlyerTimer = null;
    wheelHero = null;
    if (wheelResultFlyerAnimation) wheelResultFlyerAnimation.cancel();
    if (wheelResultFlyer) wheelResultFlyer.remove();
    if (wheelResultFlyerDock) wheelResultFlyerDock.classList.remove('wheel-result-dock--flight-target');
    wheelResultFlyer = null;
    wheelResultFlyerAnimation = null;
    wheelResultFlyerDock = null;
    wheelResultFlyerSpinId = 0;
  }

  function flyWheelHero(spinId) {
    wheelHeroTimer = null;
    const result = state && state.wheel && state.wheel.lastResult;
    if (role !== 'tv' || !result || result.spinId !== spinId || result.status !== 'pending') return;
    const hero = document.querySelector('[data-wheel-result-hero]');
    if (!hero || reducedMotion) {
      wheelHero = null;
      if (state) render();
      return;
    }
    const start = hero.getBoundingClientRect();
    const flyer = document.createElement('div');
    flyer.className = 'wheel-result-flyer';
    flyer.setAttribute('aria-hidden', 'true');
    flyer.innerHTML = hero.innerHTML;
    flyer.style.left = start.left + 'px';
    flyer.style.top = start.top + 'px';
    flyer.style.width = start.width + 'px';
    flyer.style.height = start.height + 'px';
    wheelResultFlyer = flyer;
    wheelResultFlyerSpinId = spinId;
    document.body.appendChild(flyer);
    wheelHero = null;
    render();
    const dock = document.querySelector('.tv-result-dock');
    if (!dock) { flyer.remove(); wheelResultFlyer = null; wheelResultFlyerSpinId = 0; return; }
    wheelResultFlyerDock = dock;
    dock.classList.add('wheel-result-dock--flight-target');
    const target = dock.getBoundingClientRect();
    const dx = target.left + target.width / 2 - (start.left + start.width / 2);
    const dy = target.top + target.height / 2 - (start.top + start.height / 2);
    const scaleX = Math.min(1, target.width / start.width);
    const scaleY = Math.min(1, target.height / start.height);
    const transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + scaleX + ',' + scaleY + ')';
    const finish = () => {
      if (wheelResultFlyerTimer) clearTimeout(wheelResultFlyerTimer);
      wheelResultFlyerTimer = null;
      flyer.remove();
      dock.classList.remove('wheel-result-dock--flight-target');
      if (wheelResultFlyer === flyer) {
        wheelResultFlyer = null;
        wheelResultFlyerAnimation = null;
        wheelResultFlyerDock = null;
        wheelResultFlyerSpinId = 0;
      }
    };
    requestAnimationFrame(() => {
      if (typeof flyer.animate === 'function') {
        const animation = flyer.animate([
          {transform: 'translate(0,0) scale(1)', opacity: 1},
          {transform: transform, opacity: .9}
        ], {duration: 520, easing: 'cubic-bezier(.2,.8,.25,1)'});
        wheelResultFlyerAnimation = animation;
        animation.onfinish = finish;
      } else {
        flyer.style.transition = 'transform 520ms cubic-bezier(.2,.8,.25,1),opacity 520ms ease';
        requestAnimationFrame(() => { flyer.style.transform = transform; flyer.style.opacity = '.9'; });
        wheelResultFlyerTimer = setTimeout(finish, 560);
      }
    });
  }

  function finishWheelMotion() {
    if (wheelFinishTimer) return;
    wheelFinishTimer = setTimeout(() => {
      wheelFinishTimer = null;
      spinPending = false;
      const result = state && state.wheel && state.wheel.lastResult;
      if (role === 'tv' && result && result.status === 'pending') wheelHero = {spinId: result.spinId};
      if (sfx && state && role === audioOutputRole(state)) sfx.play('land');
      if (state) render();
      const spinId = wheelHero && wheelHero.spinId;
      if (spinId) wheelHeroTimer = setTimeout(() => flyWheelHero(spinId), reducedMotion ? 0 : WHEEL_RESULT_HERO_MS);
    }, reducedMotion ? 0 : 110);
  }

  function startWheelFrameLoop() {
    if (wheelFrameScheduled) return;
    wheelFrameScheduled = true;
    requestAnimationFrame(tickWheelFrame);
  }

  function tickWheelFrame() {
    const update = wheelMotion.update();
    if (update.finished) {
      wheelFrameScheduled = false;
      lastWheelSectorIndex = -1;
      finishWheelMotion();
      return;
    }
    if (!update.active) {
      wheelFrameScheduled = false;
      return;
    }
    const stateInfo = wheelMotion.getState();
    if (!spinTransitionArmed) {
      spinTransitionArmed = true;
      const transition = 'transform ' + stateInfo.durationMs + 'ms cubic-bezier(0.215, 0.61, 0.355, 1)';
      document.querySelectorAll('.wheel').forEach(element => {
        element.style.transition = transition;
        element.style.transform = 'rotate(' + stateInfo.targetAngle + 'deg)';
      });
    }
    const angle = wheelMotion.angle();
    if (state && state.wheel && state.wheel.segments && state.wheel.segments.length) {
      const step = 360 / state.wheel.segments.length;
      const index = Math.floor(((360 - ((angle % 360) + 360) % 360) % 360) / step);
      if (index !== lastWheelSectorIndex) {
        lastWheelSectorIndex = index;
        const nowMs = performance.now();
        if (nowMs - lastTickPlayedAt >= TICK_MIN_INTERVAL_MS) {
          lastTickPlayedAt = nowMs;
          if (sfx && state && role === audioOutputRole(state)) sfx.play('tick');
        }
        animatePegHit(null);
      }
    }
    requestAnimationFrame(tickWheelFrame);
  }

  function wheelColors(segments) {
    const values = Array.isArray(segments) ? segments : [];
    const step = 360 / Math.max(1, values.length);
    return values.map((segment, index) => {
      const color = /^#[0-9a-f]{6}$/i.test(segment.color) ? segment.color : '#d4b36b';
      return color + ' ' + (index * step).toFixed(2) + 'deg ' + ((index + 1) * step).toFixed(2) + 'deg';
    }).join(',');
  }

  function wheelLabels(segments, size) {
    const values = Array.isArray(segments) ? segments : [];
    const step = 360 / Math.max(1, values.length);
    const radius = Math.round(size * 0.29);
    return values.map((segment, index) => {
      const angle = index * step + step / 2;
      return '<span class="wheel-label" aria-hidden="true" style="transform:translate(-50%,-50%) rotate(' + angle.toFixed(2) + 'deg) translateY(-' + radius + 'px) rotate(-90deg)">' + formatPoints(segment.value) + '</span>';
    }).join('');
  }

  function wheelPegs(segmentCount, size) {
    const count = Math.max(0, Number(segmentCount) || 0);
    const radius = Math.round(size * .445);
    return Array.from({length: count}, (_, index) => {
      const angle = index * 360 / Math.max(1, count);
      return '<span class="wheel-peg" aria-hidden="true" style="transform:translate(-50%,-50%) rotate(' + angle.toFixed(2) + 'deg) translateY(-' + radius + 'px)"></span>';
    }).join('');
  }

  function wheelPointer() {
    return '<div class="wheel-pointer" aria-hidden="true"><span class="wheel-pointer-spring"></span><span class="wheel-pointer-body"></span><span class="wheel-pointer-tip"></span></div>';
  }

  function wheelMarkup(wheel, variant, canSpin) {
    if (!wheel || !wheel.enabled) return '<div class="wheel-not-used">Ruota numerica non utilizzata in questa manche</div>';
    const segments = wheel.segments || [];
    const fullscreen = variant === 'tv-fullscreen';
    const size = fullscreen
      ? Math.min(window.innerWidth, window.innerHeight) * .82
      : variant === 'tv'
        ? window.innerWidth <= 600 ? Math.min(window.innerWidth * .52, 205) : Math.min(window.innerHeight * .29, window.innerWidth * .27, 300)
        : 180;
    const presentation = wheelPresentation(wheel);
    const disabled = !connected || !canSpin || presentation.busy;
    const hub = presentation.busy ? '…' : presentation.pendingValue ? formatPoints(presentation.pendingValue) : '•';
    const wheelStep = segments.length ? 360 / segments.length : 15;
    return '<div class="wheel-wrap wheel-wrap--' + variant + (presentation.busy ? ' wheel-wrap--spinning' : '') + '" aria-label="Ruota numerica a 24 spicchi">' +
      '<div class="wheel" style="--wheel-step:' + wheelStep + 'deg;transform:rotate(' + presentation.angle + 'deg);background:conic-gradient(' + wheelColors(segments) + ')">' + wheelPegs(segments.length, size) + wheelLabels(segments, size) + '</div>' +
      wheelPointer() + '<div class="wheel-hub">' + hub + '</div></div>' +
      (fullscreen ? '' : '<p class="wheel-result"><strong>' + escapeHtml(wheelStatusText(wheel)) + '</strong></p>') +
      (variant === 'tv' ? button(presentation.busy ? 'GIRA…' : 'GIRA LA RUOTA', 'tv-spin', 'gold tv-spin-button', disabled, 'Gira la ruota') + '<p class="remote-hint">Seleziona GIRA e premi OK / Invio sul telecomando</p>' :
        fullscreen ? '' : button('Gira', 'spin', '', disabled));
  }

  function renderTv(snapshot) {
    app.id = 'tv';
    prepareFlips(snapshot);
    if (snapshot.scene !== 'board') {
      app.innerHTML = stage(snapshot, 'tv');
      if (snapshot.scene === 'video') syncVideoSequence(snapshot);
      return;
    }
    const finalMode = Boolean(snapshot.finalMode || isFinal(snapshot));
    const lastWheelResult = snapshot.wheel.lastResult;
    const wheelHeroActive = wheelHero && lastWheelResult && wheelHero.spinId === lastWheelResult.spinId && lastWheelResult.status === 'pending';
    const wheelOverlay = wheelBusy() && snapshot.wheel.enabled
      ? '<div class="wheel-spin-overlay" role="status" aria-label="La ruota sta girando">' + wheelMarkup(snapshot.wheel, 'tv-fullscreen', false) + '</div>'
      : wheelHeroActive
        ? '<div class="wheel-result-overlay" role="status" aria-live="assertive" aria-label="Valore della ruota: ' + formatPoints(lastWheelResult.value) + ' punti">' +
          wheelMarkup(snapshot.wheel, 'tv-fullscreen', false) + wheelResultHero(lastWheelResult) + '</div>'
        : '';
    const wheel = finalMode
      ? '<aside class="tv-wheel-panel"><div class="tv-score">TEMPO <strong class="time">' + formatTime(remaining()) + '</strong></div></aside>'
      : snapshot.wheel.enabled
        ? '<aside class="tv-wheel-panel"><div class="tv-score">MONTEPREMI ORNELLA <strong>' + formatPoints(snapshot.score) + '</strong></div>' +
          (wheelBusy() ? '<p class="muted">La ruota sta girando…</p>' : wheelMarkup(snapshot.wheel, 'tv', snapshot.wheel.canSpin)) + '</aside>'
        : '<aside class="tv-wheel-panel"><div class="tv-score">MONTEPREMI ORNELLA <strong>' + formatPoints(snapshot.score) + '</strong></div></aside>';
    app.innerHTML = '<main class="tv-console' + (wheelOverlay ? ' tv-console--wheel-spinning' : '') + ' stage--round-' + snapshot.index + '"><header class="tv-heading"><span>RUOTA / SPECIALE ORNELLA</span></header>' +
      '<div class="tv-layout"><section class="tv-board-panel"><h1>' + escapeHtml(snapshot.round.title) + '</h1><h2>' + escapeHtml(snapshot.round.hint) + '</h2>' +
      projectedBoard(snapshot.board, solvedIn(snapshot)) + (lastWheelResult
        ? wheelResultCard(lastWheelResult, 'tv')
        : '<p class="tv-instruction">' + escapeHtml(instruction(snapshot)) +
          (snapshot.feedback ? ' · <span class="tv-feedback">' + escapeHtml(snapshot.feedback) + '</span>' : '') +
          '</p>') + '</section>' + wheel + '</div>' +
      mediaPanel(snapshot, true) +
      '<footer class="tv-bottomline"><span class="connection-state ' + (connected ? 'online' : 'offline') + '">' + (connected ? 'COLLEGATA ALLA REGIA' : 'RICONNESSIONE…') + '</span>' +
      '</footer>' + wheelOverlay + '</main>';
    const spinButton = document.querySelector('[data-action="tv-spin"]');
    if (spinButton && snapshot.wheel.canSpin) requestAnimationFrame(() => {
      try { spinButton.focus({preventScroll: true}); }
      catch { spinButton.focus(); }
    });
    sfxScoreCountUp();
    sfxTock();
  }

  function regiaWheel(snapshot) {
    const wheel = snapshot.wheel;
    if (!wheel.enabled) {
      if (isFinal(snapshot)) return '<div class="panel wheelbox"><h3>RUOTA DELLE MERAVIGLIE</h3><p class="muted">Nessuna ruota numerica e nessun montepremi in questa fase.</p></div>';
      const label = [5, 6, 7].includes(snapshot.index) ? 'Triplete: niente ruota numerica' : 'Ruota numerica non usata';
      return '<div class="panel wheelbox regia-wheel-panel"><h3>RUOTA / PUNTEGGIO</h3><p class="muted">' + label + '</p>' + button('Correggi', 'score') + '</div>';
    }
    const legend = wheel.segments.reduce((counts, item) => {
      counts[item.value] = (counts[item.value] || 0) + 1;
      return counts;
    }, {});
    const summary = Object.entries(legend).map(([value, count]) => formatPoints(value) + ' ×' + count).join(' · ');
    return '<div class="panel wheelbox regia-wheel-panel"><h3>RUOTA / PUNTEGGIO</h3>' + wheelMarkup(wheel, 'regia', wheel.canSpin) +
      button('Correggi punteggio', 'score') +
      '<p class="muted">Vocale ' + formatPoints(snapshot.scoring.vowelCost) + ' · Bonus soluzione +' + formatPoints(snapshot.scoring.solveBonus) + '</p>' +
      '<p class="wheel-legend">' + escapeHtml(summary) + '</p><p class="muted">La TV può girare la ruota col telecomando.</p></div>';
  }

  function controlPanel(snapshot) {
    if (snapshot.scene === 'video') {
      const video = snapshot.video || {};
      const slide = video.slide || 'rapunzel';
      const labels = {rapunzel: 'Rapunzel', fuoco: 'Fuoco in loop', disney: video.transitionStartedAt ? 'Dissolvenza Fuoco → Disney' : 'Disney'};
      const missing = video.available ? Object.keys(video.available).filter(key => !video.available[key]) : [];
      const ready = video.ready || {};
      const playing = video.playing !== false;
      const pending = ['rapunzel', 'fuoco', 'disney'].filter(key => !ready[key]);
      return '<div class="panel regia-primary-panel video-control-panel"><h3>VIDEO FINALE</h3><p>Slide: <strong>' + escapeHtml(labels[slide] || slide) + '</strong> · ' + (playing ? 'In riproduzione' : 'In pausa') + '</p>' +
        (missing.length ? '<p class="status">File mancanti: ' + escapeHtml(missing.join(', ')) + '</p>' : '') +
        (pending.length ? '<p class="status">Preload TV in corso: ' + escapeHtml(pending.join(', ')) + '</p>' : '') +
        '<div class="actions video-transport-actions">' + button(playing ? 'Pausa' : 'Play', playing ? 'video-pause' : 'video-play', 'gold', !connected) +
        button('−5s', 'video-seek:-5000', '', !connected) + button('Ricomincia', 'video-restart', '', !connected) + button('+5s', 'video-seek:5000', '', !connected) + '</div>' +
        '<div class="actions">' + button('Rapunzel', 'video-slide:rapunzel', slide === 'rapunzel' ? 'active' : '', !connected || !ready.rapunzel) +
        button('Fuoco', 'video-slide:fuoco', slide === 'fuoco' ? 'active' : '', !connected || !ready.fuoco) +
        button('Disney', 'video-slide:disney', 'gold', !connected || slide !== 'fuoco' || !ready.fuoco || !ready.disney) +
        button('Torna al gioco', 'video-close', '', !connected) + '</div></div>';
    }
    if (snapshot.scene === 'credits') {
      return '<div class="panel regia-primary-panel"><h3>RUOTA DELLE MERAVIGLIE</h3><p class="muted">Premi Avanti per aprire Meraviglia 1. Il montepremi viene azzerato, ma il timer resta fermo finché non premi Start.</p></div>';
    }
    if (isFinal(snapshot)) {
      const running = Boolean(snapshot.deadline);
      const startLabel = !snapshot.wonderStageStarted
        ? 'Start Meraviglia ' + (snapshot.index - 9)
        : running ? 'Timer in corso' : 'Riprendi timer';
      return '<div class="panel finale-timer-panel regia-primary-panel"><h3>TIMER FINALE</h3><div class="clock time">' + formatTime(remaining()) + '</div>' +
        '<p class="muted">' + (snapshot.wonderFailed ? 'Finale terminata: hai perso.' : running ? 'Timer in corso · non si azzera tra le Meraviglie.' : snapshot.wonderStageStarted ? 'Timer in pausa · il tempo restante è conservato.' : snapshot.index === 10 && !snapshot.wonderLettersReady ? 'Inserisci 5 consonanti e 1 vocale, poi premi Start.' : 'Premi Start per avviare questa Meraviglia.') + '</p>' +
        '<div class="actions">' + button(startLabel, 'start-wonder', 'gold', !connected || running || snapshot.wonderFailed || snapshot.solved ||
        (snapshot.index === 10 && !snapshot.wonderLettersReady)) +
        button('Stop timer', 'stop-timer', '', !connected || !running || snapshot.wonderFailed) + '</div></div>';
    }
    if (isTripleteRound(snapshot)) {
      return '<div class="panel regia-primary-panel"><h3>TRIPLETE</h3><p class="muted">Nessuna ruota numerica e nessun timer di manche. Le rivelazioni iniziano solo dopo Start.</p>' +
        button(snapshot.tripleteStarted ? 'Triplete avviato' : 'Start Triplete', 'start-triplete', 'gold', !connected || snapshot.tripleteStarted || snapshot.tripleteExpired || snapshot.scene !== 'board') + '</div>';
    }
    return '';
  }

  function renderRegia(snapshot) {
    app.id = 'app';
    prepareFlips(snapshot);
    const rounds = (snapshot.rounds || []).slice().sort((a, b) => a.index - b.index);
    const regularRounds = rounds.filter(round => round.index < 10);
    const finalMode = isFinal(snapshot);
    const detailsOpen = window.innerWidth > 650 ? ' open' : '';
    const inputDisabled = !connected || snapshot.scene !== 'board' || snapshot.solved || snapshot.eliminated ||
      snapshot.tripleteExpired || snapshot.wonderFailed || penaltyRemaining(snapshot) > 0 ||
      (isTripleteRound(snapshot) && !snapshot.tripleteStarted) ||
      (snapshot.index === 12 && !snapshot.wonderStageStarted) ||
      (snapshot.index === 10 && (snapshot.wonderStageStarted || snapshot.wonderLettersReady));
    const triplete = isTripleteRound(snapshot);
    const help = triplete
      ? 'Premi Start Triplete: poi le lettere si rivelano automaticamente. Inserisci la frase proposta da Ornella.'
      : snapshot.index === 4
        ? 'La canzone è solo sottofondo e indizio: Ornella deve indovinare la frase.'
        : snapshot.index === 10
          ? 'Seleziona 5 consonanti e 1 vocale, poi premi Start: sulla TV le lettere si rivelano tutte insieme e parte il timer.'
          : snapshot.index === 11
            ? 'Premi Start per mostrare prima e ultima lettera di ogni parola, poi prova la soluzione.'
            : snapshot.index === 12
              ? 'Consonanti e una vocale dalla regia. Una consonante assente toglie 1 secondo al timer finale.'
              : wheelHelp(snapshot.index, snapshot.scoring);
    const regularButtons = regularRounds.map(round => button(round.title, 'select:' + round.index, round.index === snapshot.index && snapshot.scene === 'board' ? 'active' : '')).join('');
    const finalButtons =
      button('Finto finale', 'scene:congrats', snapshot.scene === 'congrats' ? 'active' : '') +
      button('Sigla', 'scene:credits', snapshot.scene === 'credits' ? 'active' : '') +
      button('Meraviglia 1', 'select:10', snapshot.index === 10 && snapshot.scene === 'board' ? 'active' : '') +
      button('Meraviglia 2', 'select:11', snapshot.index === 11 && snapshot.scene === 'board' ? 'active' : '') +
      button('Meraviglia 3', 'select:12', snapshot.index === 12 && snapshot.scene === 'board' ? 'active' : '') +
      button('Video', 'video-open', snapshot.scene === 'video' ? 'active' : '', !connected || (snapshot.index !== 12 && snapshot.scene !== 'video'));
    const roundButtons = regularButtons + finalButtons;
    const nextButton = snapshot.scene === 'video' ? '' : button('Avanti', 'next', 'gold', !connected);
    const pairPanel = '<details class="regia-connection-details"' + detailsOpen + '><summary>CONNESSIONE E DIAGNOSTICA TV</summary><div class="panel"><h3>TELEVISORE</h3><p class="muted">Apri nel browser della TV: <code>' + escapeHtml(location.origin + '/#tv') + '</code></p>' +
      '<p class="muted">Nessun codice: apri lo stesso indirizzo sulla TV e scegli Schermo TV. Il ruolo viene assegnato automaticamente.</p>' +
      '<p class="muted">Stato: <span class="connection-state ' + (connected ? 'online' : 'offline') + '">' + (connected ? 'connessa' : 'riconnessione') + '</span></p></div></details>';
    const audioOutput = audioOutputRole(snapshot);
    const outputStatus = audioOutput === 'tv' ? snapshot.tvAudioStatus : snapshot.audioStatus;
    const outputReady = Boolean(outputStatus && outputStatus.ready);
    const outputName = audioOutput === 'tv' ? 'TV' : 'Regia';
    const audioRoutePanel = '<div class="panel audio-output-panel"><h3>USCITA AUDIO</h3><p>Effetti e brano: <strong>' + outputName + '</strong></p>' +
      button('Sposta su ' + (audioOutput === 'tv' ? 'Regia' : 'TV'), 'audio-output', 'gold', !connected) +
      button('Prova audio ' + outputName, 'audio-test', '', !connected) +
      '<p class="muted audio-output-status" role="status">' + (outputReady ? outputName + ' pronta: l’audio può essere riprodotto.' : outputName + ' in attesa di autorizzazione. Tocca una volta il dispositivo di uscita; il click della Regia non può sbloccare un altro browser.') + '</p>' +
      '<p class="muted">Una sola uscita alla volta. Il pulsante di prova invia un tono al dispositivo selezionato.</p></div>';
    const mobileSpin = snapshot.wheel.canSpin ? '<div class="mobile-primary-spin">' + button('Gira la ruota', 'spin', 'gold', !connected || wheelBusy()) + '</div>' : '';
    app.innerHTML = '<header>RUOTA / SPECIALE ORNELLA <span class="top-controls">' + button('PANIC', 'panic', 'danger') + button('Azzera partita', 'reset-match', 'danger') + '</span></header>' +
      '<div class="statusbar"><span class="chip">Wi-Fi locale</span><span>Manche: ' + escapeHtml(snapshot.round.title) + '</span><span>' + (finalMode ? 'Timer finale: <span class="time">' + formatTime(remaining()) + '</span>' : 'Montepremi Ornella: ' + formatPoints(snapshot.score) + ' punti') + '</span></div>' +
      '<main class="layout"><nav class="panel"><div class="rounds-heading"><h3>SCALETTA</h3><button type="button" data-action="toggle-rounds" aria-expanded="' + mobileRoundsOpen + '" aria-controls="round-list">' + (mobileRoundsOpen ? 'Chiudi' : 'Cambia manche') + '</button></div><div id="round-list" class="round-list' + (mobileRoundsOpen ? ' expanded' : '') + '">' + roundButtons + '</div></nav>' +
      '<section><div class="panel regia-stage-panel">' + stage(snapshot, 'regia') + '</div><div class="panel regia-keys-panel"><h3>TASTIERA / LETTERE</h3>' + mobileSpin + '<p class="keyhelp">' + escapeHtml(help) + '</p><div class="keys">' +
      [...ALPHABET].map(letter => button(letter, 'letter:' + letter, snapshot.letters.includes(letter) ? 'used' : 'key-' + ('AEIOU'.includes(letter) ? 'vowel' : 'consonant'), inputDisabled || triplete || snapshot.index === 11)).join('') +
      '</div><p class="muted">SOLUZIONE RISERVATA · SOLO REGIA</p><p class="solution-text">' + escapeHtml(snapshot.round.phrase) + '</p><p class="status" role="status">' + escapeHtml(localMessage || formatRemoteStatus(snapshot)) + '</p>' +
      '<div class="toolbar">' + button('Annulla', 'undo', '', !connected) + button('Reset', 'reset', '', !connected) + button('Prova soluzione', 'attempt-solve', '', !connected) +
      button('Rivela', 'reveal', 'gold', !connected || snapshot.solved) + nextButton + '</div></div></section>' +
      '<aside class="right">' + controlPanel(snapshot) + audioRoutePanel + '<details class="regia-wheel-details"' + detailsOpen + '><summary>RUOTA E PUNTEGGIO</summary>' + regiaWheel(snapshot) + '</details>' + pairPanel + mediaPanel(snapshot) +
      '</aside></main>';
  }

  function wheelHelp(index, scoring) {
    if (index < 5) return 'Gira la ruota, poi scegli una consonante. Le vocali costano ' + formatPoints(scoring.vowelCost) + ' punti.';
    return 'Scegli una lettera per rivelarla nel tabellone.';
  }

  function render() {
    const route = currentRoute();
    if (route !== 'tv' || role !== 'tv' || !state || state.scene !== 'video') stopVideoSequence();
    if (route === 'home') { renderHome(); return; }
    if (!sessionChecked || role !== route) {
      if (sessionChecked && !role && pairingMessage.startsWith('Questo browser è collegato')) roleMismatchPage();
      else pairingPage(route);
      return;
    }
    if (!state) { loadingPage(route); return; }
    if (role === 'tv') renderTv(state);
    else renderRegia(state);
    positionBoardLights();
  }

  let boardLightsResizeTimer = null;
  function positionBoardLights() {
    document.querySelectorAll('.board').forEach(board => {
      const lights = board.querySelectorAll('.board-light');
      if (!lights.length) return;
      const inset = 5;
      const width = Math.max(10, board.clientWidth - inset * 2);
      const height = Math.max(10, board.clientHeight - inset * 2);
      const count = lights.length;
      const perimeter = 2 * (width + height);
      const spacing = perimeter / count;
      const topInterior = Math.max(1, Math.round(width / spacing - 1));
      const sideInterior = Math.max(1, Math.floor((count - 4) / 2) - topInterior);
      const points = [[0, 0]];
      for (let i = 1; i <= topInterior; i++) points.push([width * i / (topInterior + 1), 0]);
      points.push([width, 0]);
      for (let i = 1; i <= sideInterior; i++) points.push([width, height * i / (sideInterior + 1)]);
      points.push([width, height]);
      for (let i = 1; i <= topInterior; i++) points.push([width - width * i / (topInterior + 1), height]);
      points.push([0, height]);
      for (let i = 1; i <= sideInterior; i++) points.push([0, height - height * i / (sideInterior + 1)]);
      lights.forEach((light, index) => {
        const point = points[index];
        if (!point) { light.style.display = 'none'; return; }
        light.style.display = '';
        light.style.left = (point[0] + inset) + 'px';
        light.style.top = (point[1] + inset) + 'px';
        light.style.setProperty('--light-index', String(index));
      });
    });
  }

  function updateClocks() {
    if (!state) return;
    document.querySelectorAll('.time').forEach(element => { element.textContent = formatTime(remaining()); });
    document.querySelectorAll('.penalty-time').forEach(element => { element.textContent = penaltyRemaining() > 0 ? Math.ceil(penaltyRemaining() / 1000) + 's' : ''; });
  }

  function updateConnectionBadge() {
    document.querySelectorAll('.connection-state').forEach(element => {
      element.textContent = connected ? 'connessa' : 'riconnessione…';
      element.classList.toggle('online', connected);
      element.classList.toggle('offline', !connected);
    });
    const spinButton = document.querySelector('[data-action="tv-spin"]');
    if (spinButton) spinButton.disabled = !connected || wheelBusy() || !state.wheel.canSpin;
  }

  function loadSession(nextMode) {
    mode = nextMode;
    sessionChecked = false;
    pairingMessage = 'Verifica della sessione…';
    state = null;
    role = '';
    connected = false;
    closeConnection();
    render();
    client.identifyOrClaim(nextMode).then(function (session) {
      if (currentRoute() !== nextMode) return;
      sessionChecked = true;
      if (session.role !== nextMode) {
        pairingMessage = 'Questo browser è collegato come ' + session.role + '. Usa la regia sul telefono e la vista TV sul televisore.';
        render();
        return;
      }
      attachRole(session.role);
    }).catch(function (error) {
      if (currentRoute() !== nextMode) return;
      sessionChecked = true;
      pairingMessage = error.status === 409
        ? error.message + '. Se una sessione è rimasta bloccata dopo la chiusura del browser, torna alla Home e usa “Resetta connessioni”; tutti i dispositivi dovranno riaprire il ruolo.'
        : 'Server non raggiungibile: ' + error.message + '. Verifica la stessa Wi-Fi e l’indirizzo LAN stampato dal server.';
      render();
    });
  }

  function attachRole(nextRole) {
    role = nextRole;
    sessionChecked = true;
    connected = false;
    connection = client.connect(function (snapshot) {
      if (!snapshot || snapshot.role !== role) {
        localMessage = 'Il server ha restituito una vista non valida.';
        return;
      }
      const previous = semanticKey(state);
      const previousWheel = state && state.wheel;
      const previousSnapshot = state;
      const previousVideoKey = videoSequenceKey(previousSnapshot);
      const nextVideoKey = videoSequenceKey(snapshot);
      state = snapshot;
      syncAudioTest(snapshot);
      syncWheelMotion(previousWheel, snapshot.wheel);
      syncWheelHero(snapshot);
      syncSharedAudio(snapshot);
      syncSfx(previousSnapshot, snapshot);
      runSceneWipe(previousSnapshot, snapshot);
      lastSnapshotAt = Date.now();
      connected = true;
      localMessage = '';
      if (role === 'tv' && nextVideoKey && previousVideoKey && document.getElementById('video-sequence')) {
        syncVideoSequence(snapshot);
        updateClocks();
        updateConnectionBadge();
        return;
      }
      if (previous !== semanticKey(state)) render();
      else { updateClocks(); updateConnectionBadge(); }
      if (nextVideoKey) syncVideoSequence(snapshot);
    }, function (online, message) {
      connected = online;
      pairingMessage = message;
      if (!state) render();
      else updateConnectionBadge();
    }, function () {
      closeConnection();
      sessionChecked = false;
      mode = null;
      role = '';
      state = null;
      connected = false;
      pairingMessage = '';
      localMessage = '';
      mobileRoundsOpen = false;
      if (currentRoute() !== 'home') location.replace('/');
      else renderHome();
    });
    render();
  }

  async function sendCommand(command, payload = {}) {
    if (!connected) { localMessage = 'Connessione al server non disponibile.'; render(); return; }
    if (command === 'spin' && (wheelBusy() || !state || !state.wheel.canSpin)) return;
    if (command === 'spin' && role === 'tv') spinPending = true;
    localMessage = '';
    updateConnectionBadge();
    try { await client.command(command, payload); }
    catch (error) {
      localMessage = error.message;
      if (command === 'spin') { spinPending = false; wheelMotion.cancel(); }
      render();
    }
    if (command === 'spin') updateConnectionBadge();
  }

  function actionFromElement(element) {
    const action = element.dataset.action;
    if (!action) return;
    if (action === 'home') { location.hash = ''; return; }
    if (action === 'open-regia') { location.hash = 'regia'; return; }
    if (action === 'open-tv') { location.hash = 'tv'; return; }
    if (action === 'reset-connections') { resetConnections(); return; }
    if (action === 'audio-test') {
      if (role === 'regia') sendCommand('audio-test');
      return;
    }
    if (action === 'audio-output') {
      const output = audioOutputRole(state) === 'tv' ? 'regia' : 'tv';
      if (output === role && state && state.index === 4 && state.media === 'playing') playSharedAudio(true);
      sendCommand('set-audio-output', {output: output});
      return;
    }
    if (action === 'retry') { loadSession(mode || currentRoute()); return; }
    if (action === 'toggle-rounds') { mobileRoundsOpen = !mobileRoundsOpen; render(); return; }
    if (action === 'tv-spin' || action === 'spin') { sendCommand('spin'); return; }
    if (action === 'panic') { sendCommand('panic'); return; }
    if (action === 'reset-match') {
      if (confirm('AZZERARE L’INTERA PARTITA? Manche, lettere, punteggio, timer e ruota ripartiranno da zero. Questa azione non si può annullare.')) sendCommand('reset-match');
      return;
    }
    if (action === 'undo') { sendCommand('undo'); return; }
    if (action === 'reset') { if (confirm('Resettare il tabellone corrente?')) sendCommand('reset-round'); return; }
    if (action === 'reveal') { if (confirm('Rivelare la soluzione sul televisore?')) sendCommand('reveal'); return; }
    if (action === 'attempt-solve') {
      const solution = prompt('Soluzione proposta da Ornella');
      if (solution !== null) sendCommand('solve', {solution});
      return;
    }
    if (action === 'next') {
      if (state.index === 9 && state.scene === 'board' && !confirm('Passare al finto finale?')) return;
      sendCommand('next');
      return;
    }
    if (action === 'start-triplete') { sendCommand('start-triplete'); return; }
    if (action === 'start-wonder') {
      if (!state.bonus && !confirm('Avviare la Ruota delle Meraviglie? Il montepremi verrà azzerato e partirà il timer da 60 secondi.')) return;
      sendCommand('start-wonder');
      return;
    }
    if (action === 'stop-timer') { sendCommand('stop-timer'); return; }
    if (action === 'score') {
      const score = prompt('Montepremi di Ornella', String(state.score));
      if (score !== null) sendCommand('score', {score: Number(score)});
      return;
    }
    if (action.startsWith('select:')) { mobileRoundsOpen = false; sendCommand('select-round', {index: Number(action.split(':')[1])}); return; }
    if (action.startsWith('letter:')) { sendCommand('letter', {letter: action.split(':')[1]}); return; }
    if (action === 'video-play') { sendCommand('video-play'); return; }
    if (action === 'video-pause') { sendCommand('video-pause'); return; }
    if (action === 'video-restart') { sendCommand('video-restart'); return; }
    if (action.startsWith('video-seek:')) { sendCommand('video-seek', {deltaMs: Number(action.slice(11))}); return; }
    if (action === 'video-open') { sendCommand('video-open'); return; }
    if (action === 'video-close') { sendCommand('video-close'); return; }
    if (action.startsWith('video-slide:')) { sendCommand('video-slide', {slide: action.slice(12)}); return; }
    if (action.startsWith('scene:')) { sendCommand('scene', {scene: action.slice(6)}); return; }
    if (action === 'audio-play') {
      if (role === 'regia') sendCommand('audio-play');
      playSharedAudio();
      return;
    }
    if (action === 'audio-stop') {
      if (role === 'regia') sendCommand('audio-stop');
      stopSharedAudio();
      render();
      return;
    }
    if (action === 'audio-unlock') { playSharedAudio(); return; }
  }

  document.addEventListener('click', function (event) {
    unlockLocalAudio();
    const target = event.target.closest('[data-action]');
    if (target) actionFromElement(target);
  });
  document.addEventListener('keydown', function (event) {
    unlockLocalAudio();
    if (role !== 'tv' || currentRoute() !== 'tv' || !connected || event.repeat) return;
    const spinButton = document.querySelector('[data-action="tv-spin"]');
    Remote.routeRemoteSpin(event, spinButton, document.activeElement, () => actionFromElement(spinButton));
  });

  window.addEventListener('hashchange', function () {
    closeConnection();
    if (currentRoute() === 'home') renderHome();
    else loadSession(currentRoute());
  });
  window.addEventListener('resize', function () {
    if (boardLightsResizeTimer) clearTimeout(boardLightsResizeTimer);
    boardLightsResizeTimer = setTimeout(positionBoardLights, 120);
  });

  renderHome();
  if (currentRoute() !== 'home') loadSession(currentRoute());
  setInterval(updateClocks, 200);
})();
