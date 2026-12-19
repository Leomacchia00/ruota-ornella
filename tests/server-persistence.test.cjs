/* node --test tests/server-persistence.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createPersistence, defaultStatePath} = require('../server/persistence.js');

test('session state is atomically written and recovered from the private store', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruota-state-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const file = path.join(directory, 'session.json');
  const store = createPersistence(file);
  const state = {index: 3, score: 1250, letters: ['A', 'E'], secret: 'host-only'};
  assert.equal(store.load(), null);
  store.save(state);
  assert.deepEqual(store.load(), state);
  assert.deepEqual(fs.readdirSync(directory), ['session.json']);
});

test('malformed and unsupported session files fail closed', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruota-state-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const file = path.join(directory, 'session.json');
  fs.writeFileSync(file, '{not-json');
  assert.throws(() => createPersistence(file).load(), /invalid|JSON/i);
  fs.writeFileSync(file, JSON.stringify({version: 99, state: {index: 0}}));
  assert.throws(() => createPersistence(file).load(), /version/i);
  fs.writeFileSync(file, JSON.stringify({version: 1, state: null}));
  assert.throws(() => createPersistence(file).load(), /state/i);
});

test('default recovery file lives outside the served project tree', () => {
  const target = defaultStatePath();
  const projectRoot = path.resolve(__dirname, '..');
  assert.ok(!target.toLowerCase().startsWith((projectRoot + path.sep).toLowerCase()));
  assert.equal(path.basename(target), 'session.json');
});
