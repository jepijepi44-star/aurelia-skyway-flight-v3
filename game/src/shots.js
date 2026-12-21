// Aurelia Skyway v2 — staged scenes for screenshots
// (?shot=cover|title|approach|victory). Each scene is a real flight state
// built through the same structures the rules use, frozen at a readable
// moment: a bright midday chase view threading the Mount Cinder ring with a
// thermal column, balloon and cargo crate in frame; the title with its
// 4 route cards; a cockpit final approach to lit RWY 09; and a completed
// Midday Mail Run on the runway.
import { createFlight, RUNWAY, THERMALS } from './world.js';

function seedContrails(app, s, n = 42) {
  const back = [Math.sin(s.hdg), Math.cos(s.hdg)];
  const right = [Math.cos(s.hdg), -Math.sin(s.hdg)];
  for (let i = 0; i < n; i++) {
    const d = 14 + i * 7.5;
    for (const side of [-1, 1]) {
      app.ui.particles3d.push({
        x: s.x - back[0] * d + right[0] * 8.6 * side,
        y: s.y - back[1] * d + right[1] * 8.6 * side,
        alt: s.alt - 0.4 - i * 0.12,
        vx: 0, vy: 0, valt: 0, t: i / n * 1.5, life: 1.9,
        size: 2.3, grow: 2.6, alpha: 0.62, color: 'rgba(245,250,255,A)',
      });
    }
  }
}

export function applyShot(name, app) {
  app.ui.frozen = true;
  if (name === 'title') {
    app.state = createFlight(3, 7);
    app.ui.routeIdx = 3;
    app.screen = 'title';
    app.ui.time = 26;
    app.ui.best = {
      'dawn-circuit': { score: 12480, stars: 2 },
      'volcano-slalom': { score: 14920, stars: 2 },
      'dusk-delivery': { score: 15840, stars: 2 },
    };
    return;
  }
  if (name === 'approach') {
    // Cockpit final approach: gear down, on the glidepath, PAPI + sequenced
    // approach lights ahead, harbour city off the right wing.
    const s = createFlight(3, 7);
    s.rings.forEach(r => { r.passed = true; });
    s.ringIdx = s.rings.length;
    s.x = -790; s.y = RUNWAY.y + 18; s.alt = 54;
    s.hdg = RUNWAY.heading + 0.03; s.roll = -0.05; s.pitch = -0.045;
    s.speed = 41; s.throttle = 0.34; s.vspeed = -2.4;
    s.gear = true; s.gearPos = 1;
    s.fuel = 41; s.hull = 100; s.elapsed = 262; s.timeLeft = 128;
    s.score = 12460; s.windKt = 9; s.crates = 0; s.delivered = 2;
    s.zones.forEach(z => { z.hit = true; });
    s.cargoScore = 2000;
    s.stats = { rings: 8, centerHits: 3, accuracySum: 6.1, touchdownVs: null, topSpeed: 74, cargoHits: 2 };
    app.state = s;
    app.screen = 'fly';
    app.ui.camera = 'cockpit';
    app.ui.time = 33.2;
    app.ui.camHdg = s.hdg;
    app.ui.camPitch = -0.055;
    app.ui.inputVis = { pitch: -0.1, roll: -0.12 };
    return;
  }
  if (name === 'victory') {
    const s = createFlight(3, 7);
    s.rings.forEach(r => { r.passed = true; });
    s.ringIdx = s.rings.length;
    s.x = 150; s.y = RUNWAY.y + 4; s.alt = RUNWAY.elev + 1.4;
    s.hdg = RUNWAY.heading; s.speed = 9; s.throttle = 0.04;
    s.gear = true; s.gearPos = 1; s.onGround = true;
    s.score = 16280; s.elapsed = 281; s.timeLeft = 109; s.fuel = 44; s.hull = 100;
    s.crates = 0; s.delivered = 2; s.cargoScore = 2000;
    s.zones.forEach(z => { z.hit = true; });
    s.stats = { rings: 8, centerHits: 3, accuracySum: 6.1, touchdownVs: -1.5, topSpeed: 74, cargoHits: 2 };
    s.breakdown = { rings: 11200, cargo: 2000, timeBonus: 1090, hullBonus: 800, fuelBonus: 264 };
    s.phase = 'won'; s.reason = 'Touchdown on RWY 09 — route complete.';
    app.state = s;
    app.screen = 'won';
    app.ui.time = 41;
    for (let i = 0; i < 70; i++) {
      app.ui.particles3d.push({
        x: s.x - 60 + (i * 37) % 190, y: s.y - 46 + (i * 53) % 92,
        alt: s.alt + 6 + (i * 29) % 46,
        vx: 0, vy: 0, valt: -2.2, t: (i % 10) / 12, life: 2.6,
        size: 0.85, grow: 0.7, alpha: 0.95,
        color: ['rgba(255,217,77,A)', 'rgba(74,222,128,A)', 'rgba(87,200,245,A)',
                'rgba(242,118,46,A)'][i % 4],
      });
    }
    return;
  }
  // Cover: Route 4 Midday Mail Run in bright daylight, banked toward ring 3
  // with the harbour city dead ahead, patchwork fields, river and road
  // below, a thermal column lifting the aircraft, a balloon off the left
  // wing, one cargo crate delivered and the second just away under its
  // parachute, full instrument HUD lit.
  const s = createFlight(3, 7);
  s.rings.slice(0, 2).forEach(r => { r.passed = true; });
  s.ringIdx = 2;
  const ring = s.rings[2];
  s.x = ring.x - ring.nx * 980 + ring.ny * 24;
  s.y = ring.y - ring.ny * 980 - ring.nx * 24;
  s.alt = ring.alt - 16;
  s.hdg = Math.atan2(ring.nx, ring.ny) - 0.03;
  s.roll = -0.07; s.pitch = 0.05;
  s.speed = 62; s.throttle = 0.8; s.vspeed = 5.6; s.thermal = 5.2;
  s.fuel = 74; s.hull = 100; s.elapsed = 78; s.timeLeft = 312;
  s.score = 3960; s.windKt = 9;
  s.crates = 0; s.delivered = 1; s.cargoScore = 800;
  s.zones[0].hit = true;
  // second crate just dropped, parachute open ahead-below the aircraft
  const fwd = [Math.sin(s.hdg), Math.cos(s.hdg)], rgt = [Math.cos(s.hdg), -Math.sin(s.hdg)];
  s.falling.push({
    x: s.x + fwd[0] * 520 - rgt[0] * 235, y: s.y + fwd[1] * 520 - rgt[1] * 235,
    alt: s.alt - 118, vx: 0, vy: 0, valt: -13, t: 4,
  });
  s.stats = { rings: 2, centerHits: 1, accuracySum: 1.5, touchdownVs: null, topSpeed: 74, cargoHits: 1 };
  app.state = s;
  app.screen = 'fly';
  app.ui.time = 17.4;
  app.ui.camHdg = s.hdg - 0.05;
  app.ui.camPitch = -0.07;
  app.ui.inputVis = { pitch: 0.18, roll: -0.32 };
  app.ui.floaters.push({ x: 940, y: 218, text: '+1,712', color: '#7dffb0', t: 0.35, size: 34 });
  seedContrails(app, s);
}
