# Roadmap — La Ruota della Fortuna · Speciale Ornella

## Decisioni confermate
- Regia controllata dal telefono di Leo; TV visualizzata su un secondo dispositivo collegato al televisore.
- Ornella è l'unica concorrente; il punteggio è unico e si accumula tra le manche.
- Non utilizzare Giove, Saturno, Passa, valori speciali casuali, raddoppi o dimezzamenti. Bancarotta esiste solo come regola esplicita di perdita totale nell'Express.
- **Express:** è un tabellone normale; consonante assente o soluzione errata perde immediatamente la manche e azzera tutto il montepremi accumulato.
- **Round Musicale:** Ornella deve indovinare la frase del tabellone. La musica è solo sottofondo e indizio tematico; la versione desiderata resta strumentale, mentre il file attualmente fornito è marcato “Official Audio” e va verificato.
- **Triplete:** non usa la ruota numerica e richiede Start per ciascuna manche. Nei primi due tabelloni una lettera si rivela automaticamente ogni 5 secondi e Ornella deve risolvere prima del completamento. Nel Superfast si apre un singolo riquadro casuale per un secondo, uno nuovo ogni 2 secondi; dopo 20 secondi i riquadri aperti restano visibili.
- **Timer:** nessun timer nei round normali o nel Triplete. La Ruota delle Meraviglie ha un solo timer da 60 secondi condiviso sulle tre mini-manche; Start/Stop non lo azzera ai passaggi. Il terzo Wonder sottrae un secondo per consonante errata.
- **Ruota delle Meraviglie:** non usa ruota numerica né montepremi; il montepremi viene azzerato all'ingresso. Wonder 1 mostra le lettere selezionate solo dopo 5 consonanti e 1 vocale; Wonder 2 mostra bordi solo dopo Start; Avanti dopo Wonder 3 apre il video manualmente, anche dopo errore o timeout.
- La sincronizzazione LAN tra regia e TV è implementata con server locale; una sincronizzazione cloud non è necessaria per la puntata sulla stessa Wi-Fi.
- Non pubblichiamo automaticamente le feature incompiute su Pages; le verifichiamo con pull request e test.
- GitHub Pages è hosting statico: il server LAN gestisce stato condiviso e ruoli senza pubblicare il gioco online.
- Le frasi e la sorpresa sono nel codice server del repository, non negli asset statici serviti alla TV. Il repository e i media devono comunque restare riservati; non pubblicare Pages prima della festa.

## Piano versionato

| Versione | Obiettivo | Accettazione |
|---|---|---|
| v0.3 | Motore e tabelloni definitivi | Layout leggibile in 16:9 e smartphone, parole integre, accenti, reveal e test del layout |
| v0.4 | Grafica e scenografie | Temi per manche, animazioni non invasive, apertura e transizioni coerenti |
| v0.5 | Ruota e punteggio di Ornella | Ruota configurabile, penalità in punti, montepremi persistente e bancarotta esplicita solo nell'Express |
| v0.6 | Manche speciali | Locanda, Figli, Regno, Express, Musicale, Triplete e Superfast |
| v0.7 | CruciRuota e finale | Sei parole realmente incrociate, ultimo round, finto finale, tre tabelloni bonus |
| v0.8 | Audio, video, sorpresa | Audio condiviso; sequenza finale Rapunzel/Fuoco/Disney e transport video controllato dalla regia |
| v0.9 | Realtime e sicurezza | Reconnect, assegnazione ruoli senza codice, isolamento delle soluzioni e gestione sessione LAN |
| v1.0 | Collaudo e rilascio | Prova generale completa, TV reale, fallback, assenza di spoiler |

## Stato di avanzamento

- **v0.3:** provata dall'utente; test automatici del motore verdi (10/10).
- **v0.4:** passata visiva implementata; resta da verificare il rendering responsive su smartphone e TV 16:9.
- **v0.5/v0.6 parziale:** ruota/punteggio configurabili; la nuova calibrazione è provvisoria. Express va in bancarotta totale. Triplete Superfast usa riquadri individuali, con Start.
- **Ruota delle Meraviglie:** timer finale condiviso di 60s e Start/Stop per ciascun sub-tabellone; il montepremi viene azzerato entrando nel finale.
- **Wonder 2:** frase `VERSO L'INFINITO E OLTRE!`; gli apostrofi separano i run alfabetici per il reveal dei bordi, ottenendo `V...O L'I......O E O...E!`.
- **TV:** celle dimensionate sul numero effettivo di colonne della riga; i flip durano 600ms, si eseguono una casella alla volta e alternano la direzione per ogni chiamata.
- **Flusso finale:** la regia può selezionare ogni manche e usare sempre Prova soluzione/Avanti fuori dal video. Salti manuali alle Meraviglie usano 60s freschi in pausa; gli avanzamenti sequenziali conservano il timer condiviso.
- **Realtime LAN:** server locale, assegnazione automatica dei ruoli e proiezione TV senza soluzioni implementati; resta la prova fisica del telecomando.
- **Media:** il brano locale è servito alla TV solo nel Round Musicale; play/stop sono comandati dalla regia. La sequenza finale usa tre video host-only precaricati e layer preservati tra le revision, con readiness TV, apertura nascosta fino al Play regia, assenza di messaggi/controlli TV, transport regia Play/Pausa/±5s/Ricomincia e player sincronizzato moderno e legacy senza seek ripetuti nel loop.

## Scaletta ufficiale

1. **La Locanda di Samira** — LA TUA TESI — CON IL MATCHA ORNELLA ARRICCHISCE UN GELATO VEGANO CON PROPRIETÀ ANTIOSSIDANTI E POCHI ZUCCHERI.
2. **Figli delle Stelle** — QUESTIONE DI LEGAMI — IL LEGAME PEPTIDICO UNISCE IL GRUPPO AMMINICO E QUELLO CARBOSSILICO DI DUE AMMINOACIDI.
3. **Il Regno degli Animali** — UN OSPITE INDESIDERATO — L'ANISAKIS È UN PARASSITA CHE SI NASCONDE NELLE CARNI DI PESCE E PUÒ CAUSARE INFEZIONI NELL'UOMO.
4. **L'Express** — TUTTO SCORRE… E SI SCALDA! — GLI SCAMBIATORI DI CALORE SONO UTILIZZATI PER RISCALDARE E RAFFREDDARE GLI ALIMENTI.
5. **Round Musicale** — IL ROSSO CHE FA BENE — IL POMODORO APPORTA LICOPENE CON PROPRIETÀ ANTIOSSIDANTI. Audio locale fornito: *Viva la pappa col pomodoro (Official Audio)*; verificare la versione strumentale desiderata.
6. **Il Triplete** — DALLA TEORIA ALLA PRATICA — IL SISTEMA HACCP IDENTIFICA I PERICOLI LUNGO LA FILIERA ALIMENTARE. / IL CONTROLLO DELLA TEMPERATURA LIMITA LA CRESCITA DEI MICRORGANISMI. / LA TRACCIABILITÀ CONSENTE DI RICOSTRUIRE IL PERCORSO DI UN ALIMENTO. (Terza: Superfast.)
7. **CruciRuota** — CONSERVARE È UN'ARTE — PASTORIZZAZIONE, STERILIZZAZIONE, REFRIGERAZIONE, CONGELAMENTO, ESSICCAZIONE, FERMENTAZIONE.
8. **L'Ultimo Round** — IL BELLO DEVE ANCORA VENIRE — ORNELLA HA CONQUISTATO LA SUA LAUREA E ORA INIZIA UNA NUOVA AVVENTURA.
9. **Finto finale** — COMPLIMENTI DOTTORESSA! / ORNELLA, DOTTORESSA IN TECNOLOGIE ALIMENTARI!
10. **La Ruota delle Meraviglie** — LA RICETTA DEI SOGNI — TU HAI LA STOFFA PER COMPIERE GRANDI IMPRESE. / VERSO L'INFINITO E OLTRE! / MA VOI NON AVETE MAI AVUTO UN SOGNO?!
    - 1: Start, scegliere 5 consonanti e 1 vocale; TV le mostra insieme solo quando il gruppo è completo.
    - 2: Start, mostrare prima e ultima lettera di ogni parola; regia prova la soluzione.
    - 3: Start, consonanti e una vocale; consonante errata sottrae un secondo dal timer condiviso.
    - Timer: 60 secondi totali, non si azzera ai passaggi; timeout = sconfitta, messaggio, attesa 3s e reveal del tabellone corrente.
    - Video manuale: Avanti dalla Meraviglia 3 apre `Video/Rapunzel.mp4` (fade 1,5s), poi `Video/Fuoco.mp4` in loop solo quando Rapunzel e Fuoco sono pronti. Il comando Disney richiede Fuoco e Disney in buffer, avvia il fade di Fuoco per 8s e avvia `Video/Disneyland.mp4` sotto Fuoco dopo 4s; i tre layer restano precaricati e l’inattivo è in pausa/trasparente.

## Questioni da confermare prima del rilascio
- Provare l'evento OK/Enter del telecomando nel browser della TV reale.
- Verificare che il brano sia la versione strumentale autorizzata e provare la sequenza video sul browser reale HITACHI.
- Confermare in futuro i default numerici provvisori in `wheel-rules.js`.
- Verificare firewall/Wi-Fi e procedura di fallback senza rete.

## Standard tecnici
- Nessuna divisione di parole nel layout del tabellone.
- Accenti normalizzati per indovinare le lettere, mostrati correttamente a video.
- Logica pura e testabile indipendente dalla UI; rendering non proprietario.
- Undo e PANIC restano disponibili dalla regia.
- Non registrare segreti in file pubblici; non considerare URL oscuri come protezione.
