'use strict';

// Canonical puzzle answers belong to the host process, never the TV client bundle.
const ROUNDS = Object.freeze([
  Object.freeze(["La Locanda di Samira","LA TUA TESI","CON IL MATCHA ORNELLA ARRICCHISCE UN GELATO VEGANO CON PROPRIETÀ ANTIOSSIDANTI E POCHI ZUCCHERI"]),
  Object.freeze(["Figli delle Stelle","QUESTIONE DI LEGAMI","IL LEGAME PEPTIDICO UNISCE IL GRUPPO AMMINICO E QUELLO CARBOSSILICO DI DUE AMMINOACIDI"]),
  Object.freeze(["Il Regno degli Animali","UN OSPITE INDESIDERATO","L'ANISAKIS È UN PARASSITA CHE SI NASCONDE NELLE CARNI DI PESCE E PUÒ CAUSARE INFEZIONI NELL'UOMO"]),
  Object.freeze(["L'Express","TUTTO SCORRE… E SI SCALDA!","GLI SCAMBIATORI DI CALORE SONO UTILIZZATI PER RISCALDARE E RAFFREDDARE GLI ALIMENTI"]),
  Object.freeze(["Round Musicale","IL ROSSO CHE FA BENE","IL POMODORO APPORTA LICOPENE CON PROPRIETÀ ANTIOSSIDANTI"]),
  Object.freeze(["Il Triplete · 1","DALLA TEORIA ALLA PRATICA","IL SISTEMA HACCP IDENTIFICA I PERICOLI LUNGO LA FILIERA ALIMENTARE"]),
  Object.freeze(["Il Triplete · 2","DALLA TEORIA ALLA PRATICA","IL CONTROLLO DELLA TEMPERATURA LIMITA LA CRESCITA DEI MICRORGANISMI"]),
  Object.freeze(["Il Triplete · Superfast","DALLA TEORIA ALLA PRATICA","LA TRACCIABILITÀ CONSENTE DI RICOSTRUIRE IL PERCORSO DI UN ALIMENTO"]),
  Object.freeze(["CruciRuota","CONSERVARE È UN'ARTE","PASTORIZZAZIONE STERILIZZAZIONE REFRIGERAZIONE CONGELAMENTO ESSICCAZIONE FERMENTAZIONE"]),
  Object.freeze(["L'Ultimo Round","IL BELLO DEVE ANCORA VENIRE","ORNELLA HA CONQUISTATO LA SUA LAUREA E ORA INIZIA UNA NUOVA AVVENTURA"]),
  Object.freeze(["Meraviglie · 1","LA RICETTA DEI SOGNI","TU HAI LA STOFFA PER COMPIERE GRANDI IMPRESE"]),
  Object.freeze(["Meraviglie · 2","LA RICETTA DEI SOGNI","VERSO L'INFINITO E OLTRE!"]),
  Object.freeze(["Meraviglie · 3","LA RICETTA DEI SOGNI","MA VOI NON AVETE MAI AVUTO UN SOGNO?!"])
]);
const REVEAL_TEXT = 'DISNEYLAND PARIS!';

function getRound(index) {
  if (!Number.isInteger(index) || index < 0 || index >= ROUNDS.length) return null;
  const [title, hint, phrase] = ROUNDS[index];
  return Object.freeze({index: index, title: title, hint: hint, phrase: phrase});
}

function listRoundSummaries() {
  return ROUNDS.map(function (round, index) {
    return Object.freeze({index: index, title: round[0], hint: round[1]});
  });
}

module.exports = Object.freeze({ROUNDS: ROUNDS, REVEAL_TEXT: REVEAL_TEXT, getRound: getRound, listRoundSummaries: listRoundSummaries});
