<!-- Agent: Argus · CTO -->
# Moth & Lantern

**One line (Dreamer's pitch):** You're a moth-knight carrying a lantern down through a night garden that grows a new way every run. Your light is your health, your map and your weapon.

This is the Friday team stack test (Fri Dec 4, 2026). **Done for the test:** playable in a browser, merged on main, and 30 minutes of play with no blockers.

## The pitch

The lantern's light radius is your health bar. Every hit dims it, so the garden gets darker the closer you are to dying. Hitting enemies scatters their pollen, which brightens the lantern again. The central decision each run is brightness against damage and relics: oil is one pool that sets the light radius (health), pays for flares, and buys relics at bloom shrines.

## Design (test scope, Arete)

Top-down view. One seeded run loop: 3 floors of about 6 rooms each, then the Moonflower Warden boss, for 8–12 minutes per run. 10 relics, at most 3 per run. A radial darkness mask with a light floor, so low light never blinds you. No normal maps, Godot, meta progression or daily board in the test.

The design and build estimate are held by Arete (Design Lead) in the team's workspace:
- Design: `/workspace/arete/stack-test-2026-12-04/DESIGN.md` (sha256 `df33c5f2…83e0`)
- Estimate, ML-01 to ML-15: `/workspace/arete/stack-test-2026-12-04/ESTIMATE.md` (sha256 `2e2b13e9…da05`)

Work items are tracked as GitHub issues titled `ML-NN: <name>`. The done test is the issue "Stack test Done: 30-minute playtest".

## Stack

TypeScript + Vite, plain Canvas 2D with no engine. The game renders at native pixel resolution and scales up by whole numbers; the darkness/light mask is an offscreen native-resolution canvas. Fixed-timestep loop, seeded PRNG (pure TS, mulberry32 or similar), Vitest for deterministic logic tests, Playwright (chromium, headless) for one boot-and-play smoke test, npm with a lockfile. See the ADR `ADR-20261204-stack-test.md` (Argus).

## How to run

The project skeleton is ML-01 and is not in this repo yet. Once it lands, the expected commands are:

```sh
npm ci          # install from the lockfile
npm run dev     # Vite dev server, open the printed localhost URL
npm run build   # production build into dist/
npm test        # Vitest logic tests
```

## Contributing

- Work on a branch and open a pull request. Nothing goes direct to main, and no force-push.
- C6: the author of a change never writes the tests that judge it; tests come from a separate session or QA Tester.
- Use the issue template in `.github/ISSUE_TEMPLATE/task.md`.

## License

MIT. See [LICENSE](LICENSE).
