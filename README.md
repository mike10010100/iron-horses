# IRON HORSES

> A Wild West 3D survival & ranching game where horses are trackless steam locomotives.

Inspired by [@bonkbureau](https://www.instagram.com/bonkbureau/reel/DgOIq-3BgCS/)'s *"making trailers for games i wish existed"*.

**Play in browser (GitHub Pages):** https://mike10010100.github.io/iron-horses/

## Features

- **Mounted Chase & Skill-Shot Wrangling**: Spawn straight in the saddle of `BLUEY` on Redrock Valley's frontier trail. Hold `SPACE` / Left-Click while galloping alongside a wild locomotive to spin up the shrinking **3D Golden Aim Ring** — release in the sweet spot for a **PERFECT CATCH**, then brake (`S`) and counter-steer while a live physical catenary rope drags the beast into submission!
- **Tactile Locomotive Physics**: Manage live **0–100 PSI Boiler Pressure** in the **68–95% Golden Sweet-Spot** for `+18%` torque & exhaust cinders (over-redlining vents your safety valve!), kick out the tender with **`Shift` Steam Powerslide Drifts** to charge a roaring **Drift Surge**, launch off **Sculpted Dirt Jump Ramps**, and smash through **Destructible Wooden Freight Crates** for gold and steam pressure.
- **3 Distinct Breed Hunts + Giant Rodeo**:
  - **Prairie 4-4-0 Mustangs**: Fast open-valley herds — chase them down at full gallop, drift through canyon hairpins, and nail mounted skill-shot catches.
  - **Painted Gorge Apex Streamliners**: Aggressive Art Deco bulls (`COPPER STREAK`) that telegraph & charge straight at you — bait them into a cliff wall, arch pillar, or boulder to **Stun** them (`2.2×` break speed!).
  - **Echo Mesa Cog Climbers**: High-altitude rack-gear climbers guarding summit coal — ring your **Brass Bell (`H`)** from the mesa base to lure them down onto the switchbacks.
  - **Colossal Giant Leviathans**: Wading through Turquoise Ford — share a room URL (`?room=FRONTIER1`) when self-hosting `npm start`, or press `P` solo (including on GitHub Pages) to rally 12 AI cowboys into a full 12-rope circle!
- **Handcrafted Redrock Valley Vertical Slice**: An art-directed 880m × 880m *Firewatch × Breath of the Wild* valley connected by red-dirt frontier wagon trails, crossroads signposts, 3 ride-through sandstone arches, Iron Horse Ranch homestead, Echo Mesa switchbacks, Painted Gorge jump ramps, Turquoise Ford mirror river, and County Fair 3-Lap Oval Derby (`R`).
- **Graphic-Novel Stylized Art Direction (*Sable × Borderlands × Breath of the Wild*)**: Real screen-space Normal + Depth Roberts-Cross warm-sepia ink outlines, stepped 4-band cel-shading, subtle comic shadow crosshatching, 3-layer world-space illustrated terrain splatting (pebbled red-dirt trails, gouache meadows, Moebius sandstone rock fractures), painted alpha-cutout grass & wildflower tuft cards, flat-bottomed cel cumulus clouds, and continuous billowing stylized steam plumes (`G` cycles quality).
- **17 UV-Mapped Blender 5.0 Studio `.glb` Assets (`public/models/*.glb`)**: Re-sculpted hero Classic 4-4-0 & Dreyfuss-style Art Deco Streamliner locomotives (complete with detailed rear Victorian coal tenders, coal chunks & shovel, handbrake wheels, tool lockers, twin ruby marker lamps, wooden cab roofwalks, Navajo saddle blankets, tooled leather saddles with saddlebags, chrome waterfall nose grilles, and 3-fin boat-tail tenders), a 2-bone articulated wrangler wearing a woven Navajo serape poncho, rein-steering arm, wind-animated scarf, and feathered Stetson, plus frontier telegraph poles with sagging wires, rolling tumbleweeds, circling red-tailed canyon hawks, gambrel ranch barn, banded railroad water tower, juniper trees, hay bales, water troughs, sandstone arches, cliff outcrops, saguaro cacti, mesa boulders, desert bushes, freight crates, and trail signposts — all sculpted in headless Blender 5.0 (`scripts/build_blender_assets.py`) with world-scale box UVs and BVH-raycasted Ambient Occlusion baked directly into `COLOR_0`.
- **Diegetic Brass & Parchment Western HUD**: Zero emojis or generic dark-glass overlays — navigated via a sliding top **Horizon Compass Ribbon** with landmark/hunt pips, a bottom-right animated **SVG Brass Boiler Pressure Gauge + Coal/Water Sight-Tubes**, and the **Frontier Ledger (`Tab` / `B`)** for Stable, Cross-Breeding, Gear Shop, Valley Map fast-travel, and Posse Room.
- **Full Solid Hitbox & Collision Physics**: Oriented Bounding Box (OBB) and circle static hitboxes across every building, fence span (with open gates/archways), sandstone arch pillar, juniper tree, cliff outcrop, water trough, saguaro cactus, crate, and boulder, plus mass-weighted Locomotive ↔ Locomotive and Cowboy ↔ Locomotive collisions with sparks and impact audio.
- **Spatial Canyon Foley & Interactive Soundtrack**: Convolution canyon reverb, 5-pipe steam chime whistles, 7-partial cast-bronze bells (`H`), cylinder chugging, drift hiss, wood-crate splinter impacts, acoustic Western guitar exploration music, and a 4-part orchestral *William Tell Overture* finale during Derbies & Giant Hunts (`M` toggles music).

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
| `WASD` / Arrows | Throttle & steer mounted locomotive / Move cowboy on foot |
| `Shift` | Steam Powerslide Drift (mounted, release for Drift Surge) / Sprint (on foot) |
| `SPACE` / Left-Click | Hold & release in golden ring for Skill-Shot Lasso; tap/brake to reel |
| `E` | Mount / Dismount active locomotive |
| `H` | Ring brass bell (lures Echo Mesa Cog Climbers down from cliffs!) |
| `P` | Rally 12-Wrangler Posse on a nearby Giant Leviathan |
| `R` | Start 3-Lap County Fair Derby (when at County Fairgrounds) |
| `Tab` / `B` | Open Frontier Ledger (Stable / Cross-Breed / Gear Shop / Valley Map / Posse) |
| `1–9` | Quick-switch active mount from Stable |
| `C` / Scroll Wheel | Cycle camera mode (Auto / Top-Down / Follow / Cinematic) & zoom |
| `G` / `M` | Cycle graphics preset (`ULTRA` / `HIGH` / `BALANCED`) / Toggle soundtrack |
