// Aurelia Skyway v3 — flight data recorder, exceedance monitor,
// auto checklists and a debrief card. Every number here is derived
// from the live flight state the game already simulates: the recorder
// samples altitude, speed, bank, pitch, vertical speed, throttle and
// position four times a second into a ring buffer, watches for the
// exceedances a real FDR programme would flag, ticks off pre-flight
// and landing checklist items as the pilot actually does them, and
// grades the flight when the debrief is drawn. Nothing is scripted:
// a gentle circuit earns a clean sheet, a steep low pass over the
// harbour leaves red ink in the log.

const SAMPLE_HZ = 4;
const BUFFER_MAX = 2400; // ten minutes of samples at 4 Hz
const DEG = 180 / Math.PI;

const LIMITS = {
  overspeedKt: 168,
  lowAltM: 45,
  lowAltSpeedKt: 95,
  steepBankDeg: 58,
  steepPitchDeg: 34,
  sinkFpm: -1400,
  stallMarginKt: 62,
  gearWarnAltM: 120,
  hullWarnPct: 45,
  fuelWarnPct: 18,
};

const CHECKLIST_TAKEOFF = [
  ['throttle', 'Throttle set for departure'],
  ['gearUp', 'Gear up after lift-off'],
  ['climb', 'Positive climb through 150 m'],
  ['ring1', 'First ring threaded'],
  ['cruise', 'Cruise speed 90 kt or better'],
];

const CHECKLIST_LANDING = [
  ['gearDown', 'Gear down and locked'],
  ['slow', 'Approach speed under 95 kt'],
  ['aligned', 'Aligned with RWY 09 heading'],
  ['sinkOk', 'Sink rate inside 900 fpm'],
  ['touchdown', 'Touchdown on the runway'],
];

const CHATTER = [
  'Harbour traffic, SKY-09 is visual with the lighthouse.',
  'Aurelia Tower, SKY-09 requesting the sea-breeze update.',
  'Fishing fleet below, SKY-09 is clear of your masts.',
  'Mount Cinder looks quiet today, no ash on the wind.',
  'SKY-09 copies the traffic call, keeping a sharp lookout.',
  'Cargo manifest checked twice, crates are strapped tight.',
  'Thermals are popping over the farmland, lovely lift.',
  'SKY-09 will report downwind for runway zero nine.',
  'Gulls at two hundred metres, SKY-09 is giving them room.',
  'The harbour crane is slewing, noted and avoided.',
  'SKY-09 fuel is comfortable for one more circuit.',
  'Wind turbines turning slow, the ridge lift is gentle.',
];

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function headingDeg(s) {
  let d = (s.hdg * DEG) % 360;
  if (d < 0) d += 360;
  return d;
}

function headingDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

export function createRecorder(seed = 1) {
  return {
    seed: seed >>> 0,
    t: 0,
    acc: 0,
    samples: [],
    events: [],
    active: {},
    counts: {},
    distanceM: 0,
    maxAltM: 0,
    maxSpeedKt: 0,
    maxBankDeg: 0,
    minSinkFpm: 0,
    lastX: null,
    lastY: null,
    checklist: { takeoff: {}, landing: {} },
    chatterIdx: (seed >>> 0) % CHATTER.length,
    chatterT: 26,
    chatterLine: '',
    chatterUntil: 0,
    flashUntil: 0,
    flashText: '',
    started: false,
    landed: false,
  };
}

function flag(rec, key, label, detail, severity) {
  if (rec.active[key]) return;
  rec.active[key] = true;
  rec.counts[key] = (rec.counts[key] || 0) + 1;
  rec.events.push({ t: rec.t, key, label, detail, severity });
  if (rec.events.length > 40) rec.events.shift();
  rec.flashText = label;
  rec.flashUntil = rec.t + 3.2;
}

function clearFlag(rec, key) {
  if (rec.active[key]) rec.active[key] = false;
}

function sample(rec, s) {
  rec.samples.push({
    t: rec.t,
    alt: Math.round(s.alt),
    kt: Math.round(s.speed),
    bank: Math.round(Math.abs(s.roll) * DEG),
    pitch: Math.round(s.pitch * DEG),
    vs: Math.round(s.vspeed * 196.85),
    thr: Math.round((s.throttle || 0) * 100),
    hdg: Math.round(headingDeg(s)),
    x: Math.round(s.x),
    y: Math.round(s.y),
  });
  if (rec.samples.length > BUFFER_MAX) rec.samples.shift();
}

function watchExceedances(rec, s) {
  const bankDeg = Math.abs(s.roll) * DEG;
  const pitchDeg = Math.abs(s.pitch) * DEG;
  const sinkFpm = s.vspeed * 196.85;
  const airborne = !s.onGround && s.phase === 'fly';

  if (airborne && s.speed > LIMITS.overspeedKt) {
    flag(rec, 'overspeed', 'OVERSPEED', `${Math.round(s.speed)} kt past the ${LIMITS.overspeedKt} kt limit`, 3);
  } else clearFlag(rec, 'overspeed');

  if (airborne && s.alt < LIMITS.lowAltM && s.speed > LIMITS.lowAltSpeedKt) {
    flag(rec, 'lowfast', 'LOW AND FAST', `${Math.round(s.alt)} m at ${Math.round(s.speed)} kt`, 2);
  } else clearFlag(rec, 'lowfast');

  if (airborne && bankDeg > LIMITS.steepBankDeg) {
    flag(rec, 'bank', 'STEEP BANK', `${Math.round(bankDeg)} degrees of bank`, 2);
  } else clearFlag(rec, 'bank');

  if (airborne && pitchDeg > LIMITS.steepPitchDeg) {
    flag(rec, 'pitch', 'EXTREME PITCH', `${Math.round(pitchDeg)} degrees nose ${s.pitch > 0 ? 'up' : 'down'}`, 2);
  } else clearFlag(rec, 'pitch');

  if (airborne && sinkFpm < LIMITS.sinkFpm && s.alt < 260) {
    flag(rec, 'sink', 'HIGH SINK RATE', `${Math.round(sinkFpm)} fpm below 260 m`, 3);
  } else clearFlag(rec, 'sink');

  if (airborne && s.alt > 30 && s.speed < LIMITS.stallMarginKt) {
    flag(rec, 'stall', 'STALL MARGIN', `${Math.round(s.speed)} kt with the nose up`, 3);
  } else clearFlag(rec, 'stall');

  if (airborne && !s.gear && s.alt < LIMITS.gearWarnAltM && sinkFpm < -120) {
    flag(rec, 'gear', 'GEAR WARNING', `descending through ${Math.round(s.alt)} m, gear up`, 3);
  } else clearFlag(rec, 'gear');

  if (typeof s.hull === 'number' && s.hull < LIMITS.hullWarnPct) {
    flag(rec, 'hull', 'HULL DAMAGE', `airframe at ${Math.round(s.hull)} percent`, 2);
  } else clearFlag(rec, 'hull');

  if (typeof s.fuel === 'number' && s.fuel < LIMITS.fuelWarnPct) {
    flag(rec, 'fuel', 'LOW FUEL', `${Math.round(s.fuel)} percent remaining`, 2);
  } else clearFlag(rec, 'fuel');
}

function tickChecklists(rec, s) {
  const tk = rec.checklist.takeoff;
  const ld = rec.checklist.landing;
  if ((s.throttle || 0) > 0.55) tk.throttle = true;
  if (!s.onGround && !s.gear) tk.gearUp = true;
  if (s.alt > 150 && s.vspeed > 0) tk.climb = true;
  if ((s.ringIdx || 0) >= 1) tk.ring1 = true;
  if (s.speed >= 90 && !s.onGround) tk.cruise = true;

  if (s.gear && !s.onGround) ld.gearDown = true;
  if (s.gear && s.speed < 95 && s.alt < 320) ld.slow = true;
  if (s.gear && s.alt < 320 && headingDiff(headingDeg(s), 90) < 28) ld.aligned = true;
  if (s.gear && s.alt < 200 && s.vspeed * 196.85 > -900) ld.sinkOk = true;
  if (rec.landed) ld.touchdown = true;
}

export function updateRecorder(rec, s, dt, events = []) {
  if (!rec || !s || !(dt > 0)) return;
  rec.t += dt;
  if (!s.onGround) rec.started = true;
  for (const ev of events) {
    const kind = typeof ev === 'string' ? ev : ev && ev.type;
    if (kind === 'landed' || kind === 'touchdown' || kind === 'win') rec.landed = true;
    if (kind === 'crash' || kind === 'hull') {
      flag(rec, 'impact', 'IMPACT LOGGED', 'the recorder felt that one', 3);
    }
  }
  if (s.phase !== 'fly' && rec.started && s.onGround) rec.landed = true;

  if (rec.lastX !== null && !s.onGround) {
    const dx = s.x - rec.lastX;
    const dy = s.y - rec.lastY;
    rec.distanceM += Math.hypot(dx, dy);
  }
  rec.lastX = s.x;
  rec.lastY = s.y;
  rec.maxAltM = Math.max(rec.maxAltM, s.alt || 0);
  rec.maxSpeedKt = Math.max(rec.maxSpeedKt, s.speed || 0);
  rec.maxBankDeg = Math.max(rec.maxBankDeg, Math.abs(s.roll || 0) * DEG);
  rec.minSinkFpm = Math.min(rec.minSinkFpm, (s.vspeed || 0) * 196.85);

  rec.acc += dt;
  const step = 1 / SAMPLE_HZ;
  while (rec.acc >= step) {
    rec.acc -= step;
    sample(rec, s);
  }
  watchExceedances(rec, s);
  tickChecklists(rec, s);

  rec.chatterT -= dt;
  if (rec.chatterT <= 0 && !s.onGround) {
    rec.chatterLine = CHATTER[rec.chatterIdx % CHATTER.length];
    rec.chatterIdx += 1;
    rec.chatterUntil = rec.t + 5.5;
    rec.chatterT = 34 + ((rec.seed + rec.chatterIdx * 7) % 23);
  }
}

export function recorderScore(rec) {
  let penalty = 0;
  for (const ev of rec.events) penalty += ev.severity * 4;
  const tkDone = CHECKLIST_TAKEOFF.filter(([k]) => rec.checklist.takeoff[k]).length;
  const ldDone = CHECKLIST_LANDING.filter(([k]) => rec.checklist.landing[k]).length;
  const checklistPct = (tkDone + ldDone) / (CHECKLIST_TAKEOFF.length + CHECKLIST_LANDING.length);
  const clean = Math.max(0, 100 - penalty);
  const total = Math.round(clean * 0.72 + checklistPct * 28);
  const grade = total >= 92 ? 'S' : total >= 82 ? 'A' : total >= 70 ? 'B' : total >= 55 ? 'C' : 'D';
  return { total, grade, clean, checklistPct, tkDone, ldDone, penalty };
}

export function recorderSummary(rec) {
  const sc = recorderScore(rec);
  return [
    `FDR ${fmtClock(rec.t)}  samples ${rec.samples.length}`,
    `distance ${(rec.distanceM / 1000).toFixed(1)} km  max alt ${Math.round(rec.maxAltM)} m`,
    `max speed ${Math.round(rec.maxSpeedKt)} kt  max bank ${Math.round(rec.maxBankDeg)} deg`,
    `checklists ${sc.tkDone + sc.ldDone}/10  exceedances ${rec.events.length}`,
    `recorder grade ${sc.grade} (${sc.total}/100)`,
  ];
}

function panel(ctx, x, y, w, h, alpha = 0.62) {
  ctx.save();
  ctx.fillStyle = `rgba(8,18,28,${alpha})`;
  ctx.strokeStyle = 'rgba(140,210,235,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawChecklist(ctx, rec, x, y, title, items, state) {
  ctx.save();
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillStyle = '#9fd8ef';
  ctx.fillText(title, x, y);
  ctx.font = '11px system-ui, sans-serif';
  items.forEach(([key, label], i) => {
    const done = !!state[key];
    const yy = y + 16 + i * 14;
    ctx.fillStyle = done ? '#7fe3a8' : 'rgba(220,235,245,0.55)';
    ctx.fillText(done ? '✓' : '·', x, yy);
    ctx.fillStyle = done ? '#e8f6ee' : 'rgba(220,235,245,0.72)';
    ctx.fillText(label, x + 14, yy);
  });
  ctx.restore();
  return y + 16 + items.length * 14;
}

function drawTrace(ctx, rec, x, y, w, h) {
  const n = rec.samples.length;
  if (n < 4) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(140,210,235,0.25)';
  ctx.strokeRect(x, y, w, h);
  const from = Math.max(0, n - 160);
  const span = Math.max(1, n - from - 1);
  const plot = (get, max, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = from; i < n; i += 1) {
      const px = x + ((i - from) / span) * w;
      const py = y + h - clamp01(get(rec.samples[i]) / max) * (h - 4) - 2;
      if (i === from) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };
  plot((p) => p.alt, 900, '#ffd166');
  plot((p) => p.kt, 190, '#7fe3a8');
  ctx.font = '9px system-ui, sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('ALT', x + 3, y + 10);
  ctx.fillStyle = '#7fe3a8';
  ctx.fillText('KT', x + 26, y + 10);
  ctx.restore();
}

export function drawRecorder(ctx, rec, W, H, screen) {
  if (!rec || screen === 'title') return;
  const sc = recorderScore(rec);
  const w = 218;
  const h = screen === 'fly' ? 118 : 196;
  const x = 14;
  const y = H - h - 14;
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillStyle = '#eaf6fc';
  ctx.fillText('FLIGHT RECORDER', x + 10, y + 18);
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillStyle = '#b9d9e8';
  const lines = recorderSummary(rec);
  lines.forEach((line, i) => ctx.fillText(line, x + 10, y + 36 + i * 14));
  if (screen !== 'fly') {
    let yy = y + 36 + lines.length * 14 + 6;
    yy = drawChecklist(ctx, rec, x + 10, yy, 'DEPARTURE', CHECKLIST_TAKEOFF.slice(0, 3), rec.checklist.takeoff);
    drawTrace(ctx, rec, x + 10, y + h - 34, w - 20, 26);
  } else {
    drawTrace(ctx, rec, x + 10, y + h - 30, w - 20, 22);
  }
  ctx.restore();

  if (rec.t < rec.flashUntil && rec.flashText) {
    ctx.save();
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(rec.flashText).width + 34;
    panel(ctx, (W - tw) / 2, 64, tw, 30, 0.78);
    ctx.fillStyle = '#ffb3a7';
    ctx.fillText(rec.flashText, W / 2, 84);
    ctx.restore();
  }
  if (rec.t < rec.chatterUntil && rec.chatterLine && screen === 'fly') {
    ctx.save();
    ctx.font = 'italic 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(234,246,252,0.92)';
    ctx.fillText(`“${rec.chatterLine}”`, W / 2, H - 18);
    ctx.restore();
  }
  return sc;
}

const EVENT_ADVICE = {
  overspeed: 'Ease the throttle back before the dive steepens.',
  lowfast: 'Climb away from the rooftops or slow to circuit speed.',
  bank: 'Roll out earlier; the archipelago rewards smooth turns.',
  pitch: 'Trade pitch for speed in smaller bites.',
  sink: 'Add power and shallow the descent well above the water.',
  stall: 'Lower the nose and let the wing fly again.',
  gear: 'Gear down on downwind, every single time.',
  hull: 'Nurse the airframe home and land gently.',
  fuel: 'Shorten the route and keep a reserve for the go-around.',
  impact: 'Inspect the gear legs before the next departure.',
};

export function recorderDebrief(rec) {
  const sc = recorderScore(rec);
  const rows = [];
  rows.push({ label: 'Flight time', value: fmtClock(rec.t) });
  rows.push({ label: 'Distance flown', value: `${(rec.distanceM / 1000).toFixed(1)} km` });
  rows.push({ label: 'Highest altitude', value: `${Math.round(rec.maxAltM)} m` });
  rows.push({ label: 'Fastest speed', value: `${Math.round(rec.maxSpeedKt)} kt` });
  rows.push({ label: 'Steepest bank', value: `${Math.round(rec.maxBankDeg)} deg` });
  rows.push({ label: 'Worst sink rate', value: `${Math.round(rec.minSinkFpm)} fpm` });
  rows.push({ label: 'Recorder samples', value: String(rec.samples.length) });
  rows.push({
    label: 'Checklists complete',
    value: `${sc.tkDone + sc.ldDone} of ${CHECKLIST_TAKEOFF.length + CHECKLIST_LANDING.length}`,
  });
  rows.push({ label: 'Exceedances', value: String(rec.events.length) });
  rows.push({ label: 'Clean flying score', value: `${sc.clean}/100` });
  rows.push({ label: 'Recorder grade', value: `${sc.grade} (${sc.total}/100)` });
  const advice = [];
  const seen = new Set();
  for (const ev of rec.events) {
    if (seen.has(ev.key)) continue;
    seen.add(ev.key);
    if (EVENT_ADVICE[ev.key]) advice.push(EVENT_ADVICE[ev.key]);
    if (advice.length >= 3) break;
  }
  if (advice.length === 0) {
    advice.push('A clean sheet: the recorder has nothing to complain about.');
    advice.push('Try a tighter circuit or a heavier crosswind next route.');
  }
  return { rows, advice, score: sc };
}

export function drawDebriefCard(ctx, rec, W, H) {
  const { rows, advice, score } = recorderDebrief(rec);
  const w = 360;
  const h = 64 + rows.length * 17 + advice.length * 15 + 26;
  const x = W - w - 18;
  const y = Math.max(18, (H - h) / 2);
  panel(ctx, x, y, w, h, 0.82);
  ctx.save();
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillStyle = '#eaf6fc';
  ctx.fillText('FLIGHT DEBRIEF', x + 16, y + 26);
  ctx.font = '800 26px system-ui, sans-serif';
  ctx.fillStyle = score.total >= 82 ? '#7fe3a8' : score.total >= 62 ? '#ffd166' : '#ffb3a7';
  ctx.textAlign = 'right';
  ctx.fillText(score.grade, x + w - 16, y + 32);
  ctx.textAlign = 'left';
  ctx.font = '12px system-ui, sans-serif';
  rows.forEach((row, i) => {
    const yy = y + 52 + i * 17;
    ctx.fillStyle = 'rgba(205,228,240,0.78)';
    ctx.fillText(row.label, x + 16, yy);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(row.value, x + w - 16, yy);
    ctx.textAlign = 'left';
  });
  let yy = y + 58 + rows.length * 17;
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillStyle = '#9fd8ef';
  ctx.fillText('RECORDER NOTES', x + 16, yy);
  yy += 16;
  ctx.font = 'italic 11.5px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,252,0.9)';
  for (const line of advice) {
    ctx.fillText(line, x + 16, yy);
    yy += 15;
  }
  ctx.restore();
  return score;
}

export function recorderEventLog(rec, limit = 6) {
  return rec.events.slice(-limit).map((ev) => ({
    at: fmtClock(ev.t),
    label: ev.label,
    detail: ev.detail,
    severity: ev.severity,
    advice: EVENT_ADVICE[ev.key] || '',
  }));
}

export function recorderHealth(rec) {
  const sc = recorderScore(rec);
  if (rec.events.some((ev) => ev.severity >= 3)) return 'review';
  if (sc.total >= 82) return 'excellent';
  if (sc.total >= 62) return 'sound';
  return 'rough';
}
