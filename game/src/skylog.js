// ============================================================================
// AURELIA SKYWAY v3 — SkyLog: tower radio, contracts, seasons, traffic,
// logbook, achievements and a pilot grade.
//
// world.js owns physics and the core score; this module watches the
// same live state every frame and layers six HUD-visible systems on it:
//   1. ATC RADIO — Aurelia Tower to SKY-09: departure clearance with
//      season + contract briefing, ring/thermal/front/cargo/traffic
//      calls, final clearance, landing grade, priority warnings.
//      Queued by priority with per-topic cooldowns.
//   2. CONTRACTS — 12 named side contracts, 3 active per flight
//      (deterministic by route + flight number), live progress bars
//      on the contract card, completion pays season-scaled points
//      straight into the flight score.
//   3. SEASONS + DAY CLOCK — 4 seasons rotate per flight, scaling
//      weather fronts (x0.65-x1.8) and contract pay (x0.85-x2.0);
//      a 12x clock runs from the route start hour (06/11/17/19:00).
//   4. AIR TRAFFIC — 6 aircraft on deterministic circuits; nearest
//      reported with range/bearing/relative altitude, TCAS advisory
//      inside 900 m horizontally and 120 m vertically.
//   5. LOGBOOK + GRADE — press L: stamped flights, totals, pilot rank,
//      S/A/B/C/D grade and a breakdown whose lines sum to the score.
//   6. ACHIEVEMENTS — 18 unlocks from real state, toasted on unlock.
// Deterministic throughout: no Math.random, DOM, network or storage,
// so headless tests can assert on every callout and unlock.
// ============================================================================

import { BALLOONS, CITY, LIGHTHOUSE, RUNWAY, VOLCANO } from './world.js';

const CALLSIGN = 'SKY-09';
const TOWER = 'Aurelia Tower';
const KT = 1.94384; // m/s -> knots, matching world.js

// Small deterministic helpers

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hash01(n) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

function fmtClock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function fmtScore(n) {
  return Math.round(n).toLocaleString('en-US');
}

function fmtDist(m) {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m)} m`;
}

function compassPoint(rad) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const deg = ((rad * 180 / Math.PI) % 360 + 360) % 360;
  return names[Math.round(deg / 45) % 8];
}

function headingDeg(rad) {
  return String(Math.round(((rad * 180 / Math.PI) % 360 + 360) % 360))
    .padStart(3, '0');
}

function windPhrase(kt, dirRad) {
  return `wind ${compassPoint(dirRad)} at ${Math.max(0, Math.round(kt))} knots`;
}

function dist2d(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

// Seasons and the day clock

export const SEASONS = [
  {
    id: 'trade-wind',
    name: 'Trade-Wind Season',
    short: 'TRADE WIND',
    frontMul: 1.0,
    contractMul: 1.0,
    thermalNote: 'thermals are honest and steady',
    brief: 'steady trades, honest thermals',
  },
  {
    id: 'monsoon-edge',
    name: 'Monsoon Edge',
    short: 'MONSOON EDGE',
    frontMul: 1.45,
    contractMul: 1.5,
    thermalNote: 'lift is strong but the fronts bite',
    brief: 'squall lines about — contracts pay half again',
  },
  {
    id: 'dry-season',
    name: 'Dry Season',
    short: 'DRY SEASON',
    frontMul: 0.65,
    contractMul: 0.85,
    thermalNote: 'weak, narrow thermals over the fields',
    brief: 'calm air, lazy lift, modest contract pay',
  },
  {
    id: 'cyclone-watch',
    name: 'Cyclone Watch',
    short: 'CYCLONE WATCH',
    frontMul: 1.8,
    contractMul: 2.0,
    thermalNote: 'violent lift near the volcano outflow',
    brief: 'fronts at full strength — contracts pay double',
  },
];

export function seasonFor(routeIdx, flightNumber) {
  const idx = ((routeIdx + flightNumber) % SEASONS.length + SEASONS.length)
    % SEASONS.length;
  return SEASONS[idx];
}

const SKY_START_HOUR = { dawn: 6, day: 11, golden: 17, dusk: 19 };

export function dayClock(sky, elapsedSeconds) {
  const start = SKY_START_HOUR[sky] != null ? SKY_START_HOUR[sky] : 11;
  const totalMinutes = start * 60 + elapsedSeconds * 12 / 60;
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = Math.floor(wrapped % 60);
  let phase = 'daylight';
  if (hh < 5) phase = 'night';
  else if (hh < 8) phase = 'first light';
  else if (hh < 11) phase = 'morning';
  else if (hh < 15) phase = 'midday';
  else if (hh < 18) phase = 'afternoon';
  else if (hh < 20) phase = 'golden hour';
  else if (hh < 22) phase = 'dusk';
  else phase = 'night';
  return {
    hh,
    mm,
    phase,
    label: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

// Weather fronts

const FRONT_BOX = 3600; // fronts wrap inside [-FRONT_BOX, FRONT_BOX]^2

function makeFronts(seed) {
  const kinds = [
    { name: 'sea-breeze front', veer: 0.55 },
    { name: 'volcano outflow', veer: -0.7 },
    { name: 'harbour squall line', veer: 0.9 },
  ];
  const fronts = [];
  for (let i = 0; i < kinds.length; i++) {
    const a = hash01(seed * 31 + i * 101 + 7);
    const b = hash01(seed * 57 + i * 211 + 13);
    const c = hash01(seed * 91 + i * 307 + 29);
    const d = hash01(seed * 131 + i * 401 + 43);
    const heading = a * Math.PI * 2;
    const speed = 9 + b * 10; // m/s of drift across the map
    fronts.push({
      name: kinds[i].name,
      x0: (c * 2 - 1) * 2600,
      y0: (d * 2 - 1) * 2600,
      vx: Math.sin(heading) * speed,
      vy: Math.cos(heading) * speed,
      radius: 850 + b * 650,
      peakKt: 4 + c * 6,
      veer: kinds[i].veer * (0.7 + d * 0.6),
    });
  }
  return fronts;
}

function wrapBox(v) {
  const span = FRONT_BOX * 2;
  let w = (v + FRONT_BOX) % span;
  if (w < 0) w += span;
  return w - FRONT_BOX;
}

function frontCentre(front, t) {
  return {
    x: wrapBox(front.x0 + front.vx * t),
    y: wrapBox(front.y0 + front.vy * t),
  };
}

export function weatherAt(log, x, y, t) {
  const season = log && log.season ? log.season : SEASONS[0];
  let addKt = 0;
  let veer = 0;
  let driftX = 0;
  let driftY = 0;
  let dominant = null;
  let dominantShare = 0;
  for (const front of log.fronts) {
    const c = frontCentre(front, t);
    const d = dist2d(x, y, c.x, c.y);
    if (d > front.radius * 1.6) continue;
    const fall = Math.exp(-(d * d) / (front.radius * front.radius));
    const share = front.peakKt * fall * season.frontMul;
    addKt += share;
    veer += front.veer * fall;
    const push = clamp(share * 0.16, 0, 2.4);
    if (d > 1) {
      driftX += ((x - c.x) / d) * push;
      driftY += ((y - c.y) / d) * push;
    }
    if (share > dominantShare) {
      dominantShare = share;
      dominant = front;
    }
  }
  return {
    addKt,
    veer,
    driftX,
    driftY,
    seasonMul: season.frontMul,
    front: dominant,
    label: dominant
      ? `${dominant.name} nearby, +${addKt.toFixed(1)} kt`
      : 'air is clear of fronts',
  };
}

// Air traffic

const TRAFFIC_DEFS = [
  {
    callsign: 'MAIL-1', kind: 'mail plane',
    cx: 900, cy: -300, radius: 1500, alt: 430, speed: 52, dir: 1,
  },
  {
    callsign: 'SEAPLANE-2', kind: 'harbour seaplane',
    cx: 2300, cy: 600, radius: 950, alt: 260, speed: 44, dir: -1,
  },
  {
    callsign: 'TUG-3', kind: 'glider tug',
    cx: -700, cy: 1300, radius: 1100, alt: 620, speed: 40, dir: 1,
  },
  {
    callsign: 'SURVEY-4', kind: 'survey aircraft',
    cx: -2200, cy: 1800, radius: 1350, alt: 760, speed: 58, dir: -1,
  },
  {
    callsign: 'FERRY-5', kind: 'island ferry',
    cx: 300, cy: -1900, radius: 1600, alt: 350, speed: 49, dir: 1,
  },
  {
    callsign: 'TRAINER-6', kind: 'training aircraft',
    cx: -300, cy: -950, radius: 1050, alt: 300, speed: 46, dir: -1,
  },
];

function makeTraffic(seed) {
  return TRAFFIC_DEFS.map((def, i) => ({
    ...def,
    phase: hash01(seed * 17 + i * 67 + 3) * Math.PI * 2,
    bobPhase: hash01(seed * 23 + i * 41 + 9) * Math.PI * 2,
  }));
}

export function trafficAt(log, t) {
  return log.traffic.map((ac) => {
    const omega = (ac.speed / ac.radius) * ac.dir;
    const a = ac.phase + omega * t;
    const x = ac.cx + Math.cos(a) * ac.radius;
    const y = ac.cy + Math.sin(a) * ac.radius;
    const alt = ac.alt + Math.sin(t * 0.11 + ac.bobPhase) * 22;
    const vx = -Math.sin(a) * ac.dir;
    const vy = Math.cos(a) * ac.dir;
    const hdg = Math.atan2(vx, vy);
    return {
      callsign: ac.callsign,
      kind: ac.kind,
      x,
      y,
      alt,
      hdg,
      speedKt: Math.round(ac.speed * KT),
    };
  });
}

export function nearestTraffic(log, s, t) {
  let best = null;
  for (const ac of trafficAt(log, t)) {
    const range = dist2d(s.x, s.y, ac.x, ac.y);
    const relAlt = ac.alt - s.alt;
    if (!best || range < best.range) {
      best = {
        ...ac,
        range,
        relAlt,
        conflict: range < 900 && Math.abs(relAlt) < 120,
        bearing: Math.atan2(ac.x - s.x, ac.y - s.y),
      };
    }
  }
  return best;
}

// Contracts

export const CONTRACTS = [
  {
    id: 'centre-streak',
    name: 'Dead-Centre Streak',
    desc: 'Thread 2 rings dead centre',
    goal: 2, base: 700, unit: 'centre hits',
    read: (tr) => tr.centreHits,
  },
  {
    id: 'sharpshooter',
    name: 'Sharpshooter',
    desc: 'Average 75% ring accuracy over 4 rings',
    goal: 4, base: 800, unit: 'accurate rings',
    read: (tr) => (tr.rings >= 4 && tr.accuracySum / tr.rings >= 0.75
      ? 4 : Math.min(tr.rings, 3)),
  },
  {
    id: 'thermal-climb',
    name: 'Thermal Harvest',
    desc: 'Gain 120 m of altitude from thermals',
    goal: 120, base: 650, unit: 'm of lift',
    read: (tr) => Math.floor(tr.thermalClimb),
  },
  {
    id: 'thermal-time',
    name: 'Riding the Columns',
    desc: 'Spend 25 s inside thermal lift',
    goal: 25, base: 550, unit: 's in lift',
    read: (tr) => Math.floor(tr.thermalSeconds),
  },
  {
    id: 'bullseye',
    name: 'Bullseye Post',
    desc: 'Land a crate within 60 m of a target',
    goal: 1, base: 900, unit: 'bullseyes',
    read: (tr) => tr.bullseyes,
  },
  {
    id: 'double-delivery',
    name: 'Double Delivery',
    desc: 'Deliver both cargo crates',
    goal: 2, base: 750, unit: 'crates delivered',
    read: (tr) => tr.cargoDelivered,
  },
  {
    id: 'lighthouse-pass',
    name: 'Lighthouse Pass',
    desc: 'Fly within 650 m of the lighthouse',
    goal: 1, base: 500, unit: 'fly-bys',
    read: (tr) => (tr.visited.lighthouse ? 1 : 0),
  },
  {
    id: 'city-pass',
    name: 'Harbour Fly-By',
    desc: 'Fly within 800 m of the harbour city',
    goal: 1, base: 500, unit: 'fly-bys',
    read: (tr) => (tr.visited.city ? 1 : 0),
  },
  {
    id: 'volcano-pass',
    name: 'Cinder Circuit',
    desc: 'Fly within 900 m of Mount Cinder',
    goal: 1, base: 600, unit: 'fly-bys',
    read: (tr) => (tr.visited.volcano ? 1 : 0),
  },
  {
    id: 'balloon-spotter',
    name: 'Balloon Spotter',
    desc: 'Pass within 700 m of a hot-air balloon',
    goal: 1, base: 550, unit: 'balloons spotted',
    read: (tr) => (tr.visited.balloon ? 1 : 0),
  },
  {
    id: 'high-point',
    name: 'High Point',
    desc: 'Climb above 750 m',
    goal: 750, base: 600, unit: 'm altitude',
    read: (tr) => Math.floor(tr.maxAlt),
  },
  {
    id: 'fuel-discipline',
    name: 'Fuel Discipline',
    desc: 'Finish the rings with 35+ fuel aboard',
    goal: 1, base: 700, unit: 'clean finishes',
    read: (tr) => (tr.ringsDoneFuel != null && tr.ringsDoneFuel >= 35 ? 1 : 0),
  },
];

export function contractsFor(routeIdx, flightNumber) {
  const start = ((routeIdx * 3 + flightNumber * 5) % CONTRACTS.length
    + CONTRACTS.length) % CONTRACTS.length;
  const picked = [];
  for (let i = 0; i < 3; i++) {
    picked.push(CONTRACTS[(start + i * 4) % CONTRACTS.length]);
  }
  return picked;
}

// Achievements (18)

export const ACHIEVEMENTS = [
  {
    id: 'first-thread', name: 'First Thread',
    desc: 'Thread your first ring',
    when: (c) => c.tr.rings >= 1,
  },
  {
    id: 'dead-centre', name: 'Dead Centre',
    desc: 'Hit a ring dead centre',
    when: (c) => c.tr.centreHits >= 1,
  },
  {
    id: 'sharpshooter', name: 'Sharpshooter',
    desc: 'Average 80% accuracy over 4+ rings',
    when: (c) => c.tr.rings >= 4 && c.tr.accuracySum / c.tr.rings >= 0.8,
  },
  {
    id: 'thermal-rider', name: 'Thermal Rider',
    desc: 'Ride lift for 20 seconds in one flight',
    when: (c) => c.tr.thermalSeconds >= 20,
  },
  {
    id: 'bullseye-drop', name: 'Bullseye Drop',
    desc: 'Land cargo within 60 m of the target',
    when: (c) => c.tr.bullseyes >= 1,
  },
  {
    id: 'double-delivery', name: 'Double Delivery',
    desc: 'Deliver both crates in one flight',
    when: (c) => c.tr.cargoDelivered >= 2,
  },
  {
    id: 'silk-landing', name: 'Silk Landing',
    desc: 'Touch down gentler than 2 m/s sink',
    when: (c) => c.s.stats.touchdownVs != null
      && c.s.stats.touchdownVs > -2 && c.s.phase === 'won',
  },
  {
    id: 'not-a-scratch', name: 'Not a Scratch',
    desc: 'Complete a route with 100% hull',
    when: (c) => c.s.phase === 'won' && c.s.hull >= 100,
  },
  {
    id: 'route-runner', name: 'Route Runner',
    desc: 'Complete any route',
    when: (c) => c.s.phase === 'won',
  },
  {
    id: 'speed-demon', name: 'Speed Demon',
    desc: 'Exceed 170 kt',
    when: (c) => c.tr.maxSpeedKt >= 170,
  },
  {
    id: 'high-point', name: 'High Point',
    desc: 'Climb above 800 m',
    when: (c) => c.tr.maxAlt >= 800,
  },
  {
    id: 'fuel-saver', name: 'Fuel Saver',
    desc: 'Land with 40+ fuel remaining',
    when: (c) => c.s.phase === 'won' && c.s.fuel >= 40,
  },
  {
    id: 'contractor', name: 'Contractor',
    desc: 'Complete a side contract',
    when: (c) => c.log.contractsDone >= 1,
  },
  {
    id: 'contract-ace', name: 'Contract Ace',
    desc: 'Complete all 3 contracts in one flight',
    when: (c) => c.tr.contractsDone >= 3,
  },
  {
    id: 'traffic-aware', name: 'Traffic Aware',
    desc: 'Resolve a TCAS traffic advisory',
    when: (c) => c.log.tcasResolved >= 1,
  },
  {
    id: 'season-flyer', name: 'Season Flyer',
    desc: 'Fly in two different seasons',
    when: (c) => c.log.seasonsFlown.size >= 2,
  },
  {
    id: 'all-routes', name: 'Archipelago Regular',
    desc: 'Complete two different routes',
    when: (c) => c.log.routesWon.size >= 2,
  },
  {
    id: 'grade-s', name: 'Skyway Ace',
    desc: 'Earn an S grade on a completed route',
    when: (c) => c.log.bestGrade === 'S',
  },
];

export function achievementList(log) {
  return ACHIEVEMENTS.map((a) => ({
    id: a.id,
    name: a.name,
    desc: a.desc,
    unlocked: log.unlocked.has(a.id),
  }));
}

// Grade and pilot rank

export function gradeFor(score, route) {
  const top = route && route.stars ? route.stars[2] : 15000;
  const ratio = score / top;
  if (ratio >= 1.15) return 'S';
  if (ratio >= 1.0) return 'A';
  if (ratio >= 0.82) return 'B';
  if (ratio >= 0.62) return 'C';
  return 'D';
}

const GRADE_ORDER = { S: 5, A: 4, B: 3, C: 2, D: 1 };

export const RANKS = [
  { min: 0, name: 'Student Pilot' },
  { min: 12000, name: 'Tour Pilot' },
  { min: 30000, name: 'Mail Pilot' },
  { min: 55000, name: 'Skyway Captain' },
  { min: 90000, name: 'Archipelago Ace' },
];

export function rankFor(lifetimePoints) {
  let rank = RANKS[0];
  for (const r of RANKS) {
    if (lifetimePoints >= r.min) rank = r;
  }
  return rank;
}

export function scoreBreakdown(log, s) {
  const b = s.breakdown || {};
  const lines = [
    { label: 'Rings', points: Math.round(b.rings || 0) },
    { label: 'Cargo', points: Math.round(b.cargo || 0) },
    { label: 'Contracts', points: Math.round(log.tracker.contractScore) },
    { label: 'Time bonus', points: Math.round(b.timeBonus || 0) },
    { label: 'Hull bonus', points: Math.round(b.hullBonus || 0) },
    { label: 'Fuel bonus', points: Math.round(b.fuelBonus || 0) },
  ];
  return {
    lines,
    total: Math.round(s.score),
    grade: gradeFor(s.score, s.route),
  };
}


function freshTracker() {
  return {
    rings: 0,
    centreHits: 0,
    accuracySum: 0,
    thermalSeconds: 0,
    thermalClimb: 0,
    cargoDelivered: 0,
    bullseyes: 0,
    maxAlt: 0,
    maxSpeedKt: 0,
    contractsDone: 0,
    contractScore: 0,
    ringsDoneFuel: null,
    visited: {
      lighthouse: false,
      city: false,
      volcano: false,
      balloon: false,
    },
    logged: false,
    briefed: false,
    finalCalled: false,
    thermalCalledAt: -99,
    frontName: null,
    tcasCallsign: null,
    stallCalledAt: -99,
    fuelCalled: false,
    timeCalled: false,
  };
}

// SkyLog state

export function createSkyLog(seed = 1) {
  const log = {
    seed,
    clock: 0,
    fronts: makeFronts(seed),
    traffic: makeTraffic(seed),
    season: SEASONS[0],
    seasonsFlown: new Set(),
    routesWon: new Set(),
    flightNumber: 0,
    stateRef: null,
    tracker: freshTracker(),
    contracts: [],
    contractState: new Map(), // id -> {done, paid}
    contractsDone: 0,
    tcasResolved: 0,
    nearest: null,
    weather: null,
    day: dayClock('day', 0),
    radio: [],       // queued {text, prio, topic, born}
    current: null,   // message on the strip
    currentUntil: 0,
    cooldowns: new Map(), // topic -> clock time it may repeat
    toasts: [],
    entries: [],     // logbook flights, newest last
    unlocked: new Set(),
    bestGrade: null,
    lastBreakdown: null,
    showLogbook: false,
  };
  say(log,
    `${TOWER}: ${CALLSIGN}, Aurelia Tower reads you five by five. `
    + 'Pick a route and we will brief your contracts.',
    1, 'welcome', 0);
  return log;
}

export function toggleLogbook(log) {
  log.showLogbook = !log.showLogbook;
  return log.showLogbook;
}

function say(log, text, prio = 1, topic = 'general', cooldown = 18) {
  const now = log.clock;
  const until = log.cooldowns.get(topic) || 0;
  if (prio < 3 && now < until) return false;
  log.cooldowns.set(topic, now + cooldown);
  const msg = { text, prio, topic, born: now };
  if (!log.current || prio > log.current.prio
      || now >= log.currentUntil) {
    log.current = msg;
    log.currentUntil = now + (prio >= 3 ? 5 : 6.5);
  } else {
    log.radio.push(msg);
    log.radio.sort((a, b) => b.prio - a.prio);
    if (log.radio.length > 5) log.radio.length = 5;
  }
  return true;
}

function toast(log, title, body) {
  log.toasts.push({ title, body, born: log.clock, ttl: 4.6 });
  if (log.toasts.length > 3) log.toasts.shift();
}

export function noteCargoDrop(log, s) {
  say(log,
    `${TOWER}: ${CALLSIGN}, cargo away observed. `
    + `${s.crates} crate${s.crates === 1 ? '' : 's'} remaining, `
    + `${windPhrase(s.windKt, s.windDir)} for the drift.`,
    2, 'cargo-drop', 8);
}

// Logbook

function stampFlight(log, s) {
  const tr = log.tracker;
  if (tr.logged) return;
  tr.logged = true;
  const breakdown = scoreBreakdown(log, s);
  if (s.phase === 'won') {
    log.routesWon.add(s.route.id);
    log.lastBreakdown = breakdown;
    if (!log.bestGrade
        || GRADE_ORDER[breakdown.grade] > GRADE_ORDER[log.bestGrade]) {
      log.bestGrade = breakdown.grade;
    }
  }
  log.entries.push({
    route: s.route.name,
    routeId: s.route.id,
    score: Math.round(s.score),
    rings: tr.rings,
    ringsTotal: s.rings.length,
    centreHits: tr.centreHits,
    cargo: tr.cargoDelivered,
    bullseyes: tr.bullseyes,
    contracts: tr.contractsDone,
    contractScore: Math.round(tr.contractScore),
    duration: s.elapsed,
    touchdown: s.stats.touchdownVs,
    hull: Math.round(s.hull),
    fuel: Math.round(s.fuel),
    season: log.season.name,
    grade: s.phase === 'won' ? breakdown.grade : null,
    outcome: s.phase,
    reason: s.reason || '',
  });
  if (log.entries.length > 24) log.entries.shift();
}

export function logbookSummary(log) {
  const entries = log.entries;
  const sum = (fn) => entries.reduce((acc, e) => acc + fn(e), 0);
  const lifetime = sum((e) => e.score);
  return {
    flights: entries.length,
    completed: entries.filter((e) => e.outcome === 'won').length,
    rings: sum((e) => e.rings),
    centreHits: sum((e) => e.centreHits),
    cargo: sum((e) => e.cargo),
    bullseyes: sum((e) => e.bullseyes),
    contracts: sum((e) => e.contracts),
    contractScore: sum((e) => e.contractScore),
    bestScore: entries.length ? Math.max(...entries.map((e) => e.score)) : 0,
    airTime: sum((e) => e.duration),
    lifetime,
    rank: rankFor(lifetime),
    bestGrade: log.bestGrade,
    achievements: log.unlocked.size,
    achievementsTotal: ACHIEVEMENTS.length,
    recent: entries.slice(-4).reverse(),
  };
}

export function contractList(log) {
  return log.contracts.map((c) => {
    const st = log.contractState.get(c.id) || { done: false, paid: 0 };
    const progress = clamp(c.read(log.tracker), 0, c.goal);
    return {
      id: c.id,
      name: c.name,
      desc: c.desc,
      goal: c.goal,
      unit: c.unit,
      progress,
      frac: c.goal ? progress / c.goal : 0,
      done: st.done,
      paid: st.paid,
      payout: Math.round(c.base * log.season.contractMul),
    };
  });
}

// Flight lifecycle

function beginFlight(log, s) {
  log.stateRef = s;
  log.flightNumber += 1;
  log.tracker = freshTracker();
  log.season = seasonFor(s.routeIdx, log.flightNumber);
  log.seasonsFlown.add(log.season.id);
  log.contracts = contractsFor(s.routeIdx, log.flightNumber);
  log.contractState = new Map(
    log.contracts.map((c) => [c.id, { done: false, paid: 0 }]));
  log.radio = [];
  const names = log.contracts.map((c) => c.name).join(', ');
  say(log,
    `${TOWER}: ${CALLSIGN}, cleared for departure, ${s.route.name}. `
    + `${log.season.name}: ${log.season.brief}. `
    + `Contracts today: ${names}. ${windPhrase(s.windKt, s.windDir)}.`,
    2, 'clearance', 0);
  log.tracker.briefed = true;
}

export function primeSkyLog(log, s) {
  if (log.stateRef !== s) beginFlight(log, s);
  log.tracker.rings = s.stats.rings || 0;
  log.tracker.centreHits = s.stats.centerHits || 0;
  log.tracker.accuracySum = s.stats.accuracySum || 0;
  log.tracker.cargoDelivered = s.delivered || 0;
  log.tracker.maxAlt = Math.max(
    log.tracker.maxAlt, s.alt, s.phase === 'won' ? 640 : 0);
  log.tracker.maxSpeedKt = Math.max(
    log.tracker.maxSpeedKt, Math.round(s.speed * KT));
  log.weather = weatherAt(log, s.x, s.y, s.elapsed);
  log.nearest = nearestTraffic(log, s, s.elapsed);
  log.day = dayClock(s.route.sky, s.elapsed);
  if (s.phase === 'won') {
    log.lastBreakdown = scoreBreakdown(log, s);
    log.bestGrade = log.lastBreakdown.grade;
  } else if (s.ringIdx >= s.rings.length) {
    log.current = {
      text: `${TOWER}: ${CALLSIGN}, cleared to land RWY 09, `
        + `${windPhrase(s.windKt, s.windDir)}. Gear down, `
        + 'flare over the numbers.',
      prio: 2, topic: 'final', born: log.clock,
    };
    log.currentUntil = log.clock + 6.5;
  }
  return log;
}

function checkContracts(log, s) {
  for (const c of log.contracts) {
    const st = log.contractState.get(c.id);
    if (!st || st.done) continue;
    if (c.read(log.tracker) < c.goal) continue;
    st.done = true;
    st.paid = Math.round(c.base * log.season.contractMul);
    log.tracker.contractsDone += 1;
    log.tracker.contractScore += st.paid;
    log.contractsDone += 1;
    s.score += st.paid; // real points, season-scaled
    toast(log, `CONTRACT · ${c.name}`,
      `${c.desc} — +${fmtScore(st.paid)} pts (${log.season.short})`);
    say(log,
      `${TOWER}: ${CALLSIGN}, contract complete — ${c.name}. `
      + `${fmtScore(st.paid)} points on your account.`,
      2, `contract-${c.id}`, 0);
  }
}

function checkAchievements(log, s) {
  const ctx = { log, s, tr: log.tracker };
  for (const a of ACHIEVEMENTS) {
    if (log.unlocked.has(a.id)) continue;
    let hit = false;
    try {
      hit = !!a.when(ctx);
    } catch {
      hit = false;
    }
    if (!hit) continue;
    log.unlocked.add(a.id);
    toast(log, `★ ${a.name}`, a.desc);
  }
}

function handleEvent(log, s, e) {
  const tr = log.tracker;
  if (e.type === 'ring') {
    tr.rings += 1;
    tr.accuracySum += e.accuracy || 0;
    if (e.centre) tr.centreHits += 1;
    if (e.last) {
      tr.ringsDoneFuel = s.fuel;
      say(log,
        `${TOWER}: ${CALLSIGN}, all rings clear. Join the circuit for `
        + `RWY 09, gear down, ${windPhrase(s.windKt, s.windDir)}.`,
        2, 'rings-clear', 0);
    } else if (e.centre) {
      say(log,
        `${TOWER}: ${CALLSIGN}, ring ${e.ring} dead centre. `
        + 'Beautifully flown.',
        1, 'ring-centre', 14);
    } else {
      say(log,
        `${TOWER}: ${CALLSIGN}, ring ${e.ring} of ${e.total} confirmed, `
        + `${Math.round((e.accuracy || 0) * 100)}% accuracy.`,
        1, 'ring', 20);
    }
  } else if (e.type === 'ring-missed') {
    say(log,
      `${TOWER}: ${CALLSIGN}, that ring is still active — loop back `
      + 'and thread it again.',
      2, 'ring-missed', 12);
  } else if (e.type === 'cargo') {
    if (e.points > 0) {
      tr.cargoDelivered += 1;
      if (e.points >= 1200) tr.bullseyes += 1;
      say(log,
        `${TOWER}: ${CALLSIGN}, cargo on the ground ${e.dist} m from `
        + `the target. +${fmtScore(e.points)} confirmed.`,
        2, 'cargo-landed', 0);
    } else {
      say(log,
        `${TOWER}: ${CALLSIGN}, crate down ${e.dist} m out — `
        + 'outside the scoring zone.',
        2, 'cargo-missed', 0);
    }
  } else if (e.type === 'touchdown') {
    say(log,
      `${TOWER}: ${CALLSIGN}, touchdown observed on RWY 09. `
      + 'Roll out and stop.',
      2, 'touchdown', 0);
  } else if (e.type === 'hard-landing') {
    say(log,
      `${TOWER}: ${CALLSIGN}, that was a firm arrival — hull at `
      + `${Math.round(s.hull)}%. Flare earlier next time.`,
      3, 'hard-landing', 0);
  } else if (e.type === 'landing-bonus') {
    say(log,
      `${TOWER}: ${CALLSIGN}, landing bonus +${fmtScore(e.points)}. `
      + 'The judges liked that one.',
      1, 'landing-bonus', 0);
  } else if (e.type === 'liftoff') {
    say(log,
      `${TOWER}: ${CALLSIGN}, airborne again. Rings are still waiting.`,
      1, 'liftoff', 10);
  } else if (e.type === 'won') {
    stampFlight(log, s);
    const grade = gradeFor(s.score, s.route);
    say(log,
      `${TOWER}: ${CALLSIGN}, route complete, ${fmtScore(s.score)} `
      + `points, grade ${grade}. ${tr.contractsDone} of 3 contracts `
      + 'closed. Welcome back to Aurelia.',
      3, 'won', 0);
    toast(log, `GRADE ${grade} · ${fmtScore(s.score)} pts`,
      `${s.route.name} — contracts +${fmtScore(tr.contractScore)}`);
  } else if (e.type === 'lost') {
    stampFlight(log, s);
    say(log,
      `${TOWER}: ${CALLSIGN}, we have you on the ground. `
      + `${e.reason} Logbook stamped — press R to fly it again.`,
      3, 'lost', 0);
  }
}


export function updateSkyLog(log, s, dt, events = []) {
  if (!log || !s) return log;
  if (log.stateRef !== s) beginFlight(log, s);
  const tr = log.tracker;
  log.clock += dt;

  if (log.current && log.clock >= log.currentUntil) {
    log.current = log.radio.shift() || null;
    if (log.current) {
      log.current.born = log.clock;
      log.currentUntil = log.clock + 6.5;
    }
  }

  log.day = dayClock(s.route.sky, s.elapsed);
  log.weather = weatherAt(log, s.x, s.y, s.elapsed);
  log.nearest = nearestTraffic(log, s, s.elapsed);

  if (s.phase === 'fly' && dt > 0) {
    if (!s.onGround) {
      s.x += log.weather.driftX * dt;
      s.y += log.weather.driftY * dt;
    }
    tr.maxAlt = Math.max(tr.maxAlt, s.alt);
    tr.maxSpeedKt = Math.max(tr.maxSpeedKt, s.speed * KT);
    if (s.thermal > 0.35 && !s.onGround) {
      tr.thermalSeconds += dt;
      tr.thermalClimb += s.thermal * dt;
      if (log.clock - tr.thermalCalledAt > 26) {
        tr.thermalCalledAt = log.clock;
        say(log,
          `${TOWER}: ${CALLSIGN}, good lift there, `
          + `+${s.thermal.toFixed(1)} m/s. ${log.season.thermalNote}.`,
          1, 'thermal', 26);
      }
    }
    if (dist2d(s.x, s.y, LIGHTHOUSE.x, LIGHTHOUSE.y) < 650) {
      tr.visited.lighthouse = true;
    }
    if (dist2d(s.x, s.y, CITY.x, CITY.y) < 800) tr.visited.city = true;
    if (dist2d(s.x, s.y, VOLCANO.x, VOLCANO.y) < 900) {
      tr.visited.volcano = true;
    }
    for (const b of BALLOONS) {
      if (dist2d(s.x, s.y, b.x, b.y) < 700
          && Math.abs(s.alt - b.alt) < 260) {
        tr.visited.balloon = true;
      }
    }
    const front = log.weather.front;
    const frontName = front && log.weather.addKt > 2.2 ? front.name : null;
    if (frontName && frontName !== tr.frontName) {
      say(log,
        `${TOWER}: ${CALLSIGN}, entering the ${frontName} — `
        + `expect +${log.weather.addKt.toFixed(1)} kt and a veer. `
        + `${log.season.name} fronts run x${log.season.frontMul}.`,
        2, 'front', 30);
    }
    tr.frontName = frontName;
    const near = log.nearest;
    if (near && near.conflict && tr.tcasCallsign !== near.callsign) {
      tr.tcasCallsign = near.callsign;
      say(log,
        `${TOWER}: ${CALLSIGN}, traffic advisory — ${near.callsign}, `
        + `${near.kind}, ${fmtDist(near.range)} `
        + `${compassPoint(near.bearing)}, `
        + `${near.relAlt >= 0 ? 'above' : 'below'} you by `
        + `${Math.abs(Math.round(near.relAlt))} m. Maintain separation.`,
        3, 'tcas', 0);
    } else if (tr.tcasCallsign
        && (!near || !near.conflict
          || near.callsign !== tr.tcasCallsign)) {
      log.tcasResolved += 1;
      say(log,
        `${TOWER}: ${CALLSIGN}, traffic clear. Nice separation.`,
        1, 'tcas-clear', 20);
      tr.tcasCallsign = null;
    }
    if (!s.onGround && s.speed * KT < 68
        && log.clock - tr.stallCalledAt > 9) {
      tr.stallCalledAt = log.clock;
      say(log,
        `${TOWER}: ${CALLSIGN}, airspeed low — nose down, `
        + 'power up, mind the stall.',
        3, 'stall', 0);
    }
    if (!tr.fuelCalled && s.fuel < 14 && s.fuel > 0) {
      tr.fuelCalled = true;
      say(log,
        `${TOWER}: ${CALLSIGN}, low fuel. RWY 09 is your friend — `
        + 'ride a thermal if you need the height.',
        3, 'fuel', 0);
    }
    if (!tr.timeCalled && s.timeLeft < 45 && s.timeLeft > 0) {
      tr.timeCalled = true;
      say(log,
        `${TOWER}: ${CALLSIGN}, route window closes in `
        + `${Math.round(s.timeLeft)} seconds. Bring her home.`,
        3, 'time', 0);
    }
    if (!tr.finalCalled && s.ringIdx >= s.rings.length
        && dist2d(s.x, s.y, RUNWAY.x, RUNWAY.y) < 1900) {
      tr.finalCalled = true;
      say(log,
        `${TOWER}: ${CALLSIGN}, cleared to land RWY 09, `
        + `${windPhrase(s.windKt, s.windDir)}, `
        + `traffic ${log.nearest ? log.nearest.callsign : 'none'} `
        + 'in the circuit. Gear down, flare over the numbers.',
        2, 'final', 0);
    }
  }

  for (const e of events) handleEvent(log, s, e);
  checkContracts(log, s);
  checkAchievements(log, s);

  log.toasts = log.toasts.filter(
    (t) => log.clock - t.born < t.ttl);
  return log;
}

// Drawing

function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = trial;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

function panel(ctx, x, y, w, h, alpha = 0.66) {
  roundedRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = `rgba(8, 22, 34, ${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(143, 216, 245, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function drawRadioStrip(ctx, log, W) {
  const msg = log.current;
  const wx = log.weather;
  const fallback = wx
    ? `${TOWER}: ${CALLSIGN}, frequency quiet. ${wx.label} — `
      + 'press L for the logbook.'
    : `${TOWER}: ${CALLSIGN}, Aurelia Tower reads you five by five.`;
  const text = msg ? msg.text : fallback;
  const width = Math.min(560, W - 36);
  ctx.save();
  ctx.font = '600 13.5px system-ui, sans-serif';
  const lines = wrapText(ctx, text, width - 58);
  const height = 16 + lines.length * 17;
  const x = (W - width) / 2;
  const y = 100;
  roundedRect(ctx, x, y, width, height, 10);
  ctx.fillStyle = 'rgba(8, 22, 34, 0.62)';
  ctx.fill();
  ctx.strokeStyle = msg && msg.prio >= 3
    ? 'rgba(255, 138, 118, 0.85)'
    : 'rgba(143, 216, 245, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  const fresh = msg && log.clock - msg.born < 1.2;
  const pulse = fresh ? 0.65 + 0.35 * Math.sin(log.clock * 14) : 0.8;
  ctx.beginPath();
  ctx.arc(x + 18, y + height / 2, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = msg && msg.prio >= 3
    ? `rgba(255, 122, 90, ${pulse})`
    : `rgba(74, 222, 128, ${pulse})`;
  ctx.fill();
  ctx.fillStyle = 'rgba(235, 246, 252, 0.96)';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.fillText(line, x + 34, y + 16 + i * 17);
  });
  ctx.restore();
}

function drawSeasonPill(ctx, log, W) {
  const w = 238;
  const x = W - 114 - w;
  const y = 416;
  const h = 34;
  ctx.save();
  panel(ctx, x, y, w, h, 0.62);
  ctx.textBaseline = 'middle';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText(log.season.short, x + 12, y + h / 2);
  ctx.font = '600 12.5px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(220, 238, 248, 0.95)';
  const right = `${log.day.label} ${log.day.phase} · x${log.season.contractMul}`;
  ctx.textAlign = 'right';
  ctx.fillText(right, x + w - 10, y + h / 2);
  ctx.restore();
}

function drawTrafficPill(ctx, log, W) {
  const near = log.nearest;
  if (!near) return;
  const w = 238;
  const x = W - 114 - w;
  const y = 458;
  const h = 34;
  ctx.save();
  roundedRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = near.conflict
    ? 'rgba(120, 32, 18, 0.78)'
    : 'rgba(8, 22, 34, 0.62)';
  ctx.fill();
  ctx.strokeStyle = near.conflict
    ? 'rgba(255, 138, 118, 0.9)'
    : 'rgba(143, 216, 245, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillStyle = near.conflict ? '#ffb59d' : '#8fd8f5';
  ctx.fillText(near.conflict ? 'TCAS' : 'TFC', x + 12, y + h / 2);
  ctx.font = '600 11.5px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(235, 246, 252, 0.96)';
  const rel = near.relAlt >= 0
    ? `+${Math.round(near.relAlt)} m`
    : `${Math.round(near.relAlt)} m`;
  const right = `${near.callsign} · ${fmtDist(near.range)} `
    + `${compassPoint(near.bearing)} · ${rel}`;
  ctx.textAlign = 'right';
  ctx.fillText(right, x + w - 10, y + h / 2);
  ctx.restore();
}

function drawContractCard(ctx, log, W, screen) {
  const list = contractList(log);
  if (!list.length) return;
  const w = 238;
  const x = screen === 'won' ? 24 : W - 114 - w;
  const y = screen === 'won' ? 96 : 232;
  const rowH = 44;
  const headH = screen === 'won' && log.lastBreakdown ? 58 : 34;
  const h = headH + list.length * rowH + 10;
  ctx.save();
  panel(ctx, x, y, w, h, 0.68);
  ctx.textBaseline = 'alphabetic';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillStyle = '#ffb02e';
  ctx.fillText('CONTRACTS', x + 12, y + 21);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(220, 238, 248, 0.9)';
  ctx.fillText(
    `${log.tracker.contractsDone}/3 · +${fmtScore(log.tracker.contractScore)}`,
    x + w - 12, y + 21);
  ctx.textAlign = 'left';
  if (screen === 'won' && log.lastBreakdown) {
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText(
      `GRADE ${log.lastBreakdown.grade} · ${fmtScore(log.lastBreakdown.total)} pts`,
      x + 12, y + 46);
  }
  list.forEach((c, i) => {
    const ry = y + headH + i * rowH;
    ctx.font = '700 12.5px system-ui, sans-serif';
    ctx.fillStyle = c.done ? '#7dffb0' : 'rgba(235, 246, 252, 0.96)';
    ctx.fillText(`${c.done ? '✓' : '○'} ${c.name}`, x + 12, ry + 14);
    ctx.textAlign = 'right';
    ctx.fillStyle = c.done ? '#7dffb0' : '#ffd94d';
    ctx.fillText(
      c.done ? `+${fmtScore(c.paid)}` : `+${fmtScore(c.payout)}`,
      x + w - 12, ry + 14);
    ctx.textAlign = 'left';
    const barX = x + 12;
    const barW = w - 24;
    const barY = ry + 22;
    roundedRect(ctx, barX, barY, barW, 7, 3.5);
    ctx.fillStyle = 'rgba(120, 160, 185, 0.35)';
    ctx.fill();
    if (c.frac > 0) {
      roundedRect(ctx, barX, barY, Math.max(7, barW * c.frac), 7, 3.5);
      ctx.fillStyle = c.done ? '#4ade80' : '#ffb02e';
      ctx.fill();
    }
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(190, 220, 235, 0.88)';
    ctx.fillText(`${c.progress}/${c.goal} ${c.unit}`, x + 12, ry + 41);
  });
  ctx.restore();
}

function drawToasts(ctx, log, W) {
  ctx.save();
  let y = 496;
  for (const toast of log.toasts.slice(-1)) {
    const age = log.clock - toast.born;
    const slide = clamp(age / 0.35, 0, 1);
    const fade = clamp((toast.ttl - age) / 0.6, 0, 1);
    const w = 380;
    const h = 58;
    const x = (W - w) / 2 + (1 - slide) * 40;
    ctx.globalAlpha = Math.min(slide, fade);
    roundedRect(ctx, x, y, w, h, 12);
    ctx.fillStyle = 'rgba(46, 34, 8, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 217, 77, 0.9)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#ffd94d';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(toast.title, x + 16, y + 26);
    ctx.fillStyle = 'rgba(255, 243, 207, 0.92)';
    ctx.font = '500 12.5px system-ui, sans-serif';
    const lines = wrapText(ctx, toast.body, w - 32);
    ctx.fillText(lines[0] || '', x + 16, y + 45);
    y += h + 10;
  }
  ctx.restore();
}

function outcomeLabel(entry) {
  if (entry.outcome === 'won') return 'LANDED';
  if (entry.outcome === 'lost') return 'ENDED';
  return 'LEFT';
}

function drawLogbook(ctx, log, W, H) {
  const summary = logbookSummary(log);
  const w = Math.min(940, W - 60);
  const h = Math.min(600, H - 56);
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(4, 12, 20, 0.55)';
  ctx.fillRect(0, 0, W, H);
  roundedRect(ctx, x, y, w, h, 18);
  ctx.fillStyle = 'rgba(10, 26, 40, 0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(143, 216, 245, 0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.fillStyle = '#eaf6fc';
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText('SKY-09 · Flight Logbook', x + 28, y + 40);
  ctx.textAlign = 'right';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText(
    `${summary.rank.name} · ${fmtScore(summary.lifetime)} lifetime pts`,
    x + w - 28, y + 40);
  ctx.textAlign = 'left';
  ctx.font = '500 13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(190, 220, 235, 0.92)';
  ctx.fillText(
    `${summary.flights} flights · ${summary.completed} completed · `
    + `${summary.rings} rings (${summary.centreHits} centre) · `
    + `${summary.cargo} cargo (${summary.bullseyes} bullseye) · `
    + `${summary.contracts} contracts (+${fmtScore(summary.contractScore)}) · `
    + `best ${fmtScore(summary.bestScore)}`
    + (summary.bestGrade ? ` · best grade ${summary.bestGrade}` : '')
    + ` · air time ${fmtClock(summary.airTime)}`,
    x + 28, y + 64);
  ctx.fillText(
    `Now flying: ${log.season.name} — ${log.season.brief}. `
    + `Local time ${log.day.label} (${log.day.phase}). `
    + `Contracts pay x${log.season.contractMul}, `
    + `fronts run x${log.season.frontMul}.`,
    x + 28, y + 84);

  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = '#8fd8f5';
  ctx.fillText('RECENT FLIGHTS', x + 28, y + 112);
  ctx.font = '500 13px system-ui, sans-serif';
  if (!summary.recent.length) {
    ctx.fillStyle = 'rgba(220, 238, 248, 0.85)';
    ctx.fillText(
      'No flights logged yet — finish a route and the tower will '
      + 'stamp this page.',
      x + 28, y + 136);
  }
  summary.recent.forEach((entry, i) => {
    const rowY = y + 136 + i * 23;
    ctx.fillStyle = entry.outcome === 'won'
      ? 'rgba(125, 255, 176, 0.95)'
      : 'rgba(255, 190, 160, 0.95)';
    ctx.font = '700 12.5px system-ui, sans-serif';
    ctx.fillText(outcomeLabel(entry), x + 28, rowY);
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(235, 246, 252, 0.95)';
    const td = entry.touchdown == null
      ? 'no touchdown'
      : `sink ${Math.abs(entry.touchdown).toFixed(1)} m/s`;
    ctx.fillText(
      `${entry.route} — ${fmtScore(entry.score)} pts`
      + (entry.grade ? ` (grade ${entry.grade})` : '')
      + ` · rings ${entry.rings}/${entry.ringsTotal}`
      + ` · cargo ${entry.cargo} · contracts ${entry.contracts}/3`
      + ` · ${fmtClock(entry.duration)} · ${td}`
      + ` · hull ${entry.hull}% · ${entry.season}`,
      x + 96, rowY);
  });

  let cursorY = y + 136 + Math.max(1, summary.recent.length) * 23 + 16;
  if (log.lastBreakdown) {
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillStyle = '#ffb02e';
    ctx.fillText(
      `LAST FLIGHT BREAKDOWN · GRADE ${log.lastBreakdown.grade}`,
      x + 28, cursorY);
    ctx.font = '500 12.5px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(235, 246, 252, 0.92)';
    const parts = log.lastBreakdown.lines
      .map((l) => `${l.label} ${fmtScore(l.points)}`)
      .join(' · ');
    ctx.fillText(
      `${parts} = ${fmtScore(log.lastBreakdown.total)} pts`,
      x + 28, cursorY + 20);
    cursorY += 46;
  }

  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = '#ffb02e';
  ctx.fillText('ACTIVE CONTRACTS', x + 28, cursorY);
  ctx.font = '500 12.5px system-ui, sans-serif';
  contractList(log).forEach((c, i) => {
    const rowY = cursorY + 20 + i * 19;
    ctx.fillStyle = c.done
      ? 'rgba(125, 255, 176, 0.95)'
      : 'rgba(235, 246, 252, 0.92)';
    ctx.fillText(
      `${c.done ? '✓' : '○'} ${c.name} — ${c.desc} `
      + `(${c.progress}/${c.goal} ${c.unit}, `
      + `${c.done ? `paid +${fmtScore(c.paid)}` : `pays +${fmtScore(c.payout)}`})`,
      x + 28, rowY);
  });
  cursorY += 20 + 3 * 19 + 14;

  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = '#ffd94d';
  ctx.fillText(
    `ACHIEVEMENTS  ${summary.achievements} / ${summary.achievementsTotal}`,
    x + 28, cursorY);
  const colW = (w - 56) / 3;
  achievementList(log).forEach((a, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const ax = x + 28 + col * colW;
    const ay = cursorY + 22 + row * 30;
    if (ay > y + h - 36) return;
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillStyle = a.unlocked ? '#ffd94d' : 'rgba(150, 175, 190, 0.55)';
    ctx.fillText(a.unlocked ? '★' : '☆', ax, ay);
    ctx.font = '700 12.5px system-ui, sans-serif';
    ctx.fillStyle = a.unlocked
      ? 'rgba(255, 243, 207, 0.97)'
      : 'rgba(190, 210, 222, 0.62)';
    ctx.fillText(a.name, ax + 20, ay);
    ctx.font = '500 10.5px system-ui, sans-serif';
    ctx.fillStyle = a.unlocked
      ? 'rgba(220, 238, 248, 0.85)'
      : 'rgba(160, 185, 200, 0.52)';
    ctx.fillText(a.desc, ax + 20, ay + 13);
  });

  ctx.font = '500 12.5px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(170, 205, 225, 0.85)';
  ctx.fillText(
    'Press L to close · contracts, seasons, traffic and unlocks '
    + 'are tracked live',
    x + 28, y + h - 16);
  ctx.restore();
}

export function drawSkyLog(ctx, log, W, H, screen) {
  if (!log) return;
  if (screen === 'fly' || screen === 'pause') {
    drawRadioStrip(ctx, log, W);
    drawContractCard(ctx, log, W, screen);
    drawSeasonPill(ctx, log, W);
    drawTrafficPill(ctx, log, W);
    drawToasts(ctx, log, W);
  } else if (screen === 'won') {
    drawContractCard(ctx, log, W, screen);
    drawToasts(ctx, log, W);
  }
  if (log.showLogbook) drawLogbook(ctx, log, W, H);
}
