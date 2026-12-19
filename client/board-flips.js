'use strict';

(function (root) {
  function sortCells(cellIndexes, direction) {
    return cellIndexes.slice().sort((a, b) => direction === 'rtl' ? b - a : a - b);
  }

  function sequenceNewCells(previousIndexes, currentIndexes, previousDirection, solved, options) {
    const opts = options || {};
    const direction = previousDirection === 'ltr' ? 'ltr' : 'rtl';
    if (solved && !opts.together) return {direction: direction, cellIndexes: [], together: false};
    const previous = new Set((Array.isArray(previousIndexes) ? previousIndexes : [])
      .filter(index => Number.isInteger(index) && index >= 0));
    const current = new Set((Array.isArray(currentIndexes) ? currentIndexes : [])
      .filter(index => Number.isInteger(index) && index >= 0));
    const newlyVisible = Array.from(current).filter(index => !previous.has(index));
    if (!newlyVisible.length) return {direction: direction, cellIndexes: [], together: Boolean(opts.together)};
    const nextDirection = direction === 'ltr' ? 'rtl' : 'ltr';
    const ordered = opts.together
      ? newlyVisible.sort((a, b) => a - b)
      : sortCells(newlyVisible, nextDirection);
    return {direction: nextDirection, cellIndexes: ordered, together: Boolean(opts.together)};
  }

  const api = Object.freeze({sequenceNewCells: sequenceNewCells});
  root.RuotaBoardFlips = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
