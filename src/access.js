// access.js — solar access + peak-sun-hour integration.
//
// Given a site (latitude, longitude, timezone), a chosen collector surface
// (tilt + azimuth, or horizontal), and a horizon obstruction profile (the
// skyline of trees / buildings / terrain the way a Solar Pathfinder dome traces
// it), this sweeps the sun across representative days of the year and integrates
// the clear-sky irradiance reaching the surface, separating the resource that is
// retained from the resource lost to shading.
//
// The geometry (where the sun is, and whether an obstruction blocks it) is
// exact. The irradiance magnitude is a transparent clear-sky model (Meinel beam
// + isotropic diffuse), so the numbers represent the *geometric* solar resource
// before local weather. This is exactly the Solar Pathfinder's domain: it
// measures shading, not cloud cover. Weather derate is applied separately by the
// user with a regional clear-sky factor.

import {
  DEG,
  centuryForDay,
  sunDeclination,
  equationOfTime,
  julianDay,
  julianCentury,
} from './solar.js';

const sin = (d) => Math.sin(d * DEG);
const cos = (d) => Math.cos(d * DEG);

export const SOLAR_CONSTANT = 1361; // W/m^2
export const GROUND_ALBEDO = 0.2;

// Klein "recommended average day" of each month: the day whose declination is
// closest to the monthly mean, so one representative day stands in for the month
// with minimal bias. [month] -> day-of-month.
export const REP_DAYS = [
  { m: 1, d: 17, name: 'Jan', days: 31 },
  { m: 2, d: 16, name: 'Feb', days: 28 },
  { m: 3, d: 16, name: 'Mar', days: 31 },
  { m: 4, d: 15, name: 'Apr', days: 30 },
  { m: 5, d: 15, name: 'May', days: 31 },
  { m: 6, d: 11, name: 'Jun', days: 30 },
  { m: 7, d: 17, name: 'Jul', days: 31 },
  { m: 8, d: 16, name: 'Aug', days: 31 },
  { m: 9, d: 15, name: 'Sep', days: 30 },
  { m: 10, d: 15, name: 'Oct', days: 31 },
  { m: 11, d: 14, name: 'Nov', days: 30 },
  { m: 12, d: 10, name: 'Dec', days: 31 },
];

// ---- Horizon profile -----------------------------------------------------

// A horizon profile is an array of { az, el } points (azimuth 0..360 clockwise
// from north, elevation degrees). Interpolated linearly around the circle.
// Empty / undefined profile means a clear horizon (el = 0 everywhere).
export function horizonAt(profile, azimuth) {
  if (!profile || profile.length === 0) return 0;
  const pts = [...profile].sort((a, b) => a.az - b.az);
  const az = ((azimuth % 360) + 360) % 360;
  // find bracketing points with wraparound
  let lo = pts[pts.length - 1];
  let hi = pts[0];
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].az <= az) lo = pts[i];
    if (pts[i].az >= az) {
      hi = pts[i];
      break;
    }
  }
  let aLo = lo.az;
  let aHi = hi.az;
  if (aHi < aLo) aHi += 360; // wrap
  let target = az;
  if (target < aLo) target += 360;
  const span = aHi - aLo;
  if (span === 0) return lo.el;
  const t = (target - aLo) / span;
  return lo.el + t * (hi.el - lo.el);
}

// ---- Sun + surface vectors (ENU: x=east, y=north, z=up) -------------------

export function sunVector(elevation, azimuth) {
  const ce = cos(elevation);
  return {
    x: ce * sin(azimuth),
    y: ce * cos(azimuth),
    z: sin(elevation),
  };
}

// Surface normal for a plane tilted `tilt` deg from horizontal, facing azimuth
// `surfAz` (clockwise from north). tilt 0 = horizontal facing straight up.
export function surfaceNormal(tilt, surfAz) {
  return {
    x: sin(tilt) * sin(surfAz),
    y: sin(tilt) * cos(surfAz),
    z: cos(tilt),
  };
}

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

// ---- Clear-sky irradiance ------------------------------------------------

// Kasten-Young relative air mass for a geometric solar elevation (deg).
export function airMass(elevation) {
  if (elevation <= 0) return Infinity;
  return 1 / (sin(elevation) + 0.50572 * Math.pow(elevation + 6.07995, -1.6364));
}

// Clear-sky beam (direct normal) irradiance, W/m^2. Meinel transmittance model.
export function directNormal(elevation) {
  if (elevation <= 0) return 0;
  const am = airMass(elevation);
  return SOLAR_CONSTANT * Math.pow(0.7, Math.pow(am, 0.678));
}

// Plane-of-array irradiance components for one instant.
// Returns { beam, diffuse, ground } in W/m^2 for the chosen surface.
export function poaComponents(elevation, azimuth, tilt, surfAz) {
  if (elevation <= 0) return { beam: 0, diffuse: 0, ground: 0 };
  const dni = directNormal(elevation);
  const ghiDiffuse = 0.1 * dni; // clear-sky diffuse on horizontal ~10% of DNI
  const ghiBeam = dni * sin(elevation);
  const ghi = ghiBeam + ghiDiffuse;

  const cosInc = Math.max(0, dot(sunVector(elevation, azimuth), surfaceNormal(tilt, surfAz)));
  const beam = dni * cosInc;
  const diffuse = ghiDiffuse * (1 + cos(tilt)) / 2; // isotropic sky
  const ground = GROUND_ALBEDO * ghi * (1 - cos(tilt)) / 2;
  return { beam, diffuse, ground };
}

// ---- Day + year integration ----------------------------------------------

// Integrate one representative day. Returns kWh/m^2 (= peak sun hours) for the
// clear case (no user obstruction) and the actual case (beam removed whenever
// the sun sits behind the horizon profile). Also returns direct-beam sun hours.
export function analyzeDay(opts) {
  const {
    latitude,
    longitude,
    tzHours,
    tilt = 0,
    surfAz = 180,
    profile = [],
    year = 2025,
    month,
    day,
    stepMin = 5,
  } = opts;

  const jd0 = julianDay(year, month, day, 0); // 0h UTC of that calendar day
  let pshClear = 0;
  let pshActual = 0;
  let beamHoursClear = 0;
  let beamHoursActual = 0;
  const dtHours = stepMin / 60;

  for (let minutes = 0; minutes <= 1440; minutes += stepMin) {
    const pos = sunPosGeom(jd0, latitude, longitude, tzHours, minutes);
    if (pos.elevation <= 0) continue; // sun below true horizon

    const c = poaComponents(pos.elevation, pos.azimuth, tilt, surfAz);
    const clearPOA = c.beam + c.diffuse + c.ground;

    const blocked = pos.elevation < horizonAt(profile, pos.azimuth);
    const actualPOA = blocked ? c.diffuse + c.ground : clearPOA;

    pshClear += clearPOA * dtHours;
    pshActual += actualPOA * dtHours;
    if (c.beam > 0) {
      beamHoursClear += dtHours;
      if (!blocked) beamHoursActual += dtHours;
    }
  }
  return {
    pshClear: pshClear / 1000,
    pshActual: pshActual / 1000,
    beamHoursClear,
    beamHoursActual,
  };
}

// Lightweight geometric sun position (no refraction) for the integration loop.
// Mirrors solar.js sunPosition but inlined here so the hot loop avoids the
// optional refraction branch and stays fast for live drag recompute.
function sunPosGeom(jd0hUTC, latitude, longitude, tzHours, minutesLocal) {
  const jd = jd0hUTC + (minutesLocal - tzHours * 60) / 1440;
  const T = julianCentury(jd);
  const decl = sunDeclination(T);
  const eqTime = equationOfTime(T);
  const tst = (((minutesLocal + eqTime + 4 * longitude - 60 * tzHours) % 1440) + 1440) % 1440;
  let H = tst / 4 - 180;
  if (H < -180) H += 360;
  const cosZ = sin(latitude) * sin(decl) + cos(latitude) * cos(decl) * cos(H);
  const z = Math.acos(Math.min(1, Math.max(-1, cosZ))) / DEG;
  const elevation = 90 - z;
  let azimuth;
  const denom = cos(latitude) * sin(z);
  if (Math.abs(denom) > 1e-9) {
    const a = Math.acos(Math.min(1, Math.max(-1, (sin(latitude) * cos(z) - sin(decl)) / denom))) / DEG;
    azimuth = H > 0 ? (a + 180) % 360 : (540 - a) % 360;
  } else {
    azimuth = latitude > 0 ? 180 : 0;
  }
  return { elevation, azimuth };
}

// Full-year analysis over the 12 representative days. Returns annual totals and
// per-month breakdown. PSH values are daily averages (kWh/m^2/day).
export function analyzeYear(opts) {
  const months = [];
  let annClearWeighted = 0;
  let annActualWeighted = 0;
  let totalDays = 0;

  for (const rd of REP_DAYS) {
    const day = analyzeDay({ ...opts, month: rd.m, day: rd.d });
    const accessPct = day.pshClear > 0 ? (day.pshActual / day.pshClear) * 100 : 0;
    months.push({
      name: rd.name,
      pshClear: day.pshClear,
      pshActual: day.pshActual,
      accessPct,
      beamHoursClear: day.beamHoursClear,
      beamHoursActual: day.beamHoursActual,
      days: rd.days,
    });
    annClearWeighted += day.pshClear * rd.days;
    annActualWeighted += day.pshActual * rd.days;
    totalDays += rd.days;
  }

  const annualPshClear = annClearWeighted / totalDays;
  const annualPshActual = annActualWeighted / totalDays;
  const annualAccess = annualPshClear > 0 ? (annualPshActual / annualPshClear) * 100 : 0;

  const sorted = [...months].sort((a, b) => a.pshActual - b.pshActual);
  return {
    annualPshClear,
    annualPshActual,
    annualAccess,
    annualLossPct: 100 - annualAccess,
    months,
    worstMonth: sorted[0],
    bestMonth: sorted[sorted.length - 1],
  };
}

// Translate an annual PSH-actual into a recommended array size for a target
// daily energy need (Wh/day), applying a system derate. Pure helper for the
// off-grid sizing readout.
export function recommendArrayWatts(dailyWh, pshActual, derate = 0.75) {
  if (pshActual <= 0) return Infinity;
  return dailyWh / (pshActual * derate);
}
