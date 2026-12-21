/* node --test tests/session-client.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const {createSessionClient} = require('../client/session-client.js');

test('session identification uses same-origin credentials and returns the assigned role', async () => {
  const calls = [];
  const client = createSessionClient({
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      return {ok: true, status: 200, json: async () => ({role: 'tv', tvPaired: true})};
    }
  });
  assert.deepEqual(await client.identify(), {role: 'tv', tvPaired: true});
  assert.equal(calls[0].url, '/api/session');
  assert.equal(calls[0].options.credentials, 'same-origin');
});

for (const role of ['regia', 'tv']) {
  test('role identification opens ' + role + ' without an unauthenticated probe', async () => {
    const calls = [];
    const client = createSessionClient({
      fetchImpl: async (url, options) => {
        calls.push({url, options});
        return {ok: true, status: 200, json: async () => ({role: role})};
      }
    });

    assert.deepEqual(await client.identifyOrClaim(role), {role: role});
    assert.deepEqual(calls.map(call => call.url), ['/api/session/open']);
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].options.body), {role: role});
    assert.ok(calls.every(call => call.options.credentials === 'same-origin'));
  });
}

test('automatic role claim preserves an actionable server conflict', async () => {
  const client = createSessionClient({
    fetchImpl: async url => url === '/api/session/open'
      ? {ok: false, status: 409, json: async () => ({error: 'TV già collegata'})}
      : {ok: false, status: 500, json: async () => ({error: 'Unexpected request'})}
  });

  await assert.rejects(client.identifyOrClaim('tv'), error => {
    assert.equal(error.status, 409);
    assert.equal(error.message, 'TV già collegata');
    return true;
  });
});

test('regia claim and TV join require no code', async () => {
  const calls = [];
  const client = createSessionClient({
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      return {ok: true, status: 200, json: async () => ({role: 'regia'})};
    }
  });
  await client.claimRegia();
  await client.joinTv();
  assert.deepEqual(calls.map(call => call.url), [
    '/api/session/claim', '/api/session/join-tv'
  ]);
  assert.deepEqual(calls.map(call => JSON.parse(call.options.body)), [{}, {}]);
  assert.ok(calls.every(call => call.options.credentials === 'same-origin'));
});

test('EventSource delivers role snapshots, connection status and can be closed', async () => {
  class FakeEventSource {
    constructor(url) { this.url = url; FakeEventSource.last = this; this.listeners = {}; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    close() { this.closed = true; }
  }
  const snapshots = [];
  const statuses = [];
  const client = createSessionClient({EventSourceImpl: FakeEventSource});
  const close = client.connect(value => snapshots.push(value), connected => statuses.push(connected));
  const source = FakeEventSource.last;
  assert.equal(source.url, '/api/events');
  source.onopen();
  source.listeners.snapshot({data: JSON.stringify({role: 'regia', score: 100})});
  source.onerror();
  await new Promise(resolve => setImmediate(resolve));
  close();
  assert.deepEqual(statuses, [true, false]);
  assert.deepEqual(snapshots, [{role: 'regia', score: 100}]);
  assert.equal(source.closed, true);
});

test('session-reset SSE event invokes the reset callback only once', () => {
  class FakeEventSource {
    constructor(url) { this.url = url; FakeEventSource.last = this; this.listeners = {}; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    close() { this.closed = true; }
  }
  let resets = 0;
  const client = createSessionClient({
    EventSourceImpl: FakeEventSource,
    fetchImpl: async () => ({ok: true, status: 200, json: async () => ({role: 'regia'})})
  });
  client.connect(() => {}, () => {}, () => { resets++; });
  const source = FakeEventSource.last;
  source.listeners['session-reset']({data: '{"reset":true}'});
  source.listeners['session-reset']({data: '{"reset":true}'});
  assert.equal(resets, 1);
});

test('browsers without EventSource use snapshot polling and can close it', async () => {
  const calls = [];
  let callback;
  const client = createSessionClient({
    EventSourceImpl: null,
    setIntervalImpl: fn => { callback = fn; return 17; },
    clearIntervalImpl: id => { assert.equal(id, 17); },
    fetchImpl: async url => {
      calls.push(url);
      return {ok: true, status: 200, json: async () => ({role: 'tv', score: 25})};
    }
  });
  const snapshots = [];
  const close = client.connect(snapshot => snapshots.push(snapshot), () => {});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls[0], '/api/snapshot');
  assert.equal(snapshots[0].score, 25);
  callback();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2);
  close();
});

test('polling reset response invokes reset callback instead of continuing on a stale role', async () => {
  let resets = 0;
  let cleared = false;
  let statusCalls = 0;
  const client = createSessionClient({
    EventSourceImpl: null,
    setIntervalImpl: () => 23,
    clearIntervalImpl: id => { assert.equal(id, 23); cleared = true; },
    fetchImpl: async () => ({ok: false, status: 401, json: async () => ({error: 'Session authentication required'})})
  });
  client.connect(() => assert.fail('stale session must not deliver a snapshot'), () => { statusCalls++; }, () => { resets++; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(resets, 1);
  assert.equal(statusCalls, 0);
  assert.equal(cleared, true);
});

test('commands get unique idempotency keys and non-success responses become errors', async () => {
  const calls = [];
  let id = 0;
  const client = createSessionClient({
    idFactory: () => 'command-id-' + (++id),
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      if (id === 2) return {ok: false, status: 409, json: async () => ({error: 'Spin pending'})};
      return {ok: true, status: 200, json: async () => ({accepted: true})};
    }
  });
  await client.command('spin');
  await assert.rejects(client.command('spin'), /Spin pending/);
  assert.equal(calls[0].url, '/api/commands');
  assert.deepEqual(JSON.parse(calls[0].options.body), {command: 'spin', commandId: 'command-id-1'});
  assert.deepEqual(JSON.parse(calls[1].options.body), {command: 'spin', commandId: 'command-id-2'});
});
