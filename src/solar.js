// solar.js — solar position from the NOAA Solar Calculator algorithm (Meeus,
// Astronomical Algorithms). Pure, zero-dependency ES module shared between the
// Node test suite and the browser. Accuracy is ~0.01 deg for dates within a few
// centuries of J2000, which is far finer than the horizon resolution any site
// survey provides, so the shading geometry built on top of this is exact for
// practical purposes.
//
// Angle convention used throughout the app:
//   elevation (altitude): degrees above the true horizon, negative below.
//   azimuth: degrees clockwise from true north. N=0, E=90, S=180, W=270.

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

const sin = (d) => Math.sin(d * DEG);
const cos = (d) => Math.cos(d * DEG);
const tan = (d) => Math.tan(d * DEG);
const asin = (x) => Math.asin(x) * RAD;
const acos = (x) => Math.acos(x) * RAD;
const mod360 = (d) => ((d % 360) + 360) % 360;

// ---- Julian date helpers -------------------------------------------------

// Julian Day for a UTC calendar moment. Uses the standard Fliegel-Van Flandern
// style civil-calendar conversion (Gregorian).
export function julianDay(year, month, day, hourUTC = 0, minute = 0, second = 0) {
  if (month <= 2) {
    year -= 1;
    month += 12;
  }
  const A = Math.floor(year / 100);
  const B = 2 - A + Math.floor(A / 4);
  const dayFrac = (hourUTC + minute / 60 + second / 3600) / 24;
  return (
    Math.floor(365.25 * (year + 4716)) +
    Math.floor(30.6001 * (month + 1)) +
    day +
    dayFrac +
    B -
    1524.5
  );
}

// Convert a JS Date (interpreted in UTC) to Julian Day.
export function julianDayFromDate(date) {
  return julianDay(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds()
  );
}

export function julianCentury(jd) {
  return (jd - 2451545.0) / 36525.0;
}

// ---- Core sun ephemeris (functions of Julian century T) ------------------

export function geomMeanLongSun(T) {
  return mod360(280.46646 + T * (36000.76983 + T * 0.0003032));
}

export function geomMeanAnomalySun(T) {
  return 357.52911 + T * (35999.05029 - 0.0001537 * T);
}

export function eccentricityEarthOrbit(T) {
  return 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
}

export function sunEqOfCenter(T) {
  const M = geomMeanAnomalySun(T);
  return (
    sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    sin(2 * M) * (0.019993 - 0.000101 * T) +
    sin(3 * M) * 0.000289
  );
}

export function sunTrueLong(T) {
  return geomMeanLongSun(T) + sunEqOfCenter(T);
}

export function sunApparentLong(T) {
  return sunTrueLong(T) - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * T);
}

export function meanObliquityOfEcliptic(T) {
  const seconds = 21.448 - T * (46.815 + T * (0.00059 - T * 0.001813));
  return 23.0 + (26.0 + seconds / 60.0) / 60.0;
}

export function obliquityCorrection(T) {
  return meanObliquityOfEcliptic(T) + 0.00256 * cos(125.04 - 1934.136 * T);
}

// Solar declination in degrees.
export function sunDeclination(T) {
  const e = obliquityCorrection(T);
  const lambda = sunApparentLong(T);
  return asin(sin(e) * sin(lambda));
}

// Equation of time in minutes (apparent minus mean solar time).
export function equationOfTime(T) {
  const e = obliquityCorrection(T);
  const L0 = geomMeanLongSun(T);
  const M = geomMeanAnomalySun(T);
  const ecc = eccentricityEarthOrbit(T);
  let y = tan(e / 2);
  y *= y;
  const Etime =
    y * sin(2 * L0) -
    2 * ecc * sin(M) +
    4 * ecc * y * sin(M) * cos(2 * L0) -
    0.5 * y * y * sin(4 * L0) -
    1.25 * ecc * ecc * sin(2 * M);
  return RAD * Etime * 4; // radians -> degrees -> minutes (4 min per degree)
}

// ---- Topocentric position ------------------------------------------------

// Given a JD, observer latitude/longitude (deg, east positive) and the local
// clock offset (timezone hours, east positive) plus minutes-past-local-midnight,
// returns { elevation, azimuth, declination, hourAngle, eqTime }.
//
// `minutesLocal` is minutes since local civil midnight (0..1440). The JD passed
// in only needs to identify the calendar day at 0h UTC; the time-of-day is taken
// from minutesLocal so callers can sweep a day cheaply without rebuilding JDs.
export function sunPosition(jd0hUTC, latitude, longitude, tzHours, minutesLocal, refract = true) {
  // Julian century at the instant in question (use mean over the day; the
  // ephemeris terms vary negligibly within a day at our precision).
  const jd = jd0hUTC + (minutesLocal - tzHours * 60) / 1440;
  const T = julianCentury(jd);

  const decl = sunDeclination(T);
  const eqTime = equationOfTime(T);

  // True solar time (minutes). longitude east positive; tz east positive.
  const trueSolarTime = mod360r(minutesLocal + eqTime + 4 * longitude - 60 * tzHours, 1440);
  let hourAngle = trueSolarTime / 4 - 180; // degrees; 0 at solar noon
  if (hourAngle < -180) hourAngle += 360;

  const cosZenith =
    sin(latitude) * sin(decl) + cos(latitude) * cos(decl) * cos(hourAngle);
  const zenith = acos(Math.min(1, Math.max(-1, cosZenith)));
  let elevation = 90 - zenith;

  // Atmospheric refraction (Saemundsson / NOAA approximation), only meaningful
  // near the horizon. Optional so the test suite can check geometric angles.
  if (refract) elevation += refractionCorrection(elevation);

  // Azimuth, clockwise from north.
  let azimuth;
  const denom = cos(latitude) * sin(zenith);
  if (Math.abs(denom) > 1e-9) {
    let az = acos(
      Math.min(1, Math.max(-1, (sin(latitude) * cos(zenith) - sin(decl)) / denom))
    );
    azimuth = hourAngle > 0 ? mod360(az + 180) : mod360(540 - az);
  } else {
    azimuth = latitude > 0 ? 180 : 0; // sun directly overhead/under: degenerate
  }

  return { elevation, azimuth, declination: decl, hourAngle, eqTime };
}

function mod360r(v, m) {
  return ((v % m) + m) % m;
}

// Atmospheric refraction in degrees added to a geometric elevation `el` (deg).
export function refractionCorrection(el) {
  if (el > 85) return 0;
  const te = tan(el);
  let corr;
  if (el > 5) {
    corr = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
  } else if (el > -0.575) {
    corr = 1735 + el * (-518.2 + el * (103.4 + el * (-12.79 + el * 0.711)));
  } else {
    corr = -20.774 / te;
  }
  return corr / 3600; // arc-seconds -> degrees
}

// ---- Day events ----------------------------------------------------------

// Hour angle (deg) of sunrise/sunset for a given declination + latitude, using
// the standard -0.833 deg geometric+refraction sunrise altitude. Returns null
// for polar day/night (sun never crosses the horizon that day).
export function sunriseHourAngle(latitude, declination, horizonAltitude = -0.833) {
  const cosH =
    (sin(horizonAltitude) - sin(latitude) * sin(declination)) /
    (cos(latitude) * cos(declination));
  if (cosH > 1) return null; // sun never rises
  if (cosH < -1) return null; // sun never sets (signal with separate flag)
  return acos(cosH);
}

// Daylight length in hours for a day (declination) at a latitude.
export function dayLengthHours(latitude, declination) {
  const H = sunriseHourAngle(latitude, declination);
  if (H === null) {
    // polar: decide day or night
    const cosH =
      (sin(-0.833) - sin(latitude) * sin(declination)) /
      (cos(latitude) * cos(declination));
    return cosH < -1 ? 24 : 0;
  }
  return (2 * H) / 15; // degrees of half-day -> hours (15 deg per hour, x2)
}

// Convenience: Julian century for the noon of a given calendar day (used by the
// access engine to get one declination/eqTime per representative day).
export function centuryForDay(year, month, day) {
  return julianCentury(julianDay(year, month, day, 12));
}
