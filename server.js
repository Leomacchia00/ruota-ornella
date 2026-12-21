'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {projectRegiaSnapshot, projectTvSnapshot} = require('./server/projections.js');
const {createMatch} = require('./server/match.js');
const SfxAudio = require('./server/sfx-audio.js');

const COOKIE_NAME = 'ruota_session';
const BODY_LIMIT = 16 * 1024;
const COMMAND_CACHE_LIMIT = 128;
const STATIC_ASSETS = new Map([
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/board-engine.js', ['board-engine.js', 'text/javascript; charset=utf-8']],
  ['/client/board-flips.js', ['client/board-flips.js', 'text/javascript; charset=utf-8']],
  ['/client/wheel-motion.js', ['client/wheel-motion.js', 'text/javascript; charset=utf-8']],
  ['/client/sfx.js', ['client/sfx.js', 'text/javascript; charset=utf-8']],
  ['/client/boot.js', ['client/boot.js', 'text/javascript; charset=utf-8']],
  ['/client/tv-legacy.js', ['client/tv-legacy.js', 'text/javascript; charset=utf-8']],
  ['/diagnostic.html', ['diagnostic.html', 'text/html; charset=utf-8']],
  ['/diagnostic.js', ['diagnostic.js', 'text/javascript; charset=utf-8']],
  ['/video-placeholder.html', ['video-placeholder.html', 'text/html; charset=utf-8']],
  ['/tv-legacy.html', ['tv-legacy.html', 'text/html; charset=utf-8']],
  ['/wheel-rules.js', ['wheel-rules.js', 'text/javascript; charset=utf-8']],
  ['/client/session-client.js', ['client/session-client.js', 'text/javascript; charset=utf-8']],
  ['/client/tv-remote.js', ['client/tv-remote.js', 'text/javascript; charset=utf-8']],
  ['/client/game-client.js', ['client/game-client.js', 'text/javascript; charset=utf-8']]
]);
const REGIA_COMMANDS = new Set([
  'spin', 'letter', 'vowel', 'solve', 'select-round', 'score', 'start-triplete', 'start-wonder', 'stop-timer', 'undo',
  'panic', 'reveal', 'reset-round', 'reset-match', 'scene', 'next', 'video-open', 'video-slide', 'video-close',
  'video-play', 'video-pause', 'video-seek', 'video-restart', 'audio-play', 'audio-stop', 'set-audio-output', 'audio-test'
]);
const TV_COMMANDS = new Set(['spin', 'video-ready']);

function token() {
  return crypto.randomBytes(32).toString('base64url');
}

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
}

function sendJson(response, status, data, extraHeaders) {
  const body = JSON.stringify(data);
  response.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  }, extraHeaders || {}));
  response.end(body);
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > BODY_LIMIT) {
      const error = new Error('Request body too large');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (!length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('Expected an object');
    return parsed;
  } catch {
    const error = new Error('Invalid JSON body');
    error.statusCode = 400;
    throw error;
  }
}

function privateHostNames() {
  const hosts = new Set(['localhost', '127.0.0.1', '::1', os.hostname().toLowerCase()]);
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) if (!entry.internal) hosts.add(entry.address.toLowerCase().split('%')[0]);
  }
  return hosts;
}

function createServer(options = {}) {
  const staticRoot = path.resolve(options.staticRoot || __dirname);
  const videoPaths = {
    rapunzel: path.resolve(options.videoPaths && options.videoPaths.rapunzel || path.join(__dirname, 'Video', 'Rapunzel.mp4')),
    fuoco: path.resolve(options.videoPaths && options.videoPaths.fuoco || path.join(__dirname, 'Video', 'Fuoco.mp4')),
    disney: path.resolve(options.videoPaths && options.videoPaths.disney || path.join(__dirname, 'Video', 'Disneyland.mp4'))
  };
  const musicalAudioPath = path.resolve(options.musicalAudioPath || path.join(__dirname, 'Rita Pavone - Viva la pappa col pomodoro (Official Audio).mp3'));
  const sessions = new Map();
  const clients = new Set();
  const commandResults = new Map();
  const audioStatuses = {tv: {ready: false, updatedAt: 0}, regia: {ready: false, updatedAt: 0}};
  const allowedHosts = privateHostNames();
  let regiaClaimed = false;
  let sequence = 0;
  const matchOptions = {
    initialState: options.initialState,
    config: options.wheelConfig,
    storageFile: options.storageFile,
    now: options.now,
    randomSpin: options.randomSpin
  };
  if (Object.hasOwn(options, 'storage')) matchOptions.storage = options.storage;
  const match = options.match || (typeof options.commandHandler === 'function' ? null : createMatch(matchOptions));
  let state = match ? match.getState() : structuredClone(options.initialState || {
    index: 0, scene: 'intro', letters: [], solved: false, score: 0,
    roundStartScore: 0, angle: 0, sector: '', pendingValue: 0,
    remaining: 45000, deadline: 0, eliminated: false, message: ''
  });
  const commandHandler = typeof options.commandHandler === 'function'
    ? options.commandHandler
    : match.handleCommand;

  function cookieValue(request) {
    const cookies = String(request.headers.cookie || '').split(';');
    for (const part of cookies) {
      const [name, ...value] = part.trim().split('=');
      if (name === COOKIE_NAME) return value.join('=');
    }
    return '';
  }

  function sessionFor(request) {
    const value = cookieValue(request);
    const role = value ? sessions.get(value) : null;
    return role ? {token: value, role: role} : null;
  }

  function sameOrigin(request) {
    const origin = request.headers.origin;
    if (!origin) return true;
    try {
      const parsed = new URL(origin);
      return parsed.protocol === 'http:' && parsed.host.toLowerCase() === String(request.headers.host || '').toLowerCase();
    } catch {
      return false;
    }
  }

  function cookieHeader(value) {
    return COOKIE_NAME + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200';
  }

  function mediaAvailable(filePath) {
    try {
      const stats = fs.statSync(filePath);
      return stats.isFile() && stats.size > 0;
    } catch {
      return false;
    }
  }

  function snapshotFor(role) {
    const current = match ? match.getState() : state;
    const snapshot = match ? match.snapshot(role) : role === 'regia' ? projectRegiaSnapshot(state, options.wheelConfig) : projectTvSnapshot(state, options.wheelConfig);
    snapshot.media = current.media === 'playing' ? 'playing' : 'stopped';
    snapshot.audioStatus = audioStatuses[role] || {ready: false, updatedAt: 0};
    if (role === 'regia') snapshot.tvAudioStatus = audioStatuses.tv;
    snapshot.audioAvailable = Boolean(current.index === 4 && current.scene === 'board' && fs.existsSync(musicalAudioPath));
    snapshot.video.available = {
      rapunzel: mediaAvailable(videoPaths.rapunzel),
      fuoco: mediaAvailable(videoPaths.fuoco),
      disney: mediaAvailable(videoPaths.disney)
    };
    return snapshot;
  }

  function serveMediaFile(request, response, filePath, contentType, missingMessage) {
    let stats;
    try { stats = fs.statSync(filePath); }
    catch { sendJson(response, 404, {error: missingMessage}); return; }
    if (!stats.isFile() || stats.size === 0) { sendJson(response, 404, {error: missingMessage}); return; }

    const headers = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    };
    const range = request.headers.range;
    let start = 0;
    let end = stats.size - 1;
    let partial = false;
    if (range) {
      const matchRange = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!matchRange || (!matchRange[1] && !matchRange[2])) {
        response.writeHead(416, {'Content-Range': 'bytes */' + stats.size});
        response.end();
        return;
      }
      if (!matchRange[1]) {
        const suffixLength = Number(matchRange[2]);
        if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
          response.writeHead(416, {'Content-Range': 'bytes */' + stats.size});
          response.end();
          return;
        }
        start = Math.max(0, stats.size - suffixLength);
      } else {
        start = Number(matchRange[1]);
        if (matchRange[2]) end = Number(matchRange[2]);
      }
      partial = true;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= stats.size || end < start) {
      response.writeHead(416, {'Content-Range': 'bytes */' + stats.size});
      response.end();
      return;
    }
    end = Math.min(end, stats.size - 1);
    if (partial) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + stats.size;
    headers['Content-Length'] = end - start + 1;
    response.writeHead(partial ? 206 : 200, headers);
    if (request.method === 'HEAD') { response.end(); return; }
    fs.createReadStream(filePath, {start, end}).pipe(response);
  }

  function serveVideo(request, response, session, slide) {
    if (match) match.tick();
    const current = match ? match.getState() : state;
    const preloadAllowed = Boolean(current && current.scene === 'video' && current.index === 12 && videoPaths[slide]);
    if (!session || session.role !== 'tv' || !preloadAllowed) {
      sendJson(response, 403, {error: 'Video non ancora autorizzato'});
      return;
    }
    serveMediaFile(request, response, videoPaths[slide], 'video/mp4', 'Video non caricato');
  }

  function serveMusicalAudio(request, response, session) {
    const current = match ? match.getState() : state;
    if (!session) { sendJson(response, 401, {error: 'Session authentication required'}); return; }
    if (!['regia', 'tv'].includes(session.role) || !current || current.index !== 4 || current.scene !== 'board') {
      sendJson(response, 403, {error: 'Audio disponibile solo nel Round Musicale'});
      return;
    }
    serveMediaFile(request, response, musicalAudioPath, 'audio/mpeg', 'Audio musicale non caricato');
  }

  function writeEvent(client) {
    if (client.response.destroyed) return;
    client.response.write('id: ' + (++sequence) + '\n');
    client.response.write('event: snapshot\n');
    client.response.write('data: ' + JSON.stringify(snapshotFor(client.role)) + '\n\n');
  }

  function broadcast() {
    for (const client of clients) {
      try { writeEvent(client); } catch { clients.delete(client); }
    }
  }

  function grantSession(response, role) {
    const value = token();
    sessions.set(value, role);
    sendJson(response, 200, {role: role}, {'Set-Cookie': cookieHeader(value)});
  }

  function serveStatic(request, response, pathname) {
    const file = STATIC_ASSETS.get(pathname === '/' ? '/index.html' : pathname);
    if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) {
      sendJson(response, 404, {error: 'Not found'});
      return;
    }
    const filePath = path.resolve(staticRoot, file[0]);
    if (!filePath.startsWith(staticRoot + path.sep)) {
      sendJson(response, 404, {error: 'Not found'});
      return;
    }
    let contents;
    try { contents = fs.readFileSync(filePath); }
    catch { sendJson(response, 404, {error: 'Not found'}); return; }
    response.writeHead(200, {
      'Content-Type': file[1],
      'Content-Length': contents.length,
      'Cache-Control': 'no-store'
    });
    response.end(request.method === 'HEAD' ? undefined : contents);
  }

  const app = http.createServer(async function (request, response) {
    setSecurityHeaders(response);
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://' + (request.headers.host || 'localhost')).pathname); }
    catch { sendJson(response, 400, {error: 'Invalid path'}); return; }

    const hostHeader = String(request.headers.host || '').toLowerCase();
    const hostName = hostHeader.startsWith('[')
      ? hostHeader.slice(1, hostHeader.indexOf(']'))
      : hostHeader.split(':')[0];
    if (!allowedHosts.has(hostName)) { sendJson(response, 421, {error: 'Host not allowed'}); return; }
    if (pathname === '/favicon.ico' && (request.method === 'GET' || request.method === 'HEAD')) {
      response.writeHead(204, {'Cache-Control': 'public, max-age=86400'});
      response.end();
      return;
    }

      if (pathname.startsWith('/api/')) {
        response.setHeader('Cache-Control', 'no-store');
        if ((request.method === 'POST') && !sameOrigin(request)) {
          sendJson(response, 403, {error: 'Cross-origin request rejected'});
          return;
        }
        if (pathname === '/api/audio-status' && request.method === 'POST') {
          const session = sessionFor(request);
          if (!session) { sendJson(response, 401, {error: 'Session authentication required'}); return; }
          try {
            const body = await readJson(request);
            if (typeof body.ready !== 'boolean') { sendJson(response, 400, {error: 'Boolean audio readiness required'}); return; }
            audioStatuses[session.role] = {ready: body.ready, updatedAt: Date.now()};
            broadcast();
            sendJson(response, 200, {accepted: true});
          } catch (error) { sendJson(response, error.statusCode || 400, {error: error.message}); }
          return;
        }
        if (pathname === '/api/session/reset' && request.method === 'POST') {
          try {
            const body = await readJson(request);
            if (body.confirm !== true) { sendJson(response, 400, {error: 'Confirmation required to reset browser sessions'}); return; }
            for (const client of clients) {
              try {
                client.response.write('event: session-reset\ndata: {"reset":true}\n\n');
                client.response.end();
              } catch {}
            }
            clients.clear();
            sessions.clear();
            commandResults.clear();
            audioStatuses.tv = {ready: false, updatedAt: 0};
            audioStatuses.regia = {ready: false, updatedAt: 0};
            regiaClaimed = false;
            sendJson(response, 200, {reset: true, matchPreserved: true});
          } catch (error) { sendJson(response, error.statusCode || 400, {error: error.message}); }
          return;
        }
        if (pathname === '/api/session/open' && request.method === 'POST') {
          try {
            const body = await readJson(request);
            if (body.role !== 'regia' && body.role !== 'tv') { sendJson(response, 400, {error: 'Invalid session role'}); return; }
            const existing = sessionFor(request);
            if (existing) { sendJson(response, 200, {role: existing.role, tvPaired: sessionsHasRole('tv')}); return; }
            if (body.role === 'regia') {
              if (regiaClaimed) { sendJson(response, 409, {error: 'Regia già collegata'}); return; }
              regiaClaimed = true;
            } else if (sessionsHasRole('tv')) { sendJson(response, 409, {error: 'TV già collegata'}); return; }
            grantSession(response, body.role);
          } catch (error) { sendJson(response, error.statusCode || 400, {error: error.message}); }
          return;
        }
        if (pathname === '/api/session' && request.method === 'GET') {
        const session = sessionFor(request);
        if (!session) { sendJson(response, 401, {error: 'Session authentication required'}); return; }
        sendJson(response, 200, {role: session.role, tvPaired: sessionsHasRole('tv')});
        return;
      }
      if (pathname === '/api/snapshot' && request.method === 'GET') {
        const session = sessionFor(request);
        if (!session) { sendJson(response, 401, {error: 'Session authentication required'}); return; }
        sendJson(response, 200, snapshotFor(session.role));
        return;
      }
      if (pathname.startsWith('/api/sfx/') && (request.method === 'GET' || request.method === 'HEAD')) {
        const session = sessionFor(request);
        if (!session) { sendJson(response, 401, {error: 'Session authentication required'}); return; }
        const match = pathname.match(/^\/api\/sfx\/([A-Za-z]+)\.wav$/);
        if (!match || !SfxAudio.isSfxName(match[1])) { sendJson(response, 404, {error: 'Sound effect not found'}); return; }
        const wav = SfxAudio.renderSfx(match[1]);
        response.writeHead(200, {'Content-Type': 'audio/wav', 'Content-Length': wav.length, 'Cache-Control': 'no-store'});
        response.end(request.method === 'HEAD' ? undefined : wav);
        return;
      }
      if (pathname === '/api/musical-audio' && (request.method === 'GET' || request.method === 'HEAD')) {
        serveMusicalAudio(request, response, sessionFor(request));
        return;
      }
      const videoRoute = pathname.match(/^\/api\/video\/(rapunzel|fuoco|disney)$/);
      if (videoRoute && (request.method === 'GET' || request.method === 'HEAD')) {
        serveVideo(request, response, sessionFor(request), videoRoute[1]);
        return;
      }
      if (pathname === '/api/session/claim' && request.method === 'POST') {
        try {
          await readJson(request);
          if (sessionFor(request)) { sendJson(response, 409, {error: 'This browser is already joined to a session'}); return; }
          if (regiaClaimed) { sendJson(response, 409, {error: 'Regia già collegata'}); return; }
          regiaClaimed = true;
          grantSession(response, 'regia');
        } catch (error) { sendJson(response, error.statusCode || 400, {error: error.message}); }
        return;
      }
      if (pathname === '/api/session/join-tv' && request.method === 'POST') {
        try {
          await readJson(request);
          if (sessionFor(request)) { sendJson(response, 409, {error: 'This browser is already joined to a session'}); return; }
          if (sessionsHasRole('tv')) { sendJson(response, 409, {error: 'TV già collegata'}); return; }
          grantSession(response, 'tv');
        } catch (error) { sendJson(response, error.statusCode || 400, {error: error.message}); }
        return;
      }
      if (pathname === '/api/events' && request.method === 'GET') {
        const session = sessionFor(request);
        if (!session) { sendJson(response, 401, {error: 'Session authentication required'}); return; }
        response.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no'
        });
        response.write('retry: 1500\n\n');
        const client = {response: response, role: session.role, token: session.token};
        clients.add(client);
        writeEvent(client);
        response.on('close', () => clients.delete(client));
        return;
      }
      if (pathname === '/api/commands' && request.method === 'POST') {
        const session = sessionFor(request);
        if (!session) { sendJson(response, 401, {error: 'Session authentication required'}); return; }
        try {
          const body = await readJson(request);
          const command = typeof body.command === 'string' ? body.command : '';
          const allowed = session.role === 'tv' ? TV_COMMANDS : REGIA_COMMANDS;
          if (!allowed.has(command)) { sendJson(response, 403, {error: 'Command not allowed for this role'}); return; }
          const commandId = typeof body.commandId === 'string' ? body.commandId : '';
          if (!/^[A-Za-z0-9_-]{8,128}$/.test(commandId)) { sendJson(response, 400, {error: 'Valid commandId required'}); return; }
          const cacheKey = cookieValue(request) + ':' + commandId;
          const fingerprintBody = Object.assign({}, body);
          delete fingerprintBody.commandId;
          const fingerprint = JSON.stringify(fingerprintBody);
          const previous = commandResults.get(cacheKey);
          if (previous && previous.fingerprint !== fingerprint) {
            sendJson(response, 409, {error: 'Command ID was already used for a different action'});
            return;
          }
          let resultPromise = previous && previous.promise;
          if (!resultPromise) {
            resultPromise = Promise.resolve().then(() => commandHandler(command, body, {role: session.role, state: match ? match.getState() : structuredClone(state)}));
            commandResults.set(cacheKey, {fingerprint: fingerprint, promise: resultPromise});
            while (commandResults.size > COMMAND_CACHE_LIMIT) commandResults.delete(commandResults.keys().next().value);
          }
          const result = await resultPromise;
          if (result && result.state) {
            if (!match) state = structuredClone(result.state);
            broadcast();
          }
          sendJson(response, 200, {accepted: !result || result.accepted !== false, commandId: commandId});
        } catch (error) {
          sendJson(response, error.statusCode || 400, {error: error.message || 'Command failed'});
        }
        return;
      }
      sendJson(response, 404, {error: 'Not found'});
      return;
    }

    serveStatic(request, response, pathname);
  });

  function sessionsHasRole(role) {
    for (const existingRole of sessions.values()) if (existingRole === role) return true;
    return false;
  }

  let lastSuperfastPreviewTick = -1;
  let lastTimerSecond = -1;
  const matchTicker = match ? setInterval(() => {
    const changed = match.tick();
    if (changed) {
      lastSuperfastPreviewTick = -1;
      lastTimerSecond = -1;
      broadcast();
      return;
    }
    const current = match.getState();
    const currentTime = match.getNow();
    const elapsed = Math.max(0, currentTime - current.autoStartedAt);
    if (current.index === 7 && current.scene === 'board' && current.tripleteStarted && current.autoStartedAt &&
        !current.solved && !current.tripleteExpired && elapsed < match.config.triplete.superfastPreviewMs) {
      const intervalMs = Math.max(100, match.config.triplete.superfastCellIntervalMs || 2000);
      const openMs = Math.max(1, Math.min(intervalMs, match.config.triplete.superfastCellOpenMs || 1000));
      const previewPhase = Math.floor(elapsed / intervalMs) * 2 + (elapsed % intervalMs < openMs ? 1 : 0);
      if (previewPhase !== lastSuperfastPreviewTick) {
        lastSuperfastPreviewTick = previewPhase;
        broadcast();
      }
    } else {
      lastSuperfastPreviewTick = -1;
    }
    if (current.deadline > currentTime) {
      const second = Math.floor(currentTime / 1000);
      if (second !== lastTimerSecond) {
        lastTimerSecond = second;
        broadcast();
      }
    } else {
      lastTimerSecond = -1;
    }
  }, 200) : null;
  if (matchTicker) matchTicker.unref();
  const heartbeat = setInterval(() => {
    for (const client of clients) if (!client.response.destroyed) client.response.write(': keep-alive\n\n');
  }, 15_000);
  heartbeat.unref();
  app.on('close', () => {
    clearInterval(heartbeat);
    if (matchTicker) clearInterval(matchTicker);
    clients.clear();
  });
  return app;
}

function getLanAddresses(networkInterfaces = os.networkInterfaces()) {
  const candidates = [];
  const privateIpv4 = /^(10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.(?:\d{1,3}\.)\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.(?:\d{1,3}\.)\d{1,3})$/;
  for (const [interfaceName, entries] of Object.entries(networkInterfaces)) {
    for (const entry of entries || []) {
      if (entry.internal || !(entry.family === 'IPv4' || entry.family === 4) || !privateIpv4.test(entry.address)) continue;
      candidates.push({interfaceName: interfaceName, address: entry.address});
    }
  }
  return candidates;
}

function selectLanAddress(candidates) {
  const wifiIndex = candidates.findIndex(candidate => /wi[\s_-]?fi|wlan|wireless/i.test(candidate.interfaceName));
  const selectedIndex = wifiIndex < 0 ? 0 : wifiIndex;
  const selected = candidates[selectedIndex] || {interfaceName: '', address: '127.0.0.1'};
  return {
    interfaceName: selected.interfaceName,
    address: selected.address,
    isWifi: wifiIndex >= 0,
    alternatives: candidates.filter((candidate, index) => index !== selectedIndex)
  };
}

function getLanAddress(networkInterfaces = os.networkInterfaces()) {
  return selectLanAddress(getLanAddresses(networkInterfaces)).address;
}

if (require.main === module) {
  const candidates = getLanAddresses();
  const selection = selectLanAddress(candidates);
  const host = process.env.HOST || selection.address;
  const port = Number(process.env.PORT) || 8080;
  const app = createServer();
  app.listen(port, host, () => {
    console.log('Ruota Ornella LAN server: http://' + host + ':' + port);
    if (process.env.HOST) console.log('HOST override attivo; verifica che sia raggiungibile da entrambi i dispositivi.');
    else if (!selection.isWifi) {
      const available = candidates.map(candidate => candidate.interfaceName + ': ' + candidate.address).join(', ') || 'nessun IPv4 privato trovato';
      console.log('Interfaccia Wi-Fi non identificata. Indirizzi IPv4 privati: ' + available + '. Se necessario avvia con HOST=<indirizzo Wi-Fi>.');
    } else if (selection.alternatives.length) {
      console.log('Altri indirizzi privati: ' + selection.alternatives.map(candidate => candidate.interfaceName + ': ' + candidate.address).join(', '));
    }
    console.log('Apri l’URL stampato su telefono e TV, sulla stessa Wi-Fi; scegli Regia o TV dalla Home. Nessun codice.');
    console.log('Keep this terminal and computer running during the session.');
  });
}

module.exports = Object.freeze({createServer: createServer, getLanAddress: getLanAddress, getLanAddresses: getLanAddresses, selectLanAddress: selectLanAddress});
