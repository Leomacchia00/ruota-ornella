# TV Remote Wheel and Local Sync Design

**Status:** Approved; gameplay rules updated 2026-12-14  
**Scope:** TV wheel control, shared local game state, final rounds and board animation

## Intent

Let Ornella spin the visible wheel directly from the TV's built-in browser using its physical remote, while Leo continues to run the game from the phone regia. Both screens must show the same authoritative game state during a match.

## Goals

- Show the configured numeric wheel on the TV with a prominent, focusable **GIRA LA RUOTA** control in wheel rounds.
- Let the TV remote's center/OK button trigger a spin; retain click/touch as a fallback.
- Keep letters, solution attempts, round selection, score corrections, timer, and PANIC in the phone regia.
- Reflect a spin result and subsequent regia actions on both devices.
- Keep full puzzle solutions off the TV client until revealed.
- Keep wheel values, vowel cost, penalties, and bonuses configurable and marked provisional.

## Non-goals

- GitHub Pages or a public cloud deployment for the match.
- Letting the TV select letters or enter a complete solution.
- Publishing the LAN match through GitHub Pages.
- Syncing across the public Internet or supporting multiple simultaneous TV screens.

## Approaches

1. **One local server on the host computer (selected).** The host serves the app and acts as the authoritative game-state service on the party Wi-Fi. TV and phone connect to the same LAN URL. This works without external Internet and matches the requested physical setup, but the host computer and local network must remain available.
2. **Cloud realtime backend.** A hosted service can sync devices across networks, but requires Internet, account/configuration work, and stronger production authorization. This is not needed for the agreed same-Wi-Fi setup.
3. **Static GitHub Pages.** Rejected for live play: it cannot coordinate shared state by itself, and deploying the current client-side puzzle data could expose solutions.

## Proposed interaction

```text
TV browser                                      Phone regia
┌────────────────────────────┐                 ┌────────────────────────┐
│ Current puzzle             │                 │ Round / letters        │
│                            │                 │ Solution / score       │
│ 24-sector wheel   [ GIRA ] │                 │ Timer / PANIC           │
│ Center/OK spins the wheel  │                 │                         │
└──────────────┬─────────────┘                 └───────────┬────────────┘
               └────────────── Local game server ─────────┘
                           authoritative state
```

- The TV view exposes one large semantic button. Focus is placed on it when the TV view opens. A non-repeating Enter/Space/OK key event and the button's normal activation trigger the same spin command; duplicate key-repeat/click events must not create two spins.
- The phone regia remains the sole surface for selecting letters, submitting/confirming a spoken solution, selecting rounds, correcting score, changing the timer, and invoking PANIC.
- The local server validates commands, chooses the sector once, updates state, then broadcasts the resulting state to both views. Clients do not independently roll the wheel.
- The TV receives only its presentation state and revealed characters. Full phrase data and solution checking remain in the host/regia trust boundary; do not include answers in a TV bootstrap payload or public static bundle.
- Home LAN simplification (2026-12-14): no startup or TV pairing code. The first browser to claim each role wins it; a browser already joined to one role cannot claim the other. Role cookies still keep regia and TV separate, and server-side authorization remains enforced. This accepts that anyone already on the trusted home Wi-Fi can claim an unused role.
- On disconnect, show a clear offline status and disable wheel commands until reconnection; reconnect reads the authoritative current state.

## Constraints and risks

- The built-in browser/remote must deliver a usable center-button event to the focused HTML control. Key names vary by TV vendor, so this needs a test on the actual TV. Pointer/touch remains a fallback.
- The current Python `http.server` preview is static-only and cannot coordinate phone and TV. The live setup needs a local application server reachable over the LAN, not `localhost` from the TV.
- GitHub Pages is not part of this design; the current repository contains spoiler material and must not be deployed publicly for this test.
- Proposed numerical values remain configuration, not confirmed show rules.

## Gameplay rule update — 2026-12-14

- The numeric wheel is available in regular rounds, CruciRuota and L'Ultimo Round. It is absent from all three Triplete boards and all three Ruota delle Meraviglie boards.
- The accumulated pot carries across regular rounds. Any Express miss (absent consonant or wrong full solution) is bankruptcy and resets the whole pot. The pot is cleared on entry to Ruota delle Meraviglie and is not used during those three boards.
- Provisional, configurable defaults: wheel `100×2, 150×3, 250×4, 300×4, 400×4, 500×3, 550×2, 650×1, 800×1`; vowel price `500`; absent consonant `−100 points`; wrong full solution `−250 points`; correct-solution bonus remains configurable at `500`.
- In regular rounds, buying a vowel deducts the configured price. If a wheel value is pending and regia chooses a vowel, that spin result is forfeited and no wheel points are awarded for the vowel. In the finale, its one permitted vowel is free because there is no pot.
- No countdown or timer controls appear in regular rounds. The finale has one persistent 60-second timer shared by all three Wonders. Start initializes it once on Wonder 1; later Start controls reveal/start their phase and resume the existing remaining time; Stop pauses it. Phase changes never reset the clock.
- Wonder 1: Start begins the phase. TV reveals no called letters until five consonants and one vowel have been selected in regia, then reveals those selected letters together.
- Wonder 2: Start begins the phase and reveals the first and last letter of every word (short words may be fully visible). It remains edge-only; regia submits the full solution.
- Wonder 3: Start begins the phase. Each absent consonant selected in regia consumes one second from the shared finale clock. At zero, all final play stops, the loss message appears, and after three seconds the current mini-board answer is revealed; the gift is not shown on a loss.
- All Triplete boards have an explicit Start control and no numeric wheel or game timer. In Superfast, one random individual letter cell opens for one second starting at round start, then one new preview begins every two seconds. During the first 20 seconds each preview closes. After 20 seconds, each newly selected random cell stays open permanently, one every two seconds.
- On ordinary boards, only newly revealed letter cells flip for 0.5 seconds; their reveal order alternates left-to-right and right-to-left between letter calls. Timer/status snapshots must not animate previously revealed cells.
- A correct solve of Wonder 3 switches TV to a video scene. The optional host-only asset path is `media/finale.mp4`; until supplied, show a placeholder. Serve the video only after the correct final solve.

These numeric values remain explicitly provisional; they can be changed in configuration without changing the game engine.

## Acceptance criteria

- TV and phone regia join one local session over the same Wi-Fi and display the same selected round, wheel angle/result, score, revealed letters, and solved/eliminated state.
- One physical remote OK press creates exactly one spin; wheel result, pending value, and angle agree on both clients.
- A spin command is rejected while an incompatible action is pending (penalty, eliminated/solved round, non-wheel round, or disconnected session).
- TV can never fetch the full unrevealed phrase from its page source, boot payload, or state-update messages.
- Regia continues to operate its existing game controls and PANIC, with changes reflected on the TV.
- Connection loss is visible; reconnect restores the current server-owned state without creating a second spin.
- Browser/remote behavior is manually tested on the target TV model before relying on it for the party.
