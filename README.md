# Reactor simulator

Interactive simulators in the browser. The main page, `index.html`, simulates a BWR plant: vessel with core
kinetics, control rods and recirculation, main steam line, safety/relief valves, turbine and generator,
condenser, condensate and feed train, suppression pool and reactor protection.

A second page, `pwr.html`, simulates a PWR steam pressuriser coupled to the reactor coolant system:
water-solid operation, bubble draw, heat-up, hot standby, load transients, cooldown and refill.

- Live: https://reactor-sim.sati290.workers.dev/ (BWR) and https://reactor-sim.sati290.workers.dev/pwr.html (PWR).
- The sources are TypeScript. `npm ci`, then `npm run serve` and open http://localhost:8000/ (or /pwr.html); the server strips the types for the browser.
- `npm test` runs the regression suites (Node ≥ 22.18 runs the `.ts` sources directly); `npm run test:bwr` / `test:pwr` run one side. `npm run typecheck` checks the types.
- Scripts live in `src/` (`common.ts`, `pwr/`, `bwr/`), tests in `tests/pwr/` and `tests/bwr/`; the pages stay at the root.
- `npm run shots` renders screenshots (needs Playwright).
- `npm run build` packs each page into one self-contained HTML file in `dist/` (scripts and font inlined); those open straight from disk, no server or network needed.

See `CLAUDE.md` for architecture and conventions, `docs/physics.md` for the model,
`docs/bwr.md` for the BWR model, `docs/roadmap.md` for the BWR plan, `docs/backlog.md` for ideas.
