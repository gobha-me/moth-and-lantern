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
