# Moth & Lantern: scoped design for the Friday stack test {#ml.top}

**Author:** Arete (Design Lead) · **Date:** Fri Dec 4, 2026 · **Input:** Dreamer's pitch, `/workspace/dreamer/pitches/2026-12-04-stack-test/` (index.md, 1-moth-and-lantern.md)
**Done for the test:** playable in a browser, merged on main, and 30 minutes of play with no blockers.
**Build estimate:** see `ESTIMATE.md` beside this file.

## 0. Scope in one line {#ml.scope}

A **top-down** pixel-art action roguelite in the browser. One seeded run loop: 3 floors of 6–8 rooms each (plus a shrine), ending in a boss, for a target of **8–12 minutes per run** and **3 or more runs in 30 minutes**. **10 relics**, a **light floor** so low light never blinds you, a **light pool that is also the shrine's refill, traded against relics**, and a **radial darkness mask**. No normal maps, Godot, meta progression or daily board in the test.

Decision · Arete · 07:10 ET · pitch says "2D side-view"; the brief wants 2D **or** 2.5D · **Top-down.** From the side, platforms, pits and "what's below me in the dark" add vertical readability problems and a platforming feel the pitch never asked for. From above, the radius reads as a circle of safety on the map, and "the lantern is your map" becomes literally true. Sienna can still do a 3/4 overhead view if she wants depth.

## 1. The core loop on an index card {#ml.loop}

> **MOTH & LANTERN (test scope)**
> **Verbs:** move · **swing the lantern (flail)** to hit enemies · **flare** (burn oil, push back everything around you) · **dash** · **choose at a bloom shrine**: brighten (refill) or take a relic (keep the oil you have)
> **Costs:** hits drain oil, and oil is the light radius, which is your health. Every flare costs oil. A relic never refills you, so every relic taken is a refill you gave up.
> **Win a room:** clear it or pass through it. **Win a run:** beat the Moonflower Warden on floor 3.
> **Why another run?** A new seed, new relic offers, and one question left over from the last death: "Should I have banked that oil?"

The pitch's central decision stays intact and is literal: brightness against damage/relics, paid from one pool.

## 2. The light-as-health model {#ml.light}

**Oil (0–100)** is one pool with three jobs. It sets the light radius (health bar), it's ammo for flares, and it's the currency for relic shrines. All numbers below are starting values to tune, not promises.

| | What happens |
|---|---|
| **Hit grace** | After a *discrete* hit (contact, projectile, boss hit, spore burst) the player has **0.4 s** of hit immunity with a flicker. Continuous drains (Dewleech, spore clouds) and thorns are not covered. Dash i-frames are separate. |
| **Drains** | Enemy contact or projectile: −12. Hazard tile (thorns, acid dew): −8. Sporeling burst: −10. **Flare: −8.** Boss hits: −15. |
| **No passive drain** | Standing still or exploring does not dim you. A timer on health punishes thinking, and the brief's tactics games reward thinking. |
| **Refills** | Enemy dies and drops **pollen motes** (+4 oil each, auto-collected inside your radius). **Dewdrop** pickup (+20, one or two per floor, placed by the seed). **Bloom shrine: brighten** (see below). |
| **Light radius** | Linear from oil. At 100 oil the radius is about 38% of the screen's short side. At 0 it's the floor. |
| **Light floor** | The visible radius never drops below about 18% of the screen's short side (roughly the oil-35 radius), and the area beyond it is **never fully black**: a dim blue ambient glow (about 15–20% brightness) with enemy silhouettes. Low light means *less detail, worse threat reads*, not blindness. The pitch's risk #2 asked for this floor; it's confirmed as a requirement. |

Decision · Arete · 07:10 ET · pitch risk #2 ("light as health could feel punishing") · No passive drain, and a minimum visible radius. Losing oil must be caused by the player's fight or their own flares, and must never make the game unreadable.

**Bloom shrines (the refill-or-relic choice).** One per floor, at its end. Exclusive choices: **brighten** (refill to the oil cap) or **take a relic** (one of the two on offer). Taking a relic means walking away with the oil you arrived with; brightening means leaving full but with no relic. Arriving at a shrine near death is the moment the decision gets sharp.

- **Brighten is allowed at any oil below full** (Decision · Arete · 2026-12-05 05:53 ET · Schell, lens of risk/reward; Burgun on costs · reason: the earlier "pay 25, then refill to full" never subtracted from the final oil, so it was a gate, not a price, and it locked out exactly the players at the sharpest moment). The real price of brighten is the relic you give up. The choice is lopsided by state on purpose: low oil usually brightens, healthy usually takes the relic, and about 25–70 oil is the real decision. It refills to the current oil cap (80 with Steady Flame).
- **At full oil** the first option reads **"Move on: take nothing"**. It resolves the shrine, so the skip exists only where brighten would do nothing (no dominated button).
- **No leaving unresolved.** The Leave button and exit zone unlock after a choice. A choice is final and stored per run by room id; a resolved shrine never offers a second pick.
- **UI:** three cards (Brighten | Relic A | Relic B) under "Bloom shrine: choose one". Each shows its consequence before the click (for example "Oil 38 → 100 (+62). No relic." or "Oil stays at 38."), relic cards show their drawback, and nothing is disabled without a reason in text. After the choice the others read "Not taken" and Leave shrine unlocks. Shrine and exit buttons take Enter and Space when focused. Source: Nielsen heuristics 1 and 5.

**Big radius vs small radius**

| | Big radius (high oil) | Small radius (low oil) |
|---|---|---|
| See | Threats and telegraphs early; dew and shrine locations | Only what's close; enemy silhouettes in the gloom |
| Be attacked | **Lurewings** wake and dive when you light them | Lurewings stay dormant |
| Fight | Comfortable; room for errors | Stingers feel sudden; one mistake can kill |
| Shrine | Arrives healthy: a relic costs you little | Arrives dim: a relic means leaving dim, and brighten is the tempting refill |

So a big radius is safe against ordinary enemies and dangerous against light-hungry ones, and a small radius is the reverse. There is no radius that is simply better.

**The moment the player "gets it".** Second or third room: the player sees their oil shrink when hit *and* the circle close in, at the same moment. Then they kill a Stinger, the pollen flies home, and the circle opens again. That's when light becomes a resource you can earn back, not a countdown.

**Failure.** Oil reaches 0. The flame gutters out in a short animation, the run ends on a summary screen (floors cleared, relics held, seed, time), and one key or tap starts a new seed. No lives, no continues.

## 3. One run {#ml.run}

- **Structure:** 3 floors × 6–8 rooms (plus the shrine) in a branching graph (2–3 choices per step), then the **Moonflower Warden**. Room types: combat (most), hazard (thorns/acid dew, optional shortcut), shrine (1 per floor), quiet (a dewdrop and lore-free breathing room).
- **Floor graph (Decision · Arete · 2026-12-04 10:10 ET · Slay the Spire / FTL map structure; Burgun, meaningful decisions · reason: one fork then forced merges is a single decision per floor, a near false choice):** each floor has **at least 2 choice points**, each offering 2–3 exits, before the final merge. A route visits 4–5 rooms of the floor's 6–8, then the shrine. **Neither count includes the shrine** (Decision · Arete · 2026-12-04 10:20 ET · §3 timing, about 3 min per floor at roughly 35–45 s per room · reason: 4–5 rooms fill the floor's time budget; 6–8 leaves enough unvisited rooms for two real forks). 6–8 replaces the earlier 5–7.
- **Rooms, doors and hits {#ml.rooms}** (Decision · Arete · 2026-12-05 05:53 ET · Fitts's law; Slay the Spire / FTL map conventions; Hades and Binding of Isaac entry conventions; Schell, lenses of feedback and clarity · reason: a fork needs readable doors, arrival must not be the most dangerous moment, and the Stinger lunge was a 40-oil-per-second death spiral). Starting values to tune:
  - **Doors:** east wall, stacked, spacing 40 px or more, **radius 16 px**, always open (no clear-to-unlock; §1 says clear or pass through). A glyph above each door shows the room type behind it (combat, hazard, quiet, shrine).
  - **Entry:** west edge (about x=40, y=90), facing east. No enemy spawns within 56 px of the entry or 24 px of a door (deterministic nudge, so same seed = same placement). Transition is a **0.2 s fade**, then **0.6 s entry grace** (hits do nothing, flicker).
  - **Stinger recovery:** after a lunge resolves, no new lunge for **0.6 s** (a punish window; roughly one hit a second at worst).
  - **Floors cleared** in the summary = shrines reached; the Warden fight counts as 3.
  - **Exit buttons** are a test hook only, not player-facing. Leave shrine is the only exit button players see.
  - **Frame stalls never cost oil:** the sim clock starts at real run start, and catch-up is clamped to 100 ms.
- **Hazard rooms (Decision · Arete · 2026-12-04 10:10 ET · Schell, risk/reward lens · reason: the risk must be the player's choice):** a hazard room is an **optional shorter route**: taking it skips one room on the way to the shrine at the price of hazard drain. It is in MVP scope, and it never sits on the only path.
- **Shrine placement (Decision · Arete · 2026-12-04 10:10 ET · §2 spend-or-bank needs every run to reach it · reason: the shrine is the floor's one guaranteed decision):** the shrine is **always the floor's terminal room**, every route passes through it, and its exit leads to the next floor (on floor 3, to the Warden).
- **Last merge (Decision · Arete · 2026-12-04 10:45 ET · same sources as the floor graph · reason: a separate merge room is a forced room with no choice):** the shrine itself may be the final merge point. A separate merge room before it is not required.
- **Timing:** about 1.5–2 min per floor-room-cluster, about 3 min per floor, about 2 min for the boss. **Target 8–12 min per run**, and first runs shorter because deaths come early. **30 minutes = about 3–4 runs.** Deaths are expected and are part of the content.
- **Seed:** shown on the title and the run summary, and typeable to replay. Same seed = same room graph, enemy placement, shrine offers and dewdrop locations. A random seed button is the default.
- **Difficulty curve:**
  - Floor 1: Stingers and Sporelings. Teaches swing, pollen and the light floor.
  - Floor 2: adds Lurewings. Teaches "bright is not always safe".
  - Floor 3: adds Dewleeches and mixed groups. Teaches prioritising what to kill in which light.
  - Boss, the Moonflower Warden: a bloom that **closes its petals in bright light** (damage-resistant while the player is bright) and **opens in dim light** (vulnerable, but so is the player). Phases alternate with spore volleys that can be flared away. It turns the core trade-off into a fight.

## 4. Enemy set (4 + boss) {#ml.enemies}

| Enemy | Behaviour | The light decision it asks |
|---|---|---|
| **Stinger** (moth-eaten wasp) | Chases in a straight line, melee | Baseline. Kill for pollen, or skip and lose the refill? Teaches the swing. |
| **Sporeling** (puffball) | Slow, drifts; **bursts on death** into a spore cloud that drains oil if you're close | Kill it from range of its burst, **flare** it (flare pushes spores away), or leave it. The flare costs oil, so it's oil against oil. |
| **Lurewing** (firefly-moth) | **Dormant in gloom, wakes and dives at the player when inside the light radius** | Shrink your presence: stand off and let it sleep, kill it fast with a flare, or accept the risk of a big radius. Punishes "always bright". |
| **Dewleech** | Slow; **latches on and drinks oil** (−3/s) until shaken off by a dash or flare; while latched it **glows**, briefly lighting the area around you | Is borrowed light worth the drain? Dash out (tempo) or flare (oil)? Punishes standing still. The glow must be rendered while latched; it is visual only and does not change the oil radius used for pickup or Lurewing wake (Decision · Arete · 2026-12-05 05:53 ET · Schell, lens of clarity). |
| **Moonflower Warden** (boss) | See §3 | Bright means safe and can't hurt it; dim means vulnerable and can hurt it. |

**Flare (Decision · Arete · 2026-12-04 10:45 ET · Schell, lens of feedback; Burgun, meaningful decisions · reason: the flare is a panic button paid in oil, so it must clearly buy space and a free follow-up hit, but never erase a threat for free).** Starting values to tune:
- **Radius:** about 27% of the screen's short side (48 px at a 180 px short side), between the light floor (18%) and full light (38%), so the burst is always visible even when dim.
- **Stagger:** 0.5 s, long enough to follow with one lantern swing.
- **Knockback:** 24 px for enemies. Spore clouds are pushed to the flare's edge.
- **Key:** E on keyboard (next to WASD), right shoulder on a gamepad. No cooldown; the −8 oil cost is the limiter.
- **Spore clouds are pushed, not cleared:** a flared cloud moves out and keeps its remaining lifetime and its drain. Clearing would make the flare strictly better than spacing and remove the "oil against oil" choice. Boss spore volleys follow the same rule.

## 5. Relics: 10, each one changes a decision {#ml.relics}

Relics are offered **2 at a time at bloom shrines** (one per floor, 3 per run), so a run ends with at most 3 relics. That's the intended stacking ceiling (see §8).

| # | Relic | One line |
|---|---|---|
| 1 | **Glass Wick** | The light radius is 25% bigger at the same oil, but each hit drains 4 more oil. |
| 2 | **Ember Trail** | Dashing leaves a burning line for 2 s that damages enemies; each dash costs 2 oil. |
| 3 | **Nightcloak** | Stingers and Sporelings outside your radius don't chase you, but pollen only flies to you from within **half** your radius (walk onto the rest). |
| 4 | **Dew Reservoir** | Store up to 20 oil that can't be drained by hits; you can pour it back at any shrine. |
| 5 | **Long Chain** | The swing reaches 50% further, but recovers 0.15 s slower. |
| 6 | **Steady Flame** | The light floor rises (minimum radius about 25%); oil above 80 is capped at 80. |
| 7 | **Moth Dust** | A flare leaves a glowing decoy for 3 s that draws enemies; the flare costs 3 more oil. |
| 8 | **Black Glass** | Damage dealt while your oil is below 35 is doubled. |
| 9 | **Petal Shield** | Once per room, the first hit is absorbed; if you hold Dew Reservoir, it drains the stored oil instead. |
| 10 | **Pollen Chorus** | Killed enemies drop +2 pollen, but Dewdrops restore 10 instead of 20. |

**Relic offers and stacking {#ml.offers}** (Decision · Arete · 2026-12-05 05:53 ET · Burgun and Nielsen heuristic 5; Slay the Spire / Binding of Isaac offer conventions; Elias/Garfield/Gutschera on snowballing · reason: dead or duplicate offers are false choices). Starting values:
- **Offer pool:** only implemented relics; it grows as relics ship. A seed replayed after the pool grows may show different offers.
- **No duplicates:** never offer a held relic, never the same relic twice at one shrine. A skipped relic may return. Offers come from a per-shrine seeded shuffle filtered by held relics when the shrine opens, so same seed plus the same earlier choices gives the same offers. `takeRelic` rejects a held id.
- **Radius stacking:** base radius from oil, then × Glass Wick, then max with Steady Flame's floor (45 px). One effective radius drives light, pollen pickup, Lurewing wake, Nightcloak and the Warden. Invariant: at oil 35 or less, no combination reaches the Warden's 46 px closed-petal threshold.
- **Glass Wick:** the extra 4 drain applies only to accepted discrete hits (contact, projectile, boss hit, spore burst), not to swallowed hits, thorns or continuous drains. Its bigger radius also widens pollen pickup (upside) and Lurewing wake (cost).

**Synergy pairs (intended):**
- **Nightcloak + Black Glass:** sneak past light-hungry enemies while dim, then hit them hard. A stealth-dim build.
- **Ember Trail + Long Chain:** reach plus a burning retreat line; a hit-and-dash build that spends oil for tempo.
- **Dew Reservoir + Petal Shield:** stored oil becomes a second health bar you control.

**Known-bad combinations:**
- **Steady Flame + Black Glass: not a trap (corrected 2026-12-05).** The earlier note said the raised floor makes "below 35" harder to reach. It doesn't: Black Glass triggers on oil, Steady Flame raises radius. With both you keep a wider view at doubled damage, a mild synergy. No warning for this pair.
- **Glass Wick (bigger radius) vs Lurewings:** a bigger radius wakes more Lurewings, so Glass Wick is self-limiting on floors 2–3. That's intended, not a bug.
- **Nightcloak + Steady Flame:** the higher floor wakes more Lurewings, weakening stealth. Allowed; it's a trade. The shrine shows a one-line warning on this pair, both directions: "Steady Flame keeps your light wide, so Nightcloak hides you less."

## 6. Between-run meta {#ml.meta}

**Minimal: only a local best.** The title screen lists the last seed and the best floor/time reached on this browser. Nothing unlocks.

Reason: the test's goal is 30 minutes of play with no blockers, and unlocks add save-state bugs and pacing work without adding a decision inside a run. Replay comes from seeds and relic variety. Unlockable moth species (pitch) go to the graveyard (§9).

## 7. What the art must carry (needs, not direction) {#ml.art}

Sienna owns the look. The game needs art that:

1. **Reads in the dark.** The player, enemies and pickups need silhouettes that stay recognisable at the dim ambient level.
2. **Shows oil level without the HUD.** The lantern's flame size/colour and the light pool's edge should change with oil.
3. **Telegraphs danger before contact.** Each enemy needs a visible wind-up (Stinger lunge, Sporeling swell, Lurewing wake-up shimmer, Dewleech reach).
4. **Shows states:** Lurewing dormant vs awake; Dewleech latched; boss petals closed vs open.
5. **Gives hit feedback:** player hurt flash, oil-loss flicker, enemy hit flash, death burst that releases pollen.
6. **Animates the core verbs:** moth-knight idle, run (4–6 frames), swing, flare, dash, death; each enemy move and attack.
7. **Marks interactables in gloom:** dewdrop glint, shrine glow, exit door.
8. **Carries the 24-bit+ look:** layered backgrounds (2–3 parallax layers is enough for the test), particles (fireflies, spores, pollen), and a wide palette with deep blue-black night and warm amber light.
9. **Keeps tiles clean under the mask:** the lighting is a mask over the scene, so tiles must not rely on baked highlights that fight it.

## 7a. Controls, title and first minute {#ml.playable}

*Added 2026-12-05 after the playtest on a TV couch setup found no working controls, no stated goal and unreadable text. This was a design gap in this document, now closed. Audit evidence: `playtest-audit/REPORT.md` (Argus). Issues: D1 #68 (title), D2 #69 (first minute), D3 #70 (controls), D4 #71 (10-foot UI). Everything here is a starting value, to be tuned by play.*

### Controls {#ml.controls}

**Why this section exists.** Controls were never specified (only "keyboard; gamepad optional"), so the build shipped arrow keys only, and the playtest on a TV couch setup found nothing playable. Verbs, not buttons, are the design; the mapping below is the contract for the lanes and for the gate. Every number is a starting value.

**Rules of the scheme**
- **Single-stick, move-facing; no aim stick.** You face the way you last moved (the code already does this). The swing is a 120° arc, 26 px reach, in front of you; dash goes where you hold, or where you face if you hold nothing. A second aim axis would add a skill the arc does not need.
- **Keyboard and gamepad are equal.** Every verb, menu and shrine choice is reachable from either alone. The mouse is never required.
- **Three verbs, three buttons.** Swing, dash, flare, plus pause. Nothing else is bound in a run.
- **On the pad, A confirms in menus and dashes in play, never both on one screen,** and a release latch (below) stops a press from carrying across a screen change.

**Keyboard**

| Verb | Keys |
|---|---|
| Move | **W A S D** and **arrow keys**, both always live. Opposite keys cancel; diagonals are normalized |
| Swing | **Space** |
| Dash | **Shift** (either) |
| Flare | **E** |
| Pause / back | **Esc** (also **P** to pause) |
| Confirm | **Enter**; **Space** also presses a focused button |
| Menus and shrine cards | Arrows or W/A/S/D move focus; Enter confirms |
| Start from the title, restart from the summary | **Enter** (E no longer starts a run) |

**Gamepad** (W3C "standard" Gamepad mapping, which is what Steam Input's Gamepad layout presents; indices in brackets)

| Verb | Primary | Also works |
|---|---|---|
| Move | **Left stick** [axes 0,1] | **D-pad** [12–15]; D-pad wins if both are held |
| Swing | **X** (left face) [2] | **RT** [7] |
| Dash | **A** (bottom face) [0] | **LT** [6] |
| Flare | **RB** [5] | **Y** (top face) [3] |
| Pause | **Menu / Start** [9] | none |
| Confirm (title, shrine, summary, pause) | **A** [0] | none |
| Back (close pause, leave a sub-panel) | **B** (right face) [1] | none |
| Menus and shrine cards | Left stick or D-pad moves focus | none |
| Summary: same seed again | **X** | none |
| Unbound in a run | B, LB, L3, R3, right stick, View | |

Prompts show the **primary** only; aliases exist for reach (triggers for players who keep thumbs on the sticks) and for small pads.

**Evaluating the placeholders (A start, B dash, RB flare)**
- **A = confirm / start: keep.** Bottom face button is confirm on Xbox and Steam menus.
- **B = dash: change to A.** B is Back everywhere a controller player has learned menus, and dash is the verb most often pressed under pressure. A dash on the bottom face button matches Hades, where Xbox defaults are Attack X, Dash A, Special Y, Cast B (Outsider Gaming and ShortcutPosters controller tables). This game has no aim stick, so the right thumb is free to live on X and A.
- **RB = flare: keep.** The flare is the panic button, so it sits on a finger that is not already on a stick or a thumb button; Y is the alias. A slow, paid-for oil spend belongs off the face-button cluster you hit by reflex.
- **Swing = X (+RT).** X is attack in Hades; RT is the shooter-trained instinct.
- **Release latch (prevents the shrine double-press).** A and Enter both confirm in menus and dash/start in play. A button that opened a screen is ignored until it is released, and a button held when a screen closes does nothing in play until released.

**Why not twin-stick** (Decision basis). Isaac and Enter the Gungeon use a second stick because their projectiles fly where you aim, independent of where you walk (Isaac wiki, controller layout; Enter the Gungeon wiki, gamepad dodge direction). Our swing is a wide short arc, so facing is a tactical consequence of movement rather than a separate aim. Post-MVP playtest question: do players want to swing backwards while retreating? If yes, add a right-stick **facing override** (not an aim-and-fire stick).

**Analog rules**
- **Radial deadzone 0.25** on the left stick (inner), rescaled so output starts at 0 just outside it; clamp at 0.95. Facing updates only when the stick is outside the deadzone.
- **Speed is full-speed once outside the deadzone.** No analog walk speed, so stick and keyboard play identically and the sim stays deterministic.
- **Menu navigation:** stick must pass 0.5 to move focus; first repeat after 0.4 s, then every 0.12 s; no wrap-around on shrine cards (three cards in a row, edges stop).
- **Triggers** count as pressed above 0.5.
- **Remap and options: post-MVP.** Required for release (Hades and Isaac both ship control menus), not for the next playtest. A "Controls" card in the pause menu shows the current mapping from day one.

**Pause**
- **Esc / P / Menu** pauses and **freezes the sim** (the 100 ms catch-up clamp already protects the clock). The pause card shows **Resume, Controls (the mapping for the active device), Hints (on/off, "show hints again"), Abandon run (asks first)**.
- **Auto-pause** on window blur, tab hidden, and **gamepad disconnected**. No input is read while paused except menu navigation.

**Device detection and prompts**
- **Last-used device wins.** Any keydown or mouse click on a UI control switches to **keyboard**; any gamepad button press or stick beyond the deadzone switches to **gamepad**. Mouse movement alone never switches (a Steam trackpad or stick-as-mouse would flicker the prompts).
- **Glyph family by `Gamepad.id`:** contains "054c" or "PlayStation" → PlayStation (✕ ○ □ △, L1 R1); "057e" → Switch; "28de" or "Steam" → Steam (Deck/Controller); otherwise **Xbox** (A B X Y, LB RB). Standard-mapping indices are positional, so glyphs are chosen **by physical position** (index 0 shows A on Xbox, ✕ on PlayStation). Unknown pads fall back to the Xbox set with letters in circles.
- **Never show keyboard glyphs for a controller input, or the reverse** (Steamworks Steam Deck and Steam Machine compatibility checklist, Controller Glyphs).
- **Text input on a gamepad:** the seed field is keyboard-only. The gamepad path never requires typing: **Begin** and **Replay last seed** are reachable by stick and A (Steamworks checklist, Text Input).

**Steam context (written note for the gate)**
- Steam's default **Desktop** layout emulates keyboard and mouse; a browser then sees no gamepad. This game is playable there only if the layout's d-pad or stick sends arrows/WASD **and** Space, Shift, E are mapped, so **the playtest instructions must tell the player to use the "Gamepad" layout** (Steam Input's controller layout, not desktop), in a normal browser window rather than Steam's overlay browser, which Argus's audit reports as unreliable. The game can't detect which layout is active, so before any input the title shows both start prompts ("Press Enter or A to begin"), and switches to one device's prompts after the first real input.

Decision · Arete · 2026-12-05 09:25 ET · Hades default Xbox bindings (X attack, A dash, Y special, B cast); Binding of Isaac and Enter the Gungeon twin-stick layouts; W3C Gamepad standard mapping; Steamworks Deck/Machine checklist (Controller Support, Controller Glyphs, Text Input) · **WASD and arrows both move; Space/Shift/E on keyboard; X/RT swing, A/LT dash, RB/Y flare on pad; A confirm, B back, Menu pause; single-stick move-facing; radial deadzone 0.25; remap post-MVP; B-dash rejected.** Reason: dash is the most pressed panic input and belongs on the bottom face button; B is Back; a melee arc doesn't need an aim stick; the gate needs one named mapping.


### Title and summary copy {#ml.title}

One screen, no scrolling, no lore system. It answers four questions in the order a player asks them: *what is this, what do I do, how do I do it, how do I start.* All sizes are in (§ ml.tv-ui) (body text about 2.6% of screen height, about 28 px at 1080p).

**Layout, top to bottom, centered column (max about 60% of screen width, inside the 5% safe area):**

```
                     MOTH & LANTERN

      The garden has gone dark. You carry the last lantern,
      and its light is your life.

      GOAL   Reach the shrine on every floor.
             Beat the Moonflower Warden on floor 3.

      CONTROLS (active device, large)
        [glyph] Move      [glyph] Swing    the lantern hits in front of you
        [glyph] Dash      slip past a hit  [glyph] Flare   shove enemies back, costs oil
        [glyph] Pause
      (other device, one dimmed line)
        Keyboard: WASD/arrows · Space · Shift · E · Esc      (or: Gamepad: stick · X · A · RB · Menu)

                 [ Press Enter to light the lantern ]        (gamepad: "Press (A) to light the lantern")
                     Seeded run…     Last seed: ______   Best floor 2   Best time 7:41
                                                                    build <sha>
```

**Exact copy**
- **Premise (one line, two clauses):** "The garden has gone dark. You carry the last lantern, and its light is your life."
- **Goal (two short lines):** "Reach the shrine on every floor." / "Beat the Moonflower Warden on floor 3."
- **Controls block** has one row per verb, in this order, each with the glyph(s) of the active device and a six-word-or-fewer reason:

| Verb | Keyboard prompt | Gamepad prompt | Reason line |
|---|---|---|---|
| Move | `W A S D` or `← ↑ ↓ →` | `Left stick` or `D-pad` | (none) |
| Swing | `Space` | `X` | "Hit what's in front of you" |
| Dash | `Shift` | `A` | "Slip past a hit" |
| Flare | `E` | `RB` | "Shove them back. Costs 8 oil" |
| Pause | `Esc` | `Menu` | (none) |

- **Start prompt:** the primary button is **"Light the lantern"** and starts a **random run** (the default, focused on load). Keyboard: "Press **Enter** to light the lantern." Gamepad: "Press **A** to light the lantern." Before any input, both: "Press **Enter** or **A** to light the lantern."
- **Secondary:** "Seeded run…" opens the seed field (keyboard typing; pad users use "Replay last seed", which appears once a seed exists). The existing "Last seed / Best floor / Best time" lines stay as a quiet footer. Show the **build sha** in the footer (gate item H).
- **Removed:** "Press E outside the seed field to start with a flare." E no longer starts a run.

**Adapting to the last-used device.** On load, show both start prompts. On the first keydown, the controls block becomes the keyboard set (large) with the gamepad set as one dimmed line; on the first pad press or stick movement, the reverse. It re-evaluates continuously on the title and on the pause "Controls" card (rules in (§ ml.controls)).

**Why this copy** (Decision · Arete · 2026-12-05 09:25 ET · Schell, lens of clarity and the lens of the problem statement; Koster, *A Theory of Fun* (players need the pattern before they can enjoy it); Xbox Accessibility Guideline 101 · reason: the premise gives the one metaphor that makes the HUD readable (light is life) in under ten words, the goal names the win state the player can see on floor pips, and the controls come from (§ ml.controls) so the title and the bindings cannot drift). Evocative words are limited to "garden", "dark" and "last lantern"; no names, factions or history until there is a lore pass.

**Run summary lines (what a loser tries next)**

The summary keeps "Lantern extinguished" and its stats, and adds **one hint line** under the title, chosen deterministically from the run's facts (first match wins), plus two buttons: **Light the lantern** (new random run, primary) and **Same seed again**.

| # | If the run shows | Hint (one line) |
|---|---|---|
| 1 | Flares used = 0 | "You never flared. It costs 8 oil, shoves everything back, and buys one free swing." |
| 2 | Last damage was Dewleech drain | "Dewleeches drink your light until you dash or flare. Don't stand and swing." |
| 3 | Last damage was a Lurewing | "Lurewings wake in bright light. Dim down, or flare them first." |
| 4 | Last damage was a spore cloud or burst | "Spores burn oil. Pop sporelings from range, or flare the cloud away." |
| 5 | Died to the Warden | "The Warden's petals close in bright light. Hit it when your light is low." |
| 6 | Reached floor 2 or later holding no relic | "No relic yet. Take one when your oil is above 50; brighten when it's below." |
| 7 | Anything else | "Every kill drops pollen. Fight to refill your light, not just to survive." |

Victory line: "The garden remembers your light." with the same two buttons. The run must record, for this table: flares used, last damage source, relics held, floors cleared. (Decision · Arete · 2026-12-05 09:25 ET · Burgun, meaningful decisions (feedback must point at a decision, not a verdict); Schell, lens of feedback · reason: the run ends in under a minute for new players, so the loss itself has to say what to try differently.)


### First minute and why play {#ml.onboarding}

**Promise of the first 60 seconds.** Before the first minute ends, the player has (1) **seen the goal** (floor pips ending in the Warden's flower, a shrine door symbol), (2) **done each verb once on purpose**, (3) **watched their light shrink and grow because of what they did**, and (4) **made their first real choice** (a fork with two or three symbol-marked doors). No tutorial level, no text wall: the first room is the lesson. Sources: Koster, *A Theory of Fun* (fun is learning a pattern; teach it as a pattern, not a manual); Schell, lens of the problem statement and lens of feedback; World 1-1 in *Super Mario Bros.* (a text-free first level where open space teaches movement and the first enemy forces the one new verb; Miyamoto's account in Game Developer, "How Miyamoto built Super Mario Bros.' legendary World 1-1", and the Goomba-over-Koopa change reported there).

**What must be learned, in order:** move → swing → pollen is light → flare costs oil → dash slips attacks → doors have symbols → the shrine is the floor's goal. Everything else (Lurewings, Dewleeches, relic effects) is taught by its own first appearance, later.

**The Threshold (floor 1, room 1).** A fixed hand-set layout, the same for every seed; the seed still drives later rooms. Starting values:
- **Layout:** entry west (x≈40, y≈90), open floor with two low obstacles, and **two or three doors on the east wall** (the first fork; every door shows its room-type symbol). A faint trail of dim pollen motes leads from the entry toward the doors, so "go that way" needs no word.
- **Enemies:** **two Stingers only**, at **70% speed**. Stinger A starts about 110 px east of the entry, awake. Stinger B arrives **5 s after A is first hit or 12 s into the room, whichever is first.** No Sporelings, Lurewings or Dewleeches here.
- **Mercy floor:** in the Threshold, **oil cannot fall below 30** from enemy hits. It is a kindness that teaches (the circle visibly shrinks, the player can't die before understanding), not a cheat: it ends when the player leaves the room.
- **No dewdrop, no hazard** in this room. The first dewdrop is placed in room 2 or 3 by the seed.
- **Room 2** (first seeded room, floor 1) keeps floor 1's rule (Stingers and Sporelings) with Sporelings no earlier than room 2.

**Contextual prompts: the whole system.** One prompt on screen at a time, near the player (above the lantern, inside the safe area), short, with the active device's glyph. It never pauses the game or covers the action. It shows when its trigger fires, **stays until the player does the thing** (or 12 s, then fades and re-arms on the next trigger up to two times), and is **marked learned and never shown again** (stored locally; pause menu: "Show hints again").

| Prompt (≤ 6 words + glyph) | Trigger | Gone when |
|---|---|---|
| "Move" + move glyph | 1 s after the room fades in | the player has moved 24 px |
| "Swing" + swing glyph | first enemy within 70 px | the first swing |
| "Flare" + flare glyph, "shoves enemies back (−8 oil)" | 2 enemies within 60 px of the player, or the first hit taken | the first flare |
| "Dash" + dash glyph, "slip past hits" | first enemy wind-up (lunge telegraph) within 50 px | the first dash |
| Door legend (symbol key, once, ≥ 28 px) | within 60 px of a door the first time | the player enters a door |
| "Bright light wakes Lurewings" | first Lurewing wakes (floor 2) | 5 s |
| "Dash or flare to shake it off" | first Dewleech latch (floor 3) | it is shaken off |
| "Spores burn oil. Back off, or flare." | first Sporeling burst within 60 px | 5 s |

**Backstop so nobody misses a verb:** during rooms 1–3 of a player's first runs, a **slim verb strip** (swing, dash, flare glyphs and one-word labels) stays at the bottom-left inside the safe area. It disappears once all three verbs have been used once, and is shown on demand in the pause **Controls** card.

**Making light = health legible (the HUD cue).**
1. **Lantern gauge**, top-left in the safe area: a lantern icon whose flame and glass fill track oil, with the **number** next to it (e.g., `78`). Not colour alone: height and the number carry it.
2. **Delta floaters:** at every oil change a floater at the player reads `−12` or `+4` (sign and shape; downward vs upward drift), and the radius edge **pulses once** (a 0.15 s bright ring) in the direction of the change.
3. **The first oil change of the run ever** (first hit or first flare) shows a one-time callout pointing at the lantern gauge: **"Oil is your light. Your light is your life."** (4 s).
4. **Below 25 oil**, the gauge flame gutters and the radius edge flickers, plus an audio cue if audio exists (Sienna/Audio own the sound; the cue must also have a visual form).

**The moment the player gets it** (made observable): after the first oil loss the circle visibly shrinks, the callout fires; then the player kills a Stinger, pollen flies home and the circle opens again (if oil is below 100). If they were never hit, the flare still spends 8 oil and the next pollen refills it. This is the loop from (§ ml.light) made explicit in the first room rather than discovered in the third.

**Why play: what the player can see from second one**
- **Goal line, always on screen** (top-right, safe area): `Floor 1 / 3` with three pips, the last drawn as the Moonflower; the shrine door is the symbol on the final door of each fork; the Warden is a silhouette under pip 3.
- **A decision inside a minute**: the Threshold's doors are the first fork. The player picks a route by symbol (combat, hazard, quiet, shrine).
- **A reason to come back**: the summary's one-line hint and "Same seed again" (see (§ ml.title)).

**First-minute timeline (target)**

| Time | Player does | The game shows |
|---|---|---|
| 0–5 s | Reads the title (they already know the goal), presses Enter / A | Fade in, lantern full, floor pips (goal), "Move" prompt |
| 5–15 s | Moves toward the doors, meets Stinger A | "Swing" prompt at 70 px |
| 15–30 s | Kills A (or is hit once) | Pollen flies home; oil callout if any oil changed |
| 25–40 s | Stinger B arrives; a second enemy near | "Flare" prompt, and "Dash" at the lunge |
| 40–55 s | Clears or evades, walks to the doors | Door legend; symbols on the doors |
| 55–60 s | Picks a door (the first choice) | Fade, room 2, "Floor 1 / 3" |

**Gate checks this implies:** first-oil-change callout visible in a screenshot; each prompt's trigger logged as an event (`hint:shown:<id>`, `hint:done:<id>`); first-door decision reached in about 60 s by a scripted player; the verb strip present in rooms 1–3 and gone after three verbs.

Decision · Arete · 2026-12-05 09:25 ET · Koster, *A Theory of Fun*; Schell (lenses of clarity, feedback, problem statement); Super Mario Bros. World 1-1 (Game Developer, Miyamoto) · **A fixed teaching room (the Threshold) with slow Stingers and a mercy floor of 30, a one-prompt-at-a-time contextual system that waits for the verb, a lantern gauge plus delta floaters as the light=health cue, and a goal line with floor pips always on screen.** Reason: the 2026-12-05 playtest found no reason to play and no way to learn the verbs; a loop the player can't read in a minute doesn't get a second minute.


### 10-foot UI {#ml.tv-ui}

**Target.** A 1080p TV at couch distance (about 10 ft), also fine on a 1280×800 handheld and a 4K TV. The playtest happened in that setup; the gate's checks (item E) are only as good as the numbers below.

**What is on screen today (main at afb479a).** The world is a **320×180 native canvas**, scaled by the largest **integer** factor that fits (6× at 1080p, 12× at 4K, 4× at 1280×800 with letterbox bars), with `image-rendering: pixelated`. All text is **DOM text at 14–16 px CSS** (floor label 14 px; title hint 14 px; panels 16 px; headings 28–40 px), plus two **canvas-drawn 10 px labels** (door numerals; Warden hint). At 1080p the DOM text is about half of what a console guideline asks for.

**Text size (starting values; all in units of screen height so one setting scales everything)**

| Role | Size | At 1080p | At 1280×800 | At 4K | Examples |
|---|---|---|---|---|---|
| Display | 6.0% of height | 64 px | 48 px | 130 px | Game title |
| Heading | 3.7% | 40 px | 30 px | 80 px | "Bloom shrine: choose one", "Lantern extinguished" |
| **Body (minimum for anything the player must read to play)** | **2.6%** | **28 px** | **21 px** | **56 px** | Premise, goal, prompts, card text, hint line, HUD number, floor label |
| Caption (never gameplay-critical) | 2.2%, **never below 22 px at 1080p and 16 px absolute** | 24 px | 18 px | 48 px | Seed, build sha, "Not taken" |

- **Why 28 px body at 1080p:** Xbox Accessibility Guideline 101 asks for at least **26 px body height (descender to ascender) on console at 1080p, 52 px at 4K**, and 18 px for PC. A 28 px CSS font renders at roughly 26 px body height (verify with the XAG measuring method on a screenshot). A TV from a couch is the console case. The PLAYABLE-GATE's 24 px floor is the caption tier; nothing gameplay-critical goes below body.
- **Steam Deck:** Valve's compatibility checklist requires text legible at 12 inches, "the smallest on-screen font character should never fall below 9 pixels in height at 1280x800" (12 px recommended). The tiers above clear that on the handheld (the Caption tier is 18 px at 1280×800).
- **In-canvas text:** gameplay-critical text moves to the DOM layer, which stays crisp at any scale and reachable by screen readers. The canvas keeps **icons only** (door symbols, pickups, floaters drawn with the pixel font at **≥ 5 canvas px** cap height, which is 30 px at 1080p). The 10 px door numerals and the Warden hint label become symbols and DOM text.
- **Text scaling (post-MVP, layout must survive it):** XAG 101 wants text scalable to 200%. Layouts use the height-relative units above, so a ×1 / ×1.25 / ×1.5 setting is a single multiplier; the title, shrine cards and pause card must not clip or overlap at ×1.5 (scroll vertically, never both ways).

**Safe area and overscan**
- **Title-safe: all text, HUD and prompts inside a 5% inset on every edge** (96 px wide, 54 px high at 1080p). Microsoft's Xbox screen-areas page gives a 1080p title-safe area of 1720×1000 (96 px left/right, 40 px top/bottom, the inner 90%), and the Windows 10-foot paper says the inner 85–90% depending on mode; 5% on all sides equals the 90% HDTV title-safe; the Windows paper's 85% is the cautious option if a TV is seen cropping the HUD, and we revisit then.
- **Gameplay-critical world objects** (doors, shrine, player start, pickups) sit **at least 5%** from the edges of the 320×180 canvas (16 px horizontally, 9 px vertically). Today's doors at x=270 (50 px from the edge) and y 45–135 pass; the entry at x=40 passes.
- **The page background** is the world's dark color, so letterbox bars at non-integer fits are invisible, not white or grey.
- **Fill:** integer scale that fills the screen at 1080p and 4K (already true); at other sizes, bars rather than blur.

**Contrast**
- **Text on its panel: at least 7:1** for body and caption (WCAG 2.x AAA, 1.4.6), because TV glare and distance eat contrast. Current panel colors already pass: `#f1e7d6` on `#191e2a` is 13.6:1; `#bab7c6` on `#191e2a` 8.5:1; `#ffca83` on `#191e2a` 11.1:1; the Not-taken card `#bdbdbd` on `#25272d` 7.9:1. Keep those or better.
- **Text over the game always sits on an opaque or near-opaque panel (at least 85%).** Never bare text on the scene; the lighting mask darkens it unpredictably.
- **Non-text:** focus ring, glyph outlines and door symbols at least **3:1** against what's behind them (WCAG 1.4.11). The current panel border `#776953` on `#191e2a` is 3.1:1; the focus ring is 4 px or thicker at 1080p and uses a bright outline (`#a9d6ff` on the panel passes).
- **No gameplay information by colour alone** (WCAG 1.4.1): door types are shapes, oil change is `−12` / `+4` plus direction, enemy telegraphs have a shape change not just a tint.
- **Avoid 1-px details and thin horizontal lines** (Windows 10-foot paper): scale-ups use 2-px lines at least; the pixel art is always an integer multiple.

**Layout (all inside the safe area)**
- **Top-left:** lantern gauge and oil number (§ ml.onboarding). **Top-right:** floor pips with the Warden flower. **Bottom-center:** one contextual prompt line, above the action. **Bottom-left:** the verb strip (first runs), the build sha is bottom-right in the caption tier.
- **Shrine:** a centered panel with **three equal cards** side by side (Brighten, Relic A, Relic B), each at least 28 px body text, at most 4 lines, consequence on the last line. Not the current top-left docked box. The focused card has the 4 px ring and a raised edge; a controller player can move among cards with stick or D-pad and confirm with A.
- **Title and summary:** a centered column about 60% of screen width, lines no longer than about 45 characters, buttons at least **64 px tall** at 1080p (about 6% of height) with 24 px gaps.
- **Pause card:** the same column, with the active device's controls.
- **Hit areas are for the mouse only; focus order is the real navigation** (stick/D-pad) and is always visible when the pad is the last-used device.

**What must be readable without any text** (Schell, lens of clarity): oil level (flame and light radius), enemy wind-ups, Lurewing dormant/awake, Dewleech latched glow, door room type, shrine location, pickups and pollen, Warden petals open or closed, hit feedback. Text names and costs things; it is never the only carrier of danger.

**Prompt glyphs per device:** the glyph set is chosen by the last-used device and `Gamepad.id` per (§ ml.controls). Glyph height is **at least 36 px at 1080p** (taller than the body text it sits in, per XAG 101: text inside glyphs meets the same minimum). Keyboard keys are drawn as key caps with the key name (`Space`, `Shift`, `E`) at body size. Sienna owns the art of the glyph set (A3, #74).

Decision · Arete · 2026-12-05 09:25 ET · Xbox Accessibility Guideline 101 (26 px at 1080p console, 52 px at 4K, 200% scaling); Steamworks Steam Deck and Steam Machine compatibility page (9 px minimum at 1280×800, 12 px recommended); Xbox screen areas (title-safe 90%) and Windows 10-foot experience paper (85–90%); WCAG 2.x 1.4.1, 1.4.3, 1.4.6, 1.4.11 · **Body text 2.6% of screen height (28 px at 1080p), caption never below 22 px, 5% safe inset, 7:1 text contrast on opaque panels, gameplay text in the DOM, glyphs at least 36 px.** Reason: the playtest read the game from a couch; today's 14–16 px text is half the console minimum, and the numbers above also work on a handheld and a 4K TV.


**Art-facing rulings (Decision · Arete · 2026-12-05 09:40 ET · Sakurai, *Thinking about game design* on generous hitboxes; Enter the Gungeon and bullet-hell convention of a small player hurtbox; WCAG 2.1 SC 2.3.1 (three flashes) · reason: contact must feel fair in the player's favour, and nothing may strobe).**
- **Hit areas:** the art grows to 14–16 px. The **player's hurtbox stays small** (radius 4). **Enemies' hittable area grows to match their art** (radius about 7), so a swing that visibly connects lands. Enemy contact-damage radius goes up modestly to 5–6.
- **Door glyphs:** inside the door's dark centre at 13×13. The door is the icon.
- **Hit grace:** a steady ghost for the whole grace (dimmed, dotted rim), with no flicker or pulse.
- **Flame read:** three sizes at oil ≤35, 36–70 and >70. 35 matches the light-floor point. The gauge number carries the exact value.

## 8. Anti-pattern check {#ml.antipatterns}

| # | Anti-pattern | Source lens | Risk here | Fix |
|---|---|---|---|---|
| A1 | **Death spiral / negative feedback runaway:** losing light makes it harder to earn light | Schell, *The Art of Game Design*, lens of feedback (balancing feedback loops); Elias, Garfield & Gutschera, *Characteristics of Games* (positive feedback and runaway leaders, inverted for losers) | **High.** Dim = worse threat reads = more hits = dimmer. | Light floor + dim ambient with silhouettes (§2). Pollen auto-collects inside radius, and enemies near you are inside it even when dim. Black Glass gives dim play upside. Boss vulnerable when dim. |
| A2 | **Dominant hide-in-the-dark strategy** | Burgun, *Clockwork Game Design* (a dominant strategy removes decisions); Costikyan, *Uncertainty in Games* (information uncertainty must create decisions, not avoidance) | **Medium.** If gloom is safe, players camp. | Lurewings are safe only while dim *but* you need pollen from kills to refill and to buy relics. Oil doesn't regen passively, so hiding gains nothing; it only delays. No passive drain, so hiding isn't punished either; the pressure is *opportunity cost*. |
| A3 | **Relic stacking / snowball** | Elias/Garfield/Gutschera (snowballing); MDA (Hunicke, LeBlanc, Zubek): dynamics emerging from mechanics | **Low–medium.** Max 3 relics per run. | Cap offers at 3 per run. Relics trade off (each has a cost). No duplicate offers (see Relic offers and stacking). Flag known-bad pair. |
| A4 | **One currency, three jobs = confusion or collapse into one use** | Koster, *A Theory of Fun* (players learn the pattern; if one use dominates, the pattern is solved); Burgun (ambiguous decisions) | **Medium.** If brighten is always better than relic, or vice versa. | Brighten has no oil price; its cost is the relic given up, so tune relic strength against the refill near mid oil (about 25–70). Playtest: track which choice players make at each oil band. |
| A5 | **Light as health unreadable** | Schell (lens of clarity / feedback); pitch risk #2 | **Medium.** | Radius *and* flame animation show oil. HUD oil number optional. Light floor. |
| A6 | **Blurry lighting vs pixel art** | Pitch risk #1 | **Medium.** | Mask rendered at native pixel resolution with stepped/banded falloff, then scaled by integer factor; nearest-neighbour scaling. Sienna's call on banding vs soft. |
| A7 | **Unproven = block** | Arete rule | — | "Unproven" is never a reason to block. Every flag above has a fix that can be tested in the 30-minute play. |

## 9. Graveyard: what the full pitch had that the test drops {#ml.graveyard}

- 4 biomes (Rose Thicket, Pond Edge, Compost Deep, Moonflower Crown) → **1 biome**, 3 floors
- 3 bosses + 1 secret boss → **1 boss**
- About 30 relics → **10**
- 3 unlockable moth species → none
- Daily seed with local best-time board → **seeded runs + local best only**
- Godot release for Linux / itch.io → **browser only**
- Normal-mapped real-time lighting → **radial mask**
- 6–8 parallax layers → **2–3**
- 12–24 frame enemy animations → whatever fits the test; readability first
- Side-view → **top-down** (see §0)

## 10. Why the brief would come back {#ml.why}

Because every run asks the same sharp question Into the Breach and FTL ask (spend the resource that keeps you alive now, or save it for the upgrade that wins later), and the light closing in makes that question visible on screen every second.

Agent: Arete
