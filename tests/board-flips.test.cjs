/* node --test tests/board-flips.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const {sequenceNewCells} = require('../client/board-flips.js');

test('newly revealed cells animate left-to-right, then right-to-left on the next call', () => {
  const first = sequenceNewCells([0, 1, 2, 3], [0, 1, 2, 3, 5, 7], 'rtl');
  assert.equal(first.direction, 'ltr');
  assert.deepEqual(first.cellIndexes, [5, 7]);

  const second = sequenceNewCells([0, 1, 2, 3, 5, 7], [0, 1, 2, 3, 5, 7, 8, 10], first.direction);
  assert.equal(second.direction, 'rtl');
  assert.deepEqual(second.cellIndexes, [10, 8]);
});

test('snapshot updates with no newly visible cell do not restart flip order', () => {
  const result = sequenceNewCells([0, 2, 4], [0, 2, 4], 'ltr');
  assert.equal(result.direction, 'ltr');
  assert.deepEqual(result.cellIndexes, []);
});

test('newly revealed indexes are deduplicated and invalid indexes are ignored', () => {
  const result = sequenceNewCells([0, 1], [1, 2, 2, -1, 1.5, '3'], 'rtl');
  assert.equal(result.direction, 'ltr');
  assert.deepEqual(result.cellIndexes, [2]);
});

test('a solved board suppresses all remaining flip work', () => {
  const result = sequenceNewCells([0, 1], [0, 1, 2, 3, 4], 'rtl', true);
  assert.equal(result.direction, 'rtl');
  assert.deepEqual(result.cellIndexes, []);
});

test('together mode returns every new cell in reading order for a single synchronized flip', () => {
  const reveal = sequenceNewCells([0, 1], [0, 1, 2, 3, 4], 'rtl', true, {together: true});
  assert.equal(reveal.together, true);
  assert.deepEqual(reveal.cellIndexes, [2, 3, 4]);

  const start = sequenceNewCells([], [5, 3, 8], 'ltr', false, {together: true});
  assert.equal(start.together, true);
  assert.deepEqual(start.cellIndexes, [3, 5, 8]);
});
