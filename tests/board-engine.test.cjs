/* node --test tests/board-engine.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../board-engine.js');
const board = globalThis.RuotaBoard;
const source = fs.readFileSync(path.join(__dirname, '../game.js'),'utf8');
const match = source.match(/const ROUNDS = (\[[\s\S]*?\]);\s*const ALPHABET/);
assert.ok(match, 'Canonical round data must be present in game.js');
const ROUNDS = Function('return (' + match[1] + ')')();
test('all 13 round phrases wrap without splitting, dropping or reordering words', ()=>{
  assert.equal(ROUNDS.length,13);
  ROUNDS.forEach(([name,,phrase])=>{
    const rendered=board.layout(phrase,23);
    assert.equal(rendered.lines.map(row=>row.join(' ')).join(' '),phrase, name);
    assert.ok(rendered.rows>0&&rendered.rows<=12,name);
    for(const row of rendered.lines){
      const size=row.reduce((n,w)=>n+Array.from(w).length,0)+(row.length-1)*1.5;
      assert.ok(size<=23 || row.length===1,name+': row too long');
    }
  });
});
test('accented letters match the unaccented guess', ()=>{
  assert.equal(board.normalize('È'),'E');
  assert.equal(board.normalize('À'),'A');
  assert.equal(board.isVisible('È',0,1,{letters:['E']}),true);
  assert.equal(board.isVisible('È',0,1,{letters:[]}),false);
});
test('second Disney board starts with first and last letters only',()=>{
  const text=board.render("L'AVVENTURA È LÀ FUORI!",{mode:'edges',letters:[]});
  assert.ok(text.includes('>L</span>'));
  assert.ok(text.includes('>!</span>'));
  assert.ok(text.includes('lettera nascosta'));
});
test('markup is escaped and initial board does not expose hidden letters as text',()=>{
  const html=board.render('CASA & <CIAO>',{letters:[]});
  assert.ok(html.includes('&amp;'));
  assert.ok(html.includes('&lt;'));
  assert.ok(!html.includes('>C</span>'));
  assert.ok(html.includes('lettera nascosta'));
});
test('revealing a chosen letter works for each matching occurrence',()=>{
  const html=board.render('MAMMA',{letters:['M']});
  assert.equal((html.match(/>M<\/span>/g)||[]).length,3);
  assert.equal((html.match(/lettera nascosta/g)||[]).length,2);
});
test('layout handles single long words without inserting line breaks inside a word',()=>{
  const r=board.layout('PASTORIZZAZIONE STERILIZZAZIONE',8);
  assert.equal(r.lines.length,2);
  assert.deepEqual(r.lines,[['PASTORIZZAZIONE'],['STERILIZZAZIONE']]);
});
