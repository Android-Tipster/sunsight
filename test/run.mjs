// Test suite for SunSight. Verifies the solar-position core against textbook
// astronomy (declinations, equation of time, noon elevations, sunrise azimuth,
// day length, polar cases), the irradiance + access engine against physical
// limits and monotonicity, and the offline license round-trip + typo tolerance.
//
// Run: node test/run.mjs

import {
  centuryForDay,
  sunDeclination,
  equationOfTime,
  julianDay,
  sunPosition,
  refractionCorrection,
  dayLengthHours,
} from '../src/solar.js';
import { posFromHourAngle, azimuthBand } from '../src/sunchart.js';
import {
  horizonAt,
  airMass,
  directNormal,
  poaComponents,
  analyzeYear,
  recommendArrayWatts,
} from '../src/access.js';
import { mintKey, validateKey, normalize } from '../src/license.js';

let pass = 0;
let fail = 0;
const fails = [];

function ok(cond, msg) {
  if (cond) pass++;
  else {
    fail++;
    fails.push(msg);
  }
}
function near(a, b, tol, msg) {
  ok(Math.abs(a - b) <= tol, `${msg} (got ${a}, want ${b} +-${tol})`);
}

// ---------------------------------------------------------------------------
// Solar position: declination at solstices + equinox
// ---------------------------------------------------------------------------
near(sunDeclination(centuryForDay(2025, 6, 21)), 23.44, 0.15, 'Jun solstice declination ~ +23.44');
near(sunDeclination(centuryForDay(2025, 12, 21)), -23.44, 0.2, 'Dec solstice declination ~ -23.44');
near(sunDeclination(centuryForDay(2025, 3, 20)), 0, 0.6, 'Mar equinox declination ~ 0');
near(sunDeclination(centuryForDay(2025, 9, 23)), 0, 0.6, 'Sep equinox declination ~ 0');

// ---------------------------------------------------------------------------
// Equation of time: sign + rough magnitude at the two well-known extremes
// ---------------------------------------------------------------------------
{
  const eNov = equationOfTime(centuryForDay(2025, 11, 3));
  ok(eNov > 14 && eNov < 17, `EoT early Nov ~ +16 min (got ${eNov.toFixed(2)})`);
  const eFeb = equationOfTime(centuryForDay(2025, 2, 11));
  ok(eFeb < -12 && eFeb > -16, `EoT mid Feb ~ -14 min (got ${eFeb.toFixed(2)})`);
  // bounded across the year
  let maxAbs = 0;
  for (let m = 1; m <= 12; m++) {
    const e = Math.abs(equationOfTime(centuryForDay(2025, m, 15)));
    if (e > maxAbs) maxAbs = e;
  }
  ok(maxAbs < 17, `|EoT| stays under 17 min all year (max ${maxAbs.toFixed(2)})`);
}

// ---------------------------------------------------------------------------
// Solar noon elevation = 90 - |lat - decl| (geometric, via hour-angle helper)
// ---------------------------------------------------------------------------
near(posFromHourAngle(40, 0, 0).el, 50, 0.05, 'Equinox noon elevation at lat 40 = 50');
near(posFromHourAngle(0, 23.44, 0).el, 66.56, 0.05, 'Solstice noon at equator = 66.56');
near(posFromHourAngle(51.5, 23.44, 0).el, 61.94, 0.05, 'London summer-solstice noon = 61.94');
// sun directly overhead at Tropic of Cancer on June solstice
near(posFromHourAngle(23.44, 23.44, 0).el, 90, 0.05, 'Sun overhead at Tropic of Cancer, Jun solstice');

// ---------------------------------------------------------------------------
// Equinox sunrise is due east (azimuth 90); symmetry of morning/afternoon az
// ---------------------------------------------------------------------------
near(posFromHourAngle(40, 0, -90).az, 90, 0.5, 'Equinox sunrise azimuth = due east (90)');
{
  const am = posFromHourAngle(40, 10, -45).az;
  const pm = posFromHourAngle(40, 10, 45).az;
  near(am + pm, 360, 0.2, 'Morning + afternoon azimuth symmetric about south');
}

// ---------------------------------------------------------------------------
// Day length: ~12h at equinox everywhere; polar day/night
// ---------------------------------------------------------------------------
near(dayLengthHours(40, 0), 12, 0.25, 'Equinox day length at lat 40 ~ 12h');
near(dayLengthHours(0, 23.44), 12, 0.25, 'Equator day length at solstice ~ 12h');
ok(dayLengthHours(80, 23.44) === 24, 'Polar day at lat 80, summer solstice = 24h');
ok(dayLengthHours(80, -23.44) === 0, 'Polar night at lat 80, winter solstice = 0h');

// ---------------------------------------------------------------------------
// Atmospheric refraction near the horizon and high up
// ---------------------------------------------------------------------------
{
  const r0 = refractionCorrection(0);
  ok(r0 > 0.4 && r0 < 0.7, `Horizon refraction ~ 0.5 deg (got ${r0.toFixed(3)})`);
  ok(refractionCorrection(45) < 0.02, 'Refraction high in the sky is tiny');
}

// ---------------------------------------------------------------------------
// Full end-to-end position (JD -> EoT -> hour angle -> refraction)
// Equator on the equinox at local noon: sun very near zenith.
// ---------------------------------------------------------------------------
{
  const jd0 = julianDay(2025, 3, 20, 0);
  const pos = sunPosition(jd0, 0, 0, 0, 12 * 60, true);
  ok(pos.elevation > 87, `Equator equinox local noon elevation > 87 (got ${pos.elevation.toFixed(2)})`);
}

// ---------------------------------------------------------------------------
// Horizon interpolation
// ---------------------------------------------------------------------------
near(horizonAt([{ az: 90, el: 10 }, { az: 180, el: 20 }], 135), 15, 0.01, 'Horizon interpolates midpoint');
near(horizonAt([{ az: 350, el: 10 }, { az: 10, el: 30 }], 0), 20, 0.5, 'Horizon interpolates across the 0/360 wrap');
ok(horizonAt([], 123) === 0, 'Empty profile = clear horizon (0)');

// ---------------------------------------------------------------------------
// Irradiance model: air mass, DNI, POA limits
// ---------------------------------------------------------------------------
near(airMass(90), 1, 0.02, 'Air mass at zenith = 1');
near(airMass(30), 2, 0.1, 'Air mass at 30 deg ~ 2');
{
  const dni90 = directNormal(90);
  ok(dni90 > 900 && dni90 < 1000, `Clear-sky DNI at zenith ~ 950 W/m2 (got ${dni90.toFixed(0)})`);
  ok(directNormal(0) === 0, 'DNI at/below horizon = 0');
  // horizontal surface: beam component == DNI*sin(el)
  const c = poaComponents(45, 180, 0, 180);
  near(c.beam, directNormal(45) * Math.sin(45 * Math.PI / 180), 0.5, 'Horizontal beam = DNI*sin(elevation)');
  ok(c.ground === 0, 'Horizontal surface has no ground-reflected component');
}

// ---------------------------------------------------------------------------
// Access engine: limits + monotonicity + physical range
// ---------------------------------------------------------------------------
const site = { latitude: 40, longitude: -105, tzHours: -7, tilt: 0, surfAz: 180 };

{
  const clear = analyzeYear({ ...site, profile: [] });
  near(clear.annualAccess, 100, 0.001, 'Clear horizon -> 100% solar access');
  ok(clear.annualPshActual > 4 && clear.annualPshActual < 9,
    `Unobstructed lat-40 horizontal clear-sky PSH in 4..9 (got ${clear.annualPshActual.toFixed(2)})`);
}

{
  // full hemispherical wall: beam always blocked, only diffuse retained
  const wall = analyzeYear({ ...site, profile: [{ az: 0, el: 90 }, { az: 359.9, el: 90 }] });
  ok(wall.annualAccess > 0 && wall.annualAccess < 40,
    `Full sky wall leaves only diffuse, access in 0..40% (got ${wall.annualAccess.toFixed(1)})`);
  let beamHours = 0;
  for (const mo of wall.months) beamHours += mo.beamHoursActual;
  ok(beamHours === 0, 'Full sky wall: zero direct-beam hours retained');
}

{
  // a narrow due-north obstruction is irrelevant to a northern-hemisphere site
  const north = analyzeYear({ ...site, profile: [{ az: 0, el: 90 }, { az: 45, el: 0 }, { az: 315, el: 0 }] });
  ok(north.annualAccess > 98, `Due-north wall barely affects N-hemisphere access (got ${north.annualAccess.toFixed(2)})`);
}

{
  // monotonic: raising the horizon never increases retained resource
  const low = analyzeYear({ ...site, profile: [{ az: 0, el: 10 }, { az: 359.9, el: 10 }] });
  const high = analyzeYear({ ...site, profile: [{ az: 0, el: 30 }, { az: 359.9, el: 30 }] });
  const clear = analyzeYear({ ...site, profile: [] });
  ok(high.annualPshActual <= low.annualPshActual + 1e-9 &&
     low.annualPshActual <= clear.annualPshActual + 1e-9,
    'Higher horizon -> monotonically lower retained PSH');
  ok(high.annualAccess < low.annualAccess, 'Higher uniform horizon -> lower access %');
}

// ---------------------------------------------------------------------------
// Sizing helper + chart framing
// ---------------------------------------------------------------------------
near(recommendArrayWatts(1000, 5, 0.75), 266.67, 0.1, 'Array sizing: 1000Wh / (5 PSH * 0.75) = 266.7W');
{
  const band = azimuthBand(40);
  ok(band.min < 90 && band.max > 270, 'Lat-40 azimuth band spans the southern sky');
  ok(band.min >= 0 && band.max <= 360, 'Azimuth band stays within 0..360');
}

// ---------------------------------------------------------------------------
// Offline license: round-trip, rejection, typo tolerance
// ---------------------------------------------------------------------------
{
  for (let s = 1; s <= 8; s++) {
    const k = mintKey(s * 12345 + 7);
    ok(validateKey(k), `Minted key #${s} validates: ${k}`);
  }
  ok(!validateKey('SUNSIGHT-AAAA-AAAA-AAAA'), 'Garbage key rejected');
  ok(!validateKey('NOPE-1234-5678-9ABC'), 'Wrong prefix rejected');
  ok(!validateKey('SUNSIGHT-AAAA-AAAA'), 'Too-short key rejected');
  // typo tolerance: swap O<->0 and I/L<->1 in a valid key, must still validate
  const k = mintKey(999);
  const typo = k.replace(/0/g, 'O').replace(/1/g, 'I');
  ok(validateKey(typo), `O/0 + I/1 typo'd key still validates (${typo})`);
  ok(normalize('SUNSIGHT-O0I1-L1OO-0000') === normalize('SUNSIGHT-0011-1100-0000'),
    'normalize collapses O/0 and I/L/1');
}

// ---------------------------------------------------------------------------
console.log(`\nSunSight test suite: ${pass} passed, ${fail} failed.`);
if (fail) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  x ' + f);
  process.exit(1);
} else {
  console.log('All assertions passed.');
}
