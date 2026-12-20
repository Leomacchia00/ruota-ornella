'use strict';

(function () {
  var app = document.getElementById('app');
  var snapshot = null;
  var connected = false;
  var spinPending = false;
  var pollTimer = null;
  var motionTimer = null;
  var commandSequence = 0;
  var reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var motion = window.RuotaWheelMotion ? window.RuotaWheelMotion.createWheelMotion({reducedMotion: reducedMotion}) : null;
  var audioElement = document.getElementById('legacy-audio');
  var audioMediaState = 'stopped';
  var audioError = '';
  var audioUnlockNeeded = false;
  var audioRound = -1;
  var lastAudioTestId = null;
  var sfx = window.RuotaSfx ? window.RuotaSfx.createSfx({reducedMotion: reducedMotion}) : null;
  var previousBoardKey = '';
  var previousVisible = [];
  var previousSolved = false;
  var previousStage = false;
  var flipCells = {};
  var olaTimer = null;

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (char) {
      return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char];
    });
  }

  function formatPoints(value) {
    var number = Math.round(Number(value) || 0);
    return String(number).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function formatTime(milliseconds) {
    var seconds = Math.ceil(Math.max(0, Number(milliseconds) || 0) / 1000);
    var minutes = Math.floor(seconds / 60);
    var rest = seconds % 60;
    return (minutes < 10 ? '0' : '') + minutes + ':' + (rest < 10 ? '0' : '') + rest;
  }

  function request(method, url, body, callback) {
    var xhr;
    try {
      xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.withCredentials = true;
      if (body !== undefined) xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        var data = {};
        try { data = JSON.parse(xhr.responseText || '{}'); } catch (error) {}
        callback(xhr.status, data);
      };
      xhr.send(body === undefined ? null : JSON.stringify(body));
    } catch (error) {
      callback(0, {error: error.message});
    }
  }

  function stopLegacyAudio() {
    if (audioElement) {
      audioElement.pause();
      try { audioElement.currentTime = 0; } catch (error) {}
    }
    audioMediaState = 'stopped';
    audioUnlockNeeded = false;
    audioError = '';
  }

  function ensureLegacyAudio(data) {
    if (!data || data.index !== 4 || !data.audioAvailable || !audioElement) {
      stopLegacyAudio();
      audioRound = -1;
      return null;
    }
    if (audioRound !== 4) {
      audioElement.src = '/api/musical-audio';
      audioElement.preload = 'auto';
      audioRound = 4;
      audioMediaState = 'stopped';
      audioError = '';
      audioUnlockNeeded = false;
    }
    return audioElement;
  }

  function playLegacyAudio() {
    if (snapshot && snapshot.audioOutput === 'regia') return;
    var element = ensureLegacyAudio(snapshot);
    if (!element) return;
    audioError = '';
    audioUnlockNeeded = false;
    try {
      var playback = element.play();
      if (playback && playback.catch) playback.catch(function () {
        audioUnlockNeeded = true;
        audioError = 'Il browser ha bloccato l’autoplay. Premi “Attiva audio”.';
        render();
      });
    } catch (error) {
      audioUnlockNeeded = true;
      audioError = 'Attiva audio dal pulsante per avviare il brano.';
      render();
    }
  }

  function syncLegacyAudio(data) {
    if (data && data.audioOutput === 'regia') {
      stopLegacyAudio();
      return;
    }
    var element = ensureLegacyAudio(data);
    if (!element) return;
    var nextState = data.media === 'playing' ? 'playing' : 'stopped';
    if (nextState === audioMediaState) return;
    audioMediaState = nextState;
    if (nextState === 'playing') playLegacyAudio();
    else stopLegacyAudio();
  }

  function legacyMediaPanel(data) {
    if (!data || data.index !== 4) return '';
    var output = data.audioOutput === 'regia' ? 'Regia' : 'TV';
    var status = !data.audioAvailable ? 'Brano non trovato sul computer host.' : audioError || (data.media === 'playing' ? 'Brano in riproduzione su ' + output + '.' : 'Brano pronto; uscita audio su ' + output + '.');
    var unlock = data.audioOutput !== 'regia' && (audioUnlockNeeded || (data.media === 'playing' && audioElement && audioElement.paused));
    return '<div class="panel"><h3>ROUND MUSICALE</h3><p>Rita Pavone · Viva la pappa col pomodoro</p>' +
      '<p class="muted">File locale Official Audio · verificare la versione autorizzata prima della festa.</p>' +
      '<p class="status">' + escapeHtml(status) + '</p>' +
      (unlock ? '<button id="legacy-audio-unlock"' + (connected ? '' : ' disabled') + '>Attiva audio</button>' : '') + '</div>';
  }

  function showError(message) {
    stopLegacyAudio();
    connected = false;
    app.innerHTML = '<div class="panel"><h1>Connessione non riuscita</h1><p>' + escapeHtml(message) + '</p>' +
      '<p>Verifica che il computer host e la TV siano sulla stessa Wi-Fi e usa l’indirizzo stampato dal server.</p>' +
      '<p><a href="/diagnostic.html">Apri la diagnostica del browser</a></p>' +
      '<p><a href="/tv-legacy.html#tv">Riprova</a></p></div>';
  }

  function visibleIndexes(board) {
    var indexes = [];
    if (!board || !board.rows) return indexes;
    for (var i = 0; i < board.rows.length; i++) {
      var row = board.rows[i];
      var flat = board.mode === 'crossword' ? row : [].concat.apply([], row);
      for (var j = 0; j < flat.length; j++) {
        var cell = flat[j];
        if (cell && cell.isLetter && cell.visible && typeof cell.cellIndex === 'number' && cell.cellIndex >= 0) indexes.push(cell.cellIndex);
      }
    }
    return indexes;
  }

  function computeFlips(data) {
    var result = {cells: {}, together: false, solved: false};
    if (!data || data.scene !== 'board' || !data.board) {
      previousBoardKey = '';
      previousVisible = [];
      previousSolved = false;
      previousStage = false;
      return result;
    }
    var current = visibleIndexes(data.board);
    var stageStarted = !!(data.status && data.status.wonderStageStarted);
    var boardKey = String(data.index) + ':' + String(data.board.mode);
    if (previousBoardKey !== boardKey) {
      previousBoardKey = boardKey;
      previousVisible = current;
      previousSolved = !!data.solved;
      previousStage = stageStarted;
      return result;
    }
    if ((data.solved && !previousSolved) || (stageStarted && !previousStage)) {
      for (var i = 0; i < current.length; i++) {
        if (previousVisible.indexOf(current[i]) === -1) result.cells[current[i]] = true;
      }
      result.together = true;
      result.solved = Boolean(data.solved && !previousSolved);
    }
    previousVisible = current;
    previousSolved = !!data.solved;
    previousStage = stageStarted;
    return result;
  }

  function runOla() {
    olaTimer = null;
    var board = document.getElementById('legacy-board');
    if (!board) return;
    var tiles = board.querySelectorAll('.tile.open');
    if (!tiles.length) return;
    board.className += ' ola';
    for (var i = 0; i < tiles.length; i++) {
      if (tiles[i].style.setProperty) tiles[i].style.setProperty('--wave-delay', (i * 28) + 'ms');
    }
  }

  function scheduleOla(delay) {
    if (reducedMotion) return;
    if (olaTimer) clearTimeout(olaTimer);
    olaTimer = setTimeout(runOla, delay);
  }

  function renderCell(cell) {
    if (cell.empty) return '<span class="tile empty"></span>';
    var classes = 'tile';
    if (cell.visible) classes += ' open';
    if (!cell.isLetter) classes += ' tile--punct';
    var flip = cell.isLetter && cell.visible && flipCells[String(cell.cellIndex)];
    if (flip) classes += ' tile--flip';
    var style = flip ? ' style="--flip-delay:0ms"' : '';
    return '<span class="' + classes + '"' + style + '>' + (cell.visible ? escapeHtml(cell.value) : '') + '</span>';
  }

  function renderWord(word) {
    var html = '';
    for (var i = 0; i < word.length; i++) html += renderCell(word[i]);
    return html;
  }

  function legacyBoardLights() {
    var html = '';
    for (var i = 0; i < 32; i++) {
      var side = Math.floor(i / 8);
      var offset = ((i % 8) + 0.5) / 8 * 100;
      var left = offset;
      var top = 0;
      if (side === 1) { left = 100; top = offset; }
      if (side === 2) { left = 100 - offset; top = 100; }
      if (side === 3) { left = 0; top = 100 - offset; }
      html += '<span class="board-light" aria-hidden="true" style="left:' + left.toFixed(2) + '%;top:' + top.toFixed(2) + '%;--light-index:' + i + '"></span>';
    }
    return html;
  }

  function renderBoard(board) {
    if (!board || !board.rows) return '';
    var html = '<div class="panel legacy-board" id="legacy-board">' + legacyBoardLights();
    for (var i = 0; i < board.rows.length; i++) {
      var row = board.rows[i];
      html += '<div class="line">';
      if (board.mode === 'crossword') {
        html += renderWord(row);
      } else {
        for (var j = 0; j < row.length; j++) html += '<span class="word">' + renderWord(row[j]) + '</span>';
      }
      html += '</div>';
    }
    return html + '</div>';
  }

  function boardInstruction(data) {
    var text = instruction(data);
    if (data.feedback) text += ' · ' + data.feedback;
    return text;
  }

  function instruction(data) {
    if (data.wonderFailed || (data.status && data.status.wonderFailed)) return 'HAI PERSO, NIENTE REGALO PAPPAPERO';
    if (data.eliminated) return 'MANCHE PERSA';
    if (data.tripleteExpired || (data.status && data.status.tripleteExpired)) return 'TABELLONE COMPLETATO';
    if (data.index === 3) return 'CONSONANTE ASSENTE = MANCHE PERSA';
    if (data.index === 4) return 'INDOVINA LA FRASE · MUSICA SOLO SOTTOFONDO';
    if (data.index === 5 || data.index === 6) return 'LETTERE AUTOMATICHE OGNI 5 SECONDI';
    if (data.index === 7) return 'SUPERFAST · UN RIQUADRO ALLA VOLTA';
    if (data.index === 10) return '5 CONSONANTI + 1 VOCALE';
    if (data.index === 11) return 'PRIMA E ULTIMA LETTERA';
    if (data.index === 12) return 'CONSONANTI LIBERE + 1 VOCALE';
    return 'ORNELLA';
  }

  function sceneHtml(data) {
    var scene = data.scene || 'board';
    if (scene === 'board') return '';
    if (scene === 'intro') return '<div class="panel"><h1>LA RUOTA DELLA FORTUNA</h1><h2>SPECIALE LAUREA ORNELLA</h2></div>';
    if (scene === 'congrats') return '<div class="panel"><h1>COMPLIMENTI DOTTORESSA!</h1><h2>ORNELLA, DOTTORESSA IN TECNOLOGIE ALIMENTARI!</h2></div>';
    if (scene === 'credits') return '<div class="panel"><h1>SIGLA</h1><p>TITOLI DI CODA</p><p>Una puntata speciale per Ornella</p><p>La Ruota delle Meraviglie sta per iniziare…</p></div>';
    if (scene === 'video') return '';
    if (scene === 'reveal') return '<div class="panel"><h2>IL TUO SOGNO TI ASPETTA</h2><h1>' + escapeHtml(data.revealText) + '</h1><h2>PREPARATI A PARTIRE!</h2></div>';
    return '<div class="panel"><h1>Schremo neutro</h1></div>';
  }

  function resultText(wheel) {
    var active = motion && motion.getState().active;
    if (active) return motion.status() === 'suspense' ? 'Il risultato sta arrivando…' : 'La ruota sta girando…';
    if (spinPending) return 'In attesa del risultato…';
    if (wheel.pendingValue) return formatPoints(wheel.pendingValue) + ' punti in attesa';
    if (wheel.sector) return formatPoints(wheel.sector) + ' punti';
    return 'Pronta';
  }

  function wheelHtml(wheel) {
    if (!wheel || !wheel.enabled) return '<div class="panel"><p class="muted">Ruota numerica non utilizzata in questa manche.</p></div>';
    var active = motion && motion.getState().active;
    var angle = active ? motion.angle() : Number(wheel.angle) || 0;
    var busy = spinPending || active;
    var values = '';
    var segments = wheel.segments || [];
    for (var i = 0; i < segments.length; i++) values += '<span style="color:' + (/^#[0-9a-f]{6}$/i.test(segments[i].color) ? segments[i].color : '#d4b36b') + '">' + formatPoints(segments[i].value) + '</span> ';
    return '<div class="panel"><div class="wheel" id="legacy-wheel" style="transform:rotate(' + angle + 'deg)"><span>RUOTA</span></div>' +
      '<div class="wheel-values">' + values + '</div><div class="result" id="legacy-result">' + escapeHtml(resultText(wheel)) + '</div>' +
      '<button id="legacy-spin"' + (busy || !wheel.canSpin || !connected ? ' disabled' : '') + '>' + (busy ? 'GIRA…' : 'GIRA LA RUOTA') + '</button>' +
      '<p class="muted">Premi OK/Invio sul pulsante focalizzato.</p></div>';
  }

  function render() {
    if (!snapshot) {
      app.innerHTML = '<div class="panel"><h1>Ruota Ornella</h1><p>Collegamento al server locale…</p><p><a href="/diagnostic.html">Diagnostica browser</a></p></div>';
      return;
    }
    var data = snapshot;
    if (data.scene !== 'board') {
      app.innerHTML = sceneHtml(data) + '<p class="footer"><a href="/diagnostic.html">Diagnostica browser</a></p>';
      return;
    }
    var finalMode = Boolean(data.finalMode);
    var flips = computeFlips(data);
    flipCells = flips.cells;
    var score = finalMode ? 'TEMPO <span class="score">' + formatTime(data.timer ? data.timer.remaining : 0) + '</span>' : 'MONTEPREMI <span class="score">' + formatPoints(data.score) + '</span>';
    app.innerHTML = '<h1>' + escapeHtml(data.round.title) + '</h1><h2>' + escapeHtml(data.round.hint) + '</h2>' +
      '<div class="tv-layout"><div class="tv-board-panel">' + renderBoard(data.board) + '<p>' + escapeHtml(boardInstruction(data)) + '</p></div>' +
      '<div class="tv-wheel-panel"><div>' + score + '</div>' + wheelHtml(data.wheel) + '</div></div>' + legacyMediaPanel(data) +
      '<p class="status">' + (connected ? 'COLLEGATA ALLA REGIA' : 'RICONNESSIONE…') + '</p>' +
      '<p class="footer"><a href="/diagnostic.html">Diagnostica browser</a></p>';
    if (flips.solved && flips.together) scheduleOla(660);
    var spinButton = document.getElementById('legacy-spin');
    if (spinButton) spinButton.onclick = spin;
    var audioUnlockButton = document.getElementById('legacy-audio-unlock');
    if (audioUnlockButton) audioUnlockButton.onclick = playLegacyAudio;
  }

  function updateMotionDom() {
    if (!snapshot || !snapshot.wheel) return;
    var resultElement = document.getElementById('legacy-result');
    if (resultElement) resultElement.innerHTML = escapeHtml(resultText(snapshot.wheel));
  }

  function startMotionTicker() {
    if (motionTimer || !motion) return;
    var armed = false;
    var lastSectorIndex = -1;
    motionTimer = setInterval(function () {
      var update = motion.update();
      var soundOutput = !snapshot || snapshot.audioOutput !== 'regia';
      if (update.finished) {
        clearInterval(motionTimer);
        motionTimer = null;
        spinPending = false;
        if (sfx && soundOutput) sfx.play('land');
        render();
        return;
      }
      var stateInfo = motion.getState();
      if (!armed) {
        armed = true;
        var wheelElement = document.getElementById('legacy-wheel');
        if (wheelElement) {
          wheelElement.style.transition = 'transform ' + stateInfo.durationMs + 'ms cubic-bezier(0.215, 0.61, 0.355, 1)';
          wheelElement.style.transform = 'rotate(' + stateInfo.targetAngle + 'deg)';
        }
      }
      var angle = motion.angle();
      var segments = snapshot && snapshot.wheel && snapshot.wheel.segments;
      if (segments && segments.length) {
        var step = 360 / segments.length;
        var index = Math.floor(((360 - ((angle % 360) + 360) % 360) % 360) / step);
        if (index !== lastSectorIndex) {
          lastSectorIndex = index;
          if (sfx && soundOutput) sfx.play('tick');
        }
      }
      updateMotionDom();
    }, 50);
  }

  function sfxSyncLegacy(previous, current) {
    if (!sfx || !current || current.audioOutput === 'regia') return;
    if (current.index !== (previous && previous.index)) sfx.play('swoosh');
    var before = previous && previous.letters ? previous.letters : [];
    var after = current.letters || [];
    var fresh = null;
    for (var i = 0; i < after.length; i++) if (before.indexOf(after[i]) === -1) { fresh = after[i]; break; }
    if (fresh) {
      var previousVisible = previous ? visibleIndexes(previous.board) : [];
      var currentVisible = visibleIndexes(current.board);
      var newVisible = 0;
      for (var j = 0; j < currentVisible.length; j++) if (previousVisible.indexOf(currentVisible[j]) === -1) newVisible++;
      if (newVisible > 0) sfx.play('hit');
      else if ('AEIOU'.indexOf(fresh) !== -1) sfx.play('vowel');
      else sfx.play('miss');
    }
    var beforeStatus = previous && previous.status ? previous.status : {};
    var afterStatus = current.status || {};
    if (!beforeStatus.solved && afterStatus.solved) sfx.play('correct');
    if (!beforeStatus.penaltyRemaining && afterStatus.penaltyRemaining) sfx.play('wrong');
    if (!beforeStatus.eliminated && afterStatus.eliminated) sfx.play('bankrupt');
    if (!beforeStatus.wonderFailed && afterStatus.wonderFailed) sfx.play('buzzer');
  }

  function reportLegacyAudioStatus(ready) {
    var request = new XMLHttpRequest();
    request.open('POST', '/api/audio-status', true);
    request.setRequestHeader('Content-Type', 'application/json');
    request.send(JSON.stringify({ready: Boolean(ready)}));
  }

  function unlockLegacyLocalAudio() {
    if (!sfx || (snapshot && snapshot.audioOutput === 'regia')) return;
    sfx.unlock(true).then(function (ready) {
      reportLegacyAudioStatus(ready);
      render();
    });
  }

  function syncLegacyAudioTest(data) {
    if (!data || typeof data.audioTestId !== 'number' || !sfx) return;
    if (lastAudioTestId === null) {
      lastAudioTestId = data.audioTestId;
      reportLegacyAudioStatus(sfx.isReady());
      return;
    }
    if (data.audioTestId === lastAudioTestId) return;
    if (data.audioTestId < lastAudioTestId) {
      lastAudioTestId = data.audioTestId;
      return;
    }
    lastAudioTestId = data.audioTestId;
    if (data.audioOutput === 'regia') return;
    sfx.unlock(false).then(function () {
      var ready = sfx.isReady();
      reportLegacyAudioStatus(ready);
      if (ready) sfx.play('test');
    });
  }

  function receive(data) {
    if (!data || data.role !== 'tv') {
      showError('Il server ha restituito una vista non valida.');
      return;
    }
    var previous = snapshot;
    snapshot = data;
    connected = true;
    syncLegacyAudioTest(data);
    syncLegacyAudio(data);
    sfxSyncLegacy(previous, data);
    if (data.wheel && data.wheel.enabled && previous && previous.wheel) {
      if (data.wheel.angle > previous.wheel.angle && (data.wheel.pendingValue || data.wheel.sector)) {
        if (motion && data.wheel.motion) {
          motion.start(previous.wheel.angle, data.wheel.angle, {sector: data.wheel.sector, pendingValue: data.wheel.pendingValue}, data.wheel.motion);
          spinPending = true;
          startMotionTicker();
        }
      } else if (data.wheel.angle < previous.wheel.angle) {
        if (motion) motion.cancel();
        spinPending = false;
      }
    }
    render();
  }

  function poll() {
    request('GET', '/api/snapshot', undefined, function (status, data) {
      if (status === 200) receive(data);
      else {
        connected = false;
        if (status === 401) claim();
        else if (snapshot) render();
      }
      pollTimer = setTimeout(poll, 1000);
    });
  }

  function claim() {
    request('GET', '/api/session', undefined, function (status, data) {
      if (status === 200 && data.role === 'tv') {
        poll();
        return;
      }
      if (status === 200) {
        showError('Questo browser è già collegato come ' + data.role + '. Usa un browser separato per la TV.');
        return;
      }
      if (status !== 401) {
        showError(data.error || 'Server non raggiungibile.');
        return;
      }
      request('POST', '/api/session/join-tv', {}, function (joinStatus, joinData) {
        if (joinStatus === 200) poll();
        else showError(joinData.error || 'Impossibile collegare la TV.');
      });
    });
  }

  function spin() {
    if (!snapshot || !snapshot.wheel || !snapshot.wheel.canSpin || spinPending || !connected) return;
    spinPending = true;
    render();
    commandSequence++;
    request('POST', '/api/commands', {command: 'spin', commandId: 'legacy-' + new Date().getTime() + '-' + commandSequence}, function (status, data) {
      if (status !== 200) {
        spinPending = false;
        showError(data.error || 'Comando ruota non riuscito.');
      }
    });
  }

  window.onerror = function (message) {
    showError('Errore JavaScript: ' + message + '. Apri la diagnostica per verificare il browser.');
  };

  document.addEventListener('click', unlockLegacyLocalAudio);
  document.addEventListener('keydown', unlockLegacyLocalAudio);

  if (window.location.hash !== '#tv') {
    app.innerHTML = '<div class="panel"><h1>LA RUOTA DELLA FORTUNA</h1><p>Speciale laurea Ornella</p>' +
      '<p><a href="/tv-legacy.html#tv">Apri lo schermo TV</a></p>' +
      '<p><a href="/diagnostic.html">Diagnostica del browser</a></p>' +
      '<p class="muted">La regia moderna va aperta dal telefono. Nessun codice è necessario.</p></div>';
  } else if (!motion) showError('Modulo animazione non caricato.');
  else claim();
}());
