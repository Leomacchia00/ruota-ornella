/* Pure and portable board layout: no DOM, no storage and no network. */
(function (root) {
  "use strict";
  const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  function normalize(char) {
    return String(char).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  }
  function isLetter(char) {
    return ABC.includes(normalize(char));
  }
  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }
  /**
   * Balanced dynamic-programming line wrapping. Each word stays intact.
   * Word gaps count as 1.5 cells. When a single word exceeds maxUnits,
   * that line is allowed to be longer so the word is never split.
   */
  function layout(phrase, maxUnits) {
    const words = String(phrase).trim().split(/\s+/).filter(Boolean);
    const limit = Number.isFinite(maxUnits) && maxUnits >= 8 ? maxUnits : 23;
    if (!words.length) return { lines: [], columns: 0, rows: 0 };
    const dp = new Array(words.length + 1).fill(Infinity);
    const ends = new Array(words.length);
    dp[words.length] = 0;
    for (let i = words.length - 1; i >= 0; i--) {
      let chars = 0;
      for (let j = i; j < words.length; j++) {
        chars += Array.from(words[j]).length;
        const units = chars + (j - i) * 1.5;
        if (units > limit && j > i) break;
        // A little more penalty for short single-word lines.
        const slack = Math.max(0, limit - units);
        const penalty = j === words.length - 1 ? slack * slack * .22 : slack * slack;
        const total = penalty + dp[j + 1];
        if (total < dp[i]) { dp[i] = total; ends[i] = j + 1; }
      }
    }
    const lines = [];
    for (let i = 0; i < words.length;) {
      const end = ends[i] || i + 1;
      lines.push(words.slice(i, end));
      i = end;
    }
    const columns = Math.max(...lines.map(line =>
      line.reduce((n, word) => n + Array.from(word).length, 0) + (line.length - 1) * 1.5
    ));
    return { lines: lines, columns: columns, rows: lines.length };
  }
  function isVisible(char, index, length, opts) {
    if (!isLetter(char)) return true;
    if (opts.solved) return true;
    if (opts.mode === "edges") return index === 0 || index === length - 1;
    return (opts.letters || []).map(normalize).includes(normalize(char));
  }
  function render(phrase, options) {
    const opts = options || {};
    const data = layout(phrase, opts.maxUnits);
    const flipIndexes = new Set((Array.isArray(opts.flipIndexes) ? opts.flipIndexes : []).map(Number).filter(Number.isInteger));
    const flipTogether = Boolean(opts.flipTogether);
    const flipOrder = new Map(Array.from(flipIndexes)
      .sort((a, b) => opts.flipDirection === 'rtl' ? b - a : a - b)
      .map((cellIndex, order) => [cellIndex, order]));
    let letterCellIndex = 0;
    const words = data.lines.map(function (line) {
      return '<div class="line">' + line.map(function (word) {
        const chars = Array.from(word);
        return '<div class="word">' + chars.map(function (char, index) {
          const visible = isVisible(char, index, chars.length, opts);
          const isPunctuation = !isLetter(char);
          const cellIndex = isPunctuation ? null : letterCellIndex++;
          const flip = cellIndex !== null && visible && flipIndexes.has(cellIndex);
          return '<span class="tile' + (visible ? ' open' : '') + (isPunctuation ? ' tile--punct' : '') + (flip ? ' tile--flip' : '') +
            '" aria-label="' + (visible ? escapeHtml(char) : 'lettera nascosta') + '"' +
            (flip ? ' style="--flip-delay:' + (flipTogether ? 0 : flipOrder.get(cellIndex) * 600) + 'ms"' : '') + '>' +
            (visible ? escapeHtml(char) : '') + '</span>';
        }).join('') + '</div>';
      }).join('') + '</div>';
    }).join('');
    return '<div class="board board--puzzle" style="--board-columns:' + data.columns +
      ';--board-rows:' + data.rows + '" aria-label="Tabellone con ' + data.rows + ' righe">' +
      lights() + words + '</div>';
  }
  function lights(count) {
    const total = count || 32;
    const perSide = total / 4;
    let html = '';
    for (let i = 0; i < total; i++) {
      const side = Math.floor(i / perSide);
      const offset = ((i % perSide) + 0.5) / perSide * 100;
      let left = offset;
      let top = 0;
      if (side === 1) { left = 100; top = offset; }
      if (side === 2) { left = 100 - offset; top = 100; }
      if (side === 3) { left = 0; top = 100 - offset; }
      html += '<span class="board-light" aria-hidden="true" style="left:' + left.toFixed(2) + '%;top:' + top.toFixed(2) + '%;--light-index:' + i + '"></span>';
    }
    return html;
  }

  root.RuotaBoard = Object.freeze({ normalize: normalize, layout: layout, isVisible: isVisible, render: render, lights: lights });
})(typeof window !== "undefined" ? window : globalThis);
