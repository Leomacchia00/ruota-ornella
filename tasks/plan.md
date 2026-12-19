# Implementation Plan: TV Remote Wheel and Local Sync

Source spec: `docs/TV-REMOTE-WHEEL-DESIGN.md` (approved by the user on 2026-12-14)

## Overview

Replace browser-local authoritative state with a small Node LAN application server for a single live session. The TV browser will show a redacted game projection and send only a spin command from its physical remote. The phone regia will join the same session and retain all host/game controls. Full puzzle answers stay on the host server and are available only to authenticated regia. Follow-up rules from 2026-12-14 further constrain scoring, timers, final sub-rounds and tile animations; record them in `docs/TV-REMOTE-WHEEL-DESIGN.md`.

## Scope Contract

- **Boundary:** `server.js`, server-only game data/state modules, `client/*`, `index.html`, `.gitignore`, tests, `README.md`, `.github/workflows/test-board.yml`, and `tasks/*` for this plan. The spoiler-bearing legacy `game.js` is removed during Task 4.
- **Must preserve:** The agreed single player, current round order, provisional configurable numeric rules, persistent pot in regular rounds, Express total bankruptcy, no numeric wheel in Triplete/Wonders, one persistent 60-second timer only in the three Wonders, existing PANIC/manual score correction, TV wheel spin only in eligible rounds, and phone regia controls for letters/solution attempts.
- **Must not do:** Enable GitHub Pages deployment, send full unrevealed phrases to the TV, add cloud services, finalize proposed numeric rules, or change unapproved game rules.
- **Verification:** Node syntax/unit/integration tests; local two-client API test; redacted-payload assertions; manual check on the actual built-in TV browser/remote.

## Architecture Decisions

- Use Node's built-in `http`, `crypto`, `fs`, and `path` modules; add no runtime dependency.
- Same-origin HTTP POST commands plus Server-Sent Events (SSE) snapshots provide two-way interaction without a WebSocket dependency: clients POST actions; server broadcasts state snapshots.
- The server owns session state and performs each spin/scoring/letter action once. Clients render snapshots and never independently roll or mutate authoritative state.
- Bind the application to the LAN interface for the party session; serve static client assets from an explicit allowlist and reject path traversal, server modules, and saved session files.
- Home LAN simplification: no startup or TV code. The first browser claiming each role wins it, and one browser cannot hold both roles. The TV credential can submit only `spin`; the regia credential can perform host/game actions.
- Keep canonical answer strings in server-only data. Regia receives authorized puzzle data; the TV receives title/hint plus a masked board projection, revealed letters, wheel, score and round status only. Solution checking happens on the server.
- Persist the active session atomically under the current OS user's private application-data directory, outside the served project root, so a process restart can recover the game. Store a schema version and validate loaded state before use.
- Keep the current values in `wheel-rules.js` configurable and provisional. Do not alter those values without user confirmation.
- Use wheel rounds for indexes 0-4 and 8-9 only. The final three Wonders have no numeric wheel or pot.
- Keep the one-minute finale timer and its controls in authoritative server state; stage transitions do not reset its remaining time.
- Add a `npm`-free launch command using Node (for example `node server.js`) and explain LAN IP/firewall requirements. Static Python serving remains useful only for non-interactive UI work, not a synced match.

## Task List

### Phase 1: Server Contract and Safe State

#### Task 1: Define projections and establish the server-only data source

**Description:** Establish role-scoped message shapes, canonical server-side round data and redacted projections. For this preparatory checkpoint, test parity against the current client table; remove the legacy browser copy during Task 4's client cutover so the site remains runnable between tasks. Do not deploy the transitional duplicate to Pages or share it as a play URL.

**Acceptance criteria:**
- [ ] Versioned state projections distinguish regia and TV roles.
- [ ] Canonical round data lives in a server-only module and matches the current client table until Task 4 removes that table.
- [ ] The TV projection contains no full unrevealed phrase or answer-bearing field for standard, crossword, and bonus boards.
- [ ] Regia projection contains the data required for round selection, letter selection and solution checking.

**Verification:**
- [ ] Unit tests prove TV payloads do not contain the current unrevealed canonical solution, including crossword and edge-letter modes.
- [ ] Unit tests prove revealed characters and public presentation data are present while regia-only data includes the solution.
- [ ] A parity test prevents the transitional client and server round tables from drifting before Task 4.

**Dependencies:** None.

**Files likely touched:** `server/game-data.js`, `server/projections.js`, `tests/server-projections.test.cjs`.

**Estimated scope:** Medium.

#### Task 2: Add the LAN server, role claiming and protected static serving

**Description:** Add a Node built-in HTTP server that serves only safe shell assets, assigns one regia and one TV role without pairing codes for the trusted home LAN, and exposes same-origin command and SSE endpoints. The answer-bearing legacy `game.js` remains deliberately blocked until Task 4 replaces it with the network client.

**Acceptance criteria:**
- [ ] Server binds to the selected LAN interface and reports its reachable URL at startup; no code is required.
- [ ] Regia and TV each claim their role once without a code; one browser cannot hold both, and TV cannot call regia-only actions.
- [ ] Duplicate role claims receive a safe conflict error.
- [ ] Static serving uses an allowlist, rejects traversal, and never serves server-only data or session persistence files.
- [ ] The legacy `game.js` is blocked until Task 4 replaces its client-side answer table and a regression test proves the browser bundle is spoiler-free.
- [ ] SSE reconnect sends the current role-specific snapshot.
- [ ] Command authorization is role-scoped and duplicate command IDs cannot dispatch twice; business state mutation is added in Task 3.

**Verification:**
- [ ] Integration tests run the server on loopback and exercise claim, pair, role authorization, SSE snapshot/reconnect and forbidden paths.
- [ ] No external dependency is added.

**Dependencies:** Task 1.

**Files likely touched:** `server.js`, `server/auth.js`, `server/http.js`, `tests/server-http.test.cjs`, `.gitignore`.

**Estimated scope:** Medium.

### Checkpoint: Server Boundary

- [ ] Unit and integration tests pass.
- [ ] A TV-role test client cannot receive solutions or issue regia actions.
- [ ] Server-only files are not addressable over HTTP.

### Phase 2: Authoritative Match and Client Integration

#### Task 3: Implement server-owned match commands and recovery

**Description:** Move the current in-match state transitions to an authoritative server command handler, using the already approved rules module. Persist valid state atomically outside the static root and recover only validated, version-compatible state.

**Acceptance criteria:**
- [ ] Server validates round, duplicate-letter, wheel, penalty, Express, Triplete and solved-state transitions.
- [ ] Only the server chooses the wheel sector and angle/result.
- [ ] Invalid or repeated commands do not mutate score or spin twice.
- [ ] State survives client disconnect and can be recovered after server restart from the private data file.

**Verification:**
- [ ] Unit tests cover every command and forbidden state transition.
- [ ] Integration tests prove two clients observe the same result and reconnect receives the current snapshot.
- [ ] Recovery tests cover valid, malformed and unsupported-version state files.

**Dependencies:** Tasks 1-2.

**Files likely touched:** `server/state.js`, `server/commands.js`, `server/persistence.js`, `tests/server-commands.test.cjs`, `tests/server-recovery.test.cjs`.

**Estimated scope:** Medium.

#### Task 4: Replace local browser state with regia and TV session clients

**Description:** Replace the localStorage/BroadcastChannel and answer-bearing `game.js` with role-aware browser clients using HTTP commands and SSE snapshots. Preserve the regia workflow; add pairing/status and render only the redacted TV projection.

**Acceptance criteria:**
- [ ] Regia controls round, letters, solve, timer, score correction and PANIC through the server.
- [ ] TV renders the same visible match state and receives no answer data.
- [ ] Regia is the only role that can request or submit solution data.
- [ ] The legacy `game.js` is removed, the served browser bundle contains no canonical phrase or final-surprise text, and only server modules retain them.
- [ ] Network loss is visible; commands are disabled while disconnected; automatic reconnect restores current server state.
- [ ] Old local-only game state is not silently treated as authoritative.

**Verification:**
- [ ] Client tests verify role-specific views and command payloads.
- [ ] Two-client integration test exercises a regia action and verifies the TV projection updates.
- [ ] Verify reduced-motion/accessibility behavior of existing UI remains intact.

**Dependencies:** Task 3.

**Files likely touched:** `client/game-client.js`, `client/session-client.js`, `index.html`, `server.js`, server projection tests.

**Estimated scope:** Medium.

#### Task 5: Add TV remote spin control

**Description:** Add a TV-only prominent spin button with remote-friendly focus and a keyboard activation adapter; each physical OK action maps to a single server command. Show the spinning wheel/result from the server snapshot.

**Acceptance criteria:**
- [ ] TV view shows the configured 24-sector wheel and a visible/focusable spin button.
- [ ] OK/Enter/Space and native button activation trigger the same single spin command; key repeat and click/key duplication cannot double-spin.
- [ ] Wheel button is unavailable outside a wheel round, while another spin is pending, after round completion, or when disconnected.
- [ ] The phone regia sees the same sector, angle, pending value and resulting state.

**Verification:**
- [ ] Unit/browser event tests prove each activation produces at most one spin.
- [ ] Manual test the built-in TV browser and physical remote; record actual key behavior and focus visibility.
- [ ] Test click/touch fallback in desktop browser.

**Dependencies:** Task 4.

**Files likely touched:** `client/game-client.js`, `index.html`, client tests.

**Estimated scope:** Small.

#### Task 7: Apply revised scoring, wheel eligibility and bankruptcy

**Description:** Use the operator's provisional rebalanced distribution and vowel/penalty defaults in configuration, convert ordinary penalties to point deductions, retain the normal pot across rounds, and make Express failure reset the total pot. Numeric wheel availability is rounds 1-5, CruciRuota and L'Ultimo Round only.

**Acceptance criteria:**
- [ ] Wheel/config values match the revised provisional defaults and remain isolated from match-engine logic.
- [ ] Vowels spend the configured pot in regular rounds and discard any pending wheel result; final-Wonder vowels are free.
- [ ] Ordinary absent consonants and wrong solves deduct configured points, not seconds.
- [ ] An Express loss resets the total pot to zero; starting the Wonders clears the pot and no finale action changes or displays it.
- [ ] No wheel points, vowel cost or point penalties apply in the Wonders; Meraviglia 3's absent consonant instead consumes one finale second.

**Verification:**
- [ ] Unit tests cover regular and final wheel eligibility, no wheel payout for vowels, point penalties, Express bankruptcy and pot persistence.
- [ ] Existing rules stay marked provisional in the UI/configuration and documentation.

**Dependencies:** Tasks 3-4.

**Files likely touched:** `wheel-rules.js`, `server/match.js`, `server/projections.js`, `client/game-client.js`, tests.

**Estimated scope:** Medium.

#### Task 8: Implement the shared final-round timer and Wonder stages

**Description:** Remove countdown/timer controls from every non-Wonder round. Add one 60-second clock that starts on Wonder 1 Start, persists without reset across all three Wonder boards, and is controlled by each stage's Start/Stop controls. Start on Wonder 1 begins its selection; Start on Wonder 2 reveals edge letters; Start on Wonder 3 activates its board.

**Acceptance criteria:**
- [ ] Regular rounds have no timer display or timer action.
- [ ] One finale timer starts at 60 seconds once and resumes the same remaining value on later Wonders; Stop pauses it.
- [ ] Wonder 1 holds the TV letter projection until five consonants and one vowel are selected, then reveals the selected letters together.
- [ ] Wonder 1's five consonants and one vowel are selected by regia; the vowel is free because the pot is unavailable.
- [ ] Wonder 2 shows no letters before Start, then reveals every word's first and last letter; only a full-solution attempt follows.
- [ ] Wonder 3 has no numeric wheel, but regia can call consonants; each absent consonant consumes one second and the permitted vowel remains free.
- [ ] A finale timeout in any of the three Wonders blocks gameplay, announces the loss, and reveals the current board answer after three seconds without revealing the gift.

**Verification:**
- [ ] Fake-clock tests cover Start/Stop, stage changes, no reset, timeout/grace and each Wonder's projection gate.
- [ ] TV/regia integration test sees one shared remaining time and stage state.

**Dependencies:** Task 7.

**Files likely touched:** `server/match.js`, `server/projections.js`, `client/game-client.js`, tests.

**Estimated scope:** Medium.

#### Task 9: Add cell-level Superfast and alternating tile flips

**Description:** Require Start for all Triplete rounds. Revise Triplete Superfast to preview one random letter cell at a time, close it after one second, and after 20 seconds keep newly opened cells visible every two seconds. Add a half-second flip only to newly revealed cells on other boards, alternating reveal order direction.

**Acceptance criteria:**
- [ ] Each Triplete has an explicit Start control; no Triplete timer or numeric wheel appears.
- [ ] Superfast transient mode reveals exactly one individual tile for one second on a two-second cadence.
- [ ] After 20 seconds, one previously hidden tile becomes permanently visible every two seconds.
- [ ] Ordinary letter reveals animate only the newly opened tiles for 0.5 seconds; successive calls alternate L→R and R→L.
- [ ] Timer/status snapshots do not restart tile animations or flicker the entire board.

**Verification:**
- [ ] Fake-clock/state tests cover cell-level visibility, persistence after the 20-second threshold, and alternating animation order.
- [ ] Browser smoke check confirms no whole-board repaint animation.

**Dependencies:** Tasks 4 and 8.

**Files likely touched:** `wheel-rules.js`, `server/match.js`, `server/projections.js`, `client/game-client.js`, `index.html`, tests.

**Estimated scope:** Medium.

#### Task 10: Gate the final video and complete rehearsal instructions

**Description:** Switch to a video scene after a correct solution on the third Wonder. Reserve `media/finale.mp4` as the optional host-supplied asset; until it exists, render a non-error placeholder. Keep the asset unavailable to the TV until the final state allows it.

**Acceptance criteria:**
- [ ] Correct third-Wonder solve changes TV state to the video scene; incorrect solve/timeout never reveals the gift video.
- [ ] Video route is authenticated and gated by authoritative server state.
- [ ] Missing video shows a clear placeholder and does not break the session.
- [ ] README explains server startup, same-Wi-Fi pairing, timer stages and the optional video path.

**Verification:**
- [ ] Integration tests cover authorized video access, denial before the final solve, and missing-file fallback.
- [ ] Run a LAN rehearsal; manually verify the actual TV remote and Firefox/browser focus behavior.
- [ ] Confirm Pages remains manual-only.

**Dependencies:** Tasks 7-9.

**Files likely touched:** `server.js`, `server/match.js`, `server/projections.js`, `client/game-client.js`, `README.md`, tests.

**Estimated scope:** Medium.

### Checkpoint: Shared Match

- [ ] Regia and TV use one server-owned state on the same Wi-Fi.
- [ ] One remote OK produces exactly one server-authoritative spin.
- [ ] TV payload is confirmed spoiler-free.
- [ ] Server restart/reconnect behavior passes automated tests.

### Checkpoint: Ready for TV Rehearsal

- [ ] Full existing test suite passes.
- [ ] Local regia + TV session passes on the target Wi-Fi.
- [ ] Built-in TV browser + physical OK button is manually confirmed.
- [ ] No public deployment or solution exposure is introduced.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| TV browser emits vendor-specific remote key events | High | Use semantic focused button plus a small tested Enter/Space/OK mapping; keep click fallback; test the actual TV early. |
| Wi-Fi client isolation or firewall blocks peer access | High | Test two devices before the event; provide LAN IP/firewall checks and fallback to a single-device session. |
| Spoiler leaks through TV payload or static files | Critical | Move canonical phrases server-side; project only masked TV state; deny server/private paths in static serving; test payloads and routes. |
| Duplicate remote key events produce multiple spins | Medium | Ignore repeated keydown, gate while spin is pending, and make commands idempotent with command IDs. |
| Server restart loses or corrupts session | Medium | Atomic private state persistence, version validation, and recovery tests. |
| Untrusted LAN client attempts host actions | Medium on trusted home Wi-Fi | One-time role claim, role-scoped commands, same-origin checks, server-side authorization and command validation. |
| Existing v0.5 worktree changes overlap this feature | Medium | Preserve existing changes; implement local-sync work in separate commits and review file overlap before integrating. |

## Open Questions

- The current wheel values, vowel price, penalties, and bonuses are proposals. Keep configurable and provisional; confirm with Franci separately before production use.
- Physical remote key mapping and visual focus need confirmation on the target TV model.
- Confirm which laptop/computer will host the LAN server and that it can remain on during the game.

## Task List

The ordered checklist and progress markers are in `tasks/todo.md`.
