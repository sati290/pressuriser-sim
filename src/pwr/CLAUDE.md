# PWR plant and controller (src/pwr)

## sim.ts — the plant

- **Pure physics, no DOM, no M/A, no setpoints.**
- The pressuriser is always two regions at one pressure, never forced into equilibrium: water
  (compressed liquid, may be sub- or superheated) and a gas space (steam + nitrogen) at its own
  temperature; no gas space = water-solid. `s.d.T` is the interface temperature T_sat(steam partial
  pressure), or the water temperature when solid.
- Nitrogen below 0.1 % of the gas with the supply shut is dropped; steam below 1 g with no nitrogen joins the water.
- `step` clamps to `LIM` and applies the plant's own protection (heater trip below 12 % level, safety
  valve); `s.f` records what was applied.
- `API`: bump it (and `SIM_API` in pwr.html) when the state or `s.d` fields the page reads change.
- `fault(s)` returns a code; the page maps codes to the alert text.

## control.ts — automatic control

- Controller memory `cs` is kept apart from the plant state.
- `demands` runs the automatic logic every step, in M too (for the demand notches); `command` picks
  demand (A) or operator value (M) per actuator and converts panel units to SI.
- Call `update(cs,s,c,dt)` before every `step`, with the same dt.
- Backup heaters stage on/off with hysteresis so they don't cycle.
