# Mimic controls (BWR page)

The valves, pumps and breakers the operator works are operated on the mimic, through faceplates. The approved
design reference is the canvas at https://claude.ai/artifact/8Z1f1H1wUSUCuuLriXsibU (artboards "BWR mimic",
clickable, and "Symbol sheet", the legend). This file is the short spec; the canvas wins where they differ.

## Faceplates

- Clicking a valve, pump or breaker opens its faceplate beside it (below and right, flipped where it would
  leave the mimic). Clicking the symbol never actuates anything; only the faceplate's buttons do.
- One unpinned faceplate at a time: opening another, clicking the mimic, × or Esc closes it. The pin keeps a
  faceplate open beside others.
- The symbol has a rounded ring on hover or focus, and while its faceplate is open. No hover tooltip: the
  faceplate shows the state.
- Modulating faceplate (244 px): title row (name, pin, ×); big position, grey demand "A 11 %", M/A switch;
  − bar + on one row, with the demand notch above and below the bar; footer "Auto: <controller>, <signal>".
  Hand valves (manual only: extraction valves, circulating water valve) have no M/A and no footer.
- On/off faceplate (230 px): title row, then a two-button switch, off on the left and on on the right as on the
  bars (Close/Open, Stop/Start, Open/Close for the generator breaker). No state text: the lit button is the switch position.
- Pumps with speed control (recirculation pump with its MG set, feed pump): the switch row above the speed
  controls.
- When the protection holds an item against its switch (MSIVs isolated, stop valve or feed pump tripped,
  breaker tripped), a small orange "Isolated"/"Tripped" tag sits in the title row. The layout does not move,
  and the lit button shows the actual state in its normal colour.
- No explanatory text on or around the faceplates.

## Symbols

- Valves: both triangles hollow = open, the first (left or upper) triangle filled = throttled, both filled =
  shut. Orange outline while it passes flow.
- M/A: an actuator dome on a stem, filled = auto, hollow = manual. A handwheel (T) marks a manual-only valve
  set by position. On/off valves have no head. Pumps with speed control carry the dome too.
- The head sits on top of a horizontal valve and on the right of a vertical one, never below or left. The feed
  pump is the exception: its dome is below it (riser above, turbine left, suction right).
- Pumps: unchanged (filled = stopped, hollow = running, orange = moving water or coasting down, dashed orange
  ring = started but not pumping).

## Code

`MIM` in index.html lists every item (`n` name, `state` hint text, `cmd`/`go`/`set` for the switch, `held` the
tag, `spd` the slider key of its position or speed). The position sliders stay the value (their panel rows are
hidden); the faceplate's − / + use the same steps (`bump`). `drawVessel` draws each symbol (`valve`, `pumpG`
with `hdOf(key)` for the head) and places its button with `hot()`.
