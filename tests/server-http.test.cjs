/* node --test tests/server-http.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Rules = require('../wheel-rules.js');
const {sectorAtAngle} = require('../wheel-rules.js');
const {createServer} = require('../server.js');
const {createInitialState} = require('../server/match.js');
const {ROUNDS} = require('../server/game-data.js');

async function start(options = {}) {
  const app = createServer(Object.assign({
    host: '127.0.0.1',
    port: 0,
    staticRoot: path.join(__dirname, '..'),
    initialState: {index: 0, scene: 'board', letters: [], score: 25, remaining: 45000},
    storageFile: false,
    commandHandler: async (command, payload, context) => ({
      accepted: true,
      command: command,
      role: context.role,
      payload: payload
    })
  }, options));
  await new Promise((resolve, reject) => {
    app.listen(0, '127.0.0.1', resolve).once('error', reject);
  });
  const address = app.address();
  return {server: app, baseUrl: 'http://127.0.0.1:' + address.port};
}

function closeServer(server) {
  server.closeAllConnections();
  return new Promise(resolve => server.close(resolve));
}

async function post(baseUrl, route, body, cookie, origin) {
  const headers = {'content-type': 'application/json'};
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  return fetch(baseUrl + route, {method: 'POST', headers, body: JSON.stringify(body)});
}

function cookieFrom(response) {
  const raw = response.headers.get('set-cookie');
  assert.ok(raw, 'Expected an HttpOnly session cookie');
  assert.match(raw, /HttpOnly/i);
  assert.match(raw, /SameSite=Strict/i);
  return raw.split(';')[0];
}

async function nextSseSnapshot(reader) {
  let buffer = '';
  const decoder = new TextDecoder();
  while (true) {
    const {value, done} = await reader.read();
    if (done) throw new Error('SSE stream closed before a snapshot arrived');
    buffer += decoder.decode(value, {stream: true});
    const match = buffer.match(/(?:^|\n)data: (.+?)\r?\n\r?\n/s);
    if (match) return JSON.parse(match[1]);
  }
}

async function pairClients(baseUrl) {
  const claim = await post(baseUrl, '/api/session/claim', {});
  assert.equal(claim.status, 200);
  const regiaCookie = cookieFrom(claim);
  const tvPair = await post(baseUrl, '/api/session/join-tv', {});
  assert.equal(tvPair.status, 200);
  return {regiaCookie, tvCookie: cookieFrom(tvPair)};
}

test('regia claims the local session and a separate browser joins as limited TV without codes', async t => {
  const app = await start();
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);

  const regiaInfo = await fetch(app.baseUrl + '/api/session', {headers: {cookie: clients.regiaCookie}});
  const tvInfo = await fetch(app.baseUrl + '/api/session', {headers: {cookie: clients.tvCookie}});
  assert.deepEqual(await regiaInfo.json(), {role: 'regia', tvPaired: true});
  assert.deepEqual(await tvInfo.json(), {role: 'tv', tvPaired: true});

  const regiaEvents = await fetch(app.baseUrl + '/api/events', {headers: {cookie: clients.regiaCookie}});
  const regiaReader = regiaEvents.body.getReader();
  const regiaFrame = new TextDecoder().decode((await regiaReader.read()).value);
  assert.match(regiaFrame, /event: snapshot/);
  assert.match(regiaFrame, /CON IL MATCHA/);
  await regiaReader.cancel();

  const tvEvents = await fetch(app.baseUrl + '/api/events', {headers: {cookie: clients.tvCookie}});
  const tvReader = tvEvents.body.getReader();
  const tvFrame = new TextDecoder().decode((await tvReader.read()).value);
  assert.match(tvFrame, /event: snapshot/);
  assert.doesNotMatch(tvFrame, /CON IL MATCHA/);
  await tvReader.cancel();
});

test('a browser already joined as regia cannot overwrite its role by joining as TV', async t => {
  const app = await start();
  t.after(() => closeServer(app.server));
  const claim = await post(app.baseUrl, '/api/session/claim', {});
  const regiaCookie = cookieFrom(claim);
  const attempt = await post(app.baseUrl, '/api/session/join-tv', {}, regiaCookie);
  assert.equal(attempt.status, 409);
  assert.deepEqual(await attempt.json(), {error: 'This browser is already joined to a session'});
});

test('TV can request spin but cannot invoke regia-only commands', async t => {
  const calls = [];
  const app = await start({commandHandler: async (command, payload, context) => {
    calls.push({command, role: context.role});
    return {accepted: true};
  }});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);

  const spin = await post(app.baseUrl, '/api/commands', {command: 'spin', commandId: 'remote-1'}, clients.tvCookie);
  assert.equal(spin.status, 200);
  const duplicateSpin = await post(app.baseUrl, '/api/commands', {command: 'spin', commandId: 'remote-1'}, clients.tvCookie);
  assert.equal(duplicateSpin.status, 200);
  assert.deepEqual(await duplicateSpin.json(), await spin.clone().json());
  const forbidden = await post(app.baseUrl, '/api/commands', {command: 'solve', value: 'secret'}, clients.tvCookie);
  assert.equal(forbidden.status, 403);
  const letter = await post(app.baseUrl, '/api/commands', {command: 'letter', value: 'A', commandId: 'regia-01'}, clients.regiaCookie);
  assert.equal(letter.status, 200);
  const conflictingReplay = await post(app.baseUrl, '/api/commands', {command: 'letter', value: 'B', commandId: 'regia-01'}, clients.regiaCookie);
  assert.equal(conflictingReplay.status, 409);
  const route = await post(app.baseUrl, '/api/commands', {command: 'set-audio-output', output: 'regia', commandId: 'audio-route-1'}, clients.regiaCookie);
  assert.equal(route.status, 200);
  const tvRoute = await post(app.baseUrl, '/api/commands', {command: 'set-audio-output', output: 'tv', commandId: 'audio-route-2'}, clients.tvCookie);
  assert.equal(tvRoute.status, 403);
  assert.deepEqual(calls, [
    {command: 'spin', role: 'tv'},
    {command: 'letter', role: 'regia'},
    {command: 'set-audio-output', role: 'regia'}
  ]);
});

test('one regia and one TV can claim the unique roles without pairing codes', async t => {
  const app = await start();
  t.after(() => closeServer(app.server));
  const valid = await post(app.baseUrl, '/api/session/claim', {});
  assert.equal(valid.status, 200);
  assert.equal((await post(app.baseUrl, '/api/session/claim', {})).status, 409);
  assert.equal((await post(app.baseUrl, '/api/session/join-tv', {})).status, 200);
  assert.equal((await post(app.baseUrl, '/api/session/join-tv', {})).status, 409);
});

test('home session reset clears role leases, disconnects clients and preserves the match', async t => {
  const initialState = Object.assign(createInitialState(100000), {scene: 'board', score: 735});
  const app = await start({commandHandler: null, initialState});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);

  assert.equal((await post(app.baseUrl, '/api/session/reset', {})).status, 400);
  const reset = await post(app.baseUrl, '/api/session/reset', {confirm: true});
  assert.equal(reset.status, 200);
  assert.deepEqual(await reset.json(), {reset: true, matchPreserved: true});
  assert.equal((await fetch(app.baseUrl + '/api/session', {headers: {cookie: clients.regiaCookie}})).status, 401);
  assert.equal((await post(app.baseUrl, '/api/commands', {command: 'spin', commandId: 'stale-session'}, clients.tvCookie)).status, 401);

  const regia = await post(app.baseUrl, '/api/session/claim', {});
  assert.equal(regia.status, 200);
  assert.equal((await post(app.baseUrl, '/api/session/claim', {})).status, 409);
  const tv1 = await post(app.baseUrl, '/api/session/join-tv', {});
  const tv2 = await post(app.baseUrl, '/api/session/join-tv', {});
  assert.equal(tv1.status, 200);
  assert.equal(tv2.status, 409);
  const state = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: cookieFrom(regia)}}).then(response => response.json());
  assert.equal(state.score, 735);
});

test('regia full-match reset broadcasts a fresh game to both roles without releasing them', async t => {
  const initialState = Object.assign(createInitialState(100000), {scene: 'board', index: 4, score: 900, audioOutput: 'regia'});
  const app = await start({commandHandler: null, initialState});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);

  const reset = await post(app.baseUrl, '/api/commands', {command: 'reset-match', commandId: 'regia-reset-001'}, clients.regiaCookie);
  assert.equal(reset.status, 200);
  const regia = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.regiaCookie}}).then(response => response.json());
  const tv = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.tvCookie}}).then(response => response.json());
  assert.equal(regia.index, 0);
  assert.equal(regia.scene, 'intro');
  assert.equal(regia.score, 0);
  assert.equal(regia.audioOutput, 'tv');
  assert.equal(tv.index, 0);
  assert.equal(tv.score, 0);
  assert.equal((await fetch(app.baseUrl + '/api/session', {headers: {cookie: clients.tvCookie}})).status, 200);
  const forbidden = await post(app.baseUrl, '/api/commands', {command: 'reset-match', commandId: 'tv-reset-0001'}, clients.tvCookie);
  assert.equal(forbidden.status, 403);
});

test('TV reports audio readiness and regia receives it without changing match score', async t => {
  const app = await start({commandHandler: null, initialState: Object.assign(createInitialState(100000), {scene: 'board', score: 420})});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);
  assert.equal((await post(app.baseUrl, '/api/audio-status', {ready: true})).status, 401);
  assert.equal((await post(app.baseUrl, '/api/audio-status', {ready: 'yes'}, clients.tvCookie)).status, 400);
  const reported = await post(app.baseUrl, '/api/audio-status', {ready: true}, clients.tvCookie);
  assert.equal(reported.status, 200);
  const regia = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.regiaCookie}}).then(response => response.json());
  assert.equal(regia.tvAudioStatus.ready, true);
  assert.equal(regia.score, 420);
});

test('paired clients can fetch local WAV effects while anonymous requests are rejected', async t => {
  const app = await start();
  t.after(() => closeServer(app.server));
  const anonymous = await fetch(app.baseUrl + '/api/sfx/test.wav');
  assert.equal(anonymous.status, 401);
  const clients = await pairClients(app.baseUrl);
  const response = await fetch(app.baseUrl + '/api/sfx/test.wav', {headers: {cookie: clients.tvCookie}});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/wav');
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal((await fetch(app.baseUrl + '/api/sfx/unknown.wav', {headers: {cookie: clients.tvCookie}})).status, 404);
});

test('mutating API requests reject a foreign Origin', async t => {
  const app = await start();
  t.after(() => closeServer(app.server));
  const response = await post(app.baseUrl, '/api/session/claim', {}, null, 'http://attacker.invalid');
  assert.equal(response.status, 403);
});

test('static serving is limited to public client assets and rejects traversal', async t => {
  const app = await start();
  t.after(() => closeServer(app.server));
  const publicPaths = ['/index.html', '/board-engine.js', '/wheel-rules.js', '/client/session-client.js', '/client/board-flips.js', '/client/wheel-motion.js', '/client/tv-remote.js', '/client/game-client.js', '/diagnostic.html', '/diagnostic.js', '/tv-legacy.html', '/client/tv-legacy.js', '/client/boot.js', '/video-placeholder.html'];
  const publicSources = [];
  for (const route of publicPaths) {
    const response = await fetch(app.baseUrl + route);
    assert.equal(response.status, 200, route);
    publicSources.push(await response.text());
  }
  const index = publicSources[0];
  assert.ok(index.includes('./client/boot.js'));
  const boot = publicSources[publicPaths.indexOf('/client/boot.js')];
  assert.ok(boot.includes('./client/session-client.js'));
  assert.ok(boot.includes('./client/board-flips.js'));
  assert.ok(boot.includes('./client/wheel-motion.js'));
  assert.ok(boot.includes('./client/tv-remote.js'));
  assert.ok(boot.includes('./client/game-client.js'));
  assert.match(publicSources[publicPaths.indexOf('/video-placeholder.html')], /Video in arrivo/);
  assert.ok(!publicSources.some(source => source.includes(ROUNDS[0][2])));
  for (const forbidden of [
    '/server/game-data.js',
    '/server/projections.js',
    '/game.js',
    '/tests/server-projections.test.cjs',
    '/.git/config',
    '/%2e%2e/README.md'
  ]) assert.equal((await fetch(app.baseUrl + forbidden)).status, 404, forbidden);
});

test('default server owns the spin and broadcasts only role-specific snapshots', async t => {
  const initialState = Object.assign(createInitialState(100000), {scene: 'board'});
  const expectedSpin = {targetAngle: 1440 + 292.5, durationMs: 3000};
  const app = await start({commandHandler: null, initialState, randomSpin: () => ({index: 4, turns: 4, durationMs: 3000})});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);
  const regiaResponse = await fetch(app.baseUrl + '/api/events', {headers: {cookie: clients.regiaCookie}});
  const tvResponse = await fetch(app.baseUrl + '/api/events', {headers: {cookie: clients.tvCookie}});
  const regiaReader = regiaResponse.body.getReader();
  const tvReader = tvResponse.body.getReader();
  const [initialRegia, initialTv] = await Promise.all([nextSseSnapshot(regiaReader), nextSseSnapshot(tvReader)]);
  assert.equal(initialTv.role, 'tv');
  assert.ok(!JSON.stringify(initialTv).includes(initialRegia.round.phrase));

  const spinResponse = await post(app.baseUrl, '/api/commands', {command: 'spin', commandId: 'spin-0001'}, clients.tvCookie);
  assert.equal(spinResponse.status, 200);
  const spinAck = await spinResponse.json();
  assert.deepEqual(spinAck, {accepted: true, commandId: 'spin-0001'});
  const [updatedRegia, updatedTv] = await Promise.all([nextSseSnapshot(regiaReader), nextSseSnapshot(tvReader)]);
  assert.equal(updatedRegia.wheel.pendingValue, Rules.buildWheelSegments()[sectorAtAngle(updatedRegia.wheel.motion.targetAngle, Rules.buildWheelSegments().length)].value);
  assert.equal(updatedTv.wheel.pendingValue, updatedRegia.wheel.pendingValue);
  assert.deepEqual(updatedTv.wheel.motion, updatedRegia.wheel.motion);
  assert.equal(updatedTv.wheel.motion.durationMs, 3000);
  assert.equal(updatedTv.wheel.motion.targetAngle, expectedSpin.targetAngle);
  assert.ok(updatedTv.wheel.motion.durationMs < 12000);
  assert.ok(JSON.stringify(updatedTv.wheel.motion).length < 200);
  assert.ok(!JSON.stringify(updatedTv).includes(initialRegia.round.phrase));
  await Promise.all([regiaReader.cancel(), tvReader.cancel()]);
});

test('snapshot polling returns role-scoped state and diagnostic page is public', async t => {
  const app = await start({commandHandler: null, initialState: Object.assign(createInitialState(100000), {scene: 'board'}), storageFile: false});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);
  const tvResponse = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.tvCookie}});
  assert.equal(tvResponse.status, 200);
  const tvSnapshot = await tvResponse.json();
  assert.equal(tvSnapshot.role, 'tv');
  assert.ok(!JSON.stringify(tvSnapshot).includes(ROUNDS[0][2]));
  const regiaResponse = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.regiaCookie}});
  assert.equal((await regiaResponse.json()).round.phrase, ROUNDS[0][2]);
  assert.equal((await fetch(app.baseUrl + '/api/snapshot')).status, 401);
  const diagnostic = await fetch(app.baseUrl + '/diagnostic.html');
  assert.equal(diagnostic.status, 200);
  const diagnosticHtml = await diagnostic.text();
  assert.match(diagnosticHtml, /\.\/diagnostic\.js/);
  assert.doesNotMatch(diagnosticHtml, /<script>([\s\S]*?)<\/script>/);
  const diagnosticScript = await fetch(app.baseUrl + '/diagnostic.js');
  assert.equal(diagnosticScript.status, 200);
  assert.match(await diagnosticScript.text(), /navigator\.userAgent/);
});

test('musical audio is authenticated, round-scoped and range-streamed', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruota-audio-'));
  const audioPath = path.join(directory, 'musicale.mp3');
  fs.writeFileSync(audioPath, Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const initialState = Object.assign(createInitialState(100000), {index: 4, scene: 'board'});
  const app = await start({commandHandler: null, initialState, musicalAudioPath: audioPath, storageFile: false});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);

  const tvSnapshot = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.tvCookie}});
  assert.equal((await tvSnapshot.json()).audioAvailable, true);

  assert.equal((await fetch(app.baseUrl + '/api/musical-audio')).status, 401);
  const tvAudio = await fetch(app.baseUrl + '/api/musical-audio', {headers: {cookie: clients.tvCookie}});
  assert.equal(tvAudio.status, 200);
  assert.match(tvAudio.headers.get('content-type'), /audio\/mpeg/);
  assert.equal((await tvAudio.arrayBuffer()).byteLength, 8);
  const rangeAudio = await fetch(app.baseUrl + '/api/musical-audio', {headers: {cookie: clients.tvCookie, range: 'bytes=2-4'}});
  assert.equal(rangeAudio.status, 206);
  assert.equal(rangeAudio.headers.get('content-range'), 'bytes 2-4/8');
  assert.equal((await rangeAudio.arrayBuffer()).byteLength, 3);
  const regiaAudio = await fetch(app.baseUrl + '/api/musical-audio', {headers: {cookie: clients.regiaCookie}});
  assert.equal(regiaAudio.status, 200);
  const play = await post(app.baseUrl, '/api/commands', {command: 'audio-play', commandId: 'audio-play-0001'}, clients.regiaCookie);
  assert.equal(play.status, 200);
  const playingSnapshot = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.tvCookie}});
  assert.equal((await playingSnapshot.json()).media, 'playing');
  const stop = await post(app.baseUrl, '/api/commands', {command: 'audio-stop', commandId: 'audio-stop-0001'}, clients.regiaCookie);
  assert.equal(stop.status, 200);
  const stoppedSnapshot = await fetch(app.baseUrl + '/api/snapshot', {headers: {cookie: clients.tvCookie}});
  assert.equal((await stoppedSnapshot.json()).media, 'stopped');

  const wrongRound = await start({commandHandler: null, initialState: Object.assign(createInitialState(100000), {index: 0, scene: 'board'}), musicalAudioPath: audioPath, storageFile: false});
  t.after(() => closeServer(wrongRound.server));
  const wrongClients = await pairClients(wrongRound.baseUrl);
  assert.equal((await fetch(wrongRound.baseUrl + '/api/musical-audio', {headers: {cookie: wrongClients.tvCookie}})).status, 403);
  const missing = await start({commandHandler: null, initialState, musicalAudioPath: path.join(directory, 'missing.mp3'), storageFile: false});
  t.after(() => closeServer(missing.server));
  const missingClients = await pairClients(missing.baseUrl);
  const missingSnapshot = await fetch(missing.baseUrl + '/api/snapshot', {headers: {cookie: missingClients.tvCookie}});
  assert.equal((await missingSnapshot.json()).audioAvailable, false);
  assert.equal((await fetch(missing.baseUrl + '/api/musical-audio', {headers: {cookie: missingClients.tvCookie}})).status, 404);
});

test('final video is served only to the paired TV after the correct final solve', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruota-video-'));
  const videoPath = path.join(directory, 'finale.mp4');
  fs.writeFileSync(videoPath, Buffer.from([0, 0, 0, 24, 102, 116, 121, 112]));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const initialState = Object.assign(createInitialState(100000), {
    index: 12,
    scene: 'video',
    bonus: true,
    finalSolvedCorrect: true,
    wonderTimerInitialized: true,
    wonderStageStarted: true,
    remaining: 30000
  });
  const app = await start({commandHandler: null, initialState, finalVideoPath: videoPath, storageFile: false});
  t.after(() => closeServer(app.server));
  const clients = await pairClients(app.baseUrl);

  const tvVideo = await fetch(app.baseUrl + '/api/final-video', {headers: {cookie: clients.tvCookie}});
  assert.equal(tvVideo.status, 200);
  assert.match(tvVideo.headers.get('content-type'), /video\/mp4/);
  assert.equal((await tvVideo.arrayBuffer()).byteLength, 8);

  const regiaVideo = await fetch(app.baseUrl + '/api/final-video', {headers: {cookie: clients.regiaCookie}});
  assert.equal(regiaVideo.status, 403);

  const blockedState = Object.assign(createInitialState(100000), {index: 12, scene: 'board', bonus: true, wonderTimerInitialized: true, wonderStageStarted: true, remaining: 30000});
  const blocked = await start({commandHandler: null, initialState: blockedState, finalVideoPath: videoPath, storageFile: false});
  t.after(() => closeServer(blocked.server));
  const blockedClients = await pairClients(blocked.baseUrl);
  const blockedVideo = await fetch(blocked.baseUrl + '/api/final-video', {headers: {cookie: blockedClients.tvCookie}});
  assert.equal(blockedVideo.status, 403);
});
