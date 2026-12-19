'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const STATE_VERSION = 1;

function defaultStatePath() {
  const base = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'))
    : (process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'));
  return path.join(base, 'RuotaOrnella', 'session.json');
}

function createPersistence(filePath = defaultStatePath()) {
  const target = path.resolve(filePath);

  function load() {
    let contents;
    try { contents = fs.readFileSync(target, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }

    let envelope;
    try { envelope = JSON.parse(contents); }
    catch { throw new Error('Saved match state contains invalid JSON'); }
    if (!envelope || envelope.version !== STATE_VERSION) throw new Error('Unsupported saved match state version');
    if (!envelope.state || typeof envelope.state !== 'object' || Array.isArray(envelope.state)) {
      throw new Error('Saved match state is invalid');
    }
    return envelope.state;
  }

  function save(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new TypeError('Match state must be an object');
    const directory = path.dirname(target);
    fs.mkdirSync(directory, {recursive: true, mode: 0o700});
    const temporary = target + '.' + process.pid + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify({version: STATE_VERSION, state: state}), {encoding: 'utf8', flag: 'wx', mode: 0o600});
      fs.renameSync(temporary, target);
    } finally {
      try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }

  return Object.freeze({load: load, save: save, filePath: target});
}

module.exports = Object.freeze({STATE_VERSION: STATE_VERSION, defaultStatePath: defaultStatePath, createPersistence: createPersistence});
