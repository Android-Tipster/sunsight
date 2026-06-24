# SunSight

**The digital solar pathfinder.** Trace your site's horizon on a sun-path chart
and see exactly how much sun a roof, solar panel, or garden bed gets every month
— free, in your browser, with nothing uploaded.

**Live:** https://android-tipster.github.io/sunsight/

![SunSight sun-path chart](docs/img/cover.jpeg)

## What it does

Off-grid and rooftop solar lives or dies on **shading**. A single tree or a
neighbour's wall can erase a winter's worth of sun hours and wreck an array's
sizing. The traditional fix is a **$300 Solar Pathfinder** dome you trace by hand,
or login-walled installer software.

SunSight does that workflow for free:

1. Pick your location (or use the browser's geolocation).
2. **Click the sun-path chart to drop horizon points** — trees, buildings, hills.
   Drag to shape your skyline; it re-solves live.
3. Read your **annual solar access %**, **peak sun hours per month**, and the
   best/worst month. Tilt and aim a panel to size a fixed array.

The sun arcs turn **red exactly where your obstruction blocks the sun**, so you
can see which months and hours you lose at a glance.

## Why you can trust the numbers

The solar-position core is the **NOAA / Meeus** algorithm. A **52-assertion test
suite** verifies it against closed-form astronomy — solstice/equinox
declinations, the equation of time, solar-noon elevation, due-east equinox
sunrise, day length, polar day/night — plus the access engine's physical limits
and monotonicity.

```
node test/run.mjs   # -> 52 passed, 0 failed
```

The **geometry is exact**. Irradiance magnitude uses a transparent clear-sky
model (Meinel beam + isotropic diffuse), so the figures isolate **shading** from
weather. Apply your regional clear-sky/cloud factor for delivered energy. This is
stated in-app and in the exported report — it never over-promises.

## Free vs Pro

| | Free | Pro ($19 one-time) |
|---|---|---|
| Sun-path chart + draw horizon | ✓ | ✓ |
| Annual access % + monthly chart | ✓ | ✓ |
| Horizon points | up to 8 | unlimited |
| Off-grid array sizing (worst-month) | — | ✓ |
| Month-by-month table + report export | — | ✓ |
| Save / reopen sites | — | ✓ |

Pro keys validate **offline** — no account, no server, no tracking.

## Tech

Pure, zero-dependency ES modules shared between the Node test suite and the
browser:

- `src/solar.js` — NOAA/Meeus solar position, declination, equation of time,
  refraction, sunrise/sunset, day length.
- `src/access.js` — horizon interpolation, Kasten-Young air mass, clear-sky
  irradiance, plane-of-array projection, and the year/day solar-access
  integration.
- `src/sunchart.js` — sun-path day-arc and solar-hour-line geometry.
- `src/license.js` — offline FNV-1a Crockford-base32 Pro keys (typo tolerant).
- `src/report.js` — plain-text site assessment export.
- `src/app.js` — the interactive SVG instrument (draw, drag, live solve, Pro gate).
- `build.mjs` — inlines everything into one self-contained `docs/index.html`
  that runs over `file://`.

```
node test/run.mjs   # run the test suite
node build.mjs      # build docs/index.html
```

Everything runs client-side. Your location and obstructions never leave the
device.

## License

Source provided for transparency. The Pro key scheme is a soft offline gate, not
DRM; it exists to keep the tool sustainable, not to fight a determined user.
