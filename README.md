# La Ruota della Fortuna · Speciale Ornella

Webapp per una puntata a sorpresa in occasione della laurea di Ornella in Tecnologie Alimentari.

> **Riservato:** il codice contiene le soluzioni e la sorpresa finale. Non pubblicare il sito o condividere il codice prima della festa. Un sito GitHub Pages può essere visibile pubblicamente anche quando il repository è privato.

## Roadmap e stato dello sviluppo

La [roadmap completa v0.3–v1.0](docs/ROADMAP.md) contiene la scaletta ufficiale, le decisioni confermate e i criteri di completamento.

**In sviluppo:** v0.4 — direzione visiva, scenografie per manche e transizioni coerenti. La v0.3 è stata provata dall'utente; i test automatici del motore sono verdi (10/10). La verifica responsive della v0.4 resta da completare.

**Nota:** la sincronizzazione fra dispositivi distinti è pianificata per la **v0.9**. Finché non verrà realizzata, testare regia e TV su due finestre dello stesso browser.

## Versione iniziale

Questa è la prima versione HTML/CSS/JavaScript già realizzata. Prima di migrare a React/Vite, vogliamo rendere affidabile il flusso di gioco.

- Home, regia privata e schermo TV separato
- Scaletta completa delle otto manche, più la Ruota delle Meraviglie
- Tabelloni con caselle, rivelazione lettere e soluzione
- Sincronizzazione fra finestre dello stesso browser mediante BroadcastChannel e localStorage
- Timer, annulla, reset, schermo neutro (PANIC), punteggi manuali e ruota dimostrativa
- CruciRuota a incroci e tre tabelloni finali Disney

**Da completare:** collaudo con due finestre, grafica TV definitiva, regole puntuali delle manche speciali, audio/video, editor delle manche e test automatici.

## Come avviare

Richiede Python 3 (oppure qualunque server statico locale).

```bash
python3 -m http.server 8000
```

Aprire `http://localhost:8000`, entrare nella regia e scegliere **Apri TV**. Spostare la finestra TV sul monitor HDMI esteso e attivare lo schermo intero.

- Regia: `http://localhost:8000/#regia`
- Schermo pubblico: `http://localhost:8000/#tv`

È preferibile usare lo stesso browser e la stessa origine per entrambe le finestre. Lo stato viene conservato nel browser; non è sincronizzato fra dispositivi diversi.

## Avvertenze per la festa

- Il video di Rapunzel **non è incluso**. Usare una copia legittima e preparare il clip localmente.
- La ruota e i punteggi sono per ora dimostrativi.
- Il timer bonus è modificabile in regia; la meccanica definitiva richiede ancora test.
- Non attivare Pages finché non è stata decisa la strategia per mantenere segreta la sorpresa.

## Design

[Figma — Complete UI](https://www.figma.com/design/chskiykx9Jn1Id96P3K0Kt)

## Roadmap

1. Stabilizzare la regia, la TV e il motore dei tabelloni.
2. Rifinire UI responsive, animazioni, ruota e scenografie delle manche.
3. Implementare le meccaniche complete di Triplete, CruciRuota e Ruota delle Meraviglie.
4. Integrare audio/video e testare l'intera puntata.
5. Predisporre la pubblicazione su GitHub Pages **solo quando autorizzata**.
