# Roadmap — La Ruota della Fortuna · Speciale Ornella

## Decisioni confermate
- Regia controllata dal telefono di Leo; TV visualizzata su un secondo dispositivo collegato al televisore.
- **Rimandiamo la sincronizzazione tra dispositivi alla v0.9**, ma fin da subito isoliamo il motore e lo stato dalle interfacce.
- Non pubblichiamo automaticamente le feature incompiute su Pages; le verifichiamo con pull request e test.
- GitHub Pages è hosting statico. Per la sincronizzazione e autorizzazioni servirà un backend (es. Supabase).
- La sorpresa non deve essere visibile prima del momento finale: oggi il JS pubblico contiene ancora le frasi e non è segreto; correggere con permessi reali nella v0.9 (o anticipare se l'URL sarà condiviso).

## Piano versionato

| Versione | Obiettivo | Accettazione |
|---|---|---|
| v0.3 | Motore e tabelloni definitivi | Layout leggibile in 16:9 e smartphone, parole integre, accenti, reveal e test del layout |
| v0.4 | Grafica e scenografie | Temi per manche, animazioni non invasive, apertura e transizioni coerenti |
| v0.5 | Ruota, concorrenti, punteggi | Settori coerenti con animazione, turni, Giove/Saturno, correzioni |
| v0.6 | Manche speciali | Locanda, Figli, Regno, Express, Musicale, Triplete e Superfast |
| v0.7 | CruciRuota e finale | Sei parole realmente incrociate, ultimo round, finto finale, tre tabelloni bonus |
| v0.8 | Audio, video, sorpresa | Audio dalla TV, clip autorizzata, nero, rivelazione Disneyland Paris |
| v0.9 | Realtime e sicurezza | Due telefoni, login regia, permessi, sync, reconnect, isolamento delle soluzioni |
| v1.0 | Collaudo e rilascio | Prova generale completa, TV reale, fallback, assenza di spoiler |

## Stato di avanzamento

- **v0.3:** provata dall'utente; test automatici del motore verdi (10/10).
- **v0.4:** passata visiva implementata; resta da verificare il rendering responsive su smartphone e TV 16:9.

## Scaletta ufficiale

1. **La Locanda di Samira** — LA TUA TESI — CON IL MATCHA ORNELLA ARRICCHISCE UN GELATO VEGANO CON PROPRIETÀ ANTIOSSIDANTI E POCHI ZUCCHERI.
2. **Figli delle Stelle** — QUESTIONE DI LEGAMI — IL LEGAME PEPTIDICO UNISCE IL GRUPPO AMMINICO E QUELLO CARBOSSILICO DI DUE AMMINOACIDI.
3. **Il Regno degli Animali** — UN OSPITE INDESIDERATO — L'ANISAKIS È UN PARASSITA CHE SI NASCONDE NELLE CARNI DI PESCE E PUÒ CAUSARE INFEZIONI NELL'UOMO.
4. **L'Express** — TUTTO SCORRE… E SI SCALDA! — GLI SCAMBIATORI DI CALORE SONO UTILIZZATI PER RISCALDARE E RAFFREDDARE GLI ALIMENTI.
5. **Round Musicale** — IL ROSSO CHE FA BENE — IL POMODORO APPORTA LICOPENE CON PROPRIETÀ ANTIOSSIDANTI. Audio: strumentale *Viva la pappa col pomodoro*.
6. **Il Triplete** — DALLA TEORIA ALLA PRATICA — IL SISTEMA HACCP IDENTIFICA I PERICOLI LUNGO LA FILIERA ALIMENTARE. / IL CONTROLLO DELLA TEMPERATURA LIMITA LA CRESCITA DEI MICRORGANISMI. / LA TRACCIABILITÀ CONSENTE DI RICOSTRUIRE IL PERCORSO DI UN ALIMENTO. (Terza: Superfast.)
7. **CruciRuota** — CONSERVARE È UN'ARTE — PASTORIZZAZIONE, STERILIZZAZIONE, REFRIGERAZIONE, CONGELAMENTO, ESSICCAZIONE, FERMENTAZIONE.
8. **L'Ultimo Round** — IL BELLO DEVE ANCORA VENIRE — ORNELLA HA CONQUISTATO LA SUA LAUREA E ORA INIZIA UNA NUOVA AVVENTURA.
9. **Finto finale** — COMPLIMENTI DOTTORESSA! / ORNELLA, DOTTORESSA IN TECNOLOGIE ALIMENTARI!
10. **La Ruota delle Meraviglie** — LA RICETTA DEI SOGNI — TU HAI LA STOFFA PER COMPIERE GRANDI IMPRESE. / L'AVVENTURA È LÀ FUORI! / MA VOI NON AVETE MAI AVUTO UN SOGNO?! 
    - 1: scegliere 5 consonanti e 1 vocale.
    - 2: mostrare solo prima e ultima lettera di ogni parola.
    - 3: consonanti libere e 1 vocale con tempo condiviso residuo.
    - Finale: video Rapunzel, nero, rivelazione IL TUO SOGNO TI ASPETTA / DISNEYLAND PARIS! / PREPARATI A PARTIRE!

## Questioni da confermare prima delle fasi dedicate
- Ornella unica concorrente oppure altri partecipanti? La struttura dovrà supportare entrambe le possibilità.
- Regole esatte dei settori di Figli delle Stelle e delle manche L'Express, Musicale e Superfast.
- Durata definitiva del bonus (inferiore a un minuto) e tempi della transizione video.
- Dispositivo/connessione finale della TV e piano senza Wi-Fi.

## Standard tecnici
- Nessuna divisione di parole nel layout del tabellone.
- Accenti normalizzati per indovinare le lettere, mostrati correttamente a video.
- Logica pura e testabile indipendente dalla UI; rendering non proprietario.
- Undo e PANIC restano disponibili dalla regia.
- Non registrare segreti in file pubblici; non considerare URL oscuri come protezione.
