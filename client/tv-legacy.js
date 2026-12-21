'use strict';

(function () {
  var app = document.getElementById('app');
  var snapshot = null;
  var connected = false;
  var sessionOpened = false;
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
  var videoControllerKey = '';
  var videoTransportRevision = -1;
  var videoControllerContainer = null;
  var videoSnapshot = null;
  var videoClockOffset = 0;
  var videoFrame = 0;
  var videoLayers = {};
  var videoLayerStarts = {};
  var videoReadyReported = {};
  var videoPlayBlocked = {};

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
    stopLegacyVideo();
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

  function legacyVideoKey(data) {
    return data && data.scene === 'video' && data.video ? 'video:' + data.video.revision : '';
  }

  function legacyVideoNow() {
    var data = legacyVideoData();
    if (data.playing === false && data.pausedAt) return data.pausedAt;
    return new Date().getTime() + videoClockOffset;
  }

  function legacyVideoData() {
    return videoSnapshot && videoSnapshot.video ? videoSnapshot.video : {};
  }

  function legacyVideoLayerWanted(slide) {
    var data = legacyVideoData();
    var timing = data.timing || {};
    var now = legacyVideoNow();
    if (slide === 'rapunzel') return data.slide === 'rapunzel';
    if (slide === 'fuoco') return data.slide === 'fuoco' || !!(data.slide === 'disney' && data.transitionStartedAt && now - data.transitionStartedAt < (timing.disneyFadeMs || 8000));
    if (slide === 'disney') return data.slide === 'disney' && now >= data.slideStartedAt;
    return false;
  }

  function legacyRemoveVideoLayer(slide) {
    var video = videoLayers[slide];
    if (video) {
      try { video.pause(); } catch (error) {}
      if (video.parentNode) video.parentNode.removeChild(video);
    }
    delete videoLayers[slide];
    delete videoLayerStarts[slide];
  }

  function legacyAlignVideoLayer(slide, force) {
    var video = videoLayers[slide];
    if (!video || video.readyState < 1 || !isFinite(video.duration) || video.duration <= 0) return;
    prepareLegacyVideoLayer(slide);
    var data = legacyVideoData();
    var startedAt = videoLayerStarts[slide] || data.slideStartedAt || legacyVideoNow();
    var elapsed = Math.max(0, (legacyVideoNow() - startedAt) / 1000);
    var target = slide === 'fuoco' ? elapsed % video.duration : Math.min(elapsed, Math.max(0, video.duration - 0.05));
    if (force || Math.abs(video.currentTime - target) > 1.25) {
      try { video.currentTime = target; } catch (error) {}
    }
  }

  function syncLegacyVideoLayerStarts() {
    var data = legacyVideoData();
    if (!data.starts) return;
    var slides = ['rapunzel', 'fuoco', 'disney'];
    for (var i = 0; i < slides.length; i++) {
      var start = Number(data.starts[slides[i]]);
      if (isFinite(start) && start > 0) videoLayerStarts[slides[i]] = start;
    }
  }

  function resetLegacyVideoTransport() {
    var data = legacyVideoData();
    var slides = ['rapunzel', 'fuoco', 'disney'];
    for (var i = 0; i < slides.length; i++) {
      var slide = slides[i];
      var video = videoLayers[slide];
      if (!video) continue;
      if (legacyVideoLayerWanted(slide)) {
        prepareLegacyVideoLayer(slide);
        if (slide === 'fuoco' && data.slide === 'disney' && data.transitionStartedAt) {
          legacyPlayVideoLayer(slide);
          continue;
        }
        legacyAlignVideoLayer(slide, true);
        legacyPlayVideoLayer(slide);
      } else if (!video.paused) {
        try { video.pause(); } catch (error) {}
      }
    }
    legacyUpdateVideoVisibility();
  }

  function legacyUpdateVideoVisibility() {
    if (!videoControllerContainer) return;
    var data = legacyVideoData();
    var started = data.started === true;
    var stages = document.getElementById('legacy-video-stages');
    if (stages) stages.style.visibility = started ? 'visible' : 'hidden';
  }

  function legacyPlayVideoLayer(slide) {
    var video = videoLayers[slide];
    if (!video) return;
    var data = legacyVideoData();
    if (data.started === false) {
      try { video.pause(); } catch (error) {}
      return;
    }
    if (data.playing === false) {
      try { video.pause(); } catch (error) {}
      return;
    }
    if ((data.available && data.available[slide] === false) || !legacyVideoLayerWanted(slide)) {
      try { video.pause(); } catch (error) {}
      return;
    }
    if (video.readyState < 3 || (video.ended && slide !== 'fuoco') || !video.paused) return;
    var key = data.revision + ':' + data.transportRevision + ':' + slide;
    if (videoPlayBlocked[key]) return;
    videoPlayBlocked[key] = true;
    try {
      var playback = video.play();
      if (playback && playback.then) playback.then(function () {
        delete videoPlayBlocked[key];
      }, function () {});
      else delete videoPlayBlocked[key];
    } catch (error) {}
  }

  function reportLegacyVideoReady(slide) {
    var video = videoLayers[slide];
    var data = legacyVideoData();
    if (!video || video.readyState < 3 || !data.revision) return;
    var key = data.revision + ':' + slide;
    if (videoReadyReported[key]) return;
    videoReadyReported[key] = true;
    commandSequence++;
    request('POST', '/api/commands', {command: 'video-ready', commandId: 'legacy-ready-' + data.revision + '-' + slide + '-' + commandSequence, slide: slide, revision: data.revision, ready: true}, function (status) {
      if (status !== 200) delete videoReadyReported[key];
    });
  }

  function prepareLegacyVideoLayer(slide) {
    if (videoLayerStarts[slide]) return;
    var data = legacyVideoData();
    var serverStart = Number(data.starts && data.starts[slide]);
    videoLayerStarts[slide] = isFinite(serverStart) && serverStart > 0 ? serverStart : slide === 'fuoco' && data.slide === 'disney' ? data.transitionStartedAt : data.slideStartedAt;
  }

  function legacyEnsureVideoLayer(slide) {
    if (videoLayers[slide] || !videoControllerContainer) return;
    var data = legacyVideoData();
    if (data.available && data.available[slide] === false) return;
    var stages = document.getElementById('legacy-video-stages');
    if (!stages) return;
    var video = document.createElement('video');
    video.id = 'legacy-video-' + slide;
    video.className = 'video-layer video-layer--' + slide;
    video.src = '/api/video/' + slide;
    video.preload = 'auto';
    video.autoplay = false;
    video.loop = slide === 'fuoco';
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-label', slide === 'disney' ? 'Disney' : slide === 'fuoco' ? 'Fuoco' : 'Rapunzel');
    videoLayerStarts[slide] = slide === 'fuoco' && data.slide === 'disney' ? data.transitionStartedAt : slide === data.slide ? data.slideStartedAt : 0;
    video.oncanplay = function () { reportLegacyVideoReady(slide); };
    video.oncanplaythrough = function () { reportLegacyVideoReady(slide); };
    video.onloadedmetadata = function () {
      if (legacyVideoLayerWanted(slide)) {
        prepareLegacyVideoLayer(slide);
        if (slide === 'fuoco' && data.slide === 'disney' && data.transitionStartedAt) {
          legacyPlayVideoLayer(slide);
          return;
        }
        legacyAlignVideoLayer(slide, true);
        legacyPlayVideoLayer(slide);
      }
      reportLegacyVideoReady(slide);
    };
    video.onerror = function () {};
    videoLayers[slide] = video;
    stages.appendChild(video);
    if (video.load) video.load();
    reportLegacyVideoReady(slide);
    if (legacyVideoLayerWanted(slide)) {
      prepareLegacyVideoLayer(slide);
      legacyAlignVideoLayer(slide, true);
      legacyPlayVideoLayer(slide);
    }
  }

  function resetLegacyVideoPlaybackForRevision(preserveOutgoingFuoco) {
    var data = legacyVideoData();
    var slides = ['rapunzel', 'fuoco', 'disney'];
    var i;
    for (i = 0; i < slides.length; i++) {
      var slide = slides[i];
      var video = videoLayers[slide];
      if (!video) continue;
      video.style.opacity = '0';
      if (slide === 'fuoco' && data.slide === 'disney') {
        videoLayerStarts.fuoco = videoLayerStarts.fuoco || data.transitionStartedAt;
        video.style.opacity = '1';
        legacyPlayVideoLayer(slide);
        continue;
      }
      try { video.pause(); } catch (error) {}
      if (slide === data.slide) {
        videoLayerStarts[slide] = data.slideStartedAt;
        if (slide !== 'disney') legacyAlignVideoLayer(slide, true);
      } else {
        videoLayerStarts[slide] = 0;
        if (slide === 'disney') {
          try { video.currentTime = 0; } catch (error) {}
        }
      }
    }
    for (i = 0; i < slides.length; i++) {
      if (!legacyVideoLayerWanted(slides[i])) continue;
      prepareLegacyVideoLayer(slides[i]);
      if (preserveOutgoingFuoco && slides[i] === 'fuoco' && data.slide === 'disney' && data.transitionStartedAt) {
        legacyPlayVideoLayer(slides[i]);
        continue;
      }
      legacyAlignVideoLayer(slides[i], false);
      legacyPlayVideoLayer(slides[i]);
    }
  }

  function legacyScheduleVideoTick() {
    if (window.requestAnimationFrame) videoFrame = window.requestAnimationFrame(legacyVideoTick);
    else videoFrame = setTimeout(legacyVideoTick, 50);
  }

  function legacyVideoTick() {
    videoFrame = 0;
    if (!videoSnapshot || !videoControllerContainer || !videoControllerContainer.parentNode) {
      stopLegacyVideo();
      return;
    }
    var data = legacyVideoData();
    var timing = data.timing || {};
    var now = legacyVideoNow();
    var slides = ['rapunzel', 'fuoco', 'disney'];
    var i;
    for (i = 0; i < slides.length; i++) {
      legacyEnsureVideoLayer(slides[i]);
      reportLegacyVideoReady(slides[i]);
    }
    if (data.started === false) {
      for (i = 0; i < slides.length; i++) {
        var waitingVideo = videoLayers[slides[i]];
        if (!waitingVideo) continue;
        if (!waitingVideo.paused) {
          try { waitingVideo.pause(); } catch (error) {}
        }
        waitingVideo.style.opacity = '0';
      }
      legacyUpdateVideoVisibility();
      legacyScheduleVideoTick();
      return;
    }
    var rapunzel = videoLayers.rapunzel;
    if (rapunzel) {
      if (!legacyVideoLayerWanted('rapunzel')) rapunzel.style.opacity = '0';
      else {
        var rapunzelStart = videoLayerStarts.rapunzel || data.slideStartedAt || now;
        var rapunzelElapsed = Math.max(0, now - rapunzelStart);
        rapunzel.style.opacity = String(reducedMotion ? 1 : Math.min(1, rapunzelElapsed / (timing.rapunzelFadeMs || 1500)));
      }
    }
    var fuoco = videoLayers.fuoco;
    if (fuoco) {
      if (data.slide === 'disney' && data.transitionStartedAt) {
        var transitionElapsed = Math.max(0, now - data.transitionStartedAt);
        var fade = timing.disneyFadeMs || 8000;
        fuoco.style.opacity = String(reducedMotion ? (transitionElapsed >= fade ? 0 : 1) : Math.max(0, 1 - transitionElapsed / fade));
      } else fuoco.style.opacity = data.slide === 'fuoco' ? '1' : '0';
    }
    var disney = videoLayers.disney;
    if (disney) disney.style.opacity = legacyVideoLayerWanted('disney') ? '1' : '0';
    for (i = 0; i < slides.length; i++) {
      var slide = slides[i];
      var video = videoLayers[slide];
      if (!video) continue;
      if (!legacyVideoLayerWanted(slide) || (data.available && data.available[slide] === false)) {
        if (!video.paused) {
          try { video.pause(); } catch (error) {}
        }
        video.style.opacity = '0';
        continue;
      }
      prepareLegacyVideoLayer(slide);
      legacyPlayVideoLayer(slide);
    }
    legacyUpdateVideoVisibility();
    legacyScheduleVideoTick();
  }

  function stopLegacyVideo() {
    if (videoFrame) {
      if (window.cancelAnimationFrame) window.cancelAnimationFrame(videoFrame);
      else clearTimeout(videoFrame);
    }
    videoFrame = 0;
    var slides = ['rapunzel', 'fuoco', 'disney'];
    for (var i = 0; i < slides.length; i++) legacyRemoveVideoLayer(slides[i]);
    videoLayers = {};
    videoLayerStarts = {};
    videoReadyReported = {};
    videoPlayBlocked = {};
    videoControllerKey = '';
    videoTransportRevision = -1;
    videoControllerContainer = null;
    videoSnapshot = null;
  }

  function syncLegacyVideo(data) {
    if (!data || data.scene !== 'video' || !data.video) {
      stopLegacyVideo();
      return;
    }
    var container = document.getElementById('legacy-video-sequence');
    if (!container) {
      stopLegacyVideo();
      return;
    }
    var key = legacyVideoKey(data);
    var containerChanged = container !== videoControllerContainer;
    var revisionChanged = key !== videoControllerKey;
    var transportChanged = Number(data.video.transportRevision) !== videoTransportRevision;
    if (containerChanged) {
      stopLegacyVideo();
      videoControllerKey = key;
      videoControllerContainer = container;
    } else if (revisionChanged) videoControllerKey = key;
    videoSnapshot = data;
    videoTransportRevision = Number(data.video.transportRevision);
    videoClockOffset = Number(data.video.serverTime) - new Date().getTime();
    syncLegacyVideoLayerStarts();
    var slides = ['rapunzel', 'fuoco', 'disney'];
    for (var i = 0; i < slides.length; i++) legacyEnsureVideoLayer(slides[i]);
    if (containerChanged || revisionChanged) resetLegacyVideoPlaybackForRevision(!containerChanged);
    else if (transportChanged) resetLegacyVideoTransport();
    legacyUpdateVideoVisibility();
    if (!videoFrame) legacyScheduleVideoTick();
  }

  function sceneHtml(data) {
    var scene = data.scene || 'board';
    if (scene === 'board') return '';
    if (scene === 'intro') return '<div class="panel"><h1>LA RUOTA DELLA FORTUNA</h1><h2>SPECIALE LAUREA ORNELLA</h2></div>';
    if (scene === 'congrats') return '<div class="panel"><h1>COMPLIMENTI DOTTORESSA!</h1><h2>ORNELLA, DOTTORESSA IN TECNOLOGIE ALIMENTARI!</h2></div>';
    if (scene === 'credits') return '<div class="panel"><h1>SIGLA</h1><p>TITOLI DI CODA</p><p>Una puntata speciale per Ornella</p><p>La Ruota delle Meraviglie sta per iniziare…</p></div>';
    if (scene === 'video') {
      return '<div class="video-sequence" id="legacy-video-sequence"><div class="video-stages" id="legacy-video-stages"></div>' +
        '</div>' +
        (data.revealText ? '<h1 class="video-reveal-title">' + escapeHtml(data.revealText) + '</h1>' : '');
    }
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
    if (!data || data.scene !== 'video') stopLegacyVideo();
    document.body.className = data && data.scene === 'video' ? 'legacy-video-active' : '';
    if (data.scene !== 'board') {
      app.innerHTML = sceneHtml(data) + '<p class="footer"><a href="/diagnostic.html">Diagnostica browser</a></p>';
      if (data.scene === 'video') syncLegacyVideo(data);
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
    var previousVideoKey = legacyVideoKey(previous);
    var nextVideoKey = legacyVideoKey(data);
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
    if (nextVideoKey && previousVideoKey && document.getElementById('legacy-video-sequence')) {
      syncLegacyVideo(data);
      return;
    }
    render();
  }

  function poll() {
    request('GET', '/api/snapshot', undefined, function (status, data) {
      if (status === 200) receive(data);
      else {
        connected = false;
        if (status === 401 && sessionOpened) {
          sessionOpened = false;
          snapshot = null;
          pollTimer = null;
          stopLegacyVideo();
          stopLegacyAudio();
          window.location.replace('/');
          return;
        }
        if (status === 401) claim();
        else if (snapshot) render();
      }
      pollTimer = setTimeout(poll, 1000);
    });
  }

  function claim() {
    request('POST', '/api/session/open', {role: 'tv'}, function (status, data) {
      if (status === 200 && data.role === 'tv') {
        sessionOpened = true;
        poll();
        return;
      }
      if (status === 200) {
        showError('Questo browser è già collegato come ' + data.role + '. Usa un browser separato per la TV.');
        return;
      }
      showError(data.error || 'Impossibile collegare la TV.');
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
  window.addEventListener('beforeunload', stopLegacyVideo);

  if (window.location.hash !== '#tv') {
    app.innerHTML = '<div class="panel"><h1>LA RUOTA DELLA FORTUNA</h1><p>Speciale laurea Ornella</p>' +
      '<p><a href="/tv-legacy.html#tv">Apri lo schermo TV</a></p>' +
      '<p><a href="/diagnostic.html">Diagnostica del browser</a></p>' +
      '<p class="muted">La regia moderna va aperta dal telefono. Nessun codice è necessario.</p></div>';
  } else if (!motion) showError('Modulo animazione non caricato.');
  else claim();
}());
