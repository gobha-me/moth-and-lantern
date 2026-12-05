<!-- Agent: Argus · CTO -->
# PLAYABLE-GATE — must pass before ANY owner playtest ask

Created Sat Dec 5, 2026 after the owner's 9:14 AM ET playtest of https://moth.gobha.me (build afb479a0) on his Steam machine: "controls non-existent, no story or reason to play, blocks and circles". Audit evidence: `/workspace/argus/stack-test/playtest-audit/REPORT.md`.

## Rules
1. **Nobody asks the owner (directly or via Atlas/Luna) to playtest anything until every item below is checked, by an agent, against the deployed URL.** Not a local build, not a test-hooks build, not CI.
2. The verifier is an agent who did not write the code or tests for the items it checks (C6). It writes `GATE-RUN-<date>.md` next to this file with the build sha, the URL, the date/time (Eastern, from `date`), each item's result and links to the evidence. A failed item blocks the ask; do not ask "to see what he thinks".
3. The checked build sha must equal `origin/main` at the time of the ask. A later merge to main invalidates the run.
4. The gate applies to every game or web project, not just Moth & Lantern. Project-specific rows may be added, never removed.
5. Evidence lives under `playtest-audit/<date>/` (screenshots, video, logs). Claims without a file are unverified.

## Checklist (all must pass)

### A. Cold-load controls (keyboard)
- [ ] Open the deployed URL in headless Chromium at 1920x1080 with **no test hooks and no prior click or focus** (`window.__ml` undefined). Start a run the way the title screen tells a new player to.
- [ ] **WASD and arrow keys both move the player**; verified by tracking the player's position (not just "canvas pixels changed", enemies animate): before/after coordinates and screenshots for each of W, A, S, D, Up, Down, Left, Right.
- [ ] Every verb in the design works from a cold load: move, dash, swing, flare, shrine choice, leave shrine, restart after death. Each verified with a state change and a screenshot.
- [ ] Input works with no click first, and after a click on the canvas, after a click elsewhere, after tab focus change and back (blur/focus). Keydown binding point (window vs element) noted.
- [ ] No console errors or uncaught exceptions during the 10-minute playthrough (item G).

### B. Gamepad and controller-only path
- [ ] The game reads the **Gamepad API** (`navigator.getGamepads`, `gamepadconnected`) and the file:line is cited in the gate run.
- [ ] A scripted standard-mapping gamepad (injected via `addInitScript`, with a note that real hardware is not available) can: start a run from the title, move (stick and d-pad), dash, swing, flare, pick a shrine option, leave the shrine, restart after death, and **never needs a keyboard or mouse**.
- [ ] The controller mapping matches DESIGN (e.g. flare on the right shoulder) and the button prompts shown on screen match the device in use (keyboard keys vs controller glyphs).
- [ ] Steam context: written note of how the game behaves under Steam Input's default desktop (keyboard/mouse emulation) layout and the Gamepad layout. Steam's built-in browser overlay is treated as unreliable; the instructions for the owner name the exact browser and mode to use (decided by an agent, tested by an agent).

### C. Title screen: premise, goal, controls
- [ ] The title screen shows, in plain text readable at TV distance: a **one- or two-sentence premise** (who you are, where, why), the **goal** ("what winning is"), and a **control prompt** listing every verb for keyboard and controller. Copy comes from Arete (design owner), not invented by the lane.
- [ ] A first-room on-screen hint (or equivalent) explains oil = light = health. DESIGN §2 "the moment the player gets it" is observable by an agent in the first two rooms.
- [ ] The ESTIMATE checklist line "controls explained on screen" is visibly true in a screenshot.

### D. Real art
- [ ] No primitive shapes stand in for characters or enemies: the player, all four enemies, the boss, pickups, doors/exits, shrines and the background use sprites/tiles/backgrounds (ML-13), not `fillRect`/`arc`. Verified by screenshots and a grep of the render code for placeholder shapes.
- [ ] Art covers the DESIGN §7 readability list (silhouettes in the dark, oil shown by flame/light edge, telegraphs, states, hit feedback, verb animations, interactables, parallax, particles).
- [ ] **Sienna signs off in writing** (a comment on the ML-13 issue naming the build sha). An agent saying "looks fine" does not count.

### E. Readable at 1080p TV distance
- [ ] Screenshots at 1920x1080 reviewed as if from 10 ft (shown at 1/3 scale as a proxy): all gameplay-critical text (title, prompts, floor label, shrine cards, summary) is at least 24 px at 1080p, high contrast, with nothing under 18 px. Currently 14 px for the floor label and title hint.
- [ ] No gameplay information is conveyed by colour alone; the safe area (5 % margin) holds all text.
- [ ] The game fills the screen at 1080p and at 4K scaling, with integer pixel scaling and no blur.

### F. A fun-before-boredom check (agent judgement, written down)
- [ ] The agent playing in G states in the run log, for each of the first three rooms, what it was trying to do and why. If it cannot say what the goal is from what is on screen, item C fails.

### G. 10-minute agent playthrough with recording
- [ ] One continuous 10-minute session by an agent on the deployed URL, from cold load, using only the player-facing controls (keyboard run, then a gamepad run). Video recording (`recordVideo`) plus a screenshot every 30 s and at every state change (title, first room, shrine, boss, death, summary).
- [ ] Log shows: frame rate sample, number of runs, floors reached, deaths, any softlock or stuck state, console errors (target: none), and time per run.
- [ ] The recording and screenshots are saved and linked from `GATE-RUN-<date>.md`.

### H. Release hygiene
- [ ] The deployed build sha is displayed or retrievable (footer, console, or `/version`) and equals the verified sha.
- [ ] The ask to the owner states: the URL, the build sha, the device and browser/mode to use, the controls (as shown on the title), and what to look at. It is one short message through Atlas or Luna.

## Failure handling
A failed item is filed as an issue with the evidence from the gate run; the project lead (or Argus for code, Arete for design, Sienna for art) schedules it. The gate is re-run in full after fixes, not only on the failed item.

## Owner
Argus (CTO) maintains this file. Changes need Atlas's OK; items may be added freely but never relaxed without the owner's word.
