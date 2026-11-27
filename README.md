# IRON HORSES

> A Wild West 3D survival & ranching game where horses are trackless steam locomotives.

Inspired by [@bonkbureau](https://www.instagram.com/bonkbureau/reel/DgOIq-3BgCS/)'s *"making trailers for games i wish existed"*.

## What's Playable

- **Lasso Wild Steam Trains**: Roam the sunlit Western prairie on foot, spin up your lasso (`SPACE` / Left-Click), rope wild trackless steam herds, and tame them in a tug-of-war rodeo.
- **Tame & Ride Anywhere (with Tenders!)**: Hop onto `BLUEY` (your starter classic 4-4-0 with an articulated coal tender) or any tamed locomotive (`E`), ford reflective rivers with splash physics, ring the brass bell (`H`), and fire steam whistle boosts (`SPACE`).
- **Distinct Breeds & Living Ecology**:
  - **Western 4-4-0s** grazing in open prairie herds
  - **Mesa Cog Climbers** with spinning underside rack gears that scale steep red-rock Monument Valley cliffs
  - **Art Deco Streamliners** hunting slower classic breeds in fast packs across the eastern savanna
  - **Colossal Giant Leviathans** wading through the northwestern river basin
- **12-Player Giant Capture (Multiplayer + AI Posse Backfill)**: Share a room URL (`?room=FRONTIER1`) so up to 12 friends can rope a Giant Leviathan together over WebSockets — or press `P` solo to rally AI cowboy wranglers who form a 12-rope circle around the Giant!
- **County Fair 3-Lap Oval Derby**: Ride into the fairgrounds (white rails, red-roofed announcer booth, cheering grandstands, spinning Ferris wheel) and press `R` to race 5 rival locomotives for prize gold & trophies.
- **Cross-Breeding Corral**: Open the Breeding Corral (`B`) to cross-breed any two tamed locomotives into a hybrid with inherited anatomy (cog gears, streamline cowl, tender, spoked wheels), blended livery, custom nameplate, and hybrid vigor stats.
- **Procedural Steam Audio**: Synthesized speed-synced chugging, breed-pitched 3-chime steam whistles, brass bell, and a William Tell Overture finale race fanfare.

## Running Locally

```bash
npm install
npm run dev
```

- Web client (Vite dev server): `http://localhost:5173`
- WebSocket multiplayer server: `http://localhost:8787` (automatically proxied via `/ws`)

### Production Build & Single-Port Server

```bash
npm run build
npm start
```

Serves both the built 3D client and live WebSocket multiplayer on `http://0.0.0.0:8787` (override with `PORT=...`).

## Controls

| Key | Action |
| --- | --- |
| `WASD` / Arrows | Move cowboy on foot / Throttle & steer mounted locomotive |
| `Shift` | Sprint on foot |
| `SPACE` / Left-Click | Hold & release to throw lasso; tap to cinch roped train; Whistle Boost when riding |
| `E` | Mount / Dismount active locomotive |
| `P` | Rally 12-Wrangler Posse on a nearby Giant Leviathan |
| `H` | Ring brass bell |
| `R` | Start 3-Lap County Fair Derby (when at County Fairgrounds) |
| `B` / `Tab` | Open Cross-Breeding Corral / Stable |
| `1–9` | Quick-switch active mount from Stable |
| `C` / Scroll Wheel | Cycle camera mode (Auto / Top-Down / Follow / Cinematic) & zoom |
