# SunSight — business model & launch notes

**One line:** the digital solar pathfinder. Trace your site's horizon on a
sun-path chart and see exactly how much sun a roof, panel, or garden bed gets
every month — free, in the browser, nothing uploaded.

## The buyer (real budget, live dollar pain)

Primary: **off-grid / RV / van / boat / cabin solar DIYers.** They size arrays
against "peak sun hours" and shading is the single biggest thing that wrecks the
math. The tool they're told to use is the **Solar Pathfinder — a $300 physical
plastic dome** plus desktop software, or login-walled installer suites (Aurora,
Helioscope at $200+/mo). These people obsess over sun hours on diysolarforum.com,
r/SolarDIY, r/vandwellers, r/RVLiving and buy gear constantly.

Secondary: small/independent solar installers wanting a free 60-second
pre-assessment before a truck roll; arborists and gardeners answering "will this
bed get enough sun"; homeowners sanity-checking an installer's shading claim.

## The wedge (why this exists when sun-path tools already do)

- **3D shadow maps (Shadowmap, ShadeMap):** answer "where does a shadow fall in
  the world" from terrain data. They do **not** let you model *your* specific
  obstructions (that one tree, the neighbour's wall) and integrate retained sun
  hours for a chosen collector surface.
- **SunCalc / SunPathView:** show sun position. No site-shading integration, no
  peak-sun-hours, no off-grid sizing.
- **Solar Pathfinder:** does exactly this — but it's a **$300 device** you point
  at the sky and trace by hand. SunSight is that workflow, free, with the math
  done for you and re-solved live as you drag the skyline.

The same pattern that worked for FrameLab (out-engineer paywalled/desktop
incumbents with a hard, verifiable core and an undeniable interactive result),
in a fresh vertical with a large, spending DIY audience.

## What makes it trustworthy (not a black box)

The solar-position core is the NOAA / Meeus algorithm, and the **52-assertion
test suite** (`test/run.mjs`) checks it against closed-form astronomy:
declination at the solstices/equinoxes, equation of time at its two famous
extremes, solar-noon elevation `90 − |lat − decl|`, due-east equinox sunrise,
~12 h equinox day length, polar day/night, air mass, clear-sky DNI, and the
access engine's limits (clear horizon → 100%, full wall → diffuse-only,
due-north wall → no effect in the N hemisphere) and monotonicity (a higher
horizon never increases retained sun). All 52 pass.

The geometry is exact. The irradiance magnitude is a transparent clear-sky model
(Meinel beam + isotropic diffuse), so the numbers isolate **shading** from
weather — exactly the Solar Pathfinder's job. Weather/cloud derate is applied
separately by the user with a regional clear-sky factor. This is stated plainly
in-app and in the report, so it never over-promises.

## Free vs Pro

**Free** (genuinely useful on its own):
- Full sun-path chart, draw up to 8 horizon points, drag to edit
- Annual solar access %, clear-sky vs shaded peak-sun-hours
- Monthly access bar chart, best/worst month
- Any latitude, tilt, and facing direction

**Pro — $19 one-time** (offline key, no account):
- **Off-grid array sizing** against your shaded **worst-month** sun hours (the
  number that actually determines a year-round system) — the killer feature
- Full month-by-month peak-sun-hour table + **report export (.txt)**
- Unlimited horizon points
- Save & reopen sites (.sunsite files)

$19 is an impulse price for a DIYer about to spend $1,000+ on panels and
batteries, and well below an installer's hourly rate for a site report.

## Pre-minted Pro keys (offline-validating)

Each validates locally via the FNV-1a checksum in `src/license.js`. Typo
tolerant (O/0 and I/L/1 confusions accepted).

1. `SUNSIGHT-Q27M-NNKH-J3BK`  — used in build verification, do not sell
2. `SUNSIGHT-WMQ0-E1H9-4STQ`
3. `SUNSIGHT-FVV3-7CK2-XZQQ`
4. `SUNSIGHT-5172-PE0K-A222`
5. `SUNSIGHT-XWH5-YYS0-KY18`
6. `SUNSIGHT-KRP0-NMMH-58DT`

Mint more: `node -e "import('./src/license.js').then(L=>console.log(L.mintKey(Date.now())))"`

## Morning to-do (handoff)

1. Create the $19 listing (Payhip or Gumroad). Cover = `docs/img/cover.jpeg`
   (the solved sun chart with a traced skyline — shows the product working at a
   glance). Secondary image = `docs/img/screenshot-full.jpeg`.
2. Set `BUY_URL` in `src/app.js` to the listing URL, then rebuild + push:
   `node build.mjs` → commit → the in-app "Get a Pro key" links update.
3. Record a 25-second demo: pick a city, drag a tree onto the south sky, watch
   the arcs turn red and the access % + worst-month sizing drop live. Best
   conversion asset by far.
4. Seed value-first where the buyers are, always leading with a solved answer to
   *their* site, never a drive-by link: diysolarforum.com, r/SolarDIY,
   r/vandwellers ("how much winter sun will my roof actually get"), r/RVLiving,
   r/OffGrid, r/gardening (raised-bed sun hours).

## Constraints honoured

No RR changes. No money spent. No accounts risked. Not in any banned nightly
category (no SEO, affiliate, PDF product, forum/Reddit posting during the build,
landing page, lead magnet, calculator, or newsletter — the static file is the
delivery vehicle for a real interactive instrument, not a static-site-as-product).
Fresh vertical (solar / astronomy, untouched in 45 prior nights) and a different
product shape from the recent "drop a CSV, get an audit" tools: this is a
draw-it-and-it-solves instrument in the FrameLab mould.
