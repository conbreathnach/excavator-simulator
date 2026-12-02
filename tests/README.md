# Tests

Headless checks for the game. They drive the real page (`index.html` + `js/game.js`) in Chromium through
[Playwright](https://playwright.dev) using the `window.__game` debug object (`step(seconds, controls)` advances the
simulation without rendering). Software WebGL (SwiftShader) is fine, so no GPU is needed.

```bash
npm run build:dev                    # un-minified bundle (or: node build.mjs --dev); the tests also run on the production bundle
NODE_PATH=$(npm root -g) node tests/e2e8.cjs      # Playwright installed globally; or install it locally
```

`lib.cjs` starts a tiny static server and opens the page with `?quality=high`. Screenshots land in `tests/out/` (git-ignored).

| Script | What it checks |
|---|---|
| `physics-test.mjs`, `maps-test.mjs` | Node-only: rigid bodies on the heightfield, every map generates and is valid |
| `e2e1` / `e2e2` | Boot, menu → play, scripted dig / swing / dump cycle |
| `e2e3` | Xbox controller: stick / trigger / bumper / D-pad / button mapping (ISO and SAE), menu navigation, pause |
| `e2e4` | Dump truck arrives, gets loaded, pays and leaves |
| `e2e5`, `e2e6` | Breaker on concrete, ripper on frost, auger holes, compactor, grapple, magnet |
| `e2e7` | Phone layout and touch levers (emulated iPhone, landscape) |
| `e2e8` | Every audio one-shot and the continuous mixer under all weather / maps |
| `e2e9`, `e2e10` | Screenshots of every map; regenerates the pictures in `docs/` |
| `e2e11` | Fuel burn, refuel, photo mode, screenshot download |
| `e2e12` | Driving into obstacles and steep slopes |
| `e2e13` | Every menu screen at desktop and phone size (overflow check) |
| `e2e14` | Real clicks through map / machine / settings / pause / reroll flows |
| `e2e15` | Digging from the tool, chase and overhead cameras |
| `e2e16`, `e2e17`, `e2e18` | Magnet variants, thumb, tiltrotator, pallet forks lifting pallets |
| `e2e19` | Sieve bucket versus normal bucket |
| `fuzz.cjs` | Random control sequences, every attachment on every map (`MAPS=`, `CLS=` to narrow) – exceptions, NaNs, runaway values |
| `soak.cjs` | 20 minutes of game time: heap, cost per simulated second |
| `perf1`–`perf5` | CPU cost of the simulation, world build time, per-subsystem frame profile, physics breakdown |
| `quality.cjs` | First-run GPU preset, `?quality=` override, automatic effect reduction |
| `tips.cjs` | Onboarding tip wording per device and lever pattern |
| `stats-footer.cjs` | Main menu footer: current site plus lifetime totals |
| `pwa.cjs`, `subpath.cjs` | Manifest, service worker, offline reload, hosting under `/excavator-simulator/` |
