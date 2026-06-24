// sunchart.js — geometry for the cartesian sun-path diagram.
//
// Produces, in {az, el} coordinates (azimuth clockwise from north, elevation
// degrees), the day-arc polylines (one per representative day) and the
// solar-hour lines that cross them. The app maps {az, el} to SVG pixels. The
// chart is the readable, click-on-it surface where a user traces their horizon.

import { DEG, centuryForDay, sunDeclination } from './solar.js';

const sin = (d) => Math.sin(d * DEG);
const cos = (d) => Math.cos(d * DEG);
const RADd = 180 / Math.PI;

// Geometric sun position from declination + hour angle (solar time), latitude.
// Hour angle H deg: 0 = solar noon, negative = morning, positive = afternoon.
export function posFromHourAngle(latitude, declination, H) {
  const cosZ = sin(latitude) * sin(declination) + cos(latitude) * cos(declination) * cos(H);
  const z = Math.acos(Math.min(1, Math.max(-1, cosZ))) * RADd;
  const elevation = 90 - z;
  let azimuth;
  const denom = cos(latitude) * sin(z);
  if (Math.abs(denom) > 1e-9) {
    const a = Math.acos(Math.min(1, Math.max(-1, (sin(latitude) * cos(z) - sin(declination)) / denom))) * RADd;
    azimuth = H > 0 ? (a + 180) % 360 : (540 - a) % 360;
  } else {
    azimuth = latitude > 0 ? 180 : 0;
  }
  return { az: azimuth, el: elevation };
}

// Representative day declinations. The 21st of each month, labelled, with
// solstices/equinoxes flagged for emphasis in the renderer.
const CHART_DAYS = [
  { m: 6, d: 21, label: 'Jun 21', key: true }, // summer solstice (N)
  { m: 5, d: 21, label: 'May/Jul' },
  { m: 4, d: 20, label: 'Apr/Aug' },
  { m: 3, d: 20, label: 'Mar/Sep (equinox)', key: true },
  { m: 2, d: 20, label: 'Feb/Oct' },
  { m: 1, d: 21, label: 'Jan/Nov' },
  { m: 12, d: 21, label: 'Dec 21', key: true }, // winter solstice (N)
];

// Build the day-arc polylines. Each arc is sampled across daylight (elevation>0)
// in fine hour-angle steps. Returns [{ label, key, points:[{az,el}...] }].
export function dayArcs(latitude, stepDeg = 1) {
  const arcs = [];
  for (const cd of CHART_DAYS) {
    const decl = sunDeclination(centuryForDay(2025, cd.m, cd.d));
    const points = [];
    for (let H = -180; H <= 180; H += stepDeg) {
      const p = posFromHourAngle(latitude, decl, H);
      if (p.el >= 0) points.push(p);
    }
    if (points.length) arcs.push({ label: cd.label, key: !!cd.key, decl, points });
  }
  return arcs;
}

// Build solar-hour lines. For each whole solar hour, connect the sun position
// across the full declination range (-23.44..+23.44). Returns
// [{ hour, points:[{az,el}...] }] for hours where any point is above horizon.
export function hourLines(latitude) {
  const lines = [];
  for (let hour = 4; hour <= 20; hour++) {
    const H = (hour - 12) * 15; // solar-time hour angle
    const points = [];
    for (let decl = 23.44; decl >= -23.44; decl -= 0.5) {
      const p = posFromHourAngle(latitude, decl, H);
      if (p.el >= 0) points.push(p);
    }
    if (points.length >= 2) lines.push({ hour, points });
  }
  return lines;
}

// The azimuth band the sun actually occupies at this latitude across the year,
// used to auto-frame the chart so the arcs fill the view. Returns {min,max} in
// degrees; falls back to a sensible window if the sun circles (high latitude).
export function azimuthBand(latitude) {
  const arcs = dayArcs(latitude, 2);
  let min = 360;
  let max = 0;
  for (const arc of arcs) {
    for (const p of arc.points) {
      if (p.az < min) min = p.az;
      if (p.az > max) max = p.az;
    }
  }
  // Pad and clamp. If band is degenerate, show the southern half.
  if (max - min < 30 || min >= max) return { min: 45, max: 315 };
  return { min: Math.max(0, min - 10), max: Math.min(360, max + 10) };
}
