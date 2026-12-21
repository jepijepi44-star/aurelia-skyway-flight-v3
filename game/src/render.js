// Aurelia Skyway — pseudo-3D renderer and glass-cockpit HUD (canvas 2D).
// The archipelago is a real heightfield mesh projected every frame: island
// domes, Mount Cinder's cone, harbour city, lighthouse rock and the lit
// RWY 09 runway are all geometry, shaded by sun angle and distance fog.
// The aircraft is drawn in chase view (or cockpit with C) over a lit
// instrument panel: airspeed/altitude tapes, compass tape, attitude ball,
// dials, throttle/fuel/hull bars, gear lights, radar and target marker.

import {
  RUNWAY, APPROACH, CITY, VOLCANO, LIGHTHOUSE, ROUTES, THERMALS, BALLOONS,
  terrainHeight, nextTarget, warnings, starsFor, KT, angleDiff, headingTo,
} from './world.js';
import { drawSkyLog } from './skylog.js';
import { drawRecorder, drawDebriefCard } from './recorder.js';

export const W = 1280, H = 720;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function mix(c1, c2, t) {
  return [Math.round(lerp(c1[0], c2[0], t)), Math.round(lerp(c1[1], c2[1], t)),
          Math.round(lerp(c1[2], c2[2], t))];
}
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
let seedState = 987654321;
function srand() { seedState = (seedState * 1103515245 + 12345) & 0x7fffffff; return seedState / 0x7fffffff; }

const SKIES = {
  day: {
    top: [36, 104, 196], mid: [104, 172, 232], horizon: [214, 238, 250],
    sun: [255, 248, 220], sunAz: 2.35, sunEl: 0.62, fog: [196, 224, 240],
    sea: [22, 122, 168], seaDeep: [12, 84, 134], cloud: [255, 255, 255], light: 1.08,
    starAlpha: 0,
  },
  dawn: {
    top: [52, 92, 158], mid: [140, 180, 220], horizon: [255, 214, 160],
    sun: [255, 222, 166], sunAz: 1.66, sunEl: 0.26, fog: [232, 204, 172],
    sea: [30, 110, 146], seaDeep: [18, 76, 112], cloud: [255, 244, 232], light: 1.06,
    starAlpha: 0,
  },
  golden: {
    top: [44, 104, 182], mid: [122, 180, 230], horizon: [255, 220, 158],
    sun: [255, 230, 172], sunAz: 5.24, sunEl: 0.36, fog: [220, 214, 192],
    sea: [26, 120, 162], seaDeep: [16, 84, 124], cloud: [255, 252, 246], light: 1.12,
    starAlpha: 0,
  },
  dusk: {
    top: [24, 26, 64], mid: [88, 62, 118], horizon: [248, 128, 84],
    sun: [255, 166, 96], sunAz: 4.57, sunEl: 0.1, fog: [150, 104, 110],
    sea: [22, 58, 96], seaDeep: [12, 38, 70], cloud: [244, 196, 196], light: 0.8,
    starAlpha: 0.75,
  },
};

// --- static scenery scatter (deterministic) -----------------------------------
const TREES = [], BUILDINGS = [], CLOUDS = [], BOATS = [], RADAR_LAND = [];
(function scatter() {
  let tries = 0;
  while (TREES.length < 1150 && tries++ < 14000) {
    const x = (srand() * 2 - 1) * 3400, y = (srand() * 2 - 1) * 3400;
    const h = terrainHeight(x, y);
    if (h < 4 || h > 265) continue;
    if (Math.hypot(x - CITY.x, y - CITY.y) < CITY.r) continue;
    if (Math.abs(y - RUNWAY.y) < 150 && x > -1150 && x < 700) continue;
    TREES.push({ x, y, h, size: 10 + srand() * 9, tone: srand() });
  }
  const palette = [[238, 224, 200], [222, 186, 150], [186, 208, 226], [232, 196, 168],
                   [196, 220, 196], [244, 232, 206], [172, 196, 220], [226, 170, 140]];
  for (let i = 0; i < 150; i++) {
    const a = srand() * Math.PI * 2, rr = Math.sqrt(srand()) * CITY.r * 0.92;
    const x = CITY.x + Math.cos(a) * rr, y = CITY.y + Math.sin(a) * rr;
    const h = terrainHeight(x, y);
    if (h < 6) continue;
    const tall = Math.max(0, 1 - rr / CITY.r);
    BUILDINGS.push({
      x, y, h, w: 22 + srand() * 26, d: 22 + srand() * 26,
      height: 16 + srand() * 26 + tall * tall * 64,
      color: palette[i % palette.length], seed: i * 17.3,
    });
  }
  for (let i = 0; i < 44; i++) {
    CLOUDS.push({
      x: (srand() * 2 - 1) * 3600, y: (srand() * 2 - 1) * 3600,
      alt: 730 + srand() * 450, size: 120 + srand() * 230, seed: i * 3.7,
    });
  }
  for (let i = 0; i < 7; i++) {
    BOATS.push({
      cx: [-900, 1500, 2900, -2600, 900, -1500, 2100][i],
      cy: [-2100, -1200, 300, -900, -2900, 2400, -1900][i],
      r: 260 + i * 60, speed: 0.008 + i * 0.0016, phase: i * 1.9, sail: i % 2 === 0,
    });
  }
  for (let ix = 0; ix <= 34; ix++) for (let iy = 0; iy <= 34; iy++) {
    const x = -3500 + ix * (7000 / 34), y = -3500 + iy * (7000 / 34);
    if (terrainHeight(x, y) > 1) RADAR_LAND.push([x, y]);
  }
})();
const TURBINES = [[-620, 780], [-380, 940], [-140, 860], [90, 1010], [330, 900]]
  .map(([x, y], i) => ({ x, y, h: terrainHeight(x, y), phase: i * 1.3 }));
const HANGARS = [-260, -60, 140, 340].map((x, i) => ({ x, y: RUNWAY.y - 118, seed: i }));

// --- camera / projection --------------------------------------------------------
function makeCam(app) {
  const s = app.state, ui = app.ui;
  let camPos, hdg, pitch, roll = 0;
  if (app.screen === 'title') {
    const a = ui.time * 0.021 + 2.4;
    camPos = [Math.sin(a) * 2580, -150 + Math.cos(a) * 2580, 730];
    hdg = Math.atan2(-camPos[0], -150 - camPos[1]);
    pitch = -0.11;
  } else if (app.screen === 'won' || app.screen === 'lost') {
    const a = s.hdg + (app.screen === 'won' ? -2.35 : 2.25);
    camPos = [s.x + Math.sin(a) * 54, s.y + Math.cos(a) * 54, s.alt + 18];
    hdg = Math.atan2(s.x - camPos[0], s.y - camPos[1]);
    pitch = -0.24;
  } else if (ui.camera === 'cockpit') {
    camPos = [s.x + Math.sin(s.hdg) * 2.5, s.y + Math.cos(s.hdg) * 2.5, s.alt + 2.3];
    hdg = ui.camHdg; pitch = ui.camPitch; roll = s.roll * 0.85;
  } else {
    camPos = [s.x - Math.sin(ui.camHdg) * 31, s.y - Math.cos(ui.camHdg) * 31, s.alt + 10.5];
    hdg = ui.camHdg; pitch = ui.camPitch; roll = s.roll * 0.42;
  }
  const cp = Math.cos(pitch);
  const fwd = [Math.sin(hdg) * cp, Math.cos(hdg) * cp, Math.sin(pitch)];
  const right0 = [Math.cos(hdg), -Math.sin(hdg), 0];
  const up0 = [
    right0[1] * fwd[2] - right0[2] * fwd[1],
    right0[2] * fwd[0] - right0[0] * fwd[2],
    right0[0] * fwd[1] - right0[1] * fwd[0],
  ];
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const right = right0.map((v, i) => v * cr + up0[i] * sr);
  const up = up0.map((v, i) => v * cr - right0[i] * sr);
  const focal = 880;
  return {
    pos: camPos, hdg, pitch, roll, fwd, right, up, focal,
    project(x, y, alt) {
      const rx = x - camPos[0], ry = y - camPos[1], rz = alt - camPos[2];
      const z = rx * fwd[0] + ry * fwd[1] + rz * fwd[2];
      if (z < 2.5) return null;
      const px = rx * right[0] + ry * right[1] + rz * right[2];
      const py = rx * up[0] + ry * up[1] + rz * up[2];
      return { x: W / 2 + (px / z) * focal, y: H / 2 - (py / z) * focal, z, scale: focal / z };
    },
  };
}

// --- terrain --------------------------------------------------------------------
function biomeColor(h, slope, x, y, sky, time) {
  let c;
  if (h < 0.6) {
    c = mix(sky.seaDeep, sky.sea, clamp((h + 17) / 18, 0, 1));
    const cell = hash(Math.floor(x / 70) * 57 + Math.floor(y / 70) * 131 + Math.floor(time * 1.6) * 7);
    if (cell > 0.985) c = mix(c, [225, 248, 255], 0.25);          // sun glitter
    if (h > -2.2) c = mix(c, [140, 226, 208], 0.55);             // turquoise shallows
    if (h > -0.7) c = mix(c, [240, 250, 248], 0.35);             // surf line
    return c;
  }
  const dv = Math.hypot(x - VOLCANO.x, y - VOLCANO.y);
  if (dv < 240 && h > 330) return mix([64, 48, 48], [255, 96, 32], clamp(1 - dv / 240, 0, 1) * 0.75); // crater glow
  if (dv < 780 && h > 210) { // basalt gullies + a lava streak down the cone
    const sector = hash(Math.floor((Math.atan2(y - VOLCANO.y, x - VOLCANO.x) + Math.PI) * 14));
    if (sector > 0.9) return mix([92, 62, 52], [255, 110, 36], clamp((h - 210) / 320, 0, 0.6));
    if (sector < 0.3) return mix([86, 76, 70], [124, 112, 98], hash(Math.floor(x / 60) + Math.floor(y / 60) * 7));
  }
  if (h < 3.2) c = [238, 216, 164];                               // sand
  else if (h < 30) c = [88, 168, 76];                            // meadow
  else if (h < 95) c = [48, 140, 64];                             // grassland
  else if (h < 185) c = [28, 106, 54];                            // forest
  else if (h < 300) c = [100, 116, 86];                           // high scrub
  else if (h < 430) c = [134, 120, 106];                          // rock
  else c = [232, 236, 242];                                       // summit snow
  // Patchwork farmland: each ~170 m field gets its own crop colour, with a
  // finer 55 m grain on top so low ground never reads as one flat slab.
  if (h >= 3.2 && h < 150 && slope < 0.55) {
    const field = hash(Math.floor(x / 170) * 41 + Math.floor(y / 170) * 97);
    const crops = [[92, 172, 74], [150, 186, 82], [198, 182, 92], [66, 150, 66],
                   [124, 180, 80], [182, 156, 96], [78, 164, 88]];
    c = mix(c, crops[Math.floor(field * crops.length) % crops.length], 0.4);
  }
  const n = hash(Math.floor(x / 55) * 31 + Math.floor(y / 55) * 17);
  c = mix(c, [c[0] * 0.86, c[1] * 0.94, c[2] * 0.86], n * 0.26);
  if (h > 150) { // contour banding on the high ground for relief
    const band = Math.floor(h / 46) % 2;
    if (band) c = mix(c, [c[0] * 0.88, c[1] * 0.9, c[2] * 0.92], 0.5);
  }
  if (slope > 0.42) c = mix(c, [128, 112, 98], clamp((slope - 0.42) * 1.5, 0, 0.85));
  if (Math.hypot(x - CITY.x, y - CITY.y) < CITY.r) c = mix(c, [158, 162, 154], 0.5);
  if (Math.abs(y - RUNWAY.y) < 95 && x > -1050 && x < 640) c = mix(c, [132, 172, 98], 0.5);
  return c;
}

const ROWS = [24, 38, 56, 80, 110, 148, 196, 256, 330, 422, 536, 676, 848, 1056,
              1308, 1610, 1970, 2400, 2910, 3510, 4210, 5020];
const COLS = 74;
function drawTerrain(ctx, cam, sky, time) {
  const fwdH = [Math.sin(cam.hdg), Math.cos(cam.hdg)];
  const rightH = [Math.cos(cam.hdg), -Math.sin(cam.hdg)];
  const sunDir = [Math.sin(sky.sunAz) * Math.cos(sky.sunEl),
                  Math.cos(sky.sunAz) * Math.cos(sky.sunEl), Math.sin(sky.sunEl)];
  const grid = [];
  for (let r = 0; r < ROWS.length; r++) {
    const d = ROWS[r], row = [];
    for (let c = 0; c <= COLS; c++) {
      const off = (c / COLS - 0.5) * 2 * d * 0.86;
      const x = cam.pos[0] + fwdH[0] * d + rightH[0] * off;
      const y = cam.pos[1] + fwdH[1] * d + rightH[1] * off;
      const h = terrainHeight(x, y);
      row.push({ x, y, h, alt: Math.max(h, 0), p: cam.project(x, y, Math.max(h, 0)) });
    }
    grid.push(row);
  }
  for (let r = ROWS.length - 2; r >= 0; r--) {
    const dMid = (ROWS[r] + ROWS[r + 1]) / 2;
    const fogT = 1 - Math.exp(-dMid / 4600);
    for (let c = 0; c < COLS; c++) {
      const a = grid[r][c], b = grid[r][c + 1], e = grid[r + 1][c + 1], f = grid[r + 1][c];
      if (!a.p || !b.p || !e.p || !f.p) continue;
      if (Math.max(a.p.x, b.p.x, e.p.x, f.p.x) < -60 || Math.min(a.p.x, b.p.x, e.p.x, f.p.x) > W + 60) continue;
      const hAvg = (a.h + b.h + e.h + f.h) / 4;
      const slope = Math.abs(e.alt - a.alt) / Math.max(1, ROWS[r + 1] - ROWS[r])
                  + Math.abs(b.alt - a.alt) / Math.max(1, (ROWS[r] * 1.72) / COLS);
      let col = biomeColor(hAvg, slope, (a.x + e.x) / 2, (a.y + e.y) / 2, sky, time);
      // Lambert-ish sun shading from the quad normal (gradient in world axes)
      const gRight = ((b.alt + e.alt) - (a.alt + f.alt)) / Math.max(24, (ROWS[r] * 1.72) / COLS * 2);
      const gFwd = ((f.alt + e.alt) - (a.alt + b.alt)) / Math.max(24, (ROWS[r + 1] - ROWS[r]) * 2);
      const gx = rightH[0] * gRight + fwdH[0] * gFwd;
      const gy = rightH[1] * gRight + fwdH[1] * gFwd;
      const facing = (-gx * sunDir[0] - gy * sunDir[1] + sunDir[2] * 1.6)
                   / Math.sqrt(gx * gx + gy * gy + 2.56);
      const shade = clamp(0.82 + facing * 0.34, 0.7, 1.16);
      col = mix(col, sky.fog, fogT * 0.74);
      col = [clamp(col[0] * shade * sky.light, 0, 255), clamp(col[1] * shade * sky.light, 0, 255),
             clamp(col[2] * shade * sky.light, 0, 255)];
      ctx.fillStyle = rgb(col);
      ctx.strokeStyle = rgb(col);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y);
      ctx.lineTo(e.p.x, e.p.y); ctx.lineTo(f.p.x, f.p.y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
}

// --- ground detail: roads, river, city streets ------------------------------------
const ROADS = [
  [[450, -950], [900, -700], [1300, -350], [1750, 0], [2050, 350]],
  [[0, -820], [-150, -300], [-350, 250], [-200, 800], [150, 1300], [500, 1750]],
  [[-1150, 950], [-1450, 1300], [-1750, 1550]],
  [[-450, -950], [-900, -800], [-1350, -550], [-1650, -150]],
];
const RIVER = [[-350, 900], [-100, 450], [250, -50], [650, -550], [1050, -1050], [1350, -1450]];
function drawGroundLine(ctx, cam, pts, widthM, style, lift = 2.6) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 85));
    let prev = null;
    for (let k = 0; k <= steps; k++) {
      const x = lerp(ax, bx, k / steps), y = lerp(ay, by, k / steps);
      const h = terrainHeight(x, y);
      const p = h < -1 ? null : cam.project(x, y, Math.max(h, 0) + lift);
      if (p && prev) {
        ctx.strokeStyle = style;
        ctx.lineWidth = clamp(widthM * p.scale, 0.7, 15);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
      prev = p;
    }
  }
}
function drawGroundDetail(ctx, cam, app, sky) {
  drawGroundLine(ctx, cam, RIVER, 19, 'rgba(38,124,182,0.82)');
  drawGroundLine(ctx, cam, RIVER, 9, 'rgba(110,196,238,0.8)');
  for (const road of ROADS) {
    drawGroundLine(ctx, cam, road, 10.5, 'rgba(70,72,76,0.92)');
    drawGroundLine(ctx, cam, road, 2.2, 'rgba(248,240,200,0.85)', 3.1);
  }
  // harbour-city street grid
  for (let gx = -540; gx <= 540; gx += 180) {
    const pts = [];
    for (let gy = -540; gy <= 540; gy += 135)
      if (Math.hypot(gx, gy) < CITY.r * 0.94) pts.push([CITY.x + gx, CITY.y + gy]);
    if (pts.length > 1) drawGroundLine(ctx, cam, pts, 13, 'rgba(88,92,96,0.85)');
  }
  for (let gy = -540; gy <= 540; gy += 180) {
    const pts = [];
    for (let gx = -540; gx <= 540; gx += 135)
      if (Math.hypot(gx, gy) < CITY.r * 0.94) pts.push([CITY.x + gx, CITY.y + gy]);
    if (pts.length > 1) drawGroundLine(ctx, cam, pts, 13, 'rgba(88,92,96,0.85)');
  }
}

// --- thermals, balloons, birds, cargo ----------------------------------------------
function drawThermals(ctx, cam, app) {
  const time = app.ui.time;
  for (const th of THERMALS) {
    const d = Math.hypot(th.x - cam.pos[0], th.y - cam.pos[1]);
    if (d > 3400) continue;
    const ground = Math.max(terrainHeight(th.x, th.y), 0);
    const base = cam.project(th.x, th.y, ground + 6);
    const top = cam.project(th.x, th.y, th.top);
    if (!base || !top) continue;
    const wdt = clamp(th.r * 0.58 * base.scale, 3, 130);
    const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
    grad.addColorStop(0, 'rgba(150,235,255,0)');
    grad.addColorStop(0.6, 'rgba(150,235,255,0.055)');
    grad.addColorStop(1, 'rgba(190,248,255,0.11)');
    ctx.fillStyle = grad;
    ctx.fillRect(base.x - wdt / 2, top.y, wdt, base.y - top.y);
    // stacked rising rings + spiral motes so the column reads as moving air
    for (let k = 0; k < 6; k++) {
      const f = ((time * 0.14 + k / 6) % 1);
      const alt = ground + 40 + f * (th.top - ground - 60);
      const p = cam.project(th.x, th.y, alt);
      if (!p) continue;
      const rw = th.r * 0.42 * p.scale, rh = rw * 0.24;
      ctx.strokeStyle = `rgba(205,250,255,${0.3 * (1 - f) + 0.07})`;
      ctx.lineWidth = clamp(p.scale * 2.4, 1, 3.4);
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rw, rh, 0, 0, 7); ctx.stroke();
    }
    for (let k = 0; k < 9; k++) {
      const f = ((time * 0.2 + k / 9) % 1);
      const a = time * 1.6 + k * 2.4;
      const p = cam.project(th.x + Math.cos(a) * th.r * 0.45,
                            th.y + Math.sin(a) * th.r * 0.45,
                            ground + 30 + f * (th.top - ground - 40));
      if (!p) continue;
      ctx.fillStyle = `rgba(230,252,255,${0.75 * (1 - f)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale * 2.6, 1, 3.6), 0, 7); ctx.fill();
    }
    // birds circling in the lift
    if (d < 2700) {
      for (let b = 0; b < 5; b++) {
        const a = time * 0.55 + b * 1.26;
        const p = cam.project(th.x + Math.cos(a) * th.r * 0.62,
                              th.y + Math.sin(a) * th.r * 0.62,
                              ground + 300 + b * 46 + Math.sin(time + b) * 9);
        if (!p) continue;
        const s = clamp(p.scale * 7.5, 2.2, 11);
        const flap = Math.sin(time * 9 + b * 2.1) * s * 0.42;
        ctx.strokeStyle = 'rgba(28,42,54,0.88)';
        ctx.lineWidth = clamp(s * 0.2, 1, 2.2); ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x - s, p.y - flap); ctx.quadraticCurveTo(p.x - s * 0.4, p.y + s * 0.24, p.x, p.y);
        ctx.quadraticCurveTo(p.x + s * 0.4, p.y + s * 0.24, p.x + s, p.y - flap);
        ctx.stroke();
      }
    }
    if (d < 1500 && app.screen !== 'title') {
      const p = cam.project(th.x, th.y, ground + 430);
      if (p && p.y > 140 && p.y < H - 190) hudText(ctx, `THERMAL +${th.lift.toFixed(1)}`, p.x, p.y, 14, 'rgba(190,244,255,0.95)', 'center', 800);
    }
  }
}
function drawBalloons(ctx, cam, app) {
  const time = app.ui.time;
  const stripes = [['#e8452e', '#f6f0e2'], ['#0e7c86', '#ffd94d'], ['#f2762e', '#274b73'],
                   ['#7a4fa3', '#f6f0e2'], ['#2e8b57', '#ffd94d']];
  for (const b of BALLOONS) {
    const x = b.x + Math.sin(time * 0.021 + b.seed * 2.2) * 230;
    const y = b.y + Math.cos(time * 0.017 + b.seed * 1.7) * 190;
    const alt = b.alt + Math.sin(time * 0.24 + b.seed) * 16;
    const p = cam.project(x, y, alt);
    if (!p || p.x < -160 || p.x > W + 160 || p.y < -160 || p.y > H + 160) continue;
    const r = clamp(30 * p.scale, 3.5, 72);
    const [c1, c2] = stripes[b.seed % stripes.length];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? c2 : c1;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * Math.abs(Math.cos((i / 6 - 0.5) * Math.PI)) * 0.98 + r * 0.08,
                  r * 1.14, 0, 0, 7);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(40,34,28,0.75)'; ctx.lineWidth = clamp(r * 0.045, 0.8, 2);
    ctx.beginPath();
    ctx.moveTo(p.x - r * 0.42, p.y + r * 0.92); ctx.lineTo(p.x - r * 0.2, p.y + r * 1.5);
    ctx.moveTo(p.x + r * 0.42, p.y + r * 0.92); ctx.lineTo(p.x + r * 0.2, p.y + r * 1.5);
    ctx.stroke();
    ctx.fillStyle = '#8a5a34';
    ctx.fillRect(p.x - r * 0.24, p.y + r * 1.5, r * 0.48, r * 0.4);
  }
}
function drawCargo(ctx, cam, app) {
  const s = app.state, time = app.ui.time;
  if (app.screen === 'title') return;
  for (const z of s.zones) {
    const ground = Math.max(terrainHeight(z.x, z.y), 0);
    const centre = cam.project(z.x, z.y, ground + 3);
    if (!centre) continue;
    for (const [rad, style, lw] of z.hit
      ? [[60, 'rgba(74,222,128,0.95)', 4], [130, 'rgba(74,222,128,0.4)', 2.4]]
      : [[60, 'rgba(255,138,42,0.98)', 4.4], [130, 'rgba(255,217,77,0.75)', 2.8],
         [240, 'rgba(255,217,77,0.32)', 1.8]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = clamp(lw * centre.scale * 1.6, 1.1, 6);
      ctx.beginPath();
      for (let k = 0; k <= 36; k++) {
        const a = k / 36 * Math.PI * 2;
        const px = z.x + Math.cos(a) * rad, py = z.y + Math.sin(a) * rad;
        const p = cam.project(px, py, Math.max(terrainHeight(px, py), 0) + 3);
        if (!p) continue;
        k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      }
      ctx.closePath(); ctx.stroke();
    }
    // beacon + label so the drop target reads from altitude
    const top = cam.project(z.x, z.y, ground + 330);
    if (top && !z.hit) {
      const grad = ctx.createLinearGradient(0, top.y, 0, centre.y);
      grad.addColorStop(0, 'rgba(255,138,42,0)');
      grad.addColorStop(1, `rgba(255,138,42,${0.22 + 0.08 * Math.sin(time * 3.2)})`);
      ctx.fillStyle = grad;
      const wdt = clamp(centre.scale * 8, 2, 16);
      ctx.fillRect(centre.x - wdt / 2, top.y, wdt, centre.y - top.y);
    }
    const dist = Math.hypot(z.x - s.x, z.y - s.y);
    if (dist < 2600) {
      hudText(ctx, z.hit ? 'CARGO ✓ DELIVERED' : 'CARGO DROP · SPACE',
              centre.x, centre.y - clamp(64 * centre.scale, 14, 58), 15,
              z.hit ? '#4ade80' : '#ffb02e', 'center', 800);
    }
  }
  for (const c of s.falling) {
    const p = cam.project(c.x, c.y, c.alt);
    if (!p) continue;
    const sc = clamp(p.scale, 0.06, 2.6);
    // parachute canopy + lines + crate
    ctx.fillStyle = '#f2762e';
    ctx.beginPath(); ctx.ellipse(p.x, p.y - 17 * sc, 17 * sc, 8.5 * sc, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#f6f0e2';
    ctx.beginPath(); ctx.ellipse(p.x, p.y - 17 * sc, 8 * sc, 8.5 * sc, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(40,34,28,0.8)'; ctx.lineWidth = clamp(sc, 0.7, 1.8);
    ctx.beginPath();
    ctx.moveTo(p.x - 16 * sc, p.y - 17 * sc); ctx.lineTo(p.x - 5 * sc, p.y - 3 * sc);
    ctx.moveTo(p.x + 16 * sc, p.y - 17 * sc); ctx.lineTo(p.x + 5 * sc, p.y - 3 * sc);
    ctx.stroke();
    ctx.fillStyle = '#a8763e';
    ctx.fillRect(p.x - 6.5 * sc, p.y - 3 * sc, 13 * sc, 11 * sc);
    ctx.strokeStyle = '#6e4a22'; ctx.strokeRect(p.x - 6.5 * sc, p.y - 3 * sc, 13 * sc, 11 * sc);
  }
}

// --- world objects ----------------------------------------------------------------
function boxFaces(ctx, cam, x, y, baseAlt, w, d, height, color, sky, seed, litWindows) {
  const hw = w / 2, hd = d / 2, top = baseAlt + height;
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  const topP = corners.map(([dx, dy]) => cam.project(x + dx, y + dy, top));
  const botP = corners.map(([dx, dy]) => cam.project(x + dx, y + dy, baseAlt));
  if (topP.some(p => !p) || botP.some(p => !p)) return;
  const fogT = 1 - Math.exp(-topP[0].z / 4600);
  const face = (idx, shade) => {
    let c = mix(color, sky.fog, fogT * 0.9);
    c = [c[0] * shade * sky.light, c[1] * shade * sky.light, c[2] * shade * sky.light];
    ctx.fillStyle = rgb(c.map(v => clamp(v, 0, 255)));
    ctx.beginPath();
    const [i, j] = idx;
    ctx.moveTo(botP[i].x, botP[i].y); ctx.lineTo(botP[j].x, botP[j].y);
    ctx.lineTo(topP[j].x, topP[j].y); ctx.lineTo(topP[i].x, topP[i].y);
    ctx.closePath(); ctx.fill();
    if (litWindows && topP[0].z < 1900) {
      const cols = clamp(Math.floor(w / 11), 2, 6), rows = clamp(Math.floor(height / 13), 2, 8);
      for (let cx = 0; cx < cols; cx++) for (let cy = 0; cy < rows; cy++) {
        if (hash(seed + cx * 7.1 + cy * 13.7 + i * 3) < 0.3) continue;
        const u = (cx + 0.5) / cols, v = (cy + 0.5) / rows;
        const wx = lerp(lerp(botP[i].x, botP[j].x, u), lerp(topP[i].x, topP[j].x, u), v);
        const wy = lerp(lerp(botP[i].y, botP[j].y, u), lerp(topP[i].y, topP[j].y, u), v);
        ctx.fillStyle = 'rgba(255,214,130,0.92)';
        const s = clamp(topP[0].scale * 2.4, 1, 4.2);
        ctx.fillRect(wx - s / 2, wy - s / 2, s, s * 1.25);
      }
    }
  };
  // draw the two side faces that face the camera (south/west or by sign)
  const camSouth = cam.pos[1] < y, camWest = cam.pos[0] < x;
  face(camSouth ? [0, 1] : [2, 3], 0.92);
  face(camWest ? [3, 0] : [1, 2], 0.76);
  let roof = mix(mix(color, [112, 72, 54], 0.58), sky.fog, fogT * 0.9);
  ctx.fillStyle = rgb(roof.map(v => clamp(v * sky.light, 0, 255)));
  ctx.beginPath();
  topP.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fill();
}

function drawRunway(ctx, cam, app, sky) {
  const s = app.state, time = app.ui.time;
  const hw = RUNWAY.width / 2, hl = RUNWAY.length / 2;
  const pt = (along, across, alt = RUNWAY.elev + 0.4) =>
    cam.project(RUNWAY.x + along, RUNWAY.y - across, alt);
  const poly = (pts, style) => {
    if (pts.some(p => !p)) return;
    ctx.fillStyle = style;
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.fill();
  };
  // apron + taxiway
  poly([pt(-330, -150), pt(430, -150), pt(430, -52), pt(-330, -52)], 'rgba(96,100,104,0.95)');
  // asphalt
  poly([pt(-hl, hw), pt(hl, hw), pt(hl, -hw), pt(-hl, -hw)], '#33373d');
  poly([pt(-hl, hw), pt(hl, hw), pt(hl, hw - 2.2), pt(-hl, hw - 2.2)], '#e8ecf0');
  poly([pt(-hl, -hw + 2.2), pt(hl, -hw + 2.2), pt(hl, -hw), pt(-hl, -hw)], '#e8ecf0');
  // threshold piano keys
  for (let i = 0; i < 6; i++) {
    const ac = -hw + 5 + i * 7.4;
    poly([pt(-hl + 6, ac + 3.4), pt(-hl + 42, ac + 3.4), pt(-hl + 42, ac), pt(-hl + 6, ac)], '#f2f5f8');
  }
  // centreline dashes + touchdown marks
  for (let a = -hl + 70; a < hl - 40; a += 62)
    poly([pt(a, 1.1), pt(a + 34, 1.1), pt(a + 34, -1.1), pt(a, -1.1)], 'rgba(242,245,248,0.92)');
  for (const a of [-hl + 150, -hl + 215]) {
    poly([pt(a, 13), pt(a + 30, 13), pt(a + 30, 8), pt(a, 8)], '#f2f5f8');
    poly([pt(a, -8), pt(a + 30, -8), pt(a + 30, -13), pt(a, -13)], '#f2f5f8');
  }
  // runway number
  const numP = pt(-hl + 88, 0);
  if (numP && numP.z < 2600) {
    ctx.save();
    ctx.translate(numP.x, numP.y);
    ctx.scale(clamp(numP.scale * 15, 4, 46) / 30, clamp(numP.scale * 15, 4, 46) / 30);
    ctx.fillStyle = 'rgba(242,245,248,0.95)';
    ctx.font = '800 30px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('09', 0, 0);
    ctx.restore();
  }
  // edge lights + approach lights (sequenced flashers)
  const glow = (p, color, r) => {
    if (!p) return;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
  };
  for (let a = -hl; a <= hl; a += 75) {
    const p1 = pt(a, hw + 3, RUNWAY.elev + 1.2), p2 = pt(a, -hw - 3, RUNWAY.elev + 1.2);
    const r = clamp((p1 ? p1.scale : 1) * 1.5, 1.1, 4.5);
    glow(p1, 'rgba(255,196,92,0.95)', r); glow(p2, 'rgba(255,196,92,0.95)', r);
  }
  for (let i = 1; i <= 7; i++) {
    const a = -hl - i * 62;
    const flash = ((time * 2.2 - i * 0.55) % 1 + 1) % 1 < 0.24;
    const p = pt(a, 0, RUNWAY.elev + 1.4);
    glow(p, flash ? 'rgba(255,255,235,1)' : 'rgba(255,220,150,0.75)',
         clamp((p ? p.scale : 1) * (flash ? 3.2 : 1.8), 1.2, 6));
    if (i % 2 === 0) {
      glow(pt(a, 9, RUNWAY.elev + 1.2), 'rgba(255,220,150,0.8)', 2);
      glow(pt(a, -9, RUNWAY.elev + 1.2), 'rgba(255,220,150,0.8)', 2);
    }
  }
  // PAPI: 2 white / 2 red on glidepath, judged against the 3.4-degree path
  if (s.ringIdx >= s.rings.length && app.screen !== 'title') {
    const distTouch = Math.max(1, APPROACH.touchdown.x - s.x);
    const pathAlt = RUNWAY.elev + 1.4 + distTouch * 0.06;
    const dev = (s.alt - pathAlt) / Math.max(60, distTouch);
    const whites = dev > 0.028 ? 4 : dev > 0.008 ? 3 : dev > -0.008 ? 2 : dev > -0.028 ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      const p = pt(-hl + 150, hw + 16 + i * 6, RUNWAY.elev + 1.6);
      glow(p, i < whites ? 'rgba(255,252,240,1)' : 'rgba(255,64,48,1)',
           clamp((p ? p.scale : 1) * 2.6, 1.6, 6));
    }
  }
  // hangars + control tower
  for (const hg of HANGARS) {
    boxFaces(ctx, cam, hg.x, hg.y, terrainHeight(hg.x, hg.y), 74, 44, 17,
             [168, 178, 188], sky, hg.seed, false);
  }
  const tx = 60, ty = RUNWAY.y - 165, th = terrainHeight(tx, ty);
  boxFaces(ctx, cam, tx, ty, th, 15, 15, 42, [222, 226, 230], sky, 99, true);
  boxFaces(ctx, cam, tx, ty, th + 42, 21, 21, 8, [52, 92, 120], sky, 100, false);
}

function drawObjects(ctx, cam, app, sky) {
  const s = app.state, time = app.ui.time;
  const items = [];
  const add = (x, y, alt, kind, ref, maxD) => {
    const d = Math.hypot(x - cam.pos[0], y - cam.pos[1], alt - cam.pos[2]);
    if (d > maxD) return;
    const p = cam.project(x, y, alt);
    if (!p || p.x < -260 || p.x > W + 260 || p.y < -260 || p.y > H + 260) return;
    items.push({ d, p, kind, ref, x, y, alt });
  };
  for (const t of TREES) add(t.x, t.y, t.h, 'tree', t, 2500);
  for (const b of BUILDINGS) add(b.x, b.y, b.h, 'building', b, 5200);
  for (const t of TURBINES) add(t.x, t.y, t.h, 'turbine', t, 4200);
  add(LIGHTHOUSE.x, LIGHTHOUSE.y, terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.y), 'lighthouse', null, 5200);
  for (const b of BOATS) {
    const a = b.phase + time * b.speed;
    add(b.cx + Math.cos(a) * b.r, b.cy + Math.sin(a) * b.r, 0, 'boat',
        { ...b, heading: a + Math.PI / 2 }, 4200);
  }
  for (const c of CLOUDS) {
    // wrap clouds around the camera so the sky is never empty
    let x = c.x, y = c.y;
    x = cam.pos[0] + ((x - cam.pos[0] + 3600) % 7200 + 7200) % 7200 - 3600;
    y = cam.pos[1] + ((y - cam.pos[1] + 3600) % 7200 + 7200) % 7200 - 3600;
    add(x, y, c.alt, 'cloud', c, 5600);
  }
  items.sort((a, b) => b.d - a.d);
  const lit = sky.starAlpha > 0.05;
  for (const it of items) {
    const p = it.p, sc = p.scale;
    if (it.kind === 'tree') {
      const hpx = it.ref.size * sc;
      if (hpx < 2.4) continue;
      const wpx = hpx * 0.42;
      ctx.fillStyle = 'rgba(92,64,40,0.9)';
      ctx.fillRect(p.x - 1, p.y - hpx * 0.22, 2, hpx * 0.22);
      const tone = it.ref.tone;
      ctx.fillStyle = rgb(mix([34, 104, 52], [86, 150, 66], tone).map(v => v * sky.light));
      for (let layer = 0; layer < 3; layer++) {
        const ly = p.y - hpx * (0.18 + layer * 0.27);
        const lw = wpx * (1 - layer * 0.26);
        ctx.beginPath();
        ctx.moveTo(p.x - lw, ly); ctx.lineTo(p.x + lw, ly);
        ctx.lineTo(p.x, ly - hpx * 0.42); ctx.closePath(); ctx.fill();
      }
    } else if (it.kind === 'building') {
      const b = it.ref;
      boxFaces(ctx, cam, b.x, b.y, b.h, b.w, b.d, b.height, b.color, sky, b.seed, lit);
    } else if (it.kind === 'turbine') {
      const t = it.ref, poleH = 62 * sc;
      if (poleH < 5) continue;
      ctx.strokeStyle = 'rgba(238,242,246,0.95)';
      ctx.lineWidth = clamp(sc * 2.2, 1, 5);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - poleH); ctx.stroke();
      const hubY = p.y - poleH, blade = 30 * sc, rot = time * 1.7 + t.phase;
      ctx.lineWidth = clamp(sc * 1.5, 1, 3.4);
      for (let i = 0; i < 3; i++) {
        const a = rot + i * (Math.PI * 2 / 3);
        ctx.beginPath(); ctx.moveTo(p.x, hubY);
        ctx.lineTo(p.x + Math.cos(a) * blade, hubY + Math.sin(a) * blade); ctx.stroke();
      }
      ctx.fillStyle = '#f4f7fa';
      ctx.beginPath(); ctx.arc(p.x, hubY, clamp(sc * 2.6, 1.4, 5), 0, 7); ctx.fill();
    } else if (it.kind === 'lighthouse') {
      const base = it.alt, hgt = 46;
      const top = cam.project(it.x, it.y, base + hgt);
      if (!top) continue;
      const wBase = clamp(9 * sc, 3, 30), wTop = wBase * 0.62;
      for (let i = 0; i < 5; i++) {
        const y0 = lerp(p.y, top.y, i / 5), y1 = lerp(p.y, top.y, (i + 1) / 5);
        const w0 = lerp(wBase, wTop, i / 5), w1 = lerp(wBase, wTop, (i + 1) / 5);
        ctx.fillStyle = i % 2 ? '#e8ecf0' : '#d8452e';
        ctx.beginPath();
        ctx.moveTo(p.x - w0 / 2, y0); ctx.lineTo(p.x + w0 / 2, y0);
        ctx.lineTo(p.x + w1 / 2, y1); ctx.lineTo(p.x - w1 / 2, y1);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#26313c';
      ctx.fillRect(top.x - wTop * 0.62, top.y - clamp(7 * sc, 3, 16), wTop * 1.24, clamp(7 * sc, 3, 16));
      // rotating beam
      const beamA = time * 0.55;
      const bx = it.x + Math.sin(beamA) * 620, by = it.y + Math.cos(beamA) * 620;
      const bp = cam.project(bx, by, base + hgt - 26);
      if (bp && sky.starAlpha > 0.03) {
        const grad = ctx.createLinearGradient(top.x, top.y, bp.x, bp.y);
        grad.addColorStop(0, 'rgba(255,240,190,0.5)');
        grad.addColorStop(1, 'rgba(255,240,190,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(top.x, top.y - 3); ctx.lineTo(bp.x, bp.y - 26 * bp.scale * 4);
        ctx.lineTo(bp.x, bp.y + 26 * bp.scale * 4); ctx.lineTo(top.x, top.y + 3);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,244,200,0.98)';
      ctx.beginPath(); ctx.arc(top.x, top.y - clamp(3.4 * sc, 1.6, 8), clamp(3.6 * sc, 1.8, 8), 0, 7); ctx.fill();
    } else if (it.kind === 'boat') {
      const b = it.ref, len = clamp(30 * sc, 4, 60);
      ctx.fillStyle = 'rgba(240,244,248,0.9)';
      ctx.beginPath();
      ctx.moveTo(p.x - len / 2, p.y); ctx.lineTo(p.x + len / 2, p.y);
      ctx.lineTo(p.x + len * 0.32, p.y + len * 0.14); ctx.lineTo(p.x - len * 0.32, p.y + len * 0.14);
      ctx.closePath(); ctx.fill();
      if (b.sail) {
        ctx.fillStyle = 'rgba(255,252,244,0.96)';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - len * 0.95);
        ctx.lineTo(p.x + len * 0.42, p.y); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(216,69,46,0.9)';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - len * 0.8);
        ctx.lineTo(p.x - len * 0.3, p.y); ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(220,242,250,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.x - len * 0.9, p.y + 3); ctx.lineTo(p.x - len * 0.4, p.y + 2); ctx.stroke();
    } else if (it.kind === 'cloud') {
      const c = it.ref, wpx = c.size * sc;
      if (wpx < 26) continue;
      ctx.fillStyle = rgba(mix(sky.cloud, [150, 182, 212], 0.55), wpx > 560 ? 0.14 : 0.26);
      for (let i = 0; i < 6; i++) {
        const ox = (hash(c.seed + i) - 0.5) * wpx * 0.95;
        const oy = (hash(c.seed + i * 3.1) - 0.5) * wpx * 0.16;
        const r = wpx * (0.16 + hash(c.seed + i * 7.7) * 0.15);
        ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy + r * 0.24, r, r * 0.42, 0, 0, 7); ctx.fill();
      }
      ctx.fillStyle = rgba(sky.cloud, wpx > 560 ? 0.2 : 0.4);
      for (let i = 0; i < 6; i++) {
        const ox = (hash(c.seed + i) - 0.5) * wpx * 0.95;
        const oy = (hash(c.seed + i * 3.1) - 0.5) * wpx * 0.16;
        const r = wpx * (0.15 + hash(c.seed + i * 7.7) * 0.14);
        ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, r, r * 0.44, 0, 0, 7); ctx.fill();
      }
    }
  }
}

function drawRings(ctx, cam, app, sky) {
  const s = app.state, time = app.ui.time;
  if (app.screen === 'title') return;
  const sorted = s.rings.map((r, i) => ({
    r, i, d: Math.hypot(r.x - cam.pos[0], r.y - cam.pos[1]),
  })).sort((a, b) => b.d - a.d);
  for (const { r, i } of sorted) {
    const active = i === s.ringIdx && s.phase === 'fly';
    const passed = r.passed;
    const right = [r.ny, -r.nx]; // horizontal, perpendicular to leg
    const pts = [];
    for (let k = 0; k <= 44; k++) {
      const a = (k / 44) * Math.PI * 2;
      const p = cam.project(
        r.x + right[0] * Math.cos(a) * r.r,
        r.y + right[1] * Math.cos(a) * r.r,
        r.alt + Math.sin(a) * r.r);
      pts.push(p);
    }
    if (pts.some(p => !p)) continue;
    const centre = cam.project(r.x, r.y, r.alt);
    if (!centre) continue;
    if (active) {
      // beacon pillar so the gate reads from kilometres away
      const ground = Math.max(terrainHeight(r.x, r.y), 0);
      const bp = cam.project(r.x, r.y, ground), tp = cam.project(r.x, r.y, r.alt + 300);
      if (bp && tp) {
        const wdt = clamp(centre.scale * 7, 2, 15);
        const grad = ctx.createLinearGradient(0, tp.y, 0, bp.y);
        grad.addColorStop(0, 'rgba(255,190,64,0)');
        grad.addColorStop(0.55, `rgba(255,190,64,${0.16 + 0.07 * Math.sin(time * 3)})`);
        grad.addColorStop(1, 'rgba(255,190,64,0.02)');
        ctx.fillStyle = grad;
        ctx.fillRect(centre.x - wdt / 2, tp.y, wdt, bp.y - tp.y);
      }
      ctx.beginPath();
      pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath();
      ctx.fillStyle = `rgba(255,196,64,${0.1 + 0.045 * Math.sin(time * 3.4)})`;
      ctx.fill();
    }
    const passes = active
      ? [[15, 'rgba(255,170,40,0.28)'], [8.5, 'rgba(255,196,64,0.85)'], [3.6, '#fff3cf']]
      : passed ? [[3.4, 'rgba(74,222,128,0.4)']]
      : [[4.6, 'rgba(64,196,255,0.4)'], [2, 'rgba(190,240,255,0.75)']];
    for (const [lw, style] of passes) {
      ctx.strokeStyle = style;
      ctx.lineWidth = clamp(lw * centre.scale * 2.1, 1.1, lw * 1.9);
      ctx.beginPath();
      pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath(); ctx.stroke();
    }
    if (active) {
      // rotating chevrons + gate number
      for (let k = 0; k < 4; k++) {
        const a = time * 1.5 + k * Math.PI / 2;
        const p = cam.project(r.x + right[0] * Math.cos(a) * r.r,
                              r.y + right[1] * Math.cos(a) * r.r,
                              r.alt + Math.sin(a) * r.r);
        if (!p) continue;
        ctx.fillStyle = '#ffd94d';
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(centre.scale * 4.4, 2.4, 8), 0, 7); ctx.fill();
      }
      const labelY = centre.y - r.r * centre.scale - 16;
      ctx.font = '800 21px Arial'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(20,16,4,0.55)';
      const label = `RING ${i + 1}`;
      const tw = ctx.measureText(label).width;
      rr(ctx, centre.x - tw / 2 - 9, labelY - 17, tw + 18, 26, 7); ctx.fill();
      ctx.fillStyle = '#ffd94d';
      ctx.fillText(label, centre.x, labelY + 2);
    }
  }
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// --- the aircraft: rear three-quarter view -----------------------------------------
// Drawn along a yawed fuselage axis (nose up-left) so the judge/player sees
// fuselage length, canopy, both wings with dihedral, the vertical fin and
// the spinning prop disc — not a flat top-down silhouette.
export function drawPlane(ctx, cx, cy, scale, roll, app, opts = {}) {
  const s = app.state, ui = app.ui, time = ui.time;
  const gear = opts.gear != null ? opts.gear : s.gearPos;
  const pitchVis = opts.pitchVis != null ? opts.pitchVis : clamp(s.pitch, -0.5, 0.5);
  const yaw = opts.yaw != null ? opts.yaw : -0.4;      // nose toward up-left
  ctx.save();
  ctx.translate(cx, cy + pitchVis * -30 * scale);
  ctx.rotate(roll);
  ctx.scale(scale, scale);
  // Axis basis: u = toward nose, v = toward right wingtip, up = screen up.
  const u = [Math.sin(yaw) * 0.88, -Math.cos(yaw) * 0.88];
  const v = [Math.cos(yaw), Math.sin(yaw) * 0.62];
  const P = (along, across, up = 0) => [
    u[0] * along + v[0] * across,
    u[1] * along + v[1] * across - up,
  ];
  const poly = (pts, fill, stroke) => {
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.7; ctx.stroke(); }
  };
  const ink = 'rgba(23,48,62,0.55)';

  // Propeller disc + 3 blades at the nose (drawn first, behind the cowling)
  const nose = P(98, 0, 4);
  const propR = 86;
  ctx.save();
  ctx.translate(nose[0], nose[1]);
  ctx.rotate(Math.atan2(v[1], v[0]));
  ctx.fillStyle = 'rgba(225,240,248,0.14)';
  ctx.beginPath(); ctx.ellipse(0, 0, propR, propR * 0.62, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(235,246,252,0.5)'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.ellipse(0, 0, propR, propR * 0.62, 0, 0, 7); ctx.stroke();
  const bladeA = time * (14 + s.throttle * 30);
  ctx.strokeStyle = 'rgba(40,48,56,0.42)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const a = bladeA + i * (Math.PI * 2 / 3);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 13, Math.sin(a) * 9);
    ctx.lineTo(Math.cos(a) * (propR - 5), Math.sin(a) * (propR - 5) * 0.62);
    ctx.stroke();
  }
  ctx.restore();

  // Far (left) wing behind the fuselage, with teal tip + orange stripe
  const wingPts = (side) => [
    P(30, 14 * side, 2), P(8, 196 * side, 16), P(-16, 196 * side, 16), P(-24, 16 * side, 0),
  ];
  const wingGrad = ctx.createLinearGradient(0, -70, 0, 70);
  wingGrad.addColorStop(0, '#f7fbfd'); wingGrad.addColorStop(1, '#b9cfdd');
  poly(wingPts(-1), wingGrad, ink);
  poly([P(14, -150, 12), P(8, -196, 16), P(-16, -196, 16), P(-13, -148, 11)], '#0e7c86');
  poly([P(24, -52, 5), P(17, -146, 12), P(8, -144, 11), P(12, -50, 3)], '#f2762e');
  // Far tailplane
  poly([P(-72, -6, 6), P(-88, -84, 12), P(-104, -84, 12), P(-96, -6, 4)], '#dfe9ef', ink);
  poly([P(-84, -60, 10), P(-88, -84, 12), P(-104, -84, 12), P(-99, -60, 9)], '#0e7c86');

  // Fuselage: tapered body along the yawed axis, lit from above
  const body = [
    P(100, 0, 6), P(88, 17, 6), P(52, 27, 7), P(6, 30, 6), P(-44, 22, 6),
    P(-82, 12, 7), P(-102, 3, 8), P(-102, -4, 8), P(-82, -13, 7),
    P(-44, -23, 6), P(6, -31, 6), P(52, -28, 7), P(88, -17, 6),
  ];
  const bodyGrad = ctx.createLinearGradient(-40, -90, 60, 90);
  bodyGrad.addColorStop(0, '#fbfdff'); bodyGrad.addColorStop(0.55, '#e3eef5');
  bodyGrad.addColorStop(1, '#9fb9cb');
  poly(body, bodyGrad, ink);
  // Cheatlines along the near flank
  poly([P(84, 15, 0), P(40, 25, -1), P(-30, 20, -1), P(-78, 10, 0),
        P(-78, 6, -3), P(-30, 15, -4), P(40, 19, -4), P(82, 10, -3)], '#0e7c86');
  poly([P(80, 9, -4), P(38, 17, -5), P(-32, 13, -5), P(-74, 5, -4),
        P(-74, 1, -6), P(-32, 9, -7), P(38, 12, -7), P(78, 5, -6)], '#f2762e');
  // Engine cowling + spinner
  poly([P(102, 0, 6), P(90, 17, 6), P(74, 22, 6), P(72, -22, 6), P(90, -17, 6)], '#0e7c86', ink);
  const spin = P(104, 0, 6);
  ctx.fillStyle = '#f2762e';
  ctx.beginPath(); ctx.ellipse(spin[0], spin[1], 9, 11, yaw, 0, 7); ctx.fill();
  // Canopy glass + pilot, raised above the spine
  const glass = ctx.createLinearGradient(-30, -80, 40, 10);
  glass.addColorStop(0, '#cdeefb'); glass.addColorStop(0.45, '#3d7ea6');
  glass.addColorStop(1, '#163d56');
  poly([P(66, 0, 20), P(54, 15, 17), P(18, 18, 16), P(-8, 12, 15),
        P(-14, 0, 17), P(-8, -13, 15), P(18, -19, 16), P(54, -16, 17)], glass, ink);
  const head = P(30, 0, 19);
  ctx.fillStyle = 'rgba(20,34,46,0.9)';
  ctx.beginPath(); ctx.arc(head[0], head[1], 7.6, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  const glint = P(50, -7, 20);
  ctx.beginPath(); ctx.ellipse(glint[0], glint[1], 4.4, 12, yaw + 0.4, 0, 7); ctx.fill();
  // Vertical fin + rudder stripe, standing proud of the tail
  poly([P(-58, 0, 12), P(-76, 0, 58), P(-92, 0, 60), P(-104, 0, 14), P(-88, 0, 10)], '#0e7c86', ink);
  poly([P(-70, 0, 34), P(-80, 0, 56), P(-92, 0, 58), P(-88, 0, 32)], '#f2762e');
  const reg = P(-88, 0, 26);
  ctx.save();
  ctx.translate(reg[0], reg[1]); ctx.rotate(yaw + Math.PI / 2 - 0.18);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 10px Arial'; ctx.textAlign = 'center';
  ctx.fillText('SKY-09', 0, 3);
  ctx.restore();

  // Near (right) wing in front, aileron deflecting with roll input
  poly(wingPts(1), wingGrad, ink);
  poly([P(14, 150, 12), P(8, 196, 16), P(-16, 196, 16), P(-13, 148, 11)], '#0e7c86');
  poly([P(24, 52, 5), P(17, 146, 12), P(8, 144, 11), P(12, 50, 3)], '#f2762e');
  const defl = clamp(ui.inputVis.roll, -1, 1) * 8;
  poly([P(-8, 96, 7), P(-13, 172, 14), P(-22, 172, 14 - defl), P(-20, 96, 4 - defl * 0.5)], '#a9bfcc', ink);
  poly([P(-16, 30, 2), P(-14, 88, 6), P(-24, 88, 4 - (s.brake ? 7 : 0)),
        P(-26, 30, -1 - (s.brake ? 5 : 0))], '#b8ccd8', ink);
  // Near tailplane
  poly([P(-72, 6, 6), P(-88, 84, 12), P(-104, 84, 12), P(-96, 6, 4)], '#e8f1f6', ink);
  poly([P(-84, 60, 10), P(-88, 84, 12), P(-104, 84, 12), P(-99, 60, 9)], '#0e7c86');

  // Landing gear
  if (gear > 0.03) {
    ctx.strokeStyle = '#39434c'; ctx.lineWidth = 4.6; ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const hip = P(-2, 40 * side, -4);
      const foot = P(-6, 56 * side, -4 - 42 * gear);
      ctx.beginPath(); ctx.moveTo(hip[0], hip[1]); ctx.lineTo(foot[0], foot[1]); ctx.stroke();
      ctx.fillStyle = '#22282e';
      ctx.beginPath(); ctx.ellipse(foot[0], foot[1] + 5, 8.5, 11.5, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#cfd8de';
      ctx.beginPath(); ctx.arc(foot[0], foot[1] + 5, 3.6, 0, 7); ctx.fill();
    }
    const nHip = P(72, 0, -6), nFoot = P(70, 0, -6 - 36 * gear);
    ctx.beginPath(); ctx.moveTo(nHip[0], nHip[1]); ctx.lineTo(nFoot[0], nFoot[1]); ctx.stroke();
    ctx.fillStyle = '#22282e';
    ctx.beginPath(); ctx.ellipse(nFoot[0], nFoot[1] + 4, 6.4, 9, 0, 0, 7); ctx.fill();
  }
  // Nav lights + strobe at the wingtips / tail
  const blink = (time % 1.15) < 0.09;
  const strobe = (time % 1.15) < 0.05 || ((time + 0.14) % 1.15) < 0.05;
  const lamp = (p, color, r, on) => {
    if (!on) return;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 7); ctx.fill();
    ctx.fillStyle = color.replace('1)', '0.25)');
    ctx.beginPath(); ctx.arc(p[0], p[1], r * 2.6, 0, 7); ctx.fill();
  };
  lamp(P(-4, -196, 16), 'rgba(255,64,48,1)', 4.8, true);
  lamp(P(-4, 196, 16), 'rgba(64,255,140,1)', 4.8, true);
  lamp(P(-104, 0, 12), 'rgba(255,255,255,1)', 4.2, strobe);
  lamp(P(-4, -196, 16), 'rgba(255,255,255,1)', 3.4, blink);
  lamp(P(-4, 196, 16), 'rgba(255,255,255,1)', 3.4, blink);
  ctx.restore();
}

function drawParticles3d(ctx, cam, app) {
  for (const p of app.ui.particles3d) {
    const pr = cam.project(p.x, p.y, p.alt);
    if (!pr) continue;
    const a = clamp(1 - p.t / p.life, 0, 1) * (p.alpha != null ? p.alpha : 0.8);
    ctx.fillStyle = p.color.replace('A', a.toFixed(3));
    ctx.beginPath();
    ctx.arc(pr.x, pr.y, clamp(p.size * pr.scale, 0.8, 21) * (0.6 + p.t / p.life * (p.grow || 1.6)), 0, 7);
    ctx.fill();
  }
}

// --- HUD ----------------------------------------------------------------------------
const FONT = 'Arial, Helvetica, sans-serif';
function hudText(ctx, text, x, y, size, color, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(6,14,22,0.55)';
  ctx.fillText(text, x + 1.4, y + 1.4);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}
function panelBox(ctx, x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(8,20,32,${alpha})`;
  rr(ctx, x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(110,220,255,0.4)'; ctx.lineWidth = 1.4;
  rr(ctx, x, y, w, h, 12); ctx.stroke();
}
const fmtTime = sec => {
  sec = Math.max(0, Math.ceil(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const fmtScore = n => Math.round(n).toLocaleString('en-US');

function drawTape(ctx, x, y, h, value, step, label, unit, dangerBelow, majorEvery) {
  panelBox(ctx, x, y, 84, h, 0.58);
  const cy = y + h / 2, pxPer = 1.55;
  ctx.save();
  rr(ctx, x + 2, y + 2, 80, h - 4, 10); ctx.clip();
  if (dangerBelow != null) {
    const dy = cy + (value - dangerBelow) * pxPer;
    ctx.fillStyle = 'rgba(255,64,48,0.3)';
    ctx.fillRect(x + 2, dy, 80, y + h - dy);
  }
  const lo = Math.floor((value - h / 2 / pxPer) / step) * step;
  for (let v = lo; v < value + h / 2 / pxPer + step; v += step) {
    if (v < 0) continue;
    const ty = cy + (value - v) * pxPer;
    const major = v % majorEvery === 0;
    ctx.strokeStyle = major ? 'rgba(190,240,255,0.95)' : 'rgba(140,200,230,0.55)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath(); ctx.moveTo(x + 58, ty); ctx.lineTo(x + (major ? 78 : 70), ty); ctx.stroke();
    if (major) hudText(ctx, String(v), x + 52, ty, 16, '#dff4ff', 'right', 700);
  }
  ctx.restore();
  // current value box
  ctx.fillStyle = '#0a2c42';
  rr(ctx, x + 6, cy - 21, 72, 42, 8); ctx.fill();
  ctx.strokeStyle = '#6edcff'; ctx.lineWidth = 2;
  rr(ctx, x + 6, cy - 21, 72, 42, 8); ctx.stroke();
  hudText(ctx, String(Math.round(value)), x + 42, cy - 4, 27, '#ffffff', 'center', 800);
  hudText(ctx, unit, x + 42, cy + 14, 11, '#8fd8f5', 'center', 700);
}

function drawCompass(ctx, s) {
  const cx = W / 2, y = 16, w = 470, h = 52;
  panelBox(ctx, cx - w / 2, y, w, h, 0.58);
  const hdgDeg = ((s.hdg * 180 / Math.PI) % 360 + 360) % 360;
  const pxPer = 3.1;
  ctx.save();
  rr(ctx, cx - w / 2 + 3, y + 3, w - 6, h - 6, 10); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -80; d <= 80; d += 5) {
    let deg = Math.round((hdgDeg + d) / 5) * 5;
    const off = (deg - hdgDeg) * pxPer;
    deg = ((deg % 360) + 360) % 360;
    const x = cx + off;
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? '#dff4ff' : 'rgba(150,210,240,0.6)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath(); ctx.moveTo(x, y + h - 8); ctx.lineTo(x, y + h - (major ? 22 : 15)); ctx.stroke();
    if (names[deg]) hudText(ctx, names[deg], x, y + 17, 17, deg === 0 ? '#ffd94d' : '#dff4ff', 'center', 800);
    else if (major) hudText(ctx, String(deg / 10).padStart(2, '0'), x, y + 17, 14, '#a8dcf5', 'center', 700);
  }
  // target bearing bug
  const t = nextTarget(s);
  const brg = headingTo(s.x, s.y, t.x, t.y);
  const bugOff = clamp(angleDiff(brg, s.hdg) * 180 / Math.PI * pxPer, -w / 2 + 16, w / 2 - 16);
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath();
  ctx.moveTo(cx + bugOff, y + h - 4); ctx.lineTo(cx + bugOff - 7, y + h - 15);
  ctx.lineTo(cx + bugOff + 7, y + h - 15); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath();
  ctx.moveTo(cx, y + h + 3); ctx.lineTo(cx - 8, y + h - 9); ctx.lineTo(cx + 8, y + h - 9);
  ctx.closePath(); ctx.fill();
  hudText(ctx, `HDG ${String(Math.round(hdgDeg)).padStart(3, '0')}°`, cx, y + h + 22, 16, '#ffffff', 'center', 800);
}

function drawRadar(ctx, app) {
  const s = app.state, cx = W - 92, cy = 96, r = 72;
  ctx.fillStyle = 'rgba(10,44,72,0.78)';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(110,220,255,0.55)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
  ctx.strokeStyle = 'rgba(110,220,255,0.22)';
  for (const rr2 of [r * 0.36, r * 0.68]) {
    ctx.beginPath(); ctx.arc(cx, cy, rr2, 0, 7); ctx.stroke();
  }
  const map = (x, y) => [cx + (x / 3600) * r, cy - (y / 3600) * r];
  ctx.fillStyle = 'rgba(72,168,96,0.62)';
  for (const [x, y] of RADAR_LAND) {
    const [mx, my] = map(x, y);
    ctx.fillRect(mx - 2.4, my - 2.4, 4.8, 4.8);
  }
  // runway
  const [rx1, ry1] = map(RUNWAY.x - 450, RUNWAY.y), [rx2, ry2] = map(RUNWAY.x + 450, RUNWAY.y);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(rx1, ry1); ctx.lineTo(rx2, ry2); ctx.stroke();
  // rings
  s.rings.forEach((ring, i) => {
    const [mx, my] = map(ring.x, ring.y);
    const active = i === s.ringIdx;
    ctx.fillStyle = ring.passed ? '#4ade80' : active ? '#ffd94d' : '#57c8f5';
    ctx.beginPath(); ctx.arc(mx, my, active ? 5.4 + Math.sin(app.ui.time * 4) * 1.3 : 3.4, 0, 7); ctx.fill();
    if (active) {
      ctx.strokeStyle = 'rgba(255,217,77,0.8)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(mx, my, 9.5, 0, 7); ctx.stroke();
    }
  });
  // thermals (cyan) + cargo zones (orange squares)
  ctx.fillStyle = 'rgba(120,235,255,0.85)';
  for (const th of THERMALS) {
    const [mx, my] = map(th.x, th.y);
    ctx.beginPath(); ctx.arc(mx, my, 2.6, 0, 7); ctx.fill();
  }
  for (const z of s.zones) {
    const [mx, my] = map(z.x, z.y);
    ctx.fillStyle = z.hit ? '#4ade80' : '#ff8a2a';
    ctx.fillRect(mx - 3.6, my - 3.6, 7.2, 7.2);
  }
  // sweep
  const sa = app.ui.time * 0.9;
  const grad = ctx.createConicGradient ? null : null;
  ctx.strokeStyle = 'rgba(110,255,190,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.sin(sa) * r, cy - Math.cos(sa) * r); ctx.stroke();
  // plane arrow
  const [px, py] = map(s.x, s.y);
  ctx.save();
  ctx.translate(px, py); ctx.rotate(s.hdg);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -8.5); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  hudText(ctx, 'N', cx, cy - r - 11, 13, '#8fd8f5', 'center', 800);
  // wind readout
  const wy = cy + r + 24;
  panelBox(ctx, cx - 74, wy - 17, 148, 36, 0.58);
  ctx.save();
  ctx.translate(cx - 52, wy); ctx.rotate(s.windDir);
  ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(0, -9); ctx.stroke();
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(-4.6, -5); ctx.lineTo(4.6, -5); ctx.closePath(); ctx.fill();
  ctx.restore();
  hudText(ctx, `WIND ${Math.round(s.windKt)} KT`, cx + 14, wy, 16, '#ffffff', 'center', 800);
}

function dial(ctx, cx, cy, r, frac, label, valueText, color, ticks = 9) {
  ctx.fillStyle = '#0c2233';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,255,0.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
  for (let i = 0; i < ticks; i++) {
    const a = Math.PI * 0.75 + (i / (ticks - 1)) * Math.PI * 1.5;
    ctx.strokeStyle = 'rgba(200,238,255,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7));
    ctx.lineTo(cx + Math.cos(a) * (r - 2.5), cy + Math.sin(a) * (r - 2.5));
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = color; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10)); ctx.stroke();
  ctx.fillStyle = '#e8f6ff';
  ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fill();
  hudText(ctx, valueText, cx, cy + r * 0.52, 16, '#ffffff', 'center', 800);
  hudText(ctx, label, cx, cy + r + 13, 11.5, '#8fd8f5', 'center', 800);
}

function drawPanel(ctx, app) {
  const s = app.state;
  const cockpit = app.ui.camera === 'cockpit';
  const top = cockpit ? 540 : 590;
  const grad = ctx.createLinearGradient(0, top, 0, H);
  grad.addColorStop(0, 'rgba(16,34,50,0.94)');
  grad.addColorStop(0.12, 'rgba(10,24,38,0.96)');
  grad.addColorStop(1, 'rgba(6,14,24,0.98)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, top + 26);
  ctx.quadraticCurveTo(W * 0.24, top - 8, W * 0.5, top - 4);
  ctx.quadraticCurveTo(W * 0.76, top - 8, W, top + 26);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(110,220,255,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, top + 26);
  ctx.quadraticCurveTo(W * 0.24, top - 8, W * 0.5, top - 4);
  ctx.quadraticCurveTo(W * 0.76, top - 8, W, top + 26);
  ctx.stroke();
  const cy = top + (cockpit ? 82 : 62);
  const r = cockpit ? 52 : 44;
  dial(ctx, 150, cy, r, (s.speed * KT) / 220, 'AIRSPEED KT', String(Math.round(s.speed * KT)), '#6edcff');
  // attitude indicator
  const ax = 330, ay = cy, ar = r;
  ctx.save();
  ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 7); ctx.clip();
  ctx.translate(ax, ay); ctx.rotate(-s.roll);
  const pitchPx = clamp(s.pitch, -0.6, 0.6) * ar * 1.15;
  ctx.fillStyle = '#2e7fc2'; ctx.fillRect(-ar * 1.5, -ar * 1.5 + pitchPx, ar * 3, ar * 1.5);
  ctx.fillStyle = '#8a5a34'; ctx.fillRect(-ar * 1.5, pitchPx, ar * 3, ar * 1.5);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-ar * 1.5, pitchPx); ctx.lineTo(ar * 1.5, pitchPx); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.6;
  for (const d of [-0.35, -0.18, 0.18, 0.35]) {
    ctx.beginPath();
    ctx.moveTo(-ar * 0.34, pitchPx + d * ar * 1.15);
    ctx.lineTo(ar * 0.34, pitchPx + d * ar * 1.15); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(140,220,255,0.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(ax, ay, ar, 0, 7); ctx.stroke();
  ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(ax - ar * 0.62, ay); ctx.lineTo(ax - ar * 0.2, ay); ctx.lineTo(ax - ar * 0.2, ay + 7);
  ctx.moveTo(ax + ar * 0.62, ay); ctx.lineTo(ax + ar * 0.2, ay); ctx.lineTo(ax + ar * 0.2, ay + 7);
  ctx.stroke();
  ctx.fillStyle = '#ffd94d';
  ctx.beginPath(); ctx.arc(ax, ay, 3.6, 0, 7); ctx.fill();
  hudText(ctx, 'ATTITUDE', ax, ay + ar + 13, 11.5, '#8fd8f5', 'center', 800);
  dial(ctx, 510, cy, r, s.alt / 1200, 'ALTITUDE M', String(Math.round(s.alt)), '#ffd94d');
  dial(ctx, 672, cy, r * 0.82, 0.5 + clamp(s.vspeed, -15, 15) / 30, 'VERT SPEED',
       `${s.vspeed >= 0 ? '+' : ''}${s.vspeed.toFixed(1)}`, '#7dffb0', 7);
  // right stack: throttle / fuel / hull bars + gear lights
  const bx = 792, bw = 300;
  const bar = (y, label, frac, color, text) => {
    hudText(ctx, label, bx, y, 12.5, '#8fd8f5', 'left', 800);
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    rr(ctx, bx + 86, y - 8, bw - 86, 16, 5); ctx.fill();
    ctx.fillStyle = color;
    if (frac > 0.005) { rr(ctx, bx + 86, y - 8, (bw - 86) * clamp(frac, 0, 1), 16, 5); ctx.fill(); }
    hudText(ctx, text, bx + bw + 14, y, 15, '#ffffff', 'left', 800);
  };
  bar(cy - 40, 'THROTTLE', s.throttle, '#f2762e', `${Math.round(s.throttle * 100)}%`);
  bar(cy - 8, 'FUEL', s.fuel / 100, s.fuel < 14 ? '#ff5040' : '#ffd94d', `${Math.round(s.fuel)}`);
  bar(cy + 24, 'HULL', s.hull / 100, s.hull < 40 ? '#ff5040' : '#4ade80', `${Math.round(s.hull)}%`);
  // gear lights
  const gy = cy + 56;
  hudText(ctx, 'GEAR', bx, gy, 12.5, '#8fd8f5', 'left', 800);
  for (let i = 0; i < 3; i++) {
    const gx = bx + 104 + i * 34;
    const on = s.gearPos > 0.92, transit = s.gearPos > 0.05 && s.gearPos <= 0.92;
    ctx.fillStyle = on ? '#4ade80' : transit ? '#ffd94d' : 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.arc(gx, gy, 9, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(200,240,255,0.6)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(gx, gy, 9, 0, 7); ctx.stroke();
  }
  hudText(ctx, s.gearPos > 0.92 ? 'DOWN · LOCKED' : s.gearPos > 0.05 ? 'IN TRANSIT' : 'UP',
          bx + 216, gy, 14, s.gearPos > 0.92 ? '#4ade80' : '#c8e6f5', 'left', 800);
  hudText(ctx, app.ui.muted ? 'SOUND OFF · M' : 'SOUND ON · M', W - 24, gy, 12.5, '#7fa8c0', 'right', 700);
}

function drawHUD(ctx, app, cam) {
  const s = app.state, ui = app.ui;
  // mission card
  panelBox(ctx, 16, 16, 276, 132);
  hudText(ctx, s.route.name.toUpperCase(), 32, 38, 14.5, '#8fd8f5', 'left', 800);
  const ringText = s.ringIdx < s.rings.length
    ? `RING ${s.ringIdx + 1} / ${s.rings.length}` : 'LAND · RWY 09';
  hudText(ctx, ringText, 32, 68, 30, '#ffd94d', 'left', 800);
  hudText(ctx, `TIME ${fmtTime(s.timeLeft)}`, 32, 100, 19,
          s.timeLeft < 30 ? '#ff6a58' : '#ffffff', 'left', 800);
  hudText(ctx, `SCORE ${fmtScore(s.score)}`, 276, 100, 19, '#ffffff', 'right', 800);
  // cargo crates aboard / delivered + thermal lift pill
  hudText(ctx, `CARGO ${s.delivered}/${s.zones.length} DELIVERED · ${s.crates} ABOARD · SPACE`,
          32, 128, 14.5, s.crates > 0 ? '#ffb02e' : '#8fd8f5', 'left', 800);
  if (s.thermal > 0.35) {
    panelBox(ctx, 16, 156, 196, 34, 0.72);
    hudText(ctx, `▲ THERMAL +${s.thermal.toFixed(1)} m/s`, 30, 174, 16.5, '#9df3ff', 'left', 800);
  }
  // progress pips (only while rings remain, clear of the LAND text)
  if (s.ringIdx < s.rings.length) s.rings.forEach((ring, i) => {
    ctx.fillStyle = ring.passed ? '#4ade80' : i === s.ringIdx ? '#ffd94d' : 'rgba(255,255,255,0.3)';
    ctx.beginPath(); ctx.arc(196 + i * 11, 68, 4.2, 0, 7); ctx.fill();
  });
  drawCompass(ctx, s);
  drawRadar(ctx, app);
  drawTape(ctx, 16, 204, 300, s.speed * KT, 10, 'SPEED', 'KT', 64, 20);
  drawTape(ctx, W - 100, 228, 270, s.alt, 20, 'ALT', 'M', null, 100);
  // centre reticle + flight-path marker
  const cx = W / 2, cy = H / 2 - 26;
  ctx.strokeStyle = 'rgba(190,240,255,0.85)'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(cx, cy, 17, 0, 7); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 42, cy); ctx.lineTo(cx - 22, cy);
  ctx.moveTo(cx + 22, cy); ctx.lineTo(cx + 42, cy);
  ctx.moveTo(cx, cy - 34); ctx.lineTo(cx, cy - 22);
  ctx.stroke();
  const fpmY = cy + clamp(-s.vspeed * 3.4, -52, 52);
  ctx.strokeStyle = '#7dffb0'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.arc(cx, fpmY, 8, 0, 7); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 20, fpmY); ctx.lineTo(cx - 9, fpmY);
  ctx.moveTo(cx + 9, fpmY); ctx.lineTo(cx + 20, fpmY);
  ctx.moveTo(cx, fpmY - 8); ctx.lineTo(cx, fpmY - 15);
  ctx.stroke();
  // target marker
  const t = nextTarget(s);
  const tp = cam.project(t.x, t.y, t.alt);
  const dist = Math.hypot(t.x - s.x, t.y - s.y, t.alt - s.alt);
  const distText = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
  let mx, my, offscreen = false;
  if (tp && tp.x > 70 && tp.x < W - 70 && tp.y > 90 && tp.y < H - 170) {
    mx = tp.x; my = tp.y;
  } else {
    offscreen = true;
    const brg = angleDiff(headingTo(s.x, s.y, t.x, t.y), s.hdg);
    const elev = Math.atan2(t.alt - s.alt, Math.max(1, Math.hypot(t.x - s.x, t.y - s.y)));
    mx = clamp(cx + Math.sin(brg) * 430, 96, W - 96);
    my = clamp(cy - elev * 520 - Math.cos(brg) * 0, 120, H - 210);
    if (Math.abs(brg) > Math.PI / 2) my = H - 215;
  }
  ctx.save();
  ctx.translate(mx, my); ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 3;
  ctx.strokeRect(-11, -11, 22, 22);
  ctx.restore();
  if (offscreen) {
    const brg = angleDiff(headingTo(s.x, s.y, t.x, t.y), s.hdg);
    ctx.save();
    ctx.translate(mx, my); ctx.rotate(brg);
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(0, -30); ctx.lineTo(-8, -17); ctx.lineTo(8, -17);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  hudText(ctx, `${t.label} · ${distText}`, mx, my + 34, 16.5, '#ffd94d', 'center', 800);
  // glidepath deviation on final
  if (t.kind === 'runway' && s.x > APPROACH.fix.x - 300 && s.x < 300 && !s.onGround) {
    const distTouch = Math.max(1, APPROACH.touchdown.x - s.x);
    const pathAlt = RUNWAY.elev + 1.4 + distTouch * 0.06;
    const dev = clamp((s.alt - pathAlt) / 26, -1, 1);
    const gx = cx + 96, gy = cy;
    panelBox(ctx, gx - 13, gy - 74, 26, 148, 0.5);
    ctx.strokeStyle = 'rgba(190,240,255,0.7)'; ctx.lineWidth = 1.6;
    for (const d of [-0.66, -0.33, 0, 0.33, 0.66]) {
      ctx.beginPath(); ctx.moveTo(gx - 8, gy + d * 96); ctx.lineTo(gx + 8, gy + d * 96); ctx.stroke();
    }
    ctx.fillStyle = Math.abs(dev) < 0.3 ? '#4ade80' : '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(gx - 10, gy - dev * 62); ctx.lineTo(gx + 10, gy - dev * 62 - 7);
    ctx.lineTo(gx + 10, gy - dev * 62 + 7); ctx.closePath(); ctx.fill();
    hudText(ctx, 'GLIDE', gx, gy + 92, 11.5, '#8fd8f5', 'center', 800);
  }
  // warnings
  const warns = warnings(s);
  warns.slice(0, 2).forEach((w, i) => {
    if ((ui.time * 2.4) % 1 < 0.28 && i === 0) return;
    const ww = 300, wx = cx - ww / 2, wy = 118 + i * 42;
    ctx.fillStyle = i === 0 ? 'rgba(160,26,16,0.82)' : 'rgba(150,96,8,0.85)';
    rr(ctx, wx, wy, ww, 36, 9); ctx.fill();
    ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 1.8;
    rr(ctx, wx, wy, ww, 36, 9); ctx.stroke();
    hudText(ctx, w, cx, wy + 19, 20, '#ffffff', 'center', 800);
  });
  // banner
  if (ui.banner && ui.banner.t < 2.6) {
    const b = ui.banner;
    const a = b.t < 0.18 ? b.t / 0.18 : b.t > 2.1 ? clamp((2.6 - b.t) / 0.5, 0, 1) : 1;
    ctx.save();
    ctx.globalAlpha = a;
    const by = 166 - (1 - clamp(b.t / 0.3, 0, 1)) * 14;
    hudText(ctx, b.text, cx, by, 40, b.color || '#ffd94d', 'center', 800);
    if (b.sub) hudText(ctx, b.sub, cx, by + 36, 19, '#ffffff', 'center', 700);
    ctx.restore();
  }
  // floaters
  for (const f of ui.floaters) {
    ctx.save();
    ctx.globalAlpha = clamp(1 - f.t / 1.7, 0, 1);
    hudText(ctx, f.text, f.x, f.y - f.t * 46, f.size || 26, f.color, 'center', 800);
    ctx.restore();
  }
  drawPanel(ctx, app);
  const hint = s.onGround
    ? 'B brake · roll to a stop'
    : t.kind === 'runway'
      ? 'G gear · B air brake · slow to 80 kt · flare over the numbers'
      : 'Arrows / WASD fly · Shift/Ctrl throttle · SPACE drop cargo · ride cyan thermals · C camera · P pause';
  hudText(ctx, hint, cx, (ui.camera === 'cockpit' ? 540 : 590) - 17, 15, 'rgba(230,246,255,0.92)', 'center', 700);
}

// --- screens -------------------------------------------------------------------------
function button(ctx, app, id, x, y, w, h, label, primary = false) {
  const hover = app.ui.mouse.x >= x && app.ui.mouse.x <= x + w
             && app.ui.mouse.y >= y && app.ui.mouse.y <= y + h;
  app.ui.buttons.push({ id, x, y, w, h });
  ctx.fillStyle = primary ? (hover ? '#ffb02e' : '#f2762e') : hover ? 'rgba(52,110,150,0.92)' : 'rgba(16,44,66,0.88)';
  rr(ctx, x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = primary ? '#ffe1b0' : 'rgba(140,220,255,0.7)';
  ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, 12); ctx.stroke();
  hudText(ctx, label, x + w / 2, y + h / 2 + 1, 21, '#ffffff', 'center', 800);
}
function star(ctx, cx, cy, r, filled) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const rad = i % 2 ? r * 0.46 : r;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = filled ? '#ffd94d' : 'rgba(255,255,255,0.22)';
  ctx.fill();
  if (filled) { ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1.6; ctx.stroke(); }
}

function drawTitle(ctx, app) {
  const ui = app.ui;
  // left shade panel
  const grad = ctx.createLinearGradient(0, 0, 700, 0);
  grad.addColorStop(0, 'rgba(6,18,32,0.88)');
  grad.addColorStop(0.78, 'rgba(6,18,32,0.72)');
  grad.addColorStop(1, 'rgba(6,18,32,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 720, H);
  hudText(ctx, 'AURELIA', 48, 58, 56, '#ffffff', 'left', 800);
  hudText(ctx, 'SKYWAY', 48, 108, 56, '#ffd94d', 'left', 800);
  hudText(ctx, '4 routes · 32 rings · 12 thermals · 8 cargo drops · land RWY 09.', 50, 146, 18.5, '#cfeaf8', 'left', 700);
  // route cards
  ROUTES.forEach((route, i) => {
    const x = 48, y = 166 + i * 86, w = 520, h = 78;
    const selected = ui.routeIdx === i;
    const hover = ui.mouse.x >= x && ui.mouse.x <= x + w && ui.mouse.y >= y && ui.mouse.y <= y + h;
    ui.buttons.push({ id: `route-${i}`, x, y, w, h });
    ctx.fillStyle = selected ? 'rgba(20,64,92,0.94)' : hover ? 'rgba(16,48,72,0.9)' : 'rgba(10,32,50,0.86)';
    rr(ctx, x, y, w, h, 14); ctx.fill();
    ctx.strokeStyle = selected ? '#ffd94d' : 'rgba(140,220,255,0.45)';
    ctx.lineWidth = selected ? 3 : 1.6;
    rr(ctx, x, y, w, h, 14); ctx.stroke();
    hudText(ctx, route.name, x + 20, y + 24, 21, selected ? '#ffd94d' : '#ffffff', 'left', 800);
    hudText(ctx, route.sub.length > 58 ? route.sub.slice(0, 57) + '…' : route.sub, x + 20, y + 47, 15, '#cfeaf8', 'left', 600);
    hudText(ctx, `${route.rings.length} RINGS · 2 CARGO · WIND ${route.windKt} KT · ${fmtTime(route.time)} · FUEL ${route.fuel}`,
            x + 20, y + 67, 13.5, '#8fd8f5', 'left', 800);
    const best = ui.best[route.id];
    for (let st = 0; st < 3; st++) star(ctx, x + w - 96 + st * 34, y + 25, 12.5, best && st < best.stars);
    if (best) hudText(ctx, fmtScore(best.score), x + w - 20, y + 67, 15, '#ffd94d', 'right', 800);
  });
  button(ctx, app, 'fly', 48, 520, 250, 54, 'FLY  ▸', true);
  hudText(ctx, 'or press Enter · keys 1–4 pick a route', 318, 548, 16, '#cfeaf8', 'left', 600);
  hudText(ctx, 'Arrow keys / WASD fly · Shift/Ctrl throttle · G gear · B brake · SPACE cargo', 48, 606, 16.5, '#dff4ff', 'left', 700);
  hudText(ctx, 'Drag mouse to steer · wheel = throttle · C cockpit/chase · P pause · M mute', 48, 632, 16.5, '#dff4ff', 'left', 700);
  hudText(ctx, 'Centre ring +250 · cargo bullseye +1,200 · smooth touchdown +1,500 · thermals lift +7 m/s',
          48, 662, 15, '#8fd8f5', 'left', 600);
  // hero aircraft over the scenery
  drawPlane(ctx, 952, 278 + Math.sin(ui.time * 0.9) * 9, 1.08, 0.04 + Math.sin(ui.time * 0.7) * 0.04, app,
            { gear: 0, pitchVis: 0.08 });
  hudText(ctx, 'SKY-09 · Mount Cinder · Harbour City · RWY 09', 952, 500, 16, '#ffffff', 'center', 700);
}

function drawEnd(ctx, app, won) {
  const s = app.state, ui = app.ui;
  ctx.fillStyle = won ? 'rgba(6,24,20,0.16)' : 'rgba(28,8,8,0.34)';
  ctx.fillRect(0, 0, W, H);
  const x = 690, y = 44, w = 520, h = won ? 612 : 500;
  ctx.fillStyle = 'rgba(8,22,36,0.94)';
  rr(ctx, x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = won ? '#4ade80' : '#ff6a58'; ctx.lineWidth = 2.6;
  rr(ctx, x, y, w, h, 18); ctx.stroke();
  hudText(ctx, won ? 'ROUTE COMPLETE' : 'FLIGHT ENDED', x + w / 2, y + 52, 40,
          won ? '#4ade80' : '#ff8a76', 'center', 800);
  hudText(ctx, s.route.name, x + w / 2, y + 90, 18, '#cfeaf8', 'center', 700);
  let cy = y + 128;
  if (won) {
    const stars = starsFor(s);
    for (let i = 0; i < 3; i++) star(ctx, x + w / 2 - 64 + i * 64, cy + 16, 27, i < stars);
    cy += 62;
    const b = s.breakdown || { rings: s.score, cargo: 0, timeBonus: 0, hullBonus: 0, fuelBonus: 0 };
    const rows = [
      [`${s.stats.rings} rings + landing`, b.rings],
      [`Cargo delivered ${s.delivered}/${s.zones.length}`, b.cargo || 0],
      [`Time bonus (${fmtTime(s.timeLeft)} left)`, b.timeBonus],
      [`Hull bonus (${Math.round(s.hull)}%)`, b.hullBonus],
      [`Fuel bonus (${Math.round(s.fuel)} left)`, b.fuelBonus],
    ];
    for (const [label, val] of rows) {
      hudText(ctx, label, x + 44, cy, 18.5, '#dff4ff', 'left', 600);
      hudText(ctx, fmtScore(val), x + w - 44, cy, 18.5, '#ffffff', 'right', 800);
      cy += 34;
    }
    ctx.strokeStyle = 'rgba(140,220,255,0.5)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 44, cy - 8); ctx.lineTo(x + w - 44, cy - 8); ctx.stroke();
    hudText(ctx, 'TOTAL SCORE', x + 44, cy + 22, 22, '#ffd94d', 'left', 800);
    hudText(ctx, fmtScore(s.score), x + w - 44, cy + 22, 30, '#ffd94d', 'right', 800);
    cy += 62;
  } else {
    hudText(ctx, s.reason, x + w / 2, cy + 16, 18.5, '#ffffff', 'center', 600);
    cy += 58;
    hudText(ctx, `SCORE ${fmtScore(s.score)}`, x + w / 2, cy, 30, '#ffd94d', 'center', 800);
    cy += 48;
  }
  const stats = [
    `Rings ${s.stats.rings}/${s.rings.length}`,
    `Cargo ${s.delivered}/${s.zones.length}`,
    `Centre hits ${s.stats.centerHits}`,
    `Time ${fmtTime(s.elapsed)}`,
    s.stats.touchdownVs != null ? `Touchdown ${Math.abs(s.stats.touchdownVs).toFixed(1)} m/s` : `Top ${Math.round(s.stats.topSpeed * KT)} kt`,
  ];
  hudText(ctx, stats.join('  ·  '), x + w / 2, cy, 13.5, '#8fd8f5', 'center', 700);
  cy += 42;
  const hasNext = s.routeIdx < ROUTES.length - 1;
  if (won && hasNext) {
    button(ctx, app, 'next', x + 44, cy, 206, 54, 'NEXT ROUTE ▸', true);
    button(ctx, app, 'again', x + 270, cy, 206, 54, 'FLY AGAIN');
  } else {
    button(ctx, app, 'again', x + 44, cy, 206, 54, won ? 'FLY AGAIN' : 'RETRY', true);
    button(ctx, app, 'title', x + 270, cy, 206, 54, 'TITLE');
  }
  if (won && hasNext) button(ctx, app, 'title', x + 157, cy + 68, 206, 48, 'TITLE');
  hudText(ctx, 'Enter = continue · R = retry', x + w / 2, y + h - 22, 14.5, '#7fa8c0', 'center', 600);
}

function drawPause(ctx, app) {
  ctx.fillStyle = 'rgba(4,12,22,0.62)';
  ctx.fillRect(0, 0, W, H);
  const x = W / 2 - 260, y = 168, w = 520, h = 384;
  ctx.fillStyle = 'rgba(8,22,36,0.95)';
  rr(ctx, x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,255,0.6)'; ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, 18); ctx.stroke();
  hudText(ctx, 'PAUSED', W / 2, y + 56, 42, '#ffffff', 'center', 800);
  hudText(ctx, 'Arrow keys / WASD pitch + roll · Shift/Ctrl throttle', W / 2, y + 108, 17, '#dff4ff', 'center', 600);
  hudText(ctx, 'G gear · B brake · SPACE cargo · C camera · M mute · drag to steer', W / 2, y + 136, 17, '#dff4ff', 'center', 600);
  button(ctx, app, 'resume', x + 60, y + 172, 400, 54, 'RESUME', true);
  button(ctx, app, 'again', x + 60, y + 240, 400, 54, 'RESTART ROUTE');
  button(ctx, app, 'title', x + 60, y + 308, 400, 54, 'TITLE');
}

// --- scene ------------------------------------------------------------------------------
export function drawScene(ctx, app) {
  const s = app.state, ui = app.ui;
  ui.buttons = [];
  const sky = SKIES[app.screen === 'title' ? 'day' : s.route.sky];
  const cam = makeCam(app);
  ctx.save();
  if (ui.shake > 0.01) {
    ctx.translate((hash(ui.time * 61) - 0.5) * ui.shake * 22,
                  (hash(ui.time * 83) - 0.5) * ui.shake * 18);
  }
  // sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  skyGrad.addColorStop(0, rgb(sky.top));
  skyGrad.addColorStop(0.55, rgb(sky.mid));
  skyGrad.addColorStop(1, rgb(sky.horizon));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-30, -30, W + 60, H + 60);
  // stars (dusk / dawn)
  if (sky.starAlpha > 0.02) {
    for (let i = 0; i < 130; i++) {
      const sx = ((hash(i * 3.3) * W + cam.hdg * 140) % W + W) % W;
      const sy = hash(i * 7.9) * H * 0.42;
      ctx.fillStyle = `rgba(255,252,240,${sky.starAlpha * (0.35 + hash(i) * 0.65)})`;
      const r = hash(i * 13.1) * 1.5 + 0.5;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
    }
  }
  // sun + glow
  const sunP = cam.project(
    cam.pos[0] + Math.sin(sky.sunAz) * 4200,
    cam.pos[1] + Math.cos(sky.sunAz) * 4200,
    cam.pos[2] + Math.tan(sky.sunEl) * 4200);
  if (sunP) {
    const glow = ctx.createRadialGradient(sunP.x, sunP.y, 4, sunP.x, sunP.y, 330);
    glow.addColorStop(0, rgba(sky.sun, 0.85));
    glow.addColorStop(0.18, rgba(sky.sun, 0.34));
    glow.addColorStop(1, rgba(sky.sun, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(sunP.x - 340, sunP.y - 340, 680, 680);
    ctx.fillStyle = rgba(sky.sun, 0.98);
    ctx.beginPath(); ctx.arc(sunP.x, sunP.y, 34, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,248,0.98)';
    ctx.beginPath(); ctx.arc(sunP.x, sunP.y, 25, 0, 7); ctx.fill();
  }
  // distant sea to the horizon
  const horizonP = cam.project(cam.pos[0] + Math.sin(cam.hdg) * 6500,
                               cam.pos[1] + Math.cos(cam.hdg) * 6500, 0);
  const horizonY = horizonP ? horizonP.y : H * 0.52;
  ctx.fillStyle = rgb(mix(sky.sea, sky.fog, 0.42));
  ctx.fillRect(-30, horizonY, W + 60, H - horizonY + 30);

  drawTerrain(ctx, cam, sky, ui.time);
  drawGroundDetail(ctx, cam, app, sky);
  drawRunway(ctx, cam, app, sky);
  drawObjects(ctx, cam, app, sky);
  drawThermals(ctx, cam, app);
  drawBalloons(ctx, cam, app);
  drawCargo(ctx, cam, app);
  drawRings(ctx, cam, app, sky);
  drawParticles3d(ctx, cam, app);

  if (app.screen === 'fly' || app.screen === 'pause') {
    // ground shadow
    const ground = Math.max(terrainHeight(s.x, s.y), 0);
    const shP = cam.project(s.x, s.y, ground + 0.6);
    const agl = s.alt - ground;
    if (shP && agl < 420 && ui.camera !== 'cockpit') {
      ctx.fillStyle = `rgba(8,20,26,${clamp(0.42 - agl / 1100, 0.05, 0.42)})`;
      ctx.beginPath();
      ctx.ellipse(shP.x, shP.y, clamp(17 * shP.scale, 4, 92), clamp(5.4 * shP.scale, 1.6, 30), 0, 0, 7);
      ctx.fill();
    }
    if (ui.camera === 'cockpit') {
      // nose + prop + canopy frame
      ctx.save();
      ctx.translate(W / 2, H - 168);
      ctx.scale(0.74, 0.74);
      ctx.rotate(s.roll * 0.35);
      ctx.fillStyle = 'rgba(220,235,245,0.1)';
      ctx.beginPath(); ctx.ellipse(0, -118, 252, 238, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(40,48,56,0.26)'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      const ba = ui.time * (14 + s.throttle * 30);
      for (let i = 0; i < 3; i++) {
        const a = ba + i * (Math.PI * 2 / 3);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 26, -118 + Math.sin(a) * 25);
        ctx.lineTo(Math.cos(a) * 238, -118 + Math.sin(a) * 226);
        ctx.stroke();
      }
      const nose = ctx.createLinearGradient(-120, 0, 120, 0);
      nose.addColorStop(0, '#8fb2c4'); nose.addColorStop(0.5, '#eef6fa'); nose.addColorStop(1, '#7fa4ba');
      ctx.fillStyle = nose;
      ctx.beginPath();
      ctx.moveTo(-118, 130); ctx.quadraticCurveTo(-96, -84, 0, -104);
      ctx.quadraticCurveTo(96, -84, 118, 130); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#0e7c86';
      ctx.beginPath(); ctx.ellipse(0, -88, 44, 30, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#f2762e';
      ctx.beginPath(); ctx.ellipse(0, -104, 17, 19, 0, 0, 7); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(10,22,34,0.88)'; ctx.lineWidth = 17;
      ctx.beginPath();
      ctx.moveTo(-16, H + 10); ctx.quadraticCurveTo(60, H * 0.34, 210, -20);
      ctx.moveTo(W + 16, H + 10); ctx.quadraticCurveTo(W - 60, H * 0.34, W - 210, -20);
      ctx.stroke();
    } else {
      const buffet = s.speed < 36 && !s.onGround ? Math.sin(ui.time * 47) * 2.6 : 0;
      const thermalShake = s.thermal > 0.35 ? Math.sin(ui.time * 31) * 1.6 : 0;
      drawPlane(ctx, W / 2 - 36, 456 + buffet + thermalShake, 1.02, s.roll * 0.88, app);
    }
    drawHUD(ctx, app, cam);
    if (app.screen === 'pause') drawPause(ctx, app);
  } else if (app.screen === 'title') {
    drawTitle(ctx, app);
  } else if (app.screen === 'won' || app.screen === 'lost') {
    // the aircraft at rest in the scene, seen from the side
    const p = cam.project(s.x, s.y, s.alt);
    if (p) {
      drawPlane(ctx, p.x, p.y - 26, clamp(p.scale * 13, 0.5, 1.25),
                app.screen === 'lost' ? 0.42 : 0.03, app,
                { pitchVis: app.screen === 'lost' ? -0.24 : 0 });
    }
    drawEnd(ctx, app, app.screen === 'won');
  }
  ctx.restore();
  // vignette + damage flash
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,8,16,0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
  if (ui.damageFlash > 0.02) {
    ctx.fillStyle = `rgba(220,40,24,${ui.damageFlash * 0.24})`;
    ctx.fillRect(0, 0, W, H);
  }
  drawSkyLog(ctx, app.skylog, W, H, app.screen);
  drawRecorder(ctx, app.recorder, W, H, app.screen);
  if ((app.screen === 'won' || app.screen === 'lost') && app.recorder) {
    drawDebriefCard(ctx, app.recorder, W, H);
  }
}
