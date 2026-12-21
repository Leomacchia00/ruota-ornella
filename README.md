# La Ruota della Fortuna · Speciale Ornella

Webapp per una puntata a sorpresa in occasione della laurea di Ornella in Tecnologie Alimentari.

> **Riservato:** il codice contiene le soluzioni e la sorpresa finale. Non pubblicare il sito o condividere il codice prima della festa. Un sito GitHub Pages può essere visibile pubblicamente anche quando il repository è privato.

## Roadmap e stato dello sviluppo

La [roadmap completa v0.3–v1.0](docs/ROADMAP.md) contiene la scaletta ufficiale, le decisioni confermate e i criteri di completamento.

**In sviluppo:** la TV adatta la larghezza delle tessere, la ruota ha rotazione/decelerazione e sospensione del risultato, e la soluzione completa si rivela con flip simultaneo e onda "ola". Il Round Musicale usa l'audio locale condiviso fra regia e TV; il video finale ha preload, sequenza sincronizzata e controlli solo dalla regia. Effetti sonori sintetizzati come WAV locali a 44,1kHz (inviluppi morbidi, toni stratificati) e riprodotti via HTMLAudio — un solo motore, compatibile con tutti i dispositivi. Grafica ispirata al game show attiva sulla TV. Restano la prova responsive sul televisore reale e il test del telecomando/browser HITACHI.

**Nota:** il server locale anticipa la sincronizzazione necessaria per questa modalità TV. Non usa GitHub Pages né un servizio cloud.

## Versione iniziale

Questa è la prima versione HTML/CSS/JavaScript già realizzata. Prima di migrare a React/Vite, vogliamo rendere affidabile il flusso di gioco.

- Home, regia privata e schermo TV separato
- Scaletta completa delle otto manche, più la Ruota delle Meraviglie
- Tabelloni con caselle, rivelazione lettere, acquisto vocali e prova di soluzione
- Server locale come autorità della partita; la regia e la TV si collegano via Wi-Fi
- Annulla, reset, schermo neutro (PANIC), montepremi persistente, penalità in punti e ruota numerica configurabile a 24 settori
- Express con bancarotta totale, Round Musicale con obiettivo frase e Triplete/Superfast avviabili con Start
- CruciRuota a incroci e tre tabelloni della Ruota delle Meraviglie con un unico timer finale da 60 secondi
- Tabelloni TV dimensionati sulle righe effettive; lettere di gioco rivelate in sequenza con flip alternati L→R / R→L; reveal e Meraviglie con flip simultaneo + onda "ola"
- Ruota TV a tutto schermo durante il giro, con spinta variabile, inerzia e urti sui pioli simulati dal server; il risultato emerge ingrandito dalla ruota e vola nel pannello sotto il tabellone, dove mostra il valore × occorrenze o la penalità
- Effetti sonori sintetizzati come WAV locali a 44,1kHz (toni stratificati, inviluppi morbidi, zero asset esterni) riprodotti tramite HTMLAudio: lettera presente/assente, vocale, soluzione giusta/sbagliata, bancarotta, ticchettio finale e buzzer delle Meraviglie. L'uscita è selezionabile dalla regia e di default è la TV; “riduci animazioni” non silenzia l'audio. **Prova audio TV** in regia invia un tono e mostra la readiness riportata dal dispositivo; il browser richiede comunque un gesto locale sul tablet/TV per autorizzare l'audio
- Grafica TV da game show: tessere verde fluo con lettere bianche, luci perimetrali animate (dorate alla soluzione), raggi "sunburst" dietro il tabellone, montepremi a cifre dorate con conteggio animato, wipe dorato al cambio manche, scintille sui titoli delle Meraviglie
- Wonder 2: `VERSO L'INFINITO E OLTRE!`, con prima/ultima lettera per ogni run di lettere
- Diagnostica browser e client TV legacy con polling HTTP per browser datati
- Audio del Round Musicale servito dal computer host al dispositivo di uscita scelto dalla regia, con play/stop condivisi e sblocco manuale se il browser blocca l'autoplay
- Sequenza video finale manuale dalla regia: Rapunzel con dissolvenza di 1,5s, Fuoco in loop e Disney introdotto dopo 4s sotto Fuoco durante una dissolvenza di 8s. Tutti e tre i video sono precaricati nella scena finale, i layer restano allocati tra le slide e la TV segnala il buffer pronto prima delle transition. L’apertura resta nascosta e in pausa finché la regia preme Play; la TV non mostra controlli. Il pannello regia include Play/Pausa, −5s, Ricomincia e +5s, sincronizzati anche durante la dissolvenza; file serviti solo alla TV autenticata

**Da completare:** prova su TV HITACHI e telecomando reale, verifica responsive, conferma dei valori numerici proposti e versione strumentale autorizzata del brano. L'editor delle manche resta facoltativo.

## Come avviare

Richiede Node.js 20 o successivo. Avviare il server applicativo dalla cartella del progetto:

```powershell
node server.js
```

Il server stampa l'indirizzo Wi-Fi da usare su entrambi i dispositivi. Aprirlo sul telefono e nel browser integrato della TV, entrambi sulla stessa Wi-Fi, quindi scegliere **Apri la regia** sul telefono e **Apri lo schermo TV** sul televisore dalla Home. È ammessa una sola Regia e una sola TV. Se un ruolo resta bloccato dopo la chiusura del browser, dalla Home usare **Resetta connessioni**: Regia e TV dovranno riaprire i ruoli, ma la partita non viene azzerata. Il ruolo viene assegnato automaticamente: non ci sono codici né un secondo pulsante di collegamento. Se il server segnala che l'interfaccia Wi-Fi non è identificabile, controllare gli indirizzi candidati stampati e impostare `HOST=<indirizzo Wi-Fi>` quando si avvia il server. Dal telecomando, focalizzare **GIRA LA RUOTA** e premere **OK/Invio**. La regia resta responsabile di round, lettere, soluzioni, Start/Stop del finale e PANIC: **Prova soluzione** e **Avanti** restano sempre disponibili fuori dal video, anche dopo errori o timeout, e ogni manche può essere selezionata direttamente. Una Meraviglia selezionata manualmente riceve 60s freschi in pausa; Avanti 1→2→3 conserva il timer condiviso. Il timer è presente solo nella Ruota delle Meraviglie.

- Regia: `<indirizzo Wi-Fi stampato dal server>/#regia`
- Schermo TV: `<indirizzo Wi-Fi stampato dal server>/#tv`
- Diagnostica browser: `<indirizzo Wi-Fi stampato dal server>/diagnostic.html`
- TV legacy: `<indirizzo Wi-Fi stampato dal server>/tv-legacy.html#tv`
- Placeholder video: `<indirizzo Wi-Fi stampato dal server>/video-placeholder.html`

Se la TV HITACHI mostra una pagina bianca, aprire prima la diagnostica e annotare modello, firmware, User-Agent e funzionalità rilevate. Il client moderno usa JavaScript recente; la pagina legacy usa ES5, `XMLHttpRequest` e polling, ma va comunque provata sul modello reale. Non è corretto assumere che tutti i televisori HITACHI usino Chrome/Chromium o lo stesso OS.

Non usare `python -m http.server` per una partita sincronizzata: è solo un server statico e non condivide lo stato. Non usare GitHub Pages per la sorpresa. Il TV riceve un tabellone redatto; le soluzioni complete restano sul server e nella regia autorizzata. La sessione viene recuperata dal file privato dell'utente host se il server si riavvia.

## Avvertenze per la festa

- Il server usa `Video/Rapunzel.mp4`, `Video/Fuoco.mp4` e `Video/Disneyland.mp4`, senza esporli come asset statici. Dalla Meraviglia 3, **Avanti** o la voce **Video** apre Rapunzel indipendentemente dall’esito; la soluzione corretta non avvia più automaticamente il video. Nella scena finale la TV autenticata precarica tutti e tre gli endpoint e riporta il readiness per revision; Rapunzel passa a Fuoco solo con entrambi pronti, e Disney parte solo con Fuoco e Disney in buffer. Nel pannello Video la regia può cambiare slide, mettere in pausa/riprendere, seek di ±5s, riavviare la slide o tornare al gioco. La pausa congela anche timestamp e dissolvenza senza perdere il preload. Disney resta preloadato, in pausa e trasparente sotto Fuoco fino ai 4s; Fuoco mantiene lo stesso elemento video in loop e i layer attivi non vengono riallineati con seek a ogni frame. La TV non mostra messaggi di stato né controlli. `/video-placeholder.html` resta una pagina informativa.
- Il file attualmente presente è `Rita Pavone - Viva la pappa col pomodoro (Official Audio).mp3`: viene servito solo durante il Round Musicale a regia e TV autenticati, senza essere pubblicato come asset statico. Il nome **non indica una versione strumentale**: prima della festa verificare che sia la versione desiderata e che il suo uso sia autorizzato. Il file è escluso da Git tramite `.gitignore` e va copiato separatamente sul computer host.
- Punteggio confermato: ruota `100×3, 150×4, 200×4, 250×4, 300×3, 400×3, 500×2, 600×1` (media 266,67 punti per giro), vocale 1000, consonante assente −200, soluzione errata −500, soluzione corretta +500.
- Il timer da 60 secondi appartiene solo alla Ruota delle Meraviglie: Start/Stop sono per fase, ma il tempo restante è unico e persistente.
- Non attivare Pages finché non è stata decisa la strategia per mantenere segreta la sorpresa.

## Design

La prossima passata grafica parte da una review delle schermate reali del progetto, senza usare Figma come riferimento vincolante.

## Roadmap

1. Stabilizzare la regia, la TV e il motore dei tabelloni.
2. Rifinire UI responsive, animazioni e scenografie delle manche; confermare i valori della ruota.
3. Provare CruciRuota, Triplete e Ruota delle Meraviglie sul setup reale.
4. Provare la sequenza video sul browser reale HITACHI e testare la puntata completa e il telecomando TV.
5. Predisporre la pubblicazione su GitHub Pages **solo quando autorizzata**.
