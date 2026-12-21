# Aurelia Skyway v3

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/jepijepi44-star/aurelia-skyway-flight-v3/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/jepijepi44-star/aurelia-skyway-flight-v3/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Entry for the make.fun bounty **"Make the best flight game"**:
<https://make.fun/c/best-flight-game-20261220-1200>

**Aurelia Skyway v3 — 4 routes, 32 rings, 12 thermals, 8 cargo drops,
12 contracts, 4 seasons, 6 traffic aircraft, 18 achievements, ATC radio,
logbook, flight data recorder with 9 exceedance monitors and 10 checklist
items, S/A/B/C/D grades, crosswind RWY 09 landings.** You fly **SKY-09**, a single-prop
tourer, around a 7 km archipelago rendered as a real heightfield mesh:
Aurelia Island with the lit **RWY 09**, the 640 m **Mount Cinder** volcano
with a glowing crater and basalt gullies, a harbour city of 100+ buildings
with a street grid, a lighthouse rock with a rotating beam, 5 wind
turbines, boats, 1,150 pine trees, patchwork farmland, roads and a river.
Thread the numbered target rings in order, drop your cargo, ride the
thermals, then fly the circuit, lower the gear, ride the glidepath past
the PAPI lights and touch down before the clock runs out.

## What's new in v3

- **12 side contracts, 3 active per flight** — dead-centre streaks,
  thermal harvest (gain 120 m from lift), bullseye post, landmark
  fly-bys (lighthouse 650 m, harbour city 800 m, Mount Cinder 900 m),
  balloon spotting, high point (750 m) and fuel discipline. The
  right-hand contract card tracks live progress bars; completing one
  pays **500–900 pts** (season-scaled) straight into your score.
- **4 rotating seasons** — Trade-Wind (fronts x1.0, contract pay x1.0),
  Monsoon Edge (x1.45 / x1.5), Dry Season (x0.65 / x0.85) and Cyclone
  Watch (x1.8 / x2.0). The season really changes the weather-front
  strength and what contracts pay, and the tower briefs it on departure.
- **12x day clock** — dawn starts 06:00, midday 11:00, golden 17:00,
  dusk 19:00; the season pill shows local time and phase as you fly.
- **6 AI traffic aircraft** — mail plane, harbour seaplane, glider tug,
  surveyor, island ferry and trainer fly deterministic circuits. The
  traffic pill reports the nearest callsign, range, bearing and
  relative altitude; inside 900 m / 120 m the tower issues a TCAS
  advisory and credits you for resolving it.
- **18 achievements** (up from 12) — contractor, contract ace, traffic
  aware, season flyer, archipelago regular and Skyway Ace join the
  original twelve, each toasted on unlock.
- **Pilot grade + rank** — every completed route earns an S/A/B/C/D
  grade against its 3-star threshold with a full breakdown (rings,
  cargo, contracts, time, hull, fuel), and lifetime logbook points
  promote you from Student Pilot to Archipelago Ace.
- **Route 4 · Midday Mail Run** — a bright-daylight route from the harbour
  city to Mount Cinder (8 rings, 8 kt wind, 6:30, fuel 92).
- **12 thermal updraft columns** — translucent cyan columns with rising
  rings and birds circling in the lift; fly inside one for up to
  **+7 m/s** of free climb, read live on the HUD `THERMAL +x.x m/s` pill.
- **8 cargo drop zones (2 per route)** — press **Space** to drop a
  parachute crate; it sheds forward speed, drifts with the wind, and is
  scored where it lands: within 60 m of the orange target **+1,200**
  (bullseye), 130 m **+800**, 240 m **+400**.
- **5 hot-air balloons** drifting over the islands, plus birds, roads, a
  river, city streets and patchwork fields for ground detail.
- A rear three-quarter chase view (fuselage, canopy, both wings, fin and
  spinning prop disc), brighter day/dawn/golden skies, and sun-shaded
  terrain with contour banding.
- **ATC tower radio** — Aurelia Tower talks to **SKY-09** all flight:
  departure clearance, ring reports, thermal and weather-front
  advisories, cargo confirmations, final-approach clearance and
  priority warnings, queued so safety calls jump the line.
- **Flight logbook (press L)** — every flight is stamped with its route,
  score, grade, rings, cargo, contracts, season, duration, touchdown
  sink rate and outcome, plus running totals, rank and breakdown.
- **18 achievements** — first thread, dead centre, sharpshooter, thermal
  rider, bullseye drop, double delivery, silk landing, not a scratch,
  route runner, speed demon, high point, fuel saver, contractor,
  contract ace, traffic aware, season flyer, archipelago regular and
  Skyway Ace, each toasted the moment it unlocks.
- **3 moving weather fronts** — a sea-breeze front, volcano outflow and
  a harbour squall line drift deterministically across the archipelago;
  inside one the wind veers and builds and the aircraft is pushed
  sideways, with the tower warning you as you enter.

## The 4 routes

1. **Dawn Circuit** — 6 rings, 4 kt wind, 4:30 on the clock, fuel 78, first light.
2. **Volcano Slalom** — 8 rings around Mount Cinder, 11 kt crosswind with
   gusts, 5:45, fuel 88, golden hour.
3. **Dusk Delivery** — 10 rings past the lit city and lighthouse, 14 kt wind
   gusting 9 kt, 6:15, fuel 66 (tight), dusk with stars and light beams.
4. **Midday Mail Run** — 8 rings, city to volcano in bright daylight,
   8 kt wind, 6:30, fuel 92, cargo and thermals galore.

Best score and 1–3 stars per route are kept for the session. A headless
autopilot flying the exact flight model completes **381/400** missions
across the 4 routes (Route 4: 100/100).

## How to fly

- **↑↓ / W S** pitch, **←→ / A D** roll into coordinated turns,
  **Shift/Ctrl** (or **+/−**) throttle, **Space** drop cargo, **G** landing
  gear, **B** air brake, **C** chase/cockpit camera, **P/Esc** pause,
  **M** mute, **R** retry, **1–4** pick a route on the title screen.
- **Mouse:** drag to steer, wheel for throttle, click route cards and buttons.
- Physics: pitch/throttle energy trade, drag, stall below 64 kt with
  nose-drop and buffet, gear drag, route wind plus gusts pushing the
  aircraft, thermal lift, fuel burn by throttle (run dry and you glide),
  ground roll with steering and touch-and-go.
- Landings are judged: gear-up belly landing, a >7.5 m/s slam, a >60 m/s
  overrun, terrain and sea impacts all end the flight with a specific
  reason. A smooth touchdown pays up to **+1,500**.
- Scoring: ring **1,000** + up to **500** accuracy + **250** centre hit,
  cargo **1,200 / 800 / 400** by landing distance, contracts
  **500–900** each (x0.85–x2.0 by season), landing up to **1,500**,
  then **+10**/second left, **+8** per hull %, **+6** per fuel unit.
  The logbook (**L**) shows the full breakdown and your grade.
- The lit HUD shows airspeed/altitude tapes, a compass tape with target
  bearing bug, attitude ball, dials, throttle/fuel/hull bars, gear lights,
  cargo aboard/delivered, a thermal lift pill, a radar with coastline,
  rings, thermals and cargo zones, a target marker with distance, a
  glidepath deviation bar, and stall/terrain/fuel/gear warnings.
- All art is drawn in code and all sound is synthesized with WebAudio
  (piston engine, prop wash, wind rush, ring chimes, cargo whistle,
  warning beeps) — no assets, no network, works offline from any static
  server.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
# or hand in the entry bundle:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — canvas shell (1280×720, letterboxed).
- `game/src/world.js` — pure flight model, terrain heightfield, 4 routes,
  12 thermals, cargo ballistics, ring/landing/crash rules (no DOM;
  headless autopilot sim imports this).
- `game/src/render.js` — pseudo-3D terrain/objects/aircraft, lit HUD,
  title/pause/win/lose screens.
- `game/src/audio.js` — synthesized WebAudio engine, wind and effects.
- `game/src/shots.js` — staged `?shot=` scenes used for the screenshots.
- `game/src/skylog.js` — v3 operations desk: ATC radio queue, 12
  contracts (3 active/flight), 4 seasons + 12x day clock, 6 traffic
  aircraft with TCAS advisories, 3 weather fronts, logbook, 18
  achievements, S/A/B/C/D grade and pilot rank (deterministic, no DOM).
- `game/src/main.js` — input (keyboard + mouse), fixed-step loop, effects.
- `screenshots/` — cover (midday city ring, thermal, cargo, full HUD),
  title (4 route cards), cockpit final approach to RWY 09, victory.
- `main.ts`, `serve.ts`, `vendor/makefun-game.ts` — entry hand-in + dossier.
