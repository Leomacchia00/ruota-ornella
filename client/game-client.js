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
  const sfx = SfxModule ? SfxModule.createSfx({reducedMotion: reducedMotion}) : null;
  let sfxPrevious = null;
  let lastTockSecond = -1;
  let lastWheelTickIndex = -1;
  let previousScore = null;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function runSceneWipe(previous, current) {
    if (reducedMotion) return;
    if (!current || current.scene !== 'board') return;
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

  function syncSfx(previous, current) {
    if (!sfx || role !== 'tv' || !current) return;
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
    }
    if (!previousStatus.solved && currentStatus.solved) sfx.play('correct');
    if (!previousStatus.penaltyRemaining && currentStatus.penaltyRemaining) sfx.play('wrong');
    if (!previousStatus.eliminated && currentStatus.eliminated) sfx.play('bankrupt');
    if (!previousStatus.wonderFailed && currentStatus.wonderFailed) sfx.play('buzzer');
  }

  function sfxTock() {
    if (!sfx || role !== 'tv' || !state || !state.timer || !state.timer.running) { lastTockSecond = -1; return; }
    const remaining = Math.ceil(state.timer.remaining / 1000);
    if (remaining <= 10 && remaining > 0 && remaining !== lastTockSecond) {
      lastTockSecond = remaining;
      sfx.play('tock');
    }
  }

  function sfxWheelTick(angle) {
    if (!sfx || !state || !state.wheel) return;
    const segments = state.wheel.segments || [];
    if (!segments.length) return;
    const step = 360 / segments.length;
    const index = Math.floor(((angle % 360) + 360) % 360 / step);
    if (index !== lastWheelTickIndex) {
      lastWheelTickIndex = index;
      sfx.play('tick');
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
    stopSharedAudio();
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

  function playSharedAudio() {
    const element = ensureSharedAudio(state);
    if (!element) return;
    audioError = '';
    audioUnlockNeeded = false;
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
    return snapshot.media === 'playing' ? 'Brano in riproduzione condiviso.' : 'Brano pronto; la regia può avviarlo.';
  }

  function mediaPanel(snapshot, tv = false) {
    if (!snapshot || snapshot.index !== 4) return '';
    const unlock = audioUnlockNeeded || (tv && snapshot.media === 'playing' && audio && audio.paused)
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
      return '<div class="board' + solvedClass + '"><div class="cross" style="--cross-columns:' + width + ';grid-template-columns:repeat(' + width + ',auto)">' + cells + '</div></div>';
    }
    const lines = board.rows.map(line => '<div class="line">' + line.map(word => '<span class="word">' + word.map(cell => cellMarkup(cell, board)).join('') + '</span>').join('') + '</div>').join('');
    const columns = Math.max(1, Number(board.columns) || 23);
    return '<div class="board board--puzzle' + solvedClass + '" style="--board-columns:' + columns + '">' + lines + '</div>';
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
    return '<div class="board"><div class="cross" style="grid-template-columns:repeat(' + (maxX - minX + 1) + ',auto)">' + grid.join('') + '</div></div>';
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
    if (scene === 'video') {
      if (snapshot && snapshot.finalVideoAvailable) return '<video class="final-video" src="/api/final-video" controls autoplay playsinline></video><h1>' + escapeHtml(revealText || '') + '</h1>';
      return '';
    }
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

  function stage(snapshot, view) {
    const scene = snapshot.scene || 'board';
    const key = scene + ':' + snapshot.index + ':' + view;
    const entering = key !== lastRenderedScene;
    lastRenderedScene = key;
    let content = sceneLabel(scene, snapshot.revealText, snapshot);
    if (scene === 'board') {
      const timerText = isFinal(snapshot) ? ' · <span class="time">' + formatTime(remaining()) + '</span>' : '';
      const feedback = view === 'tv' && snapshot.feedback ? ' · <span class="tv-feedback">' + escapeHtml(snapshot.feedback) + '</span>' : '';
      content = '<h1>' + escapeHtml(snapshot.round.title) + '</h1><h2>' + escapeHtml(snapshot.round.hint) + '</h2>' + roundBoard(snapshot, view) +
        '<p>' + escapeHtml(instruction(snapshot)) + feedback + timerText + '</p>';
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
    app.innerHTML = '<main class="home-shell"><header class="home-header"><span class="home-seal">RUOTA / SPECIALE ORNELLA</span><span class="home-confidential">Edizione riservata</span></header><section class="home-content" aria-labelledby="home-title"><p class="eyebrow">Tecnologie Alimentari · Università di Firenze</p><h1 id="home-title">LA RUOTA<br><span>DELLA FORTUNA</span></h1><p class="home-subtitle">Una puntata speciale per Ornella</p><p class="home-context">La festa di laurea diventa una serata da quiz.</p><div class="home-actions"><button class="home-card home-card--primary" data-action="open-regia"><span class="home-number" aria-hidden="true">01</span><span class="home-card-copy"><strong>Apri la regia</strong><small>Prepara e conduci la partita</small></span><span class="home-arrow" aria-hidden="true">→</span></button><button class="home-card" data-action="open-tv"><span class="home-number" aria-hidden="true">02</span><span class="home-card-copy"><strong>Apri lo schermo TV</strong><small>Collega il browser TV alla partita</small></span><span class="home-arrow" aria-hidden="true">→</span></button></div></section><footer class="home-footer"><span>Regia e TV condividono la partita sulla Wi-Fi locale.</span><span>Progetto privato · Non pubblicare su Pages</span></footer></main>';
  }

  function wheelBusy() {
    return spinPending || wheelMotion.getState().active;
  }

  function wheelStatusText(wheel) {
    const motionState = wheelMotion.getState();
    if (motionState.active) return motionState.phase === 'suspense' ? 'Il risultato sta arrivando…' : 'La ruota sta girando…';
    if (spinPending) return 'In attesa del risultato…';
    if (wheel && wheel.pendingValue) return formatPoints(wheel.pendingValue) + ' punti in attesa';
    if (wheel && wheel.sector) return formatPoints(wheel.sector) + ' punti';
    return 'Pronta';
  }

  function wheelPresentation(wheel) {
    const motionState = wheelMotion.getState();
    const busy = wheelBusy();
    return {
      angle: motionState.active ? wheelMotion.angle() : Number(wheel.angle) || 0,
      pendingValue: busy ? 0 : wheel.pendingValue,
      sector: busy ? '' : wheel.sector,
      busy: busy
    };
  }

  function syncWheelMotion(previousWheel, nextWheel) {
    if (!nextWheel || !nextWheel.enabled) {
      wheelMotion.cancel();
      spinPending = false;
      return;
    }
    const motionState = wheelMotion.getState();
    if (motionState.active && motionState.targetAngle !== nextWheel.angle) {
      wheelMotion.cancel();
      spinPending = false;
    }
    if (previousWheel && nextWheel.angle > previousWheel.angle && (nextWheel.pendingValue || nextWheel.sector)) {
      wheelMotion.start(previousWheel.angle, nextWheel.angle, {sector: nextWheel.sector, pendingValue: nextWheel.pendingValue});
      spinPending = true;
    }
  }

  function tickWheelMotion() {
    const update = wheelMotion.update();
    if (update.finished) {
      spinPending = false;
      if (sfx && role === 'tv') sfx.play('land');
      if (state) render();
      return;
    }
    if (!update.active) return;
    const angle = wheelMotion.angle();
    sfxWheelTick(angle);
    document.querySelectorAll('.wheel').forEach(element => { element.style.transform = 'rotate(' + angle + 'deg)'; });
    document.querySelectorAll('.wheel-result').forEach(element => { element.textContent = wheelStatusText(state && state.wheel); });
    document.querySelectorAll('.wheel-hub').forEach(element => { element.textContent = '…'; });
  }

  function wheelColors(segments) {
    const values = Array.isArray(segments) ? segments : [];
    const step = 360 / Math.max(1, values.length);
    return values.map((segment, index) => {
      const color = /^#[0-9a-f]{6}$/i.test(segment.color) ? segment.color : '#d4b36b';
      return color + ' ' + (index * step).toFixed(2) + 'deg ' + ((index + 1) * step).toFixed(2) + 'deg';
    }).join(',');
  }

  function labelColor(hex) {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    if (!match) return '#101b26';
    const channel = value => parseInt(value, 16) / 255;
    const luminance = 0.2126 * channel(match[1]) + 0.7152 * channel(match[2]) + 0.0722 * channel(match[3]);
    return luminance > 0.55 ? '#101b26' : '#ffffff';
  }

  function wheelLabels(segments, size) {
    const values = Array.isArray(segments) ? segments : [];
    const step = 360 / Math.max(1, values.length);
    const radius = Math.round(size * 0.37);
    return values.map((segment, index) => {
      const angle = index * step + step / 2;
      const color = labelColor(segment.color);
      return '<span class="wheel-label" aria-hidden="true" style="color:' + color + ';transform:translate(-50%,-50%) rotate(' + angle.toFixed(2) + 'deg) translateY(-' + radius + 'px) rotate(' + (-angle).toFixed(2) + 'deg)">' + formatPoints(segment.value) + '</span>';
    }).join('');
  }

  function wheelMarkup(wheel, variant, canSpin) {
    if (!wheel || !wheel.enabled) return '<div class="wheel-not-used">Ruota numerica non utilizzata in questa manche</div>';
    const segments = wheel.segments || [];
    const size = variant === 'tv'
      ? window.innerWidth <= 600 ? Math.min(window.innerWidth * .48, 190) : Math.min(window.innerHeight * .26, window.innerWidth * .27, 270)
      : 160;
    const presentation = wheelPresentation(wheel);
    const disabled = !connected || !canSpin || presentation.busy;
    const hub = presentation.busy ? '…' : presentation.pendingValue ? formatPoints(presentation.pendingValue) : '•';
    return '<div class="wheel-wrap wheel-wrap--' + variant + (presentation.busy ? ' wheel-wrap--spinning' : '') + '" aria-label="Ruota numerica a 24 spicchi">' +
      '<div class="wheel" style="transform:rotate(' + presentation.angle + 'deg);background:conic-gradient(' + wheelColors(segments) + ')">' + wheelLabels(segments, size) + '</div>' +
      '<div class="wheel-pointer" aria-hidden="true"></div><div class="wheel-hub">' + hub + '</div></div>' +
      '<p class="wheel-result"><strong>' + escapeHtml(wheelStatusText(wheel)) + '</strong></p>' +
      (variant === 'tv' ? button(presentation.busy ? 'GIRA…' : 'GIRA LA RUOTA', 'tv-spin', 'gold tv-spin-button', disabled, 'Gira la ruota') + '<p class="remote-hint">Seleziona GIRA e premi OK / Invio sul telecomando</p>' : button('Gira', 'spin', '', disabled));
  }

  function renderTv(snapshot) {
    app.id = 'tv';
    prepareFlips(snapshot);
    if (snapshot.scene !== 'board') {
      app.innerHTML = stage(snapshot, 'tv');
      return;
    }
    const finalMode = Boolean(snapshot.finalMode || isFinal(snapshot));
    const wheel = finalMode
      ? '<aside class="tv-wheel-panel"><div class="tv-score">TEMPO <strong class="time">' + formatTime(remaining()) + '</strong></div><p class="muted">Ruota delle Meraviglie · nessun montepremi</p></aside>'
      : snapshot.wheel.enabled
        ? '<aside class="tv-wheel-panel"><div class="tv-score">MONTEPREMI ORNELLA <strong>' + formatPoints(snapshot.score) + '</strong></div>' + wheelMarkup(snapshot.wheel, 'tv', snapshot.wheel.canSpin) + '</aside>'
        : '<aside class="tv-wheel-panel"><div class="tv-score">MONTEPREMI ORNELLA <strong>' + formatPoints(snapshot.score) + '</strong></div><p class="muted">' + escapeHtml(instruction(snapshot)) + '</p></aside>';
    app.innerHTML = '<main class="tv-console stage--round-' + snapshot.index + '"><header class="tv-heading"><span>RUOTA / SPECIALE ORNELLA</span><span class="tv-round">' + escapeHtml(snapshot.round.title) + '</span></header>' +
      '<div class="tv-layout"><section class="tv-board-panel"><h1>' + escapeHtml(snapshot.round.title) + '</h1><h2>' + escapeHtml(snapshot.round.hint) + '</h2>' +
      projectedBoard(snapshot.board, solvedIn(snapshot)) + '<p class="tv-instruction">' + escapeHtml(instruction(snapshot)) +
      (snapshot.feedback ? ' · <span class="tv-feedback">' + escapeHtml(snapshot.feedback) + '</span>' : '') +
      (finalMode ? ' · <span class="time">' + formatTime(remaining()) + '</span>' : '') + '</p></section>' + wheel + '</div>' +
      mediaPanel(snapshot, true) +
      '<footer class="tv-bottomline"><span class="connection-state ' + (connected ? 'online' : 'offline') + '">' + (connected ? 'COLLEGATA ALLA REGIA' : 'RICONNESSIONE…') + '</span>' +
      (finalMode ? '<span class="time">' + formatTime(remaining()) + '</span>' : '<span>MONTEPREMI ' + formatPoints(snapshot.score) + '</span>') + '</footer></main>';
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
      return '<div class="panel wheelbox"><h3>RUOTA / PUNTEGGIO</h3><p class="muted">' + label + '</p><p>Montepremi Ornella: ' + formatPoints(snapshot.score) + ' punti</p>' + button('Correggi', 'score') + '</div>';
    }
    const legend = wheel.segments.reduce((counts, item) => {
      counts[item.value] = (counts[item.value] || 0) + 1;
      return counts;
    }, {});
    const summary = Object.entries(legend).map(([value, count]) => formatPoints(value) + ' ×' + count).join(' · ');
    return '<div class="panel wheelbox"><h3>RUOTA / PUNTEGGIO</h3>' + wheelMarkup(wheel, 'regia', wheel.canSpin) +
      '<p>Ornella: ' + formatPoints(snapshot.score) + ' punti</p>' + button('Correggi punteggio', 'score') +
      '<p class="muted">Vocale ' + formatPoints(snapshot.scoring.vowelCost) + ' · Bonus soluzione +' + formatPoints(snapshot.scoring.solveBonus) + '</p>' +
      '<p class="wheel-legend">' + escapeHtml(summary) + '</p><p class="muted">La TV può girare la ruota col telecomando.</p></div>';
  }

  function controlPanel(snapshot) {
    if (snapshot.scene === 'credits') {
      return '<div class="panel"><h3>RUOTA DELLE MERAVIGLIE</h3><p class="muted">Premi Avanti per aprire Meraviglia 1. Il montepremi viene azzerato, ma il timer resta fermo finché non premi Start.</p></div>';
    }
    if (isFinal(snapshot)) {
      const running = Boolean(snapshot.deadline);
      const startLabel = !snapshot.wonderStageStarted
        ? 'Start Meraviglia ' + (snapshot.index - 9)
        : running ? 'Timer in corso' : 'Riprendi timer';
      return '<div class="panel finale-timer-panel"><h3>TIMER FINALE</h3><div class="clock time">' + formatTime(remaining()) + '</div>' +
        '<p class="muted">' + (snapshot.wonderFailed ? 'Finale terminata: hai perso.' : running ? 'Timer in corso · non si azzera tra le Meraviglie.' : snapshot.wonderStageStarted ? 'Timer in pausa · il tempo restante è conservato.' : snapshot.index === 10 && !snapshot.wonderLettersReady ? 'Inserisci 5 consonanti e 1 vocale, poi premi Start.' : 'Premi Start per avviare questa Meraviglia.') + '</p>' +
        '<div class="actions">' + button(startLabel, 'start-wonder', 'gold', !connected || running || snapshot.wonderFailed || snapshot.solved ||
        (snapshot.index === 10 && !snapshot.wonderLettersReady)) +
        button('Stop timer', 'stop-timer', '', !connected || !running || snapshot.wonderFailed) + '</div></div>';
    }
    if (isTripleteRound(snapshot)) {
      return '<div class="panel"><h3>TRIPLETE</h3><p class="muted">Nessuna ruota numerica e nessun timer di manche. Le rivelazioni iniziano solo dopo Start.</p>' +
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
      button('Meraviglia 3', 'select:12', snapshot.index === 12 && snapshot.scene === 'board' ? 'active' : '');
    const roundButtons = regularButtons + finalButtons;
    const pairPanel = '<div class="panel"><h3>TELEVISORE</h3><p class="muted">Apri nel browser della TV: <code>' + escapeHtml(location.origin + '/#tv') + '</code></p>' +
      '<p class="muted">Nessun codice: apri lo stesso indirizzo sulla TV e scegli Schermo TV. Il ruolo viene assegnato automaticamente.</p>' +
      '<p class="muted">Stato: <span class="connection-state ' + (connected ? 'online' : 'offline') + '">' + (connected ? 'connessa' : 'riconnessione') + '</span></p></div>';
    app.innerHTML = '<header>RUOTA / SPECIALE ORNELLA <span class="top-controls">' + button('PANIC', 'panic', 'danger') + '</span></header>' +
      '<div class="statusbar"><span class="chip">Wi-Fi locale</span><span>Manche: ' + escapeHtml(snapshot.round.title) + '</span><span>' + (finalMode ? 'Timer finale: <span class="time">' + formatTime(remaining()) + '</span>' : 'Montepremi Ornella: ' + formatPoints(snapshot.score) + ' punti') + '</span></div>' +
      '<main class="layout"><nav class="panel"><div class="rounds-heading"><h3>SCALETTA</h3><button type="button" data-action="toggle-rounds" aria-expanded="' + mobileRoundsOpen + '" aria-controls="round-list">' + (mobileRoundsOpen ? 'Chiudi' : 'Cambia manche') + '</button></div><div id="round-list" class="round-list' + (mobileRoundsOpen ? ' expanded' : '') + '">' + roundButtons + '</div></nav>' +
      '<section><div class="panel">' + stage(snapshot, 'regia') + '</div><div class="panel"><h3>TASTIERA / LETTERE</h3><p class="keyhelp">' + escapeHtml(help) + '</p><div class="keys">' +
      [...ALPHABET].map(letter => button(letter, 'letter:' + letter, snapshot.letters.includes(letter) ? 'used' : '', inputDisabled || triplete || snapshot.index === 11)).join('') +
      '</div><p class="muted">SOLUZIONE RISERVATA · SOLO REGIA</p><p class="solution-text">' + escapeHtml(snapshot.round.phrase) + '</p><p class="status" role="status">' + escapeHtml(localMessage || formatRemoteStatus(snapshot)) + '</p>' +
      '<div class="toolbar">' + button('Annulla', 'undo', '', !connected) + button('Reset', 'reset', '', !connected) + button('Prova soluzione', 'attempt-solve', '', inputDisabled) +
      button('Rivela', 'reveal', 'gold', !connected || snapshot.solved) + button('Avanti', 'next', 'gold', !connected) + '</div></div></section>' +
      '<aside class="right">' + controlPanel(snapshot) + regiaWheel(snapshot) + pairPanel + mediaPanel(snapshot) +
      '</aside></main>';
  }

  function wheelHelp(index, scoring) {
    if (index < 5) return 'Gira la ruota, poi scegli una consonante. Le vocali costano ' + formatPoints(scoring.vowelCost) + ' punti.';
    return 'Scegli una lettera per rivelarla nel tabellone.';
  }

  function render() {
    const route = currentRoute();
    if (route === 'home') { renderHome(); return; }
    if (!sessionChecked || role !== route) {
      if (sessionChecked && !role && pairingMessage.startsWith('Questo browser è collegato')) roleMismatchPage();
      else pairingPage(route);
      return;
    }
    if (!state) { loadingPage(route); return; }
    if (role === 'tv') renderTv(state);
    else renderRegia(state);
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
        ? error.message + '. Questo ruolo può essere usato da un solo browser; controlla l’altro dispositivo. Se è rimasto bloccato dopo una chiusura, riavvia il server host. Nessun takeover automatico.'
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
      state = snapshot;
      syncWheelMotion(previousWheel, snapshot.wheel);
      syncSharedAudio(snapshot);
      syncSfx(previousSnapshot, snapshot);
      runSceneWipe(previousSnapshot, snapshot);
      lastSnapshotAt = Date.now();
      connected = true;
      localMessage = '';
      if (previous !== semanticKey(state)) render();
      else { updateClocks(); updateConnectionBadge(); }
    }, function (online, message) {
      connected = online;
      pairingMessage = message;
      if (!state) render();
      else updateConnectionBadge();
    });
    render();
  }

  async function sendCommand(command, payload = {}) {
    if (!connected) { localMessage = 'Connessione al server non disponibile.'; render(); return; }
    if (command === 'spin' && (wheelBusy() || !state || !state.wheel.canSpin)) return;
    if (command === 'spin') spinPending = true;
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
    if (action === 'retry') { loadSession(mode || currentRoute()); return; }
    if (action === 'toggle-rounds') { mobileRoundsOpen = !mobileRoundsOpen; render(); return; }
    if (action === 'tv-spin' || action === 'spin') { sendCommand('spin'); return; }
    if (action === 'panic') { sendCommand('panic'); return; }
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
    if (sfx) sfx.unlock();
    const target = event.target.closest('[data-action]');
    if (target) actionFromElement(target);
  });
  document.addEventListener('keydown', function (event) {
    if (sfx) sfx.unlock();
    if (role !== 'tv' || currentRoute() !== 'tv' || !connected || event.repeat) return;
    const spinButton = document.querySelector('[data-action="tv-spin"]');
    Remote.routeRemoteSpin(event, spinButton, document.activeElement, () => actionFromElement(spinButton));
  });

  window.addEventListener('hashchange', function () {
    closeConnection();
    if (currentRoute() === 'home') renderHome();
    else loadSession(currentRoute());
  });

  renderHome();
  if (currentRoute() !== 'home') loadSession(currentRoute());
  setInterval(updateClocks, 200);
  setInterval(tickWheelMotion, 50);
})();
