/* node --test tests/lan-address.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const {getLanAddresses, selectLanAddress} = require('../server.js');

const interfaces = {
  Ethernet: [{address: '192.168.10.4', family: 'IPv4', internal: false}],
  'WireGuard Tunnel': [{address: '10.8.0.2', family: 'IPv4', internal: false}],
  'Wi-Fi': [{address: '192.168.1.23', family: 'IPv4', internal: false}],
  Loopback: [{address: '127.0.0.1', family: 'IPv4', internal: true}],
  Public: [{address: '8.8.8.8', family: 'IPv4', internal: false}],
  'IPv6 Wi-Fi': [{address: 'fe80::1', family: 'IPv6', internal: false}]
};

test('LAN selection prefers Wi-Fi over earlier VPN and Ethernet private addresses', () => {
  const selection = selectLanAddress(getLanAddresses(interfaces));

  assert.equal(selection.address, '192.168.1.23');
  assert.equal(selection.interfaceName, 'Wi-Fi');
  assert.deepEqual(selection.alternatives.map(candidate => candidate.address), ['192.168.10.4', '10.8.0.2']);
});

test('LAN candidates include only non-loopback private IPv4 addresses for explicit fallback', () => {
  assert.deepEqual(getLanAddresses(interfaces).map(candidate => candidate.address), [
    '192.168.10.4', '10.8.0.2', '192.168.1.23'
  ]);
  assert.equal(selectLanAddress(getLanAddresses({VPN: interfaces['WireGuard Tunnel'], Ethernet: interfaces.Ethernet})).address, '10.8.0.2');
});
