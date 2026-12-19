/* node --test tests/board-engine.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
require('../board-engine.js');
const board = globalThis.RuotaBoard;
const {ROUNDS} = require('../server/game-data.js');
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
test('empty phrases produce an empty zero-sized layout',()=>{
  assert.deepEqual(board.layout(' \n\t ',23),{lines:[],columns:0,rows:0});
});
test('invalid widths use the default board width',()=>{
  const expected=board.layout('UNA FRASE DI PROVA',23);
  for(const width of [undefined,NaN,Infinity,7,0,-1]){
    assert.deepEqual(board.layout('UNA FRASE DI PROVA',width),expected);
  }
});
test('solved boards reveal every letter and escape visible aria labels',()=>{
  const html=board.render('È & <CIAO>',{solved:true});
  assert.ok(html.includes('aria-label="È"'));
  assert.ok(html.includes('aria-label="&amp;"'));
  assert.ok(html.includes('>&lt;</span>'));
  assert.ok(html.includes('&gt;</span>'));
  assert.ok(!html.includes('lettera nascosta'));
});
test('only newly revealed cells receive sequential 600ms flips in the requested direction',()=>{
  const html=board.render('MAMMA',{letters:['M'],flipIndexes:[0,2,3],flipDirection:'rtl'});
  assert.equal((html.match(/tile--flip/g)||[]).length,3);
  assert.deepEqual([...html.matchAll(/--flip-delay:(\d+)ms/g)].map(match=>Number(match[1])),[1200,600,0]);
  const withoutFlip=board.render('MAMMA',{letters:['M']});
  assert.ok(!withoutFlip.includes('tile--flip'));
});
test('edge mode reveals only first and last letters in each word',()=>{
  const html=board.render('CASA È BELLA',{mode:'edges',letters:[]});
  const tiles=[...html.matchAll(/<span class="tile([^\"]*)" aria-label="([^\"]*)">([^<]*)<\/span>/g)];
  const letters=tiles.filter(([,classes])=>!classes.includes('tile--punct'));
  assert.deepEqual(letters.map(([,classes,,text])=>[classes.includes(' open'),text]),[
    [true,'C'],[false,''],[false,''],[true,'A'],
    [true,'È'],
    [true,'B'],[false,''],[false,''],[false,''],[true,'A']
  ]);
});
