# TV Remote Wheel and Local Sync Tasks

- [x] Task 1: Define role-scoped protocol and extract server-only puzzle data
- [x] Task 2: Add LAN server, one-click role claiming, SSE/POST APIs and protected static serving
- [x] Checkpoint: Prove TV role cannot fetch answers or issue regia actions
- [x] Task 3: Implement server-owned match commands and private recovery persistence
- [x] Task 4: Replace local browser state with role-aware regia/TV network clients
- [x] Task 5: Add TV remote spin control with duplicate-command protection
- [x] Checkpoint: Verify shared match, spoiler-free TV projection and reconnect in integration tests
- [x] Update design/plan with 2026-12-14 finale and scoring rules
- [x] Update plan with TV board sizing, sequential flip, Wonder 2 phrase and paused Wonder 1 entry
- [x] Task 7: Recalibrate wheel, point penalties, vowel cost, Express bankruptcy and wheel availability
- [x] Task 8: Implement finale-only persistent timer and three Wonder start gates
- [x] Task 9: Implement Wonder letter reveal gates and Triplete single-cell Superfast
- [x] Task 10: Implement per-cell alternating flip animation and final video gate
- [x] Checkpoint: Full tests, spoiler boundary and LAN state sync
- [x] Shared Round Musicale audio: authenticated `/api/musical-audio` (regia/TV only), synced play/stop state, autoplay fallback, legacy TV audio, placeholder final video page
- [x] TV graphic polish: board fit (`--board-columns`, `90cqw`), sequential flips, compact wheel panel (`min(100%,26vh,270px)`), labels inside wheel circle, compact media strip, mobile "Cambia manche" toggle
- [x] Checkpoint: TV layout verified at 1280×720 on test server (no overflow), home/regia desktop+mobile reviewed, suite 96/96 green, `node --check` + `git diff --check` clean
- [x] Reveal animation: all hidden cells flip together on reveal/correct solve, then a fast left-to-right "ola" wave across open tiles (modern + legacy TV, reduced-motion aware)
- [x] Wonder 1 workflow: regia selects 5 consonants + 1 vowel BEFORE Start; Start reveals all selected letters on TV at once (flip together) and starts the timer; letters locked after Start
- [x] Wonder 2: edge letters reveal all together at Start instead of one by one
- [x] Wonder 3: −1s penalty confirmed live on TV with redacted feedback message field (`feedback` in TV projection)
- [x] Final video placeholder: after a correct Wonder 3 solve the TV scene `video` renders an empty dark page until the real video file is provided
- [x] Sound/graphics polish (branch `feature/polish-audio-visual`): Web Audio synthesized SFX on TV (wheel ticks, landing, letter hit/miss, vowel, correct fanfare+applause, wrong buzz, bankrupt slide, Wonder last-10s tock + buzzer, round swoosh), show-style graphics (green fluorescent tiles, marching chase lights turning gold on solve, wheel show palette with gold rim/bulbs/silver hub, sunburst rays, gold seven-segment score with animated count-up, golden scene wipe, Wonder title sparkles), parity in the legacy TV client
- [ ] Manual acceptance: check TV fit at full resolution on the real HITACHI set (`/diagnostic.html`) and verify physical remote center/OK behavior
- [ ] User asset: replace official "Viva la pappa col pomodoro" audio with an authorized instrumental version
- [ ] Final checkpoint: automated checks green, TV/Wonder flow rehearsal, Pages remains manual-only

## Current state

- Design approved: `docs/TV-REMOTE-WHEEL-DESIGN.md`
- Implementation plan approved: 2026-12-14
- LAN sync, the answer boundary, provisional scoring, the 2026-12-18 TV/Wonder corrections, shared audio and the graphic polish are implemented locally. The legacy answer-bearing `game.js` is removed. Sigla content is intentionally unchanged. Physical TV width/remote behavior, the instrumental audio track and the real finale video still require rehearsal on the actual set. Keep Pages manual-only and do not use a generic static server for a playable session.
