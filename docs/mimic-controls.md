# Mimic controls (BWR page)

The valves, pumps and breakers the operator works are operated on the mimic, through faceplates. The approved
design reference is the canvas at https://claude.ai/artifact/8Z1f1H1wUSUCuuLriXsibU (artboards "BWR mimic",
clickable, and "Symbol sheet", the legend). This file is the short spec; the canvas wins where they differ.
The split into displays has its own approved canvas: https://claude.ai/artifact/1ATBc2RRUi7KMFatpnJjg4 (board
"Overview + system tabs (chosen)"; the sources of its renders are in the project files, mimic-tabs-design/).

## Displays

- The mimic is five displays on tabs over the canvas: Overview, Reactor, Turbine, Condensate and feed, ECCS
  and containment. The gauges stay above the tabs on every display.
- An orange dot on a tab: something on that display is in alarm (its latched protection trips; also a
  tripped generator breaker on Turbine, a tripped feed pump on Condensate and feed, an open SRV or a pool
  above 35 °C on ECCS and containment).
- Off-page connector tags (dark arrow tags) end a line that continues on another display; the tag names the
  display or the part it continues to, and the value at the boundary may stand beside it. A click opens that
  display; the tag turns orange on hover.
- Overview: four rectangular system boxes in a 2 × 2 grid (Reactor with both MSIVs and the feed valve,
  Turbine and condenser, ECCS and containment, Condensate and feed), the primary containment a dotted
  rectangle over the vessel and pool. A click anywhere in a box opens its display (ring on hover). The Overview
  only navigates: its valves and pumps have no click zones (their faceplates are on their own display), so
  no click zone lies inside another. No line crosses another.
- Reactor and Turbine are the whole-plant drawing cut to their part. Condensate and feed has its own layout:
  one straight run with the feed pump on it. ECCS and containment: SRVs, pool, RCIC and HPCI solid (inboard and
  outboard steam isolation valves, steam supply valve, turbine, pump with its speed, injection valve to the
  feed line, min-flow valve to the pool, CST and pool suction valves; HPCI right of RCIC, its steam line
  above RCIC's, its isolation valve labels above the line); RHR solid under the vessel (the drywell and the
  vessel summary shortened for it): pool and shutdown cooling suction valves, pump, heat exchanger with the
  service water pump and valve above it, min-flow and return valves to the pool, injection valve into the
  vessel; core spray solid between RCIC and HPCI (pool suction, pump, injection valve up to its tag, min-flow
  valve to the pool), its riser and sparger ring on the Reactor display; ADS as a box in the drywell right of the
  vessel (signal lamps L1, L3, drywell or its bypass countdown, low-pressure pump, the timer; the box opens a faceplate with
  Normal/Inhibit and Reset), a bracket labelled ADS over its five valves on the Reactor display, its timer in the SRV
  reading on the Overview. The drywell is solid, with its pressure (psig) and temperature at
  its label, the vents a pipe from its floor into the pool (orange with the flow while they pass gas), the wetwell
  pressure at the pool's right. Break events: torn pipe ends in the accent colour with the flow beside them (the
  recirculation line break as a stub off the vessel's lower side here; on the Reactor display on the recirculation
  suction line, and the main steam line break just past the outboard MSIV, each labelled "break"). The
  Reactor display shows the RCIC and HPCI steam branches off the main steam line (HPCI's above, its riser
  nearer the vessel, so they don't cross) with both isolation valves either side of the containment wall and
  their tags outside containment, and their injection into the feed line. The overview's ECCS box has a small
  RCIC and a small HPCI graphic: turbine (orange while steam drives it), pump, injection valve open or shut,
  and the injection flow, or standby, tripped or isolated; and a small RHR graphic: pump, heat exchanger
  (orange while it removes heat), injection valve, and its mode (standby, shutdown cooling, pool cooling,
  min-flow, or the injection flow).
- RCIC and HPCI faceplates: the on/off valves have Close / Open (title tag "Isolated" on the isolation valves
  while the low steam pressure isolation is in, "Tripped" on the steam supply valve while a trip holds it
  shut, "Transferred" on HPCI's CST suction valve while the suction transfer holds it shut); the pump's
  faceplate sets the turbine speed demand with M/A (A: RCIC or HPCI flow control); the min-flow valve is
  modulating with M/A. The design is on the RCIC canvas: https://claude.ai/artifact/2eHfot6yRxWZnuQxL7ZAT7.
- RHR faceplates: pump and service water pump Stop / Start; the on/off valves Close / Open ("Isolated" on the
  shutdown cooling suction while the L3 isolation is in, "Interlocked" on it above 135 psig and on the
  injection valve above 450 psig); the min-flow valve modulating with M/A (A: RHR minimum flow); the service
  water valve a hand valve.
- Changing display closes the open faceplate; pinned ones stay pinned and show again on a display that has
  their item.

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

`DSP` lists the displays. Each is drawn on a fixed 1470 × 931 sheet, scaled to fit the canvas and centred
(`VT`: scale, offset, shift, clip). Reactor and Turbine run the whole-plant drawing on a sheet `W` wide,
shifted by `tx` and clipped to `clip(G)`, then `post` adds their connectors; `hot()` drops items outside
the clip. Overview, Condensate and feed and ECCS and containment have their own `draw`. `tag()` draws a
connector and `link()` registers a click area; `placeLinks` turns both into buttons in the same layer as the
faceplate buttons, under them.
