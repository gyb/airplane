# Airplane Shooter ✈️

[中文](README.md) | English

A vertical-scrolling shoot-'em-up built from scratch with **HTML5 Canvas + vanilla JavaScript**. No frameworks, no build step, no external assets — just open `index.html` in a browser and play.

![Screenshot](docs/screenshot.png)

🎮 **Play online:** <https://gyb.github.io/airplane/> · [Two-player (desktop only)](https://gyb.github.io/airplane/two-player/)

---

## 👥 Two-Player Mode (desktop only)

[Play online](https://gyb.github.io/airplane/two-player/) · open `two-player/index.html` locally

A two-player co-op fork of the single-player game (the game logic in `two-player/game.js` is an independent copy; ship art, backgrounds and the other drawing code are shared with the single-player version through `gfx.js` / `backgrounds.js` / `styles/`, so both versions look the same):

- **P1 keyboard**: arrows / WASD to move, `Space` / `X` to bomb (blue ship)
- **P2 mouse**: pointer-follow movement, left-click to bomb (silver ship)
- Both ships auto-fire with no friendly fire; **enemies and bosses target the nearest player**, divers lock onto one at random
- **Pickups go to whoever touches them**: power / wingmen / bombs / shields are per-player — racing for drops is half the fun
- **Score / combo / graze charge are shared** (the combo breaks when either player is hit); the results screen breaks out each player's kills and grazes
- **3 lives each**: when one ship goes down the other continues; the run ends when both are out
- Spawn density is compensated for doubled firepower (`CONFIG.duo.spawnMul`); the high score board is separate from single-player
- Touch is not supported in two-player mode; future single-player **logic** changes must be ported to this copy manually (ship art, backgrounds and the other drawing are shared by both versions from the same files)

---

## ✨ Features

- **Pure canvas drawing**: every visual is drawn with Canvas paths and pre-rendered as sprites — zero image assets; rendered at the actual on-screen resolution so it stays crisp on high-DPI screens and enlarged windows
- **Detailed ships**: the player ship, 5 enemy types and 3 bosses are fully redrawn — layered armor, canopy highlights, engine flames, nav lights; bosses add live parts (the flagship's chasing strip lights and muzzle flashes, the ring fortress's counter-rotating armor rings and arcs, the ramer's neon wing edges and dash afterimages) and smoke/fire battle damage at low HP
- **Six backgrounds**: deep-space nebula / moonlit ocean / neon city / lava rifts / arctic ice / asteroid belt — every boss you defeat warps you to the next one (speed lines + cross-fade), looping onward
- **Several switchable art styles**: "Detailed" (default — the ships and six backgrounds above), "Simple" (the game's original look: flat triangle ships, dot cockpits, a single starfield, re-rendered crisply), "Pixel Retro" (240×360 arcade pixel art: auto-outlined ships, dithered nebulae, six colour schemes) and "Neon Vector" (vector-arcade look: ships and bosses drawn as glowing wireframes, additively blended bullets, six sectors such as a cyber sunset / ringed planet / crystal core) and "Chibi Cartoon" (a bright cartoon look: rounded ships with bold dark outlines and flat cel colours, angry-eyed enemies, bosses that are a shark-mouthed bomber / one-eyed pufferfish / manta ray; six bright sectors such as a sunny sea / patchwork farmland / coral lagoon) and "Ink Wash" (Chinese ink-painting look: rice-paper ground, pale ink mountains, a cinnabar sun and an inscription with a seal; player ship left blank with brush outlines, enemies as ink blocks, bosses as a coiled dragon / taiji compass / freehand eagle; six sectors such as Clear Streams and Hills / Snowy Peaks / Sunset over the River) and "Military Realism" (a modern battlefield seen from above: camouflage paint and realistic aircraft with navigation lights, tracer rounds for player fire and orange flak for enemy fire; enemies are a recon plane / fighter / attack helicopter / suicide plane / quadcopter, bosses are a flying-wing bomber / ducted-fan gunship / variable-sweep-wing raider; six battlefields — overcast open sea / desert badlands / jungle delta / industrial harbour / polar ice / night raid — with ship convoys, trains, icebreaker lanes, burning spots and searchlights) and "Steampunk" (an imaginary age of steam: brass-and-wood biplanes with a goggled pilot in an open cockpit, enemies are a red squadron of propeller warplanes and black-powder rockets, player fire is brass darts and enemy fire red-hot cannonballs, pickups are brass pressure gauges, bosses are an aerial ironclad / gear fortress / clockwork falcon; six sectors — dusk capital / railway fields / foggy harbour / gear isles / furnace works / starry cloud sea — with airships, paddle steamers, trains and hot-air balloons) — pick a tile in the style bar on the title / pause screen or press `V` to cycle; the choice is remembered. Gameplay, hitboxes and balance are identical in every style
- **Juicy effects**: shockwaves, sparks, spinning debris and smoke; a WARNING banner when a boss arrives; the boss bar has a damage-lag trail and phase ticks
- **Fair dual control**: keyboard and mouse/touch move at the same capped speed; the player's hitbox is a tiny "core" far smaller than the ship, so wing/nose grazes don't kill you
- **5-level firepower**: single → twin → 3-way → 4-way spread → 5-way wide spread; power decays over time to keep pickups meaningful
- **Wingman (option) system**: extra P pickups at max power convert into wingmen (up to 2) that trail your ship and fire alongside it; further picks give bonus score; all wingmen are destroyed when you get hit
- **Five enemy types**: scout / fighter (aimed shots) / heavy (bullet-fan barrage) / diver (lock-on dive) / turret (hovering volley)
- **Enemy formations**: V-wedge / column / side sweep / gap-line barricades unlock as waves advance, interleaved with single spawns
- **Boss fights**: three bosses rotate by level — flagship (aimed barrages) / ring fortress (bullet rings + spiral) / ramer (dash attacks + bullet trails), each with three escalating phases and a health bar; drops P/S/B on defeat
- **Active skills**: bomb (screen/bullet clear) / shield (6s invulnerability)
- **Hit feedback**: getting hit triggers screen shake, a red flash, explosion particles and clear floating text, plus a brief mercy shield to recover
- **Wave-based difficulty curve**: a new wave every 18s — enemies get denser, faster, and heavier
- **Synthesized SFX + four BGM tracks**: calm Canon (D major) normally, plus one theme per boss — the flagship's D-minor march, the ring fortress's heavy dirge, the ramer's E-minor chase — all generated with the Web Audio API
- **Combo scoring**: chain kills within 1.8s for up to ×3 kill score; resets when hit, bomb kills count too; the results screen shows kills / max combo / grazes / run time
- **Graze scoring**: enemy shots grazing your hull (the ring outside the hitbox core) score points, even while shielded; every 30 grazes awards a bomb (bonus score if fully stocked), shown as a cyan arc around the bomb button
- **Persistent high score**: saved in `localStorage` with a "new record" callout
- **Pause / mute**: `P` to pause, `M` to mute, `V` to cycle art styles
- **Responsive**: adapts to desktop and mobile with multi-touch support

---

## 🚀 Quick Start

No dependencies to install — pick either option:

**Option A: Open directly**
```
Double-click index.html to open it in a browser.
```

**Option B: Local server** (optional, handy for hot-reloading)
```bash
python3 -m http.server 8000
# visit http://localhost:8000
```

> Use a modern browser (Chrome / Edge / Firefox). Audio unlocks after you click/press a key to start (browser autoplay policy).

---

## 🎮 Controls

| Action | Keyboard | Mouse | Touch |
|--------|----------|-------|-------|
| Move | Arrow keys / WASD | Follow pointer (speed-capped) | One-finger drag |
| Fire | Auto-fire | Auto-fire | Auto-fire |
| Bomb 💣 | `Space` / `X` | **Left-click anywhere** | Second finger tap anywhere / tap the bottom-right button |
| Pause ⏸ | `P` / `Esc` | `P` / `Esc` | — |
| Mute 🔇 | `M` | `M` | — |
| Switch art style 🎨 | `V` | Click a tile in the style bar on the title / pause screen | Tap a tile in the style bar on the title screen |
| Start / Restart | Any key | Click | Tap |

Design note: **movement and bombing are decoupled** — on mouse ("move = position, left-click = bomb") and on touch ("first finger = position, second finger = bomb"), so releasing a bomb never interrupts your movement.

---

## 🧩 Gameplay

**Pickups** (dropped by enemies / boss)
- 🟡 **P** — firepower +1 (max level 5; extra picks at max convert into a wingman first, then give bonus score once you have both; decays if you stop collecting)
- 🟢 **S** — shield, 6s invulnerability
- 🟠 **B** — bomb +1 (max 3; extra picks at max give bonus score)

**Enemies**
- 🟥 Scout — fast, fragile, doesn't shoot
- 🟪 Fighter — 3 HP, fires aimed shots (stops firing once it passes you)
- 🟩 Heavy — 7 HP, 5-way bullet fan, higher drop rate
- 🟧 Diver — 1 HP, flanks in from the screen sides at your altitude (under your vertical fire line, so auto-fire can't hit it), locks onto your position, flashes for ~0.3s, then dashes at the locked spot (it never tracks — move to dodge)
- ⬜ Turret — a 20 HP mini gun-platform: hovers for ~8s launching rotating bullet rings (each volley telegraphed by a red charge-up ring), then accelerates away; appears at higher waves and deserves priority fire

**Boss (three types rotating by level)**: appears when your score crosses the threshold (default 1200, with each gap widening arithmetically); HP scales with level, three escalating phases, and each defeat drops one each of P/S/B plus a big score reward.
- 🟥 **Flagship** — cruises side to side with aimed barrages: single → 3-way → 5-way fan + vertical shots
- 🟦 **Ring Fortress** — a hovering ring that drifts (faster as it takes damage) with all-direction fire: rotating rings → twin offset rings → twin-arm spiral stream + dense rings; extra HP since it sits still
- 🟪 **Ramer** — telegraphs (flashing), then dashes across the screen (ramming hurts!); drops slow bullets along its dash forming walls you must gap through; its pauses are your damage windows; lower HP since it never stops moving

**Combo**: kills within 1.8s chain a combo; kill score is multiplied by `1 + combo × 0.1` (capped at ×3). Getting hit resets it; bomb kills count normally (turning a survival resource into a combo burst); boss kills are flat rewards outside the combo.

**Graze**: an enemy bullet entering the graze ring around the hitbox core counts once per bullet for +10, accumulating even while shielded/invincible — flying close to danger is high risk, high reward. Every 30 grazes awards a bomb (100 bonus score if fully stocked).

---

## 📁 Project Structure

```
airplane/
├── index.html      # page skeleton + <canvas> (loads the scripts below in order)
├── style.css       # centered layout, responsive scaling, touch handling
├── gfx.js          # drawing helpers + pre-rendered sprites + ship / bullet / pickup art
├── backgrounds.js  # the 6 background themes and switching
├── styles/         # art-style packs, one file per style ("Detailed" is built in and not here)
│   ├── classic.js  # "Simple" — the game's original look
│   ├── pixel.js    # "Pixel Retro" — 240×360 arcade pixel art
│   ├── neon.js     # "Neon Vector" — glowing wireframes and additive glow, vector-arcade style
│   ├── cartoon.js  # "Chibi Cartoon" — bold outlines and flat cel colours, six bright sectors
│   ├── ink.js      # "Ink Wash" — rice paper, pale ink mountains, inscriptions, six sectors
│   ├── military.js # "Military Realism" — camouflage warplanes and tracers over sea / desert / jungle / harbour / polar ice / night raid
│   └── steampunk.js # "Steampunk" — brass biplanes, ironclads and gear fortresses over a dusk capital / railway fields / foggy harbour / gear isles / furnace works / cloud sea
├── game.js         # game logic, entities, HUD
└── two-player/     # two-player mode (independent logic; drawing shared from ../gfx.js, ../backgrounds.js and ../styles)
    ├── index.html
    └── game.js
```

The drawing code lives in two standalone files plus a directory of art-style packs (`styles/`). They hold no game state and only receive the canvas and config at startup from `game.js` (`two-player/game.js` for two-player mode), so both versions share them:

| File | Responsibility |
|------|----------------|
| `gfx.js` | drawing helpers and pre-rendered assets (ship sprites / boss art / glows / flames) |
| `backgrounds.js` | the 6 background themes (pre-rendered layers, looping scroll, cross-fade switching) |
| `styles/*.js` | art-style packs, one file per style: each registers its own ship art, effect drawing and background themes |

`game.js` is organized into clear sections for readability and extension:

| Section | Responsibility |
|---------|----------------|
| `CONFIG` | every tunable value (sizes / speeds / odds / HP / BPM…) lives here |
| `ENEMY_TYPES` / `POWERUP_TYPES` / `FIRE_PATTERNS` / `FORMATIONS` | enemy / pickup / firepower / formation data |
| `AUDIO` | Web Audio SFX synthesis + dual-track BGM scheduler |
| `INPUT` | unified keyboard / mouse / multi-touch input |
| `STATE` | state machine (MENU / PLAYING / PAUSED / GAMEOVER) |
| `ENTITY` | Player / Bullet / Option / Enemy / EnemyBullet / PowerUp / Boss |
| `UPDATE` / `RENDER` / `LOOP` | per-frame logic & drawing, `requestAnimationFrame` loop |

---

## 🔧 Tuning & Extension

All values live in the `CONFIG` object at the top of `game.js` — adjust game feel without hunting through code, e.g.:

- `player.speed` / `fireInterval` — movement and fire rate
- `option.maxCount` / `followEase` — wingman count and trailing feel
- `player.hitW` / `hitH` — hitbox core size (smaller = more hardcore)
- `enemy.spawnInterval` / `wave.duration` — spawn density and wave pacing
- `formation.chance` / `cooldown` — formation trigger odds and spacing
- `combo.window` / `maxCount` — combo window and multiplier cap
- `graze.radius` / `bombEvery` — graze ring size and bomb charge threshold
- `boss.firstScore` / `gapScore` / `gapStep` — boss threshold and its per-level widening gap
- `skills.shieldDuration` / `bombDamage` — skill strength
- `player.hurtShieldDuration` / `hurtShake` — mercy shield duration and hit shake strength
- `gfx.maxPixelRatio` — rendering sharpness cap (drop to 1 if a low-end device stutters)
- `background.fadeFrames` — cross-fade length when the background changes after a boss
- `BGM_BPM` / `FLAG_BPM` / `RING_BPM` / `RAM_BPM` — per-track tempo

Adding content (new enemies, bullet patterns, pickups) is just a new entry in the relevant data table plus a branch where needed.

---

## 🛠 Tech Stack

- **Rendering**: HTML5 Canvas 2D (`requestAnimationFrame` + frame-rate normalization)
- **Audio**: Web Audio API (oscillator + noise synthesized SFX; lookahead-scheduled looping BGM)
- **Storage**: `localStorage` (high score)
- **Dependencies**: none. No npm, no bundler, no framework.

---

## 📄 License

Personal learning / hobby project — feel free to use and modify the code.
