# IRON HORSES

> A Wild West 3D survival & ranching game where horses are trackless steam locomotives.

Inspired by [@bonkbureau](https://www.instagram.com/bonkbureau/reel/DgOIq-3BgCS/)'s *"making trailers for games i wish existed"*.

**Play in browser (GitHub Pages):** https://mike10010100.github.io/iron-horses/

## Features

- **Tug-of-War Lasso Rodeo**: Roam the sunlit prairie on foot, wind up & throw your lasso (`SPACE` / Left-Click), reel rapidly during **Boiler Cooling** windows, and give slack during **Steam Surges** so your rope doesn't snap! Dodge charging cowcatchers!
- **Coal & Water Boiler Survival**: Locomotives burn coal and water under steam. Splash through the reflective river to **automatically scoop water**, harvest glowing **Anthracite Coal Veins** (including rich **Apex Summit Veins** perched atop the Red-Rock Mesas!), or pull into the Ranch Water Tower for a free full refill.
- **Distinct Breeds & Living Ecology**:
  - **Western 4-4-0s** (starting with `BLUEY` + articulated coal tender) grazing in open prairie herds
  - **Mesa Cog Climbers** with spinning underside rack gears that climb steep red-rock sandstone cliffs to reach summit coal
  - **Art Deco Streamliners** hunting slower classic breeds in fast packs across the eastern savanna
  - **Colossal Giant Leviathans** wading through the river basin (high-power engines smash straight through prairie boulders!)
- **12-Wrangler Giant Capture**: Share a room URL (`?room=FRONTIER1`) when self-hosting `npm start` for live WebSocket multiplayer — or press `P` solo (including on GitHub Pages) to rally AI cowboys into a full 12-rope circle around a Giant!
- **County Fair 3-Lap Oval Derby**: Enter the fairgrounds (white rails, red-roofed announcer booth, cheering grandstands, spinning Ferris wheel) and press `R` to race 5 rival locomotives for gold & trophies.
- **Cross-Breeding Corral & Ranch Gear Shop**: Mix any two breeds (`B`) into a Gen-2+ hybrid with inherited anatomy, blended livery, and hybrid vigor — and spend your winnings on **Braided Rawhide / Steel Cable** lassos and **Superheater / Turbo** boilers!
- **Blender 5.0 Studio 3D Assets (`public/models/*.glb`)**: Real headless Blender (`bpy`) sculpted models exported to glTF 2.0 binary `.glb` — including a Subsurf+Solidify Stetson Western wrangler (face, handlebar mustache, flowing duster coat, draped bandana, holster, coiled hip lasso, spurred boots), Boolean-cut Victorian arched-window 4-4-0 steam locomotive, Art Deco Dreyfuss Streamliner, Engine Roundhouse Gambrel Barn, Banded Railroad Water Tower, pleated Sonoran Saguaro Cacti, and 28m-wide ride-through Monument Valley Natural Sandstone Arches (rebuildable via `scripts/build_blender_assets.py`).
- **Full Solid Hitbox & Collision Physics**: Oriented Bounding Box (OBB) and circle static hitboxes across every building (Ranch Barn, Water Tower, Grandstand, Announcer Booth, Ferris Wheel towers), corral & fairground fence spans (with clean open archways/gates), sandstone arch pillars (with 18m ride-through center clearance), saguaro cactus trunks, and 380 boulders (smashable and collider-disabled by high-power Giants), plus mass-weighted Locomotive ↔ Locomotive and Cowboy ↔ Locomotive capsule collisions with deflection sparks and metallic impact audio.
- **AAA Frontier Graphics Pipeline (`ULTRA` / `HIGH` / `BALANCED`)**: Physically-based Preetham Rayleigh+Mie golden-hour sky, baked PMREM cubemap IBL on weathered steel/brass locomotives (with glowing ember fireboxes & volumetric headlamps), real-time planar mirror river reflections, custom GLSL per-pixel sandstone-strata PBR terrain with glossy wet shorelines, up to **30,000 GPU-instanced wind-swaying 3D grass blades** driven by a 16-bit GPU terrain heightmap, sunlit volumetric smoke plumes, wheel-rut trails, and HDR `HalfFloatType` `UnrealBloomPass` + Western split-tone cinematic color grading. Press `G` (or pass `?quality=ultra|high|balanced`) to switch presets live.
- **Spatial Canyon Foley & Interactive Multi-Track Music**: Convolution canyon reverb, authentic 5-pipe brass steam chime whistles, 7-partial cast-bronze bells (`H`), 4-beat double-acting steam cylinder chugging + rushing river splash foley, physically-modeled Karplus-Strong acoustic Western guitar exploration music, and a 4-part orchestral *William Tell Overture* finale during County Fair Derbies & 12-Wrangler Giant Hunts (`M` toggles music).

## Running Locally

```bash
npm install

# Hot-reloading dev mode (Vite on :5173 + WS server on :8787)
npm run dev

# Or build & serve single-port production game + WebSocket multiplayer on :8787
npm run build
npm start
```

> Want live multiplayer while playing the GitHub Pages build? Pass `?ws=wss://your-ws-host/ws` in the URL (or set `VITE_WS_URL` at build time).

## Quality Gates & Tests

```bash
npm run lint       # Biome lint & formatting check
npm run format     # Auto-format with Biome
npm run typecheck  # Strict TypeScript check
npm test           # Vitest unit & 200-case genetics property suite
npm run test:e2e   # Real headless Chromium WebGL + 2-client WebSocket E2E suite
npm run check      # Runs lint + typecheck + unit tests + production build
```

## Controls

| Key | Action |
| --- | --- |
| `WASD` / Arrows | Move cowboy on foot / Throttle & steer mounted locomotive |
| `Shift` | Sprint on foot |
| `SPACE` / Left-Click | Hold & release to throw lasso; tap during Cooling to reel; Whistle Boost when riding |
| `E` | Mount / Dismount active locomotive |
| `P` | Rally 12-Wrangler Posse on a nearby Giant Leviathan |
| `H` | Ring brass bell |
| `R` | Start 3-Lap County Fair Derby (when at County Fairgrounds) |
| `B` / `Tab` | Open Ranch Corral (Stable / Cross-Breed / Gear Shop / Posse Room) |
| `1–9` | Quick-switch active mount from Stable |
| `C` / Scroll Wheel | Cycle camera mode (Auto / Top-Down / Follow / Cinematic) & zoom |
| `G` / `M` | Cycle graphics preset (`ULTRA` / `HIGH` / `BALANCED`) / Toggle soundtrack |
