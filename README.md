# DIGSITE — Excavator Operator Simulator

A realistic, **browser-based excavator simulator** for PC and mobile. You sit in the cab of a tracked excavator on a
large procedurally generated building site and just **dig** — no levels, no ending. The ground is a fully deformable
heightfield with layered soil, loose spoil, pebbles and rock; the machine has real hydraulics, a four-bar bucket linkage,
track pedals, and 14 swappable attachments. Plays with an **Xbox controller** (two sticks = the two real excavator
levers, triggers = the track pedals), **keyboard + mouse**, or **touch**.

Everything is procedural — there are no image, model or sound files. The whole game is one ~800 KB script
([three.js](https://threejs.org) bundled with esbuild) and it is designed to run on low-end laptops and phones.

![Digging with the dump truck waiting](docs/digging-orbit.jpg)

<p align="center">
<img src="docs/countryside-cab.jpg" width="49%" alt="View from the cab">
<img src="docs/quarry-breaker.jpg" width="49%" alt="Rock breaker in the granite quarry">
</p>

## Play

* **Online:** <https://conbreathnach.github.io/excavator-simulator/> (served by GitHub Pages straight from this repository)
* **Locally:** any static web server works, e.g.

  ```bash
  python3 -m http.server 8080
  ```

  then open <http://localhost:8080>. (Opening `index.html` directly from disk also works in most browsers.)

The game is installable as a PWA (Add to Home Screen) and works offline after the first load.

## Features

### Realistic digging
* **Deformable terrain** – a chunked heightfield (up to 512 × 512 cells over a 256 m site) with level-of-detail, layered
  strata (topsoil, clay, sand, gravel, bedrock), pavement/concrete slabs and a loose-spoil layer on top.
* **Volume-conserving earthmoving** – what you dig ends up in the bucket; what you dump lands as a heap. Excavated soil
  *swells* (a refilled hole leaves a mound), heaps slump at the material's **angle of repose**, tracks leave **ruts**.
* **Hardness matters** – soft soil digs fast, clay and frozen ground slow the hydraulics, rock and pavement block the
  bucket completely until you break them with the **hammer** or loosen them with the **ripper**.
* **Tiny details** – instanced pebbles and stones, grass tufts, boulders you can break, push, scoop or grab, and
  soil clods that fly out of the bucket as real particles and land as terrain.
* **Water table** – dig below it and the pit floods; build sea walls on the coast.
* **Surface guidance** – bucket depth below original ground, a **grade benchmark** with cut/fill indicator and a minimap
  with a **cut / fill overlay**, like a machine-control system.

### A proper excavator
* Boom, arm and bucket with true **four-bar linkage kinematics**; hydraulic cylinders stretch between their pins.
* **Hydraulic flow sharing** – move several functions at once and the pump splits its flow; the engine bogs down under load.
* Differential **tracked drive** with terrain conformance, slope limits and tilt warnings; dozer blade.
* **Animated cab** – levers and pedals move with your input, in-cab monitor with live data, wipers, beacon, work lights, head-tracking camera.
* Three machines (**Compact 3.5 t**, **Standard 20 t**, **Heavy 36 t**) in eight liveries.
* Engine start-up/shutdown, a **fuel tank** that drains with load (refuel from the pause menu), reverse alarm, horn and fully procedural sound (engine, hydraulics, tracks, digging, impacts, weather).
* **Photo mode** (F2) hides the HUD and **F8** saves a PNG screenshot.

### 14 attachments (swap on the fly with the quick coupler)
| | | |
|---|---|---|
| Digging bucket | Bucket + hydraulic **thumb** | Trenching bucket |
| Grading (ditch) bucket | Rock bucket | **Sieve** (skeleton) bucket |
| **Tiltrotator** (±45° tilt, 360° rotate) | **Rock breaker** (hydraulic hammer) | Sorting **grapple** |
| **Earth auger** (bores stable holes) | **Ripper** tooth | **Compactor** plate |
| Pallet **forks** (ride on the ground, lift real pallets of bricks and cement) | Lifting **magnet** | |

### Eight procedurally generated sites (each seeded — pick any seed)
| Site | What it is |
|---|---|
| 🌾 Countryside | Rolling farmland, pond, barns, wind turbines. Soft soil — learn here. |
| 🏙️ City Site | Downtown lot between towers, tower crane, asphalt, old foundations, **buried utilities** (don't hit them!). |
| ⛰️ Granite Quarry | Terraced pit full of boulders and shallow bedrock, crusher plant. Bring the breaker. |
| 🏜️ Desert Dunes | Deep sand that slumps realistically over sandstone. |
| ❄️ Winter Site | Snow over frozen ground and a frozen lake. Frost needs the breaker or ripper. |
| 🌲 Logging Forest | Dense woodland, stream, muddy roads, log piles — try the grapple. |
| ⚓ Harbour Coast | Beach and quay; dig near the sea and it floods. |
| 🪐 Mars Colony | Craters, red regolith and 38 % gravity — soil flies further and falls slower. |

Day/night cycle (with headlights), rain, storms with lightning, snow and fog; scenery with swaying trees, cranes, turbines and window-lit buildings.

### Gameplay
* **Free play forever** — no levels, no goal, no game over.
* **Dump trucks** arrive at the loading bay; fill them and you get paid per m³ (gravel and sand pay best).
* **Rigid-body physics** for rocks, barrels, crates, pallets of bricks and cement, pipes, logs, tyres, bales and cones (custom solver with friction, sleeping and a grab/weld system for the grapple, thumb and magnet).
* Stats are remembered between sessions; every setting is saved.

## Controls

### Xbox / standard gamepad
The two sticks are the two real excavator levers (default **ISO** pattern; **SAE / backhoe** pattern selectable in Settings → Controls).

| Input | ISO (default) | SAE |
|---|---|---|
| **Left stick** ↕ | Arm out / in | Boom down / up |
| **Left stick** ↔ | Swing left / right | Swing left / right |
| **Right stick** ↕ | Boom down / up | Arm out / in |
| **Right stick** ↔ | Bucket curl / dump | Bucket curl / dump |

| Input | Action |
|---|---|
| **LT / RT** | **Track pedals** — left / right track forward (analog) |
| **LB / RB** | Left / right track reverse (hold together with LT/RT to feather) |
| D-pad ▲ ▼ | Dozer blade up / down |
| D-pad ◀ ▶ | Aux 1 — tilt left/right · jaws · thumb |
| X / B | Aux 2 — rotate attachment ↺ / ↻ |
| A (hold) | Activate — hammer, auger, compactor, magnet |
| Y tap / hold | Cycle camera / open attachment menu |
| L3 | Horn |
| R3 (hold) + right stick | Look around |
| Back tap / hold | Lights / engine start-stop |
| Start | Pause |

Vibration feedback while digging, hammering, hitting rock or driving. The menus are fully navigable with the controller.

### Keyboard + mouse
| Keys | Action |
|---|---|
| **W S / A D** | Left lever (arm or boom / swing) |
| **↑ ↓ / ← →** (or **I K / J L**) | Right lever (boom or arm / bucket) |
| **Q / E** · **Z / C** | Left / right track forward · reverse |
| **T / G** | Both tracks forward / reverse |
| **Shift + WASD** | Arcade driving |
| R / F | Blade up / down |
| N M · , . | Aux 1 (tilt / jaws / thumb) · Aux 2 (rotate) |
| **Space** (hold) | Activate hammer / auger / compactor / magnet |
| H · B · Enter · Y · U | Horn · lights · engine · wipers · beacon |
| V · mouse drag · wheel | Cycle camera · look/orbit · zoom |
| Tab · 1–9 | Attachment menu · quick-select |
| X · \` | Minimap cut/fill · set grade benchmark |
| O · \\ · F2 · F8 · F9 | Toggle HUD · travel speed · photo mode · save screenshot (PNG) · performance overlay |
| Esc / P | Pause |

### Touch (phones & tablets, landscape)
Two on-screen levers, a **DIG / DRIVE** switch that turns the pads into the two track pedals, buttons for blade, aux functions and activate that
appear only when the current attachment uses them, lights, horn, camera, minimap and attachment menu. Drag the empty screen to look around, pinch to zoom.
The game goes fullscreen and locks to landscape on phones.

## Performance

Designed to be light: simple lit geometry merged into a handful of draw calls, vertex colours instead of textures, and no post-processing.
There are **Low / Medium / High** quality presets (terrain resolution, shadow size, scenery density, pixel ratio), and **dynamic resolution** that
scales the render size to hold your target frame rate. The first visit picks a preset from your GPU (phones and software renderers start on *Low*,
Intel integrated graphics on *Medium*, everything else on *High*); add `?quality=low`, `?quality=medium` or `?quality=high` to the URL to force one.
If the frame rate stays poor even at the minimum render scale the game also trims shadows and grass/pebble density on its own.
Press **F9** for the live fps / resolution / triangle overlay.

## Building from source

The repository already contains the production bundle (`js/game.js`), so it can be hosted as-is. To rebuild:

```bash
npm install
npm run build          # minified production bundle -> js/game.js
node build.mjs --dev   # un-minified bundle with inline source maps
npm run watch          # rebuild on change
```

Source layout (`src/`):

| File | What it does |
|---|---|
| `terrain-data.js` / `terrain-render.js` | Layered heightfield, digging/deposit/relax, chunked LOD mesh and shader |
| `dig.js` | Bucket-vs-terrain sweep, scooping, pouring, hammer / ripper / auger / compactor / blade |
| `excavator.js`, `machine-geom.js`, `hydraulics.js`, `tracks.js`, `cab.js` | Machine kinematics, flow-sharing hydraulics, tracks, cab model |
| `attachments.js` | The 14 attachments |
| `physics.js`, `props.js`, `particles.js` | Rigid bodies, props and soil particles |
| `mapgen.js`, `maps.js`, `scenery.js`, `decor.js` | Procedural sites, buildings, trees, pebbles, grass |
| `world.js`, `sky.js`, `water.js`, `trucks.js` | Simulation glue, day/night/weather, water, dump trucks |
| `input.js`, `ui.js`, `camera.js`, `audio.js`, `minimap.js`, `settings.js`, `main.js` | Input (gamepad/keyboard/touch), menus & HUD, cameras, procedural audio, game loop |

Headless tests (Playwright + Chromium) live in `tests/`; run them with e.g. `NODE_PATH=$(npm root -g) node tests/e2e8.cjs`.

## Deploying to GitHub Pages

1. Make sure the repository is **public** (or that your plan supports Pages for private repositories).
2. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch **`main`**, folder **`/ (root)`**.
3. Wait a minute — the site appears at `https://<user>.github.io/excavator-simulator/`.

All asset paths are relative and a `.nojekyll` file is included, so it works under a sub-path.

## Credits & licence

Code: [MIT](LICENSE). Rendering by [three.js](https://threejs.org) (MIT). Everything else — geometry, textures, sounds, maps — is generated by code at runtime.
