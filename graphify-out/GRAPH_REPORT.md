# Graph Report - Orny  (2026-12-22)

## Corpus Check
- 30 files · ~45,922 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 3)

## Summary
- 426 nodes · 1034 edges · 21 communities (20 shown, 1 thin omitted)
- Extraction: 92% EXTRACTED · 8% INFERRED · 0% AMBIGUOUS · INFERRED: 78 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `1b681be4`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- game-client.js
- tv-legacy.js
- createMatch
- server.js
- persistence.js
- wheel-rules.js
- videoData
- createSessionClient
- createSfx
- createWheelMotion
- sfx-audio.js
- projections.js
- server-http.test.cjs
- ref_node_assert
- match.js
- server-projections.test.cjs
- board-engine.js
- board-flips.test.cjs
- server-match.test.cjs
- boot.js

## God Nodes (most connected - your core abstractions)
1. `createMatch()` - 43 edges
2. `handleCommand()` - 25 edges
3. `createServer()` - 22 edges
4. `renderTv()` - 20 edges
5. `renderRegia()` - 19 edges
6. `render()` - 19 edges
7. `render()` - 19 edges
8. `stateError()` - 19 edges
9. `escapeHtml()` - 17 edges
10. `attachRole()` - 17 edges

## Surprising Connections (you probably didn't know these)
- `playLegacyAudio()` --indirect_call--> `snapshot()`  [INFERRED]
  client/tv-legacy.js → server/match.js
- `createServer()` --calls--> `createMatch()`  [EXTRACTED]
  server.js → server/match.js
- `start()` --calls--> `createServer()`  [EXTRACTED]
  tests/server-http.test.cjs → server.js
- `fixture()` --calls--> `createMatch()`  [EXTRACTED]
  tests/server-match.test.cjs → server/match.js
- `snapshotFor()` --calls--> `projectRegiaSnapshot()`  [EXTRACTED]
  server.js → server/projections.js

## Import Cycles
- None detected.

## Communities (21 total, 1 thin omitted)

### Community 0 - "game-client.js"
Cohesion: 0.07
Nodes (81): actionFromElement(), animatePegHit(), applyTogetherFlips(), attachRole(), audioOutputRole(), button(), cellMarkup(), closeConnection() (+73 more)

### Community 1 - "tv-legacy.js"
Cohesion: 0.12
Nodes (52): boardInstruction(), claim(), computeFlips(), ensureLegacyAudio(), escapeHtml(), formatPoints(), formatTime(), instruction() (+44 more)

### Community 2 - "createMatch"
Cohesion: 0.18
Nodes (36): createMatch(), addSolveBonus(), allLettersRevealed(), applyLetter(), beginRound(), beginWonderOne(), bumpVideoRevision(), cloneState() (+28 more)

### Community 3 - "server.js"
Cohesion: 0.08
Nodes (32): createServer(), broadcast(), cookieHeader(), cookieValue(), grantSession(), mediaAvailable(), serveMediaFile(), serveMusicalAudio() (+24 more)

### Community 4 - "persistence.js"
Cohesion: 0.13
Nodes (11): createPersistence(), crypto, defaultStatePath(), fs, os, path, assert, fs (+3 more)

### Community 5 - "wheel-rules.js"
Cohesion: 0.26
Nodes (19): buildWheelSegments(), countOccurrences(), distinctLettersInOrder(), finite(), getConfig(), isLetter(), letterCellIndexes(), mulberry32() (+11 more)

### Community 6 - "videoData"
Cohesion: 0.47
Nodes (14): alignVideoLayer(), ensureVideoLayer(), playVideoLayer(), prepareVideoLayer(), reportVideoReady(), resetVideoPlaybackForRevision(), resetVideoTransport(), syncVideoLayerStarts() (+6 more)

### Community 7 - "createSessionClient"
Cohesion: 0.17
Nodes (10): createSessionClient(), connect(), handleReset(), poll(), identifyOrClaim(), request(), xhrRequest(), assert (+2 more)

### Community 8 - "createSfx"
Cohesion: 0.17
Nodes (9): createSfx(), ensurePools(), makeAudio(), play(), supported(), unlock(), unlockRemaining(), assert (+1 more)

### Community 9 - "createWheelMotion"
Cohesion: 0.17
Nodes (9): createWheelMotion(), angle(), elapsedMs(), start(), update(), easeOutCubic(), validMotion(), assert (+1 more)

### Community 10 - "sfx-audio.js"
Cohesion: 0.21
Nodes (13): cache, chord(), DURATIONS, envelope(), isSfxName(), melody(), noise(), recipes (+5 more)

### Community 11 - "projections.js"
Cohesion: 0.20
Nodes (14): snapshotFor(), getRound(), listRoundSummaries(), ROUNDS, crosswordCells(), makeCell(), normalizeLetters(), projectRegiaSnapshot() (+6 more)

### Community 12 - "server-http.test.cjs"
Cohesion: 0.18
Nodes (10): assert, cookieFrom(), fs, os, pairClients(), path, post(), reportAllVideoReady() (+2 more)

### Community 13 - "ref_node_assert"
Cohesion: 0.16
Nodes (8): isSpinActivation(), routeRemoteSpin(), assert, test, assert, test, assert, test

### Community 14 - "match.js"
Cohesion: 0.24
Nodes (9): crypto, phraseKey(), phraseWords(), REGIA_ACTIONS, solutionMatches(), TRIPLETE_INDEXES, VALID_SCENES, VOWELS (+1 more)

### Community 15 - "server-projections.test.cjs"
Cohesion: 0.22
Nodes (7): allKeys(), assert, clientAssets, collectHiddenCells(), fs, path, test

### Community 16 - "board-engine.js"
Cohesion: 0.54
Nodes (7): escapeHtml(), isLetter(), isVisible(), layout(), lights(), normalize(), render()

### Community 17 - "board-flips.test.cjs"
Cohesion: 0.47
Nodes (4): sequenceNewCells(), sortCells(), assert, test

### Community 18 - "server-match.test.cjs"
Cohesion: 0.22
Nodes (10): createInitialState(), normalizeState(), assert, command(), fixture(), fs, os, path (+2 more)

### Community 19 - "boot.js"
Cohesion: 0.60
Nodes (3): appElement(), loadScript(), showError()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `snapshot()` connect `createMatch` to `tv-legacy.js`, `projections.js`?**
  _High betweenness centrality (0.158) - this node is a cross-community bridge._
- **Are the 5 inferred relationships involving `createMatch()` (e.g. with `match.js` and `cloneState()`) actually correct?**
  _`createMatch()` has 5 INFERRED edges - model-reasoned connections that need verification._
- **Should `game-client.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07372346528973035 - nodes in this community are weakly interconnected._
- **Why does `playLegacyAudio()` connect `tv-legacy.js` to `createMatch`?**
  _High betweenness centrality (0.154) - this node is a cross-community bridge._
- **Should `tv-legacy.js` be split into smaller, more focused modules?**
  _Cohesion score 0.11756168359941944 - nodes in this community are weakly interconnected._
- **Why does `createMatch()` connect `createMatch` to `server.js`, `persistence.js`, `match.js`, `server-match.test.cjs`?**
  _High betweenness centrality (0.149) - this node is a cross-community bridge._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08258258258258258 - nodes in this community are weakly interconnected._