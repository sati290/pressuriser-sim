# Pressuriser simulator — project context for Claude Code

Interactive HTML simulators: a BWR plant (the main page, `index.html`) and a PWR pressuriser coupled to a lumped
reactor coolant system (RCS) (`pwr.html`). The PWR page: It is a sandbox: **manual control is primary**; automatic controllers are
optional: each actuator has an M/A switch the operator sets, and nothing changes mode by itself. Built to explore how pressure, temperature and level relate, and to run
startup (water-solid → bubble draw → hot standby) and shutdown (cooldown → refill solid).

The owner is iterating on it for understanding the physics, not for licensing-grade analysis.
Physical correctness and honest labelling of limitations matter more than features.

## Files

Pages are at the repo root; the TypeScript sources are under `src/`, tests under `tests/`.

| Path | What |
|---|---|
| `index.html` | BWR page (the main page): reactor vessel with core kinetics and recirculation, main steam line (MSIVs, stop, control and bypass valves), safety/relief valves, suppression pool, HP and LP turbines and generator with its grid breaker, condenser with circulating water and air removal, condensate and feed train (hotwell, condensate pump, polisher, LP heater, feed pump, HP heater, heater drains, storage tank, feed valve and startup feed valve), reactor protection with an event log. The mimic draws the whole plant on five tabbed displays (overview, reactor, turbine, condensate and feed, ECCS and containment) joined by off-page connector tags: modelled parts solid, layout-only parts dashed grey (docs/bwr.md, "Plant layout"; docs/mimic-controls.md, "Displays"). The mimic spans the full width with the controls in three columns under it; the canvas is at least 1180 px wide, scrolling sideways on small screens (no phone layout; phones use landscape). Module page script importing `./src/common.ts`, `./src/bwr/sim.ts`, `./src/bwr/control.ts`, `./src/version.ts`. Same stylesheet as `pwr.html` (copied; keep the two in step) plus a few BWR rules at its end. |
| `pwr.html` | PWR page. Presentation: CSS, markup, UI wiring, renderers. Its page script is a `<script type="module">` importing `./src/common.ts`, `./src/pwr/sim.ts`, `./src/pwr/control.ts`, `./src/version.ts`; nothing else external except Google Fonts. Needs `npm run serve` (or the build), not `file://`. |
| `src/common.ts` | What both plants and controllers need: steam tables, liquid properties (`kap`, `liqRho`, `hLiq`, `cpL`, `Tuf`, `inv`), `clamp`, PWR actuator limits `LIM`. ES module, no imports. |
| `src/version.ts` | `VERSION` ('0.1.x'), shown next to the title of both pages so the owner can tell whether the browser has the latest. ES module, no imports. |
| `src/pwr/sim.ts` | PWR plant: pure physics, no DOM, no automatic control. Imports `../common.ts`. |
| `src/pwr/control.ts` | PWR automatic control: demands and the final command for the plant. Imports `../common.ts`, not `sim.ts` (only its types, with `import type`). |
| `src/bwr/sim.ts` | BWR plant: pure physics. Composes the per-system modules below and re-exports what the page and tests use. See docs/bwr.md, "Code layout". |
| `src/bwr/vessel.ts`, `core.ts`, `recirc.ts`, `steam.ts`, `turbine.ts`, `condenser.ts`, `feed.ts`, `containment.ts`, `rcic.ts`, `hpci.ts`, `rhr.ts`, `cs.ts`, `ads.ts`, `heatup.ts`, `rps.ts` | BWR systems (vessel solve, downcomer, steel, level instruments; 1-D axial kinetics, fuel, decay heat, bottom-entry rod groups and the CRD pump, core voids; recirculation pump, MG set, jet pump; rated conditions, steam line valves, SRVs; HP and LP turbines with Stodola stage pressures, pass-through MSR, shaft, generator, grid breaker, power–load unbalance; condenser, circulating water, condenser air; condensate and feed train, heaters and drains, storage tank; suppression pool, drywell and wetwell, break flows (LOCA); RCIC turbine, pump and valves; HPCI on the same model with its suction transfer; RHR pump, heat exchanger and service water for pool cooling, shutdown cooling and LPCI; core spray pump onto the sparger; ADS logic opening five SRVs; fuel and cladding heat-up of an uncovered core; reactor protection: trips, latches, mode switch, event log). Import `../common.ts` and each other (no cycles); one system per module so a roadmap step touches one. |
| `src/bwr/pumps.ts` | BWR pump heat: centrifugal shaft-power curves, the temperature rise each pump gives its water, the feed pump turbine's drive steam (header steam → condenser). Imports `../common.ts` and `steam.ts`; used by `feed.ts`, `recirc.ts`, `sim.ts`. See docs/bwr.md, "Pump heat". |
| `src/bwr/control.ts` | BWR automatic control (pressure regulator on the control and bypass valves, with the EHC speed/load channel: load set on the grid, speed governor off it, feedwater level (three- or single-element, operator-selected) cascaded onto the feed valve with the scram level setdown, single-element startup level control on the startup feed valve, feed pump speed, core flow on the MG set, min-flow valve, heater drain levels, split-range hotwell makeup/reject, cleanup reject, RCIC and HPCI flow on their turbine speeds and their min-flow valves, the RHR and core spray min-flow valves; rods, SRVs and the pump switches are manual; protection is in the plant, not here). Imports `../common.ts`, not `sim.ts` (only its types, with `import type`). |
| `tests/pwr/helpers.mjs` | Imports the PWR modules in Node as namespaces `common`, `phys` (sim.ts), `ctrl` (control.ts), plus `run` (plant + controller), `runPlant` (fixed command) and `ctlOf(s)`. Tests never load the pages. |
| `tests/pwr/physics.test.mjs` | PWR regression tests (node:test, no deps), one `describe('pwr: physics')` group. |
| `tests/bwr/*.test.mjs` | BWR regression tests, one file per system, each one `describe('bwr: <system>')` group (`plant.test.mjs` the vessel and whole plant; `helpers.mjs` holds the shared runners and rated state). |
| `docs/physics.md` | PWR model equations, state variables, controllers, constants, validation numbers. |
| `docs/design-basis.md` | The BWR is a GE BWR/4 with a Mark I containment (owner's decision): suggested reference unit, public sources, what it means for each system. Settle BWR design questions by that plant type. |
| `docs/bwr.md` | BWR model equations, constants, controllers, validation numbers, what is not modelled. |
| `docs/mimic-controls.md` | BWR mimic faceplates and symbols: short spec and the link to the approved design canvas. |
| `docs/roadmap.md` | BWR roadmap: what is done (one line each) and the steps left, with the owner's decisions. |
| `docs/backlog.md` | Ideas for next iterations, roughly prioritised. |
| `tools/build.mjs` | `npm run build`: packs each page into one self-contained file in `dist/` (git-ignored): esbuild bundles the page's module script with everything it imports into one inline script, and the Geist font (npm `@fontsource-variable/geist`, latin + latin-ext) is inlined as base64 woff2 in place of the Google Fonts links. The version label gets ` · build <sha>`. Fails if a page still references any file or host. The built pages open from `file://`. Dev dependencies: `esbuild`, `@fontsource-variable/geist` (`npm ci`). |
| `tools/screenshot.mjs` | Playwright (Node): renders both pages at 3 widths × light/dark (`--page` for one), fails on JS errors or horizontal overflow. Serves the repo itself over http. `--dist` renders the built pages instead and also opens each from `file://` offline, checking that the script finished and the inlined font loaded. |
| `wrangler.jsonc` | Cloudflare Workers config: static assets from `dist/`, no Worker script. Dev dependency `wrangler` (pinned). |
| `tools/serve.mjs` | Static server for `npm run serve` (port 8000, or `node tools/serve.mjs <port>`); serves `.ts` as JavaScript with the types stripped (esbuild); also exports `serve(port)`. |
| `tsconfig.json` | TypeScript settings for `npm run typecheck` (`tsc`, no output): fully strict (`noImplicitAny` on), `erasableSyntaxOnly` (no `enum`, `namespace` or parameter properties, so Node can strip the types), imports with `.ts` extensions. Covers `src/` only. |
| `tools/no-any.mjs` | Run by `npm run typecheck` after tsc: fails if `any` appears in `src/` or in the declarations tsc emits for it. |
| `tools/vapour-table.mjs` | Regenerates the superheated-steam table `VT` in `src/pwr/sim.ts` from IAPWS-IF97 region 2. |
| `.github/workflows/test.yml` | GitHub Actions: runs `npm ci`, `npm run typecheck` and `npm test` (Node 24) on every pull request and on pushes to `main`; shows as the "Tests" check on PRs. The build is not run here: the host (Cloudflare Workers Builds) builds and checks it. |

## Commands

```bash
npm test                      # all regression suites, tests/*/*.test.mjs (~2.5 min; Node ≥ 22.18 runs the .ts sources directly)
npm run typecheck             # tsc --noEmit over src/, then tools/no-any.mjs
npm run test:bwr              # BWR only (tests/bwr); npm run test:pwr for the PWR (~7 s)
node --test --test-name-pattern='bwr: rps' tests/bwr/*.test.mjs   # one group
npm run shots                 # screenshots into shots/ (needs: npm i -D playwright && npx playwright install chromium)
node tools/screenshot.mjs --chrome /usr/bin/google-chrome   # use an existing Chrome
npm run serve                 # http://localhost:8000 and /pwr.html (the pages can't be opened from file://; needs npm ci)
npm ci && npm run build       # single-file pages into dist/ (these do open from file://)
npm run shots:dist            # screenshots + file:// check of the built pages
```

Always run `npm run typecheck` and `npm test` after touching any of the scripts, and the screenshot
tool after any CSS/markup/drawing change. After changing a page's `<head>`, its font links, its module
script or `tools/build.mjs`, also run `npm run build && npm run shots:dist`.

## Code structure

### Scripts

Each is a TypeScript ES module. Node (≥ 22.18) runs them directly by stripping the types, so the tests need
no build; `npm run serve` strips them for the browser, and `npm run build` bundles them. Only erasable
syntax: type annotations, `type`/`interface`, `as`, no `enum`, `namespace` or parameter properties
(`erasableSyntaxOnly`); type-only imports use `import type`. No `any` anywhere, written or inferred: `noImplicitAny` is on, and `npm run typecheck` also runs
`tools/no-any.mjs`, which fails on `any` in the sources or in the declarations tsc emits (so write
`new Array<number>(n)`, not `new Array(n)`). Every state, command, settings and readings object has a type:
each module exports the types of its part of the state (`export type {…}`), and each page's `sim.ts` exports
`State`, `Command` and the readings types, which its `control.ts` imports with `import type` (erased, so the
controller still does not load the plant).
Everything the page or the tests use is in the `export {…}` list at its end — add a new function there to make it
available. Imports use relative paths with the `.ts` extension (`../common.ts`). Dependencies:
each page's `sim.ts` and `control.ts` import `src/common.ts`; neither imports the other. Anything both need
goes into `common.ts`. No globals: in devtools (under `npm run serve`) use `await import('./src/pwr/sim.ts')`. Modules don't load
from `file://`; the page shows a warning there (and whenever its module script failed to finish).

### src/common.ts — shared

- `satX(T)` exact Wagner–Pruss saturation equations → `[p, dp/dT, ρf, ρg, hf, hg]` (SI).
- `sat(T)` fast linear interpolation in a 0.02 K table built from `satX`; returns a **shared,
  reused object `Q`** — copy fields out before calling `sat` again.
- `Tsat(p)` saturation temperature by bisection; `clamp`; `LIM` actuator ranges in SI
  (`ch`, `ld` 20 kg/s, `hp` 1, `hb` 3, `sp` 40 kg/s, `rel`, `n2` 1). Heaters: 78 elements of `QE` 23.1 kW
  as one proportional group (`QP` 415 kW, `hp` fraction) and `NB` = 3 on/off backup groups (`QB` 462 kW). The plant clamps commands to `LIM`, and the
  controller's anti-windup uses the same limits.

### src/pwr/sim.ts — the PWR plant

**Pure physics, no DOM, no M/A, no setpoints.**
- `kap(°C)` approximate isothermal compressibility of liquid (1/Pa).
- The pressuriser is always two regions at one pressure, never forced into equilibrium: water (`s.Ml`,
  `s.Ul`, `s.Vl`; compressed liquid, may be sub- or superheated) and a gas space (`s.Mv` steam, `s.Mn`
  nitrogen, `s.Ug`, `s.Vg`) at its own temperature; no gas space = water-solid. `s.M`, `s.U` are totals.
  `vap(ρ,u)` / `vapT(ρ,T)` steam (superheated from the IF97 fit `VT`, or wet); `gas(Mv,Mn,Ug,Vg)` the gas
  space (Dalton). `neSolve`/`neAt` solve the pressure each step with the surge, boundary work and the
  water–gas transfers (time constants `TAUNE`, per state `s.tau`, `init({tau})`). `derive` builds `s.d`
  `{mode,T,Ti,Tl,Tg,P,level,pS,pN,yN,…}`; `mode` is `'two'` whenever there is a gas space; `T` is the
  interface temperature T_sat(steam partial pressure), or the water temperature when solid.
  Nitrogen below 0.1 % of the gas with the supply shut is dropped; steam below 1 g with no nitrogen joins the water.
- `relW`, `gasF(d)` relief flow and its gas-mixture factor; `n2W(P)` nitrogen supply flow.
- `rcsP(Mr,Tr)` RCS pressure from mass and temperature (compressed liquid).
- `init(o)` builds a plant state; `step(s,u,dt)` advances one step from the final command
  `u = {ch, ld, sp kg/s, hp 0–1, hb groups, rel 0–1, n2 0–1, heat W}` (see docs/physics.md). It clamps to `LIM` and
  applies the plant's own protection (heater trip below 12 % level, safety valve); `s.f` records
  what was applied.
- `API` version number (`const API`, exported): bump it (and `SIM_API` in pwr.html) when the state or `s.d` fields the page
  reads change; the page warns when a cached older sim.ts is loaded beside it.
- `fault(s)` why the model must stop (`'dry'|'range'|'critical'|'boiling'`) or `''`; the page maps
  codes to the alert text.

### src/pwr/control.ts — PWR automatic control

- `init()` controller memory `cs = {iL, iC, hold, porv, hb, dem}`, kept apart from the plant state.
- Heaters: `propH(ep)` proportional group from the pressure error; `backH(n, ep)` backup groups staged
  on/off with hysteresis (`BON`/`BOFF`), so they don't cycle.
- `demands(cs,s,c,dt)` runs the automatic logic every step (in M too, for the notches) and stores
  `cs.dem`; `command(cs,c)` picks demand (A) or operator value (M) per actuator and converts the
  panel units of `c` to SI; `update(cs,s,c,dt)` does both and returns `u`. Call it before every
  `step`, with the same dt.
- `engage(cs,c)` bumpless preload of the inventory integrators (on an inventory-mode change).
- `relHys(set)` relief reclose hysteresis.

### pwr.html — presentation

A small classic `<script>` warns in `#alert` on `load` if `window.PZready` is unset (module failed or
`file://`). Then the page's own `<script type="module">`, which sets `PZready` as its last line. Order:

1. Imports: named from `common.ts`; `sim.ts` as namespace `PZSim` (so the `API` check sees a stale
   cached copy as `undefined` rather than a link error), destructured; `control.ts` as namespace `Ctl`. The page keeps `s` (plant) and `cs` (controller).
2. DOM wiring: `ids`/`checks`/`fmt`/`readCtl()` map controls → `ctl` (SI units except where noted:
   `hp` proportional heaters %; `hb` backup heater groups on; `heat` MW, signed net heat to coolant; flows kg/s; `set`, `relSet` stored in Pa; `relMan` relief opening %;
   `inv` is `'pres'|'lev'`; `n2` nitrogen supply valve opening % (always manual, no M/A); `pzMode` is `'pres'|'dT'` (heater/spray logic), `dT` the pressuriser − coolant target in K; `auto` is `{ch,ld,hp,hb,sp,rel}` booleans, one per actuator). Manual controls sit
   in the card right of the mimic; each actuator slider has a compact M/A switch (`<k>Am`), a demand
   readout (`<k>d`) and a demand notch on its track (`<k>m`). The logic selectors and setpoints sit in
   the "Automatic control" section below the main panel.
   Every slider gets − / + buttons from JS (wrapped in `.ctl`; ids `<k>Dn`/`<k>Up`). Step sizes live in
   `bump`: fine where precision matters (charging/letdown 0.1 kg/s, pressures 0.1 MPa, net heat 0.5 MW),
   otherwise ~10 round steps over the range (proportional heaters 5 %, backup heaters 1 group). Presses snap to multiples of the step;
   holding repeats. A new slider needs an entry in `ids`, `fmt` and `bump`.
3. `physTick()` runs `step(s, Ctl.update(cs,s,ctl,dt), dt)` repeatedly, halts when `fault(s)` reports one, records `hist` every 2 sim-s.
   No solid↔two-phase side effects: the operator switches modes.
4. `syncAuto()` greys out and back-fills sliders in A from `cs.dem`, moves the notches on sliders in M,
   and writes the status line (warns when the chosen logic no longer suits the pressuriser state).
5. Renderers: `updText()` (gauges + stats), `drawRec()` (SVG recorder), `drawSat()` (P–T plane SVG),
   `drawVessel()` (canvas mimic: pressuriser + reactor vessel joined by surge and spray lines, zone temperatures, particles). Charts redraw at ~7 Hz; canvas every frame.
6. `frame()` rAF loop. Sim time step depends on speed: `ctl_dt()` = 0.25/0.5/1/2 s (≤20×, ≤50×, ≤200×, above). Speed buttons (Pause, 1×…1000×) set `speed`/`running`.

### The BWR page (index.html, src/bwr/sim.ts, src/bwr/control.ts)

Same split and conventions as the PWR page: the plant never decides M/A, the controller produces
demands every step and `command` picks demand or operator value per actuator (`mg` MG set speed, `n` feed pump
speed, `fv` feed valve, `sfv` startup feed valve, `rv` min-flow valve, `hdv`/`ldv` heater drain valves, `mu`/`rj` storage tank makeup and
reject, `rw` cleanup reject, `cv` control valve, `bp` bypass valve have M/A; the rod groups `rods` and the CRD pump `crd`, the recirculation pump
breaker, MSIV and stop valve switches, the generator breaker (`breaker(s, close)`, an operator action on the plant like `manualScram`; load set `mw` and speed set `nset` are controller settings), extraction valves `ext`/`exl`, pump run switches `cp`/`fp`/`hdp`, the
condenser line-up and the per-valve SRV toggles `srv[]` are manual only; each SRV's spring opens it on pressure
in the plant). Every valve, pump and breaker the operator works (switches, and the valve positions and pump speeds with their M/A) is a transparent button over its symbol on the mimic (`MIM` in index.html; `drawVessel` places each
through `hot()`): a click opens its faceplate (docs/mimic-controls.md, the approved design). Those sliders stay as hidden inputs; the control panel keeps the rods and the setpoints. Reactor protection (`src/bwr/rps.ts`) runs inside `step()`: latched trips scram, isolate, trip the
turbine and the feed pump whatever the switches say; `reset(s)` clears only trips whose signal has cleared, the
page's Scram button is `manualScram`, the mode switch `setMode`. `init({rps:false})` gives the bare physics
(the physics tests use it through tests/bwr/helpers.mjs). The vessel is one rigid volume: totals `M`, `U`,
saturated steam `Mv` and its void part `Mb`, with a downcomer region (`udc`); each step solves the saturation
temperature at which water and steam fill the vessel. Level includes the voids (swell); `d.collapsed` is water
alone. The core heat comes from 1-D axial kinetics (`u.heat` as a number is a fixed-heat test hook). See
docs/bwr.md, "Code layout", for the step order and the per-module state. `API` in src/bwr/sim.ts and
`SIM_API` in index.html follow the same versioning rule as the PWR `API` (the BWR sim is imported as a namespace too). Equations in docs/bwr.md; keep the
page's notes in step with its limitations.

## Conventions

- SI units internally (K, Pa, kg, J). Convert only at display.
- Canvas colours must be resolved via the hidden `probe` element (`css('--var')`) — canvas
  can't parse `light-dark()`.
- Theme: page must read in light, dark, and unset (`data-theme` on root set by the viewer).
- **Primary target is desktop, full screen or close to it (≈1440–1920 px wide).** Design and check
  layouts there first. Mobile is not a priority: it only has to stay usable (no horizontal overflow at
  390 px; below 1100 px everything stacks in one column, gauges sticky on phones). Don't compromise
  the desktop layout for phones.
- Desktop layout: gauges strip, then the wide mimic canvas, with the manual controls in a column to the
  right; stats, recorder and P–T plane in a row underneath; automatic-control settings and notes below that.
- Design language: "precision instrument" — Geist, aluminium ground, black ink, one orange
  accent (#ff4f00) for pressure / pointer, water blue. No new colours without reason.
- Keep user-facing copy plain and specific; state limitations next to the feature they affect.

## Known limitations (keep the notes section in the page in sync)

- Nitrogen: ideal gas, no solubility, supply from a fixed 4.0 MPa header, throttled valve, manual only (no M/A).
- Water and gas relax towards each other with illustrative time constants (boiling/evaporation 5 s,
  surface condensation 300 s, gas–water heat exchange 30 s), not fitted to data, the same with nitrogen
  (no diffusion-limited evaporation); the water is one well-mixed region (no hot surface layer); spray
  reaches the interface temperature. Superheated steam is a quadratic fit to IF97 region 2 (~1 % to 10 K
  superheat; extrapolated above ~350 °C). Insurge layer mixes with τ = 300 s. No wall heat capacity.
- RCS is one well-mixed liquid node; no loops, no hot/cold leg split, no SG secondary side.
- Charging enters at RCS temperature (no cooling effect). Spray water is at RCS temperature.
- Level is liquid volume fraction; the mimic draws it by volume in a cylinder with hemispherical heads (0 % = bottom, 100 % = top).
- Compressibility table is approximate (± ~10 %).
- Coolant pumps are not modelled: one signed net-heat control; pumps assumed running.
- All pressures are absolute. Relief valve flow is a rough scaling (steam ∝ P while choked, subsonic
  nozzle factor near the 0.1 MPa relief-tank back pressure; liquid ∝ √(P − 0.1 MPa)), not a valve model;
  the relief tank is a fixed 0.1 MPa sink.
- Heaters: one proportional group and three backup groups switched on pressure only (no level-deviation
  switching); no element heat-up lag.
- Pressuriser heat loss is UA·(T − 40 °C), UA = 200 W/K, both fixed; RCS losses are inside net heat.
- Generic 4-loop Westinghouse-like numbers; not a VVER.

BWR page: see docs/bwr.md, "Not modelled" (one-group 1-D axial kinetics only and four rod groups of 8 rods moved one at a time, one recirculation loop,
saturated steam only, dome air only in cold shutdown (head vent; no dissolved air), uniform-area level, one steel node, one HP and one LP turbine with a pass-through MSR on an infinite grid, two heater stages,
one pump of each kind, RCIC, HPCI, one RHR loop and one core spray loop, ADS on one logic channel with generic BWR/4 timers, protection on one logic channel, cleanup as a reject placeholder,
one-node drywell with vents to the pool, lumped per-node fuel heat-up with no oxidation).

## Publishing

The repo is public. Browsers can't run the `.ts` sources, so the pages are published only as the built
single-file pages.

**Built pages:** `npm run build` writes the single-file pages to `dist/`. Cloudflare Workers (static assets,
`wrangler.jsonc`, Worker `reactor-sim`; the name there must match the Worker's) builds them from the repo with
Workers Builds: build command `npm run build`, deploy command `npx wrangler deploy`; other branches run `npx wrangler preview`, which needs the `previews` block in `wrangler.jsonc`.

- `main` (production): `https://reactor-sim.sati290.workers.dev/` (BWR) and `.../pwr.html` (PWR).
- Other branches: preview URL `https://<branch>-reactor-sim.sati290.workers.dev/`, the branch name lower-cased
  with `/` and other non-alphanumerics turned into `-` (e.g. `claude-some-branch-reactor-sim...`). Cloudflare
  shortens long names; its build status on the PR has the exact link.

raw.githack no longer works (it serves the `.ts` files as they are), and the old claude.ai artifact is not the
live version; don't republish there.

**Version:** every change you push bumps the last number of `VERSION` in `src/version.ts` by one (0.1.0 →
0.1.1 → …), once per push, whatever files changed. Keep `version` in package.json equal to it. Mention the new version in your reply. The owner
uses the version next to the title to check that the browser isn't showing a cached copy.

**When you finish a task that changed a page or any of the scripts, commit and push it, then end your reply with
the Cloudflare preview URL for the branch you pushed** (as Cloudflare posts it on the PR).
