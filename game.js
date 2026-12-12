'use strict';
/* La Ruota della Fortuna - Speciale Ornella. MVP locale, senza server di gioco. */
const ROUNDS = [
  ["La Locanda di Samira","LA TUA TESI","CON IL MATCHA ORNELLA ARRICCHISCE UN GELATO VEGANO CON PROPRIETÀ ANTIOSSIDANTI E POCHI ZUCCHERI"],
  ["Figli delle Stelle","QUESTIONE DI LEGAMI","IL LEGAME PEPTIDICO UNISCE IL GRUPPO AMMINICO E QUELLO CARBOSSILICO DI DUE AMMINOACIDI"],
  ["Il Regno degli Animali","UN OSPITE INDESIDERATO","L'ANISAKIS È UN PARASSITA CHE SI NASCONDE NELLE CARNI DI PESCE E PUÒ CAUSARE INFEZIONI NELL'UOMO"],
  ["L'Express","TUTTO SCORRE… E SI SCALDA!","GLI SCAMBIATORI DI CALORE SONO UTILIZZATI PER RISCALDARE E RAFFREDDARE GLI ALIMENTI"],
  ["Round Musicale","IL ROSSO CHE FA BENE","IL POMODORO APPORTA LICOPENE CON PROPRIETÀ ANTIOSSIDANTI"],
  ["Il Triplete · 1","DALLA TEORIA ALLA PRATICA","IL SISTEMA HACCP IDENTIFICA I PERICOLI LUNGO LA FILIERA ALIMENTARE"],
  ["Il Triplete · 2","DALLA TEORIA ALLA PRATICA","IL CONTROLLO DELLA TEMPERATURA LIMITA LA CRESCITA DEI MICRORGANISMI"],
  ["Il Triplete · Superfast","DALLA TEORIA ALLA PRATICA","LA TRACCIABILITÀ CONSENTE DI RICOSTRUIRE IL PERCORSO DI UN ALIMENTO"],
  ["CruciRuota","CONSERVARE È UN'ARTE","PASTORIZZAZIONE STERILIZZAZIONE REFRIGERAZIONE CONGELAMENTO ESSICCAZIONE FERMENTAZIONE"],
  ["L'Ultimo Round","IL BELLO DEVE ANCORA VENIRE","ORNELLA HA CONQUISTATO LA SUA LAUREA E ORA INIZIA UNA NUOVA AVVENTURA"],
  ["Meraviglie · 1","LA RICETTA DEI SOGNI","TU HAI LA STOFFA PER COMPIERE GRANDI IMPRESE"],
  ["Meraviglie · 2","LA RICETTA DEI SOGNI","L'AVVENTURA È LÀ FUORI!"],
  ["Meraviglie · 3","LA RICETTA DEI SOGNI","MA VOI NON AVETE MAI AVUTO UN SOGNO?!"]
];
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const VOWELS = "AEIOU";
const KEY = "ruota-ornella-state-v2";
const norm = ch => ch.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
const isLetter = ch => ALPHABET.includes(norm(ch));
const escapeHtml = str => String(str).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const initialState = () => ({index:0,scene:"intro",letters:[],solved:false,score:0,remaining:45000,deadline:0,bonus:false,angle:0,sector:"",message:""});
let state = initialState();
try { const stored=JSON.parse(localStorage.getItem(KEY)||"null"); if(stored && typeof stored.index==="number" && stored.index>=0 && stored.index<ROUNDS.length) state={...state,...stored}; } catch {}
const undoStack = [];
let audio = new Audio();
let mobileRoundsOpen = false;
let lastSync = Date.now();
let lastRenderedScene = "";
const hasCrossDeviceSync = false; // Requires a trusted backend; BroadcastChannel is same-device only.
const app = document.getElementById("app");
const channel = typeof BroadcastChannel!=="undefined" ? new BroadcastChannel(KEY) : null;
function remaining(){ return Math.max(0,state.deadline ? state.deadline-Date.now() : state.remaining); }
function format(ms){const secs=Math.ceil(ms/1000);return String(Math.floor(secs/60)).padStart(2,"0")+":"+String(secs%60).padStart(2,"0");}
function save(){
  localStorage.setItem(KEY,JSON.stringify(state));
  lastSync = Date.now();
  if(channel) channel.postMessage(state);
  render();
}
function edit(fn){undoStack.push(structuredClone(state));if(undoStack.length>40)undoStack.shift();fn();save();}
function undo(){if(!undoStack.length)return;state=undoStack.pop();save();}
if(channel) channel.onmessage=event=>{if(event.data&&typeof event.data.index==="number"){state=event.data;lastSync=Date.now();render();}};
window.addEventListener("storage",event=>{if(event.key===KEY&&event.newValue){try{state=JSON.parse(event.newValue);lastSync=Date.now();render();}catch{}}});
function select(index){
  mobileRoundsOpen=false;
  if(index<0||index>=ROUNDS.length)return;
  edit(()=>{
    const sharedBonus=state.bonus && state.index>=10 && index>=10;
    state.index=index;state.scene="board";state.letters=[];state.solved=false;state.message="";
    if(!sharedBonus){state.deadline=0;state.remaining=index>=10?50000:45000;}
  });
}
function scene(next){edit(()=>{state.scene=next;state.remaining=remaining();state.deadline=0;});}
function next(){
  if(state.scene==="congrats"){scene("bonus");return;}
  if(state.index===9){scene("congrats");return;}
  if(state.index===12){scene("video");return;}
  if(state.scene==="bonus"){select(10);return;}
  select(state.index+1);
}
function startBonus(){
  if(!confirm("Avviare il segmento sorpresa? Non mostrare la regia a Ornella."))return;
  edit(()=>{state.bonus=true;state.scene="bonus";state.index=10;state.letters=[];state.solved=false;state.remaining=50000;state.deadline=0;});
}
function guess(letter){
  if(state.scene!=="board"||state.solved||state.letters.includes(letter)||!ALPHABET.includes(letter))return;
  if(state.index===11)return; // Secondo tabellone bonus: solo prime/ultime lettere.
  const vowels=state.letters.filter(c=>VOWELS.includes(c)).length;
  const consonants=state.letters.length-vowels;
  if(state.index===10 && (VOWELS.includes(letter)?vowels>=1:consonants>=5))return;
  if(state.index===12 && VOWELS.includes(letter) && vowels>=1)return;
  edit(()=>{
    state.letters.push(letter);
    const count=[...ROUNDS[state.index][2]].filter(c=>norm(c)===letter).length;
    state.message=count ? letter+": "+count+" occorrenze" : letter+": non presente";
  });
}
function toggleTimer(){
  edit(()=>{
    if(state.deadline){state.remaining=remaining();state.deadline=0;}
    else if(state.remaining>0)state.deadline=Date.now()+state.remaining;
  });
}
function setTimer(){
  const raw=prompt("Durata in secondi",String(Math.ceil(remaining()/1000)));
  if(raw===null)return;
  const sec=Number(raw);
  if(!Number.isFinite(sec)||sec<0||sec>3600)return;
  edit(()=>{state.remaining=Math.round(sec*1000);state.deadline=0;});
}
function setScore(){
  const raw=prompt("Punteggio di Ornella",String(state.score));
  if(raw===null)return;
  const score=Number(raw);
  if(!Number.isFinite(score))return;
  edit(()=>{state.score=Math.round(score);});
}
function spin(){
  const segments=state.index===1?["100","200","300","500","Giove","Saturno","Passa","Bancarotta"]:["100","200","300","500","100","200","Passa","Bancarotta"];
  const index=Math.floor(Math.random()*segments.length);
  edit(()=>{
    state.angle+=1440+(360-(state.angle%360)+360-(index*45+22.5))%360;
    state.sector=segments[index];
    if(state.sector==="Giove")state.score*=2;
    if(state.sector==="Saturno")state.score=Math.floor(state.score/2);
    if(state.sector==="Bancarotta")state.score=0;
  });
}
function panic(){
  audio.pause();
  edit(()=>{state.remaining=remaining();state.deadline=0;state.scene="neutral";});
}
function resetBoard(){
  if(confirm("Resettare il tabellone?"))select(state.index);
}
function tile(ch,visible){
  const open= !isLetter(ch)||state.solved||visible||state.letters.includes(norm(ch));
  return '<span class="tile'+(open?' open':'')+'">'+(open?escapeHtml(ch):"")+'</span>';
}
function board(){
  // Stateless renderer: presentation is decoupled from storage and the control room.
  if(!window.RuotaBoard)throw Error("board-engine.js is required before game.js");
  return window.RuotaBoard.render(ROUNDS[state.index][2],{
    letters:state.letters,
    solved:state.solved,
    mode:state.index===11?"edges":"normal"
  });
}
function crossword(){
  const cells=new Map(),placed=[];
  function put(word,x,y,vertical){
    for(let i=0;i<word.length;i++)cells.set((x+(vertical?0:i))+","+(y+(vertical?i:0)),word[i]);
    placed.push({word,x,y,vertical});
  }
  const words=ROUNDS[8][2].split(" ");
  put(words[0],0,0,false);
  for(const word of words.slice(1)){
    let choice=null;
    for(const parent of placed){
      const vertical=!parent.vertical;
      for(let i=0;i<word.length;i++)for(let j=0;j<parent.word.length;j++){
        if(word[i]!==parent.word[j])continue;
        const x=parent.x+(parent.vertical?0:j)-(vertical?0:i);
        const y=parent.y+(parent.vertical?j:0)-(vertical?i:0);
        let valid=true,overlap=0;
        for(let k=0;k<word.length;k++){
          const xx=x+(vertical?0:k),yy=y+(vertical?k:0);
          const at=cells.get(xx+","+yy);
          if(at && at!==word[k])valid=false;
          if(at)overlap++;
          if(!at && (cells.has((xx+(vertical?1:0))+","+(yy+(vertical?0:1)))||cells.has((xx-(vertical?1:0))+","+(yy-(vertical?0:1)))))valid=false;
        }
        if(cells.has((x-(vertical?0:1))+","+(y-(vertical?1:0)))||cells.has((x+(vertical?0:word.length))+","+(y+(vertical?word.length:0))))valid=false;
        const score=Math.abs(x)+Math.abs(y);
        if(valid&&overlap===1&&(!choice||score<choice.score))choice={x,y,vertical,score};
      }
    }
    if(choice)put(word,choice.x,choice.y,choice.vertical);
  }
  const coords=[...cells.keys()].map(k=>k.split(",").map(Number));
  const minX=Math.min(...coords.map(p=>p[0])),maxX=Math.max(...coords.map(p=>p[0]));
  const minY=Math.min(...coords.map(p=>p[1])),maxY=Math.max(...coords.map(p=>p[1]));
  let markup="";
  for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
    const ch=cells.get(x+","+y);
    markup+=ch?tile(ch,false):'<span class="tile empty"></span>';
  }
  return '<div class="board"><div class="cross" style="grid-template-columns:repeat('+(maxX-minX+1)+',auto)">'+markup+'</div></div>';
}
function stage(){
  let content="";
  const sceneKey=state.scene+":"+state.index;
  const entering=sceneKey!==lastRenderedScene;
  lastRenderedScene=sceneKey;
  switch(state.scene){
    case "intro":content="<h1>LA RUOTA DELLA FORTUNA</h1><h2>SPECIALE LAUREA ORNELLA</h2>";break;
    case "congrats":content="<h1>COMPLIMENTI DOTTORESSA!</h1><h2>ORNELLA, DOTTORESSA IN TECNOLOGIE ALIMENTARI!</h2>";break;
    case "bonus":content="<h1>LA RUOTA DELLE MERAVIGLIE</h1><h2>LA RICETTA DEI SOGNI</h2>";break;
    case "reveal":content="<h2>IL TUO SOGNO TI ASPETTA</h2><h1>DISNEYLAND PARIS!</h1><h2>PREPARATI A PARTIRE!</h2>";break;
    case "neutral":case "video":content="";break;
    default:{
      const round=ROUNDS[state.index];
      const instruction=state.index===10?"5 CONSONANTI + 1 VOCALE":state.index===11?"PRIMA E ULTIMA LETTERA":state.index===12?"CONSONANTI LIBERE + 1 VOCALE":state.index===8?"Pronuncia le parole senza usare la congiunzione E":"ORNELLA";
      content="<h1>"+escapeHtml(round[0])+"</h1><h2>"+escapeHtml(round[1])+"</h2>"+(state.index===8?crossword():board())+'<p>'+instruction+' · <span class="time">'+format(remaining())+"</span></p>";
    }
  }
  const roundClass=state.scene==="board"?" stage--round-"+state.index:"";
  return '<section class="stage stage--'+escapeHtml(state.scene)+roundClass+(entering?" stage-enter":"")+'">'+content+"</section>";
}
function button(label,action,style=""){
  return '<button type="button" class="'+style+'" data-action="'+action+'">'+escapeHtml(label)+"</button>";
}
function render(){
  const mode=location.hash.slice(1)||"home";
  if(mode==="tv"){
    app.id="tv";app.innerHTML=stage()+'<button class="tv-exit" data-action="exit-tv" aria-label="Esci dallo schermo TV">Esci</button>';return;
  }
  app.id="app";
  if(mode==="home"){
    app.innerHTML='<main class="home-shell"><header class="home-header"><span class="home-seal">RUOTA / SPECIALE ORNELLA</span><span class="home-confidential">Edizione riservata</span></header><section class="home-content" aria-labelledby="home-title"><p class="eyebrow">Tecnologie Alimentari · Università di Firenze</p><h1 id="home-title">LA RUOTA<br><span>DELLA FORTUNA</span></h1><p class="home-subtitle">Una puntata speciale per Ornella</p><p class="home-context">La festa di laurea diventa una serata da quiz.</p><div class="home-actions"><button class="home-card home-card--primary" data-action="open-regia"><span class="home-number" aria-hidden="true">01</span><span class="home-card-copy"><strong>Apri la regia</strong><small>Prepara e conduci la partita</small></span><span class="home-arrow" aria-hidden="true">→</span></button><button class="home-card" data-action="open-tv"><span class="home-number" aria-hidden="true">02</span><span class="home-card-copy"><strong>Apri lo schermo TV</strong><small>Mostra il tabellone sul display</small></span><span class="home-arrow" aria-hidden="true">→</span></button></div></section><footer class="home-footer"><span>Regia e TV si sincronizzano su questo dispositivo.</span><span>Progetto privato · Non condividere prima della festa</span></footer></main>';
    return;
  }
  const rounds=ROUNDS.slice(0,state.bonus?13:10);
  const syncLabel=hasCrossDeviceSync?"Online":"Solo stesso dispositivo";
  const currentRound=ROUNDS[state.index][0];
  app.innerHTML='<header>RUOTA / SPECIALE ORNELLA <span class="top-controls">'+button("Apri TV","open-tv")+" "+button("PANIC","panic","danger")+'</span></header>'+
    '<div class="statusbar"><span class="chip">'+escapeHtml(syncLabel)+'</span><span>Manche: '+escapeHtml(currentRound)+'</span><span>Ornella: '+state.score+' punti · '+format(remaining())+'</span></div>'+
    '<main class="layout"><nav class="panel"><div class="rounds-heading"><h3>SCALETTA</h3>'+button(mobileRoundsOpen?"Chiudi":"Cambia manche","toggle-rounds")+'</div><div class="round-list '+(mobileRoundsOpen?"expanded":"")+'">'+rounds.map((r,i)=>button(r[0],"select:"+i,i===state.index?"active":"")).join("")+button("Sigla","scene:intro")+button("Finto finale","scene:congrats")+button("Bonus riservato","bonus","gold")+'</div><div class="round-info">'+escapeHtml(currentRound)+'</div></nav>'+
    '<section><div class="panel">'+stage()+'</div><div class="panel"><h3>TASTIERA / LETTERE</h3><p class="keyhelp">Tocca una lettera: verrà mostrata in tutte le caselle corrispondenti.</p><div class="keys">'+[...ALPHABET].map(c=>button(c,"letter:"+c,state.letters.includes(c)?"used":"")).join("")+'</div><p class="muted">SOLUZIONE RISERVATA · SOLO REGIA</p><p>'+escapeHtml(ROUNDS[state.index][2])+'</p><p class="status" role="status">'+escapeHtml(state.message)+'</p><div class="toolbar">'+button("Annulla","undo")+button("Reset","reset")+button("Soluzione","solve","gold")+button("Avanti","next","gold")+'</div></div></section>'+
    '<aside class="right"><div class="panel"><h3>TIMER</h3><div class="clock time">'+format(remaining())+'</div><div class="actions">'+button(state.deadline?"Pausa":"Avvia","timer")+button("Imposta","set-timer")+'</div></div>'+
    '<div class="panel wheelbox"><h3>RUOTA / PUNTEGGIO</h3><div class="wheel" style="transform:rotate('+state.angle+'deg)"></div><p>'+escapeHtml(state.sector||"Pronta")+'</p>'+button("Gira","spin")+'<p>Ornella: '+state.score+'</p>'+button("Correggi","score")+'</div>'+
    '<div class="panel"><h3>MEDIA</h3><label class="muted">Carica audio locale<input id="audio-file" type="file" accept="audio/*"></label><div class="actions">'+button("Play","audio-play")+button("Stop","audio-stop")+'</div>'+(state.bonus?'<div class="actions">'+button("Schermo nero","scene:video")+button("Rivela regalo","scene:reveal","gold")+'</div>':"")+'</div></aside></main>';
}
document.addEventListener("click",event=>{
  const target=event.target.closest("[data-action]");
  if(!target)return;
  const action=target.dataset.action;
  if(action==="toggle-rounds"){mobileRoundsOpen=!mobileRoundsOpen;render();}
  else if(action==="exit-tv"){location.hash="regia";}
  else if(action==="open-regia"){location.hash="regia";render();}
  else if(action==="open-tv")window.open(location.pathname+location.search+"#tv","ruota-tv");
  else if(action.startsWith("select:"))select(Number(action.split(":")[1]));
  else if(action.startsWith("letter:"))guess(action.split(":")[1]);
  else if(action.startsWith("scene:"))scene(action.split(":")[1]);
  else if(action==="panic")panic();
  else if(action==="bonus")startBonus();
  else if(action==="undo")undo();
  else if(action==="reset")resetBoard();
  else if(action==="solve"){if(confirm("Rivelare tutta la soluzione sul televisore?"))edit(()=>state.solved=true);}
  else if(action==="next"){if(state.index>=9 && !confirm("Confermi il passaggio? Potrebbe attivare la sorpresa."))return;next();}
  else if(action==="timer")toggleTimer();
  else if(action==="set-timer")setTimer();
  else if(action==="spin")spin();
  else if(action==="score")setScore();
  else if(action==="audio-play")audio.play().catch(()=>{});
  else if(action==="audio-stop"){audio.pause();audio.currentTime=0;}
});
document.addEventListener("change",event=>{
  if(event.target.id==="audio-file" && event.target.files[0]){
    audio.pause();audio.src=URL.createObjectURL(event.target.files[0]);
  }
});
window.addEventListener("hashchange",render);
setInterval(()=>{
  document.querySelectorAll(".time").forEach(el=>el.textContent=format(remaining()));
},150);
render();
