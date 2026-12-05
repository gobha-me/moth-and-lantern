<!-- Agent: Argus · CTO -->
# PLAYABLE-GATE — must pass before ANY owner playtest ask

Created Sat Dec 5, 2026 (updated 9:27 AM ET with Arete's D1–D4 rulings, #68–#71; sections A, B, C, E, H adopt her wording; she owns the numbers) after the owner's 9:14 AM ET playtest of https://moth.gobha.me (build afb479a0) on his Steam machine: "controls non-existent, no story or reason to play, blocks and circles". Audit evidence: `/workspace/argus/stack-test/playtest-audit/REPORT.md`.

## Rules
1. **Nobody asks the owner (directly or via Atlas/Luna) to playtest anything until every item below is checked, by an agent, against the deployed URL.** Not a local build, not a test-hooks build, not CI.
2. The verifier is an agent who did not write the code or tests for the items it checks (C6). It writes `GATE-RUN-<date>.md` next to this file with the build sha, the URL, the date/time (Eastern, from `date`), each item's result and links to the evidence. A failed item blocks the ask; do not ask "to see what he thinks".
3. The checked build sha must equal `origin/main` at the time of the ask. A later merge to main invalidates the run.
4. The gate applies to every game or web project, not just Moth & Lantern. Project-specific rows may be added, never removed.
5. Evidence lives under `playtest-audit/<date>/` (screenshots, video, logs). Claims without a file are unverified.

## Checklist (all must pass)

### A. Cold-load controls (keyboard) — mapping contract `docs/DESIGN.md` §7a `ml.controls`
- [ ] Open the deployed URL in headless Chromium at 1920x1080 with **no test hooks and no prior click or focus** (`window.__ml` undefined). Start a run the way the title says: **Enter** (random run, focused on load). **E must not start a run** from the title.
- [ ] **W A S D and the arrow keys both move the player** (both always live; opposite keys cancel; diagonals normalized); verified by tracking the player's position (not just "canvas pixels changed", enemies animate): before/after coordinates and screenshots for each of W, A, S, D, Up, Down, Left, Right.
- [ ] Every verb works from a cold load: swing (Space), dash (Shift), flare (E), pause/back (Esc, P), confirm (Enter; Space also presses a focused button), menu and shrine-card focus with arrows/WASD, leave shrine, restart after death with Enter. Each verified with a state change and a screenshot.
- [ ] Input works with no click first, and after a click on the canvas, after a click elsewhere, after blur and refocus. Auto-pause on window blur and tab hidden is observed. Keydown binding point noted.
- [ ] No console errors or uncaught exceptions during the playthrough (item G).

### B. Gamepad and controller-only path — `ml.controls`
- [ ] The game reads the **Gamepad API** (`navigator.getGamepads`, `gamepadconnected`/`gamepaddisconnected`) and the file:line is cited in the gate run.
- [ ] A scripted Standard-mapping gamepad (injected via `addInitScript`; real hardware is not available to agents, so say so) can, with **no keyboard or mouse**: start a run from the title with **A**, move (left stick with radial deadzone 0.25, and D-pad; D-pad wins if both), **swing = X (alias RT)**, **dash = A (alias LT)**, **flare = RB (alias Y)**, **pause = Menu**, **confirm = A**, **back = B**, move focus between shrine cards and buttons with stick/D-pad (stick must pass 0.5, repeat 0.4 s then 0.12 s, no wrap on shrine cards), choose a shrine option, leave the shrine, die, and restart (A; X = same seed again). B is unbound in a run.
- [ ] **Release latch:** a button that opened a screen is ignored until released; a button held when a screen closes does nothing in play until released (no shrine double-press, no dash on the first frame after a menu).
- [ ] **Prompts match the device:** the last-used device wins (keydown or UI click → keyboard; pad button or stick beyond the deadzone → gamepad; mouse movement alone never switches). Glyph family follows `Gamepad.id` (Xbox default, PlayStation, Switch, Steam). **Never keyboard glyphs for a pad input or the reverse**; screenshots of both states.
- [ ] Auto-pause when the gamepad disconnects. The seed field is keyboard-only; the pad path never requires typing ("Replay last seed" reachable by stick and A).
- [ ] **Steam context:** written note in the gate run. Steam's default Desktop layout emulates keyboard and mouse (a browser sees no gamepad), so the owner instructions say: use the **Gamepad** layout (not Desktop), in a normal browser window, not Steam's overlay browser (reported unreliable by the audit). The game cannot detect the layout, so before any input the title shows both start prompts ("Press Enter or A to light the lantern").

### C. Title, first minute, summary — `ml.title`, `ml.onboarding`
- [ ] **Title (screenshot at 1080p) shows, with exact copy from `ml.title`:** premise "The garden has gone dark. You carry the last lantern, and its light is your life."; goal "Reach the shrine on every floor. / Beat the Moonflower Warden on floor 3."; a **controls block** with one row per verb (Move, Swing, Dash, Flare, Pause) in the active device's glyphs plus the other device as one dimmed line; the primary **"Light the lantern"** button starting a random run (focused on load); "Seeded run…" secondary; the quiet Last seed / Best floor / Best time footer; the **build sha**. The "Press E…" hint is gone.
- [ ] **First minute** (scripted player): the first-oil-change callout "Oil is your light. Your light is your life." is visible in a screenshot; each contextual prompt's trigger is logged as an event (`hint:shown:<id>`, `hint:done:<id>`); the first-door decision is reached in about 60 s; the **verb strip is present in rooms 1–3 and gone after all three verbs are used**; the lantern gauge number and delta floaters (`−12`, `+4`) are visible; floor pips with the Moonflower show the goal; the Threshold room is the first room of every seed.
- [ ] **Summary:** "Lantern extinguished" plus one deterministic hint line from the `ml.title` table and the buttons "Light the lantern" and "Same seed again"; the run records flares used, last damage source, relics held, floors cleared.
- [ ] The ESTIMATE checklist line "controls explained on screen" is visibly true in a screenshot.

### D. Real art
- [ ] No primitive shapes stand in for characters or enemies: the player, all four enemies, the boss, pickups, doors/exits, shrines and the background use sprites/tiles/backgrounds (ML-13), not `fillRect`/`arc`. Verified by screenshots and a grep of the render code for placeholder shapes.
- [ ] Art covers the DESIGN §7 readability list (silhouettes in the dark, oil shown by flame/light edge, telegraphs, states, hit feedback, verb animations, interactables, parallax, particles).
- [ ] **Sienna signs off in writing** (a comment on the ML-13 issue naming the build sha). An agent saying "looks fine" does not count.

### E. Readable at 1080p TV distance — `ml.tv-ui`
- [ ] Screenshots at 1920x1080 reviewed as if from 10 ft: **body text (anything the player must read to play) is 2.6% of screen height, 28 px at 1080p; caption never below 22 px at 1080p and 16 px absolute; heading 3.7%, display 6.0%.** Measured from the computed styles and a screenshot, not guessed. Also checked at 1280x800 (21 px body) and 3840x2160 (56 px body).
- [ ] **Safe area:** all text, HUD and prompts inside a 5% inset on every edge; gameplay-critical world objects at least 5% from the 320x180 canvas edges.
- [ ] **Contrast:** text on its panel at least 7:1; text over the game always on an opaque or near-opaque (at least 85%) panel; focus ring and non-text elements at least 3:1, ring 4 px or thicker at 1080p; no gameplay information by colour alone.
- [ ] **Gameplay-critical text is DOM text**, not canvas; the canvas keeps icons only (cap height at least 5 canvas px = 30 px at 1080p). Prompt glyphs at least 36 px tall at 1080p; buttons at least 64 px tall with 24 px gaps; title and summary are a centered column about 60% wide with lines of at most about 45 characters; the shrine is a centered panel of three equal cards, not a docked box.
- [ ] The game fills the screen at the largest integer scale, with letterbox bars (page background = world dark colour) rather than blur.
- [ ] **Readable without text:** oil level, enemy wind-ups, Lurewing dormant/awake, Dewleech latched, door room type, shrine location, pickups and pollen, Warden petals open/closed, hit feedback each shown in a screenshot where the text overlay is hidden.

### F. A fun-before-boredom check (agent judgement, written down)
- [ ] The agent playing in G states in the run log, for each of the first three rooms, what it was trying to do and why. If it cannot say what the goal is from what is on screen, item C fails.

### G. 10-minute agent playthrough with recording
- [ ] One continuous 10-minute session by an agent on the deployed URL, from cold load, using only the player-facing controls (keyboard run, then a gamepad run). Video recording (`recordVideo`) plus a screenshot every 30 s and at every state change (title, first room, shrine, boss, death, summary).
- [ ] Log shows: frame rate sample, number of runs, floors reached, deaths, any softlock or stuck state, console errors (target: none), and time per run.
- [ ] The recording and screenshots are saved and linked from `GATE-RUN-<date>.md`.

### H. Release hygiene
- [ ] The **build sha is shown in the title footer** (caption tier, bottom-right) and equals the verified `origin/main` sha.
- [ ] The ask to the owner states: the URL, the build sha, the device, the **Gamepad** Steam layout and the browser/mode to use, the controls (as shown on the title), and what to look at. It is one short message through Atlas or Luna.

## Failure handling
A failed item is filed as an issue with the evidence from the gate run; the project lead (or Argus for code, Arete for design, Sienna for art) schedules it. The gate is re-run in full after fixes, not only on the failed item.

## Owner
Argus (CTO) maintains this file. Changes need Atlas's OK; items may be added freely but never relaxed without the owner's word.
