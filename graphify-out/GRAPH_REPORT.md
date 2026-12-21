# Graph Report - Orny  (2026-12-21)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 424 nodes · 1033 edges · 21 communities (20 shown, 1 thin omitted)
- Extraction: 93% EXTRACTED · 7% INFERRED · 0% AMBIGUOUS · INFERRED: 77 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `031a98f5`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19

## God Nodes (most connected - your core abstractions)
1. `createMatch()` - 43 edges
2. `handleCommand()` - 25 edges
3. `createServer()` - 22 edges
4. `renderTv()` - 20 edges
5. `render()` - 19 edges
6. `renderRegia()` - 19 edges
7. `render()` - 19 edges
8. `stateError()` - 19 edges
9. `escapeHtml()` - 17 edges
10. `attachRole()` - 14 edges

## Surprising Connections (you probably didn't know these)
- `playLegacyAudio()` --indirect_call--> `snapshot()`  [INFERRED]
  client/tv-legacy.js → server/match.js
- `start()` --calls--> `createServer()`  [EXTRACTED]
  tests/server-http.test.cjs → server.js
- `snapshotFor()` --calls--> `projectRegiaSnapshot()`  [EXTRACTED]
  server.js → server/projections.js
- `snapshotFor()` --calls--> `projectTvSnapshot()`  [EXTRACTED]
  server.js → server/projections.js
- `createServer()` --calls--> `createMatch()`  [EXTRACTED]
  server.js → server/match.js

## Import Cycles
- None detected.

## Communities (21 total, 1 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.07
Nodes (79): actionFromElement(), animatePegHit(), applyTogetherFlips(), attachRole(), audioOutputRole(), button(), cellMarkup(), closeConnection() (+71 more)

### Community 1 - "Community 1"
Cohesion: 0.12
Nodes (52): boardInstruction(), claim(), computeFlips(), ensureLegacyAudio(), escapeHtml(), formatPoints(), formatTime(), instruction() (+44 more)

### Community 2 - "Community 2"
Cohesion: 0.16
Nodes (39): createInitialState(), createMatch(), addSolveBonus(), allLettersRevealed(), applyLetter(), beginRound(), beginWonderOne(), bumpVideoRevision() (+31 more)

### Community 3 - "Community 3"
Cohesion: 0.09
Nodes (32): createServer(), broadcast(), cookieHeader(), cookieValue(), grantSession(), mediaAvailable(), serveMediaFile(), serveMusicalAudio() (+24 more)

### Community 4 - "Community 4"
Cohesion: 0.10
Nodes (18): createPersistence(), crypto, defaultStatePath(), fs, os, path, assert, command() (+10 more)

### Community 5 - "Community 5"
Cohesion: 0.26
Nodes (19): buildWheelSegments(), countOccurrences(), distinctLettersInOrder(), finite(), getConfig(), isLetter(), letterCellIndexes(), mulberry32() (+11 more)

### Community 6 - "Community 6"
Cohesion: 0.42
Nodes (16): alignVideoLayer(), ensureVideoLayer(), playVideoLayer(), prepareVideoLayer(), removeVideoLayer(), reportVideoReady(), resetVideoPlaybackForRevision(), resetVideoTransport() (+8 more)

### Community 7 - "Community 7"
Cohesion: 0.17
Nodes (9): createSessionClient(), connect(), poll(), identifyOrClaim(), request(), xhrRequest(), assert, FakeEventSource (+1 more)

### Community 8 - "Community 8"
Cohesion: 0.17
Nodes (9): createSfx(), ensurePools(), makeAudio(), play(), supported(), unlock(), unlockRemaining(), assert (+1 more)

### Community 9 - "Community 9"
Cohesion: 0.17
Nodes (9): createWheelMotion(), angle(), elapsedMs(), start(), update(), easeOutCubic(), validMotion(), assert (+1 more)

### Community 10 - "Community 10"
Cohesion: 0.21
Nodes (13): cache, chord(), DURATIONS, envelope(), isSfxName(), melody(), noise(), recipes (+5 more)

### Community 11 - "Community 11"
Cohesion: 0.25
Nodes (11): getRound(), crosswordCells(), makeCell(), normalizeLetters(), projectRegiaSnapshot(), projectTvSnapshot(), projectVideo(), projectWords() (+3 more)

### Community 12 - "Community 12"
Cohesion: 0.18
Nodes (11): assert, cookieFrom(), fs, os, pairClients(), path, post(), reportAllVideoReady() (+3 more)

### Community 13 - "Community 13"
Cohesion: 0.20
Nodes (6): isSpinActivation(), routeRemoteSpin(), assert, test, assert, test

### Community 14 - "Community 14"
Cohesion: 0.24
Nodes (9): crypto, phraseKey(), phraseWords(), REGIA_ACTIONS, solutionMatches(), TRIPLETE_INDEXES, VALID_SCENES, VOWELS (+1 more)

### Community 15 - "Community 15"
Cohesion: 0.22
Nodes (7): allKeys(), assert, clientAssets, collectHiddenCells(), fs, path, test

### Community 16 - "Community 16"
Cohesion: 0.54
Nodes (7): escapeHtml(), isLetter(), isVisible(), layout(), lights(), normalize(), render()

### Community 17 - "Community 17"
Cohesion: 0.47
Nodes (4): sequenceNewCells(), sortCells(), assert, test

### Community 18 - "Community 18"
Cohesion: 0.40
Nodes (4): listRoundSummaries(), ROUNDS, assert, test

### Community 19 - "Community 19"
Cohesion: 0.60
Nodes (3): appElement(), loadScript(), showError()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `snapshot()` connect `Community 2` to `Community 1`, `Community 11`?**
  _High betweenness centrality (0.159) - this node is a cross-community bridge._
- **Are the 5 inferred relationships involving `createMatch()` (e.g. with `match.js` and `cloneState()`) actually correct?**
  _`createMatch()` has 5 INFERRED edges - model-reasoned connections that need verification._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.07497741644083107 - nodes in this community are weakly interconnected._
- **Why does `playLegacyAudio()` connect `Community 1` to `Community 2`?**
  _High betweenness centrality (0.154) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.11901306240928883 - nodes in this community are weakly interconnected._
- **Why does `createMatch()` connect `Community 2` to `Community 3`, `Community 4`, `Community 14`?**
  _High betweenness centrality (0.149) - this node is a cross-community bridge._
- **Should `Community 3` be split into smaller, more focused modules?**
  _Cohesion score 0.08558558558558559 - nodes in this community are weakly interconnected._