# Pressuriser simulator

Interactive simulator of a PWR steam pressuriser coupled to the reactor coolant system:
water-solid operation, bubble draw, heat-up, hot standby, load transients, cooldown and refill.

A second page, `bwr.html`, simulates a BWR plant: vessel with core kinetics, control rods and recirculation,
main steam line, safety/relief valves, turbine and generator, condenser, condensate and feed train,
suppression pool and reactor protection.

- `npm run serve` and open http://localhost:8000/ (or /bwr.html). The scripts are ES modules, which browsers won't load from `file://`. No build step. Or open a branch through raw.githack (see `CLAUDE.md`). Live: https://reactor-sim.sati290.workers.dev/
- `npm test` runs the regression suites (Node ≥ 20, no dependencies); `npm run test:bwr` / `test:pwr` run one side.
- Scripts live in `src/` (`common.js`, `pwr/`, `bwr/`), tests in `tests/pwr/` and `tests/bwr/`; the pages stay at the root.
- `npm run shots` renders screenshots (needs Playwright).
- `npm ci && npm run build` packs each page into one self-contained HTML file in `dist/` (scripts and font inlined); those open straight from disk, no server or network needed.

See `CLAUDE.md` for architecture and conventions, `docs/physics.md` for the model,
`docs/bwr.md` for the BWR model, `docs/roadmap.md` for the BWR plan, `docs/backlog.md` for ideas.
