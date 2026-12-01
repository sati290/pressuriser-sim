# Pressuriser simulator — project context for Claude Code

Interactive HTML simulators: a BWR plant (the main page, `index.html`) and a PWR pressuriser coupled to a lumped
reactor coolant system (RCS) (`pwr.html`). The PWR page: It is a sandbox: **manual control is primary**; automatic controllers are
optional: each actuator has an M/A switch the operator sets, and nothing changes mode by itself. Built to explore how pressure, temperature and level relate, and to run
startup (water-solid → bubble draw → hot standby) and shutdown (cooldown → refill solid).

The owner is iterating on it for understanding the physics, not for licensing-grade analysis.
Physical correctness and honest labelling of limitations matter more than features.

## Files

Pages are at the repo root; the TypeScript sources are under `src/`, tests under `tests/`, model docs under `docs/`.

| Path | What |
|---|---|
| `index.html` | BWR page (the main page). The mimic draws the whole plant on five tabbed displays joined by off-page connector tags: modelled parts solid, layout-only parts dashed grey (docs/bwr.md, "Plant layout"; docs/mimic-controls.md, "Displays"). Canvas at least 1180 px wide, scrolling sideways on small screens (no phone layout). Same stylesheet as `pwr.html` (copied; keep the two in step) plus a few BWR rules at its end. |
| `pwr.html` | PWR page: CSS, markup, UI wiring, renderers. |
| `src/common.ts` | What both plants and controllers need (steam tables, liquid properties, `clamp`, PWR actuator limits `LIM`). No imports. |
| `src/version.ts` | `VERSION`, shown in both pages' footers (see Publishing). |
| `src/pwr/` | PWR plant (`sim.ts`) and automatic control (`control.ts`); see `src/pwr/CLAUDE.md`. |
| `src/bwr/` | BWR plant: `sim.ts` composes one module per system (no import cycles; one system per module so a roadmap step touches one) plus `control.ts`. See docs/bwr.md, "Code layout". |
| `tests/` | node:test regression suites, one `describe('<page>: <system>')` group per file; `helpers.mjs` per page holds the runners. Tests never load the pages. |
| `docs/` | `physics.md` (PWR), `bwr.md`, `mimic-controls.md` (approved BWR faceplate design), `roadmap.md` (BWR roadmap with the owner's decisions), `backlog.md`. |
| `tools/build.mjs` | `npm run build`: one self-contained file per page in `dist/` (git-ignored), Geist font inlined; fails if a page still references any file or host. The built pages open from `file://`. |
| `tools/screenshot.mjs` | Renders both pages at 3 widths × light/dark; fails on JS errors or horizontal overflow. `--dist` also opens the built pages from `file://` offline. |
| `tools/serve.mjs` | `npm run serve`: serves `.ts` as JavaScript with the types stripped. |
| `tools/no-any.mjs` | Run by `npm run typecheck` after tsc: fails on `any` in `src/` or in the declarations tsc emits. |
| `tools/vapour-table.mjs` | Regenerates the superheated-steam table `VT` in `src/pwr/sim.ts` from IAPWS-IF97 region 2. |
| `wrangler.jsonc` | Cloudflare Workers config (static assets from `dist/`). |
| `.github/workflows/test.yml` | CI: typecheck and tests on PRs and `main` (the "Tests" check). The build is not run here: Cloudflare Workers Builds builds and checks it. |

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

- `sat(T)` returns a **shared, reused object `Q`** — copy fields out before calling `sat` again.
- The plant clamps commands to `LIM`, and the controllers' anti-windup uses the same limits.

### PWR scripts

Plant and controller notes are in `src/pwr/CLAUDE.md`. Rules that touch the page too:
- `API` in `src/pwr/sim.ts`: bump it (and `SIM_API` in pwr.html) when the state or `s.d` fields the page
  reads change; the page warns when a cached older sim.ts is loaded beside it.
- pwr.html: a new slider needs an entry in `ids`, `fmt` and `bump` (step sizes: fine where precision
  matters, otherwise ~10 round steps over the range). No solid↔two-phase side effects in the page: the
  operator switches modes. The page imports `sim.ts` as a namespace so a stale cached copy shows as a
  missing `API`, not a link error.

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
one pump of each kind, RCIC but no HPCI/ECCS, protection on one logic channel, cleanup as a reject placeholder,
no containment pressure).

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
uses the footer to check that the browser isn't showing a cached copy.

**When you finish a task that changed a page or any of the scripts, commit and push it, then end your reply with
the Cloudflare preview URL for the branch you pushed** (as Cloudflare posts it on the PR).
