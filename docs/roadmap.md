# BWR plant roadmap

The BWR mimic draws the whole plant, one of each component, with the parts not yet modelled dashed grey.
This file orders the work left to make them functional. Each step is one shippable increment: its own PR,
its own tests under `tests/bwr/`, the part turning solid on the mimic, docs/bwr.md updated (constants,
validation numbers, "Not modelled") and the page notes kept in step. The model itself (equations,
numbers, what each guess is) is in docs/bwr.md; this file keeps only the order and the decisions.

## Ground rules (Attila, 2026-11-28)

- The plant is a GE BWR/4 with a Mark I containment (Attila, 2026-12-03; replaces "generic BWR/4-class"):
  design questions are settled by how that plant type works. Suggested reference unit Peach Bottom 2/3
  (Browns Ferry similar). Sources and what it means for each system: docs/design-basis.md. Numbers sourced
  where possible, placeholders labelled as such.
- One of each component (no redundant trains), but eventually every major component is represented.
- Manual control is primary; every new actuator with a controller gets M/A and a demand notch.
- Controls realistic but simple: the operator moves valve positions, pump and breaker switches and speeds,
  not flows or heat rates; one lever where the plant has a system of them.
- Emergency core cooling: RCIC, HPCI, RHR and LPCI (as an RHR mode, with pool and shutdown cooling) done
  (Attila, 2026-12-02: in that order, one PR each); core spray done on the reference plant (Attila, 2026-12-03),
  RCIC, HPCI and RHR/LPCI then revised to the reference plant (Attila, 2026-12-03: before ADS); ADS next as its own step.
  No isolation condenser: a BWR/4 has none (BWR/2–3 only).
- RCIC starts on its own at L2 and trips at L8 (Attila, 2026-12-01). HPCI the same.

## Done

| # | Step | Where |
|---|---|---|
| 1 | Condenser shell over the hotwell, condensing on the tube bundle | `src/bwr/condenser.ts` |
| 2 | Circulating water as an in/out pipe: pump, valve, operator-set inlet temperature | `src/bwr/condenser.ts` |
| 3 | Condenser air removal: air in-leakage, SJAE on header steam, mechanical vacuum pump, vacuum breaker | `src/bwr/condenser.ts` |
| 4 | Main steam valves: two MSIVs, stop, control and bypass (25 % of rated steam) valves | `src/bwr/steam.ts` |
| 5 | Condensate and feed train: condensate pump, polisher, LP heater, turbine-driven feed pump, HP heater, min-flow line | `src/bwr/feed.ts` |
| 6 | Heater drains: HP cascading to LP, LP pumped forward from a drain tank | `src/bwr/feed.ts` |
| 7 | Condensate storage tank with makeup and reject valves | `src/bwr/feed.ts` |
| 8 | Core kinetics with void, Doppler and moderator feedback (now one-group 1-D axial) | `src/bwr/core.ts` |
| 9 | Recirculation loop: one pump on an MG set, one jet pump, natural circulation | `src/bwr/recirc.ts` |
| 10 | Downcomer region and core inlet subcooling | `src/bwr/vessel.ts` |
| 11 | Reactor protection: trips, latches, mode switch, event log, isolation | `src/bwr/rps.ts` |
| 12 | Vessel steel, level instruments in inches with BWR/4 setpoints, suppression pool heat-up | `src/bwr/vessel.ts`, `src/bwr/containment.ts` |
| 13 | Control rods: four bottom-entry groups of 8 rods moved one notch at a time, scram insertion, CRD pump | `src/bwr/core.ts` |
| 17 | RCIC: turbine-driven pump from the CST or pool into the feed line, isolation, L2 initiation, L8 trip, flow control | `src/bwr/rcic.ts` |
| 18 | HPCI: the RCIC machine at 5000 gpm, its own isolation (100 psig), L2/L8 logic, suction transfer to the pool | `src/bwr/hpci.ts` |
| 19 | RHR: one pump and heat exchanger with service water; pool cooling, shutdown cooling (135 psig interlock, L3 isolation), LPCI (L1 start, 450 psig permissive) | `src/bwr/rhr.ts` |
| 20 | RCIC and HPCI turbine dynamics: shaft inertia, governor valve and trip and throttle valve; overspeed and steam line high flow trips; governor failure and steam line break events | `src/bwr/rcic.ts`, `src/bwr/rps.ts` |
| 21 | Containment: drywell, vents, wetwell air space; high drywell pressure scram and HPCI/LPCI start; recirculation line break (3 in, 6 in, double-ended) and main steam line break events | `src/bwr/containment.ts`, `src/bwr/steam.ts` |
| 22 | Core spray (Peach Bottom based): one pump from the pool to the sparger, L1 or drywell plus low-pressure initiation, 450 psig permissive, min-flow; the jet pumps' two-thirds-core reflood limit; fuel and cladding heat-up of the uncovered core, stopping at 1204 °C | `src/bwr/cs.ts`, `src/bwr/heatup.ts`, `src/bwr/sim.ts` |
| 24 | RCIC, HPCI and RHR/LPCI revised to Peach Bottom: its level setpoints and instrument zero, LPCI 8600 gpm into the jet pumps and started on L1 or drywell plus low pressure, HPCI's L8 trip on the stop and injection valves with restart at L2, open/shut min-flow valves, RCIC suction transfer on low CST level | `src/bwr/rps.ts`, `src/bwr/vessel.ts`, `src/bwr/rhr.ts`, `src/bwr/hpci.ts`, `src/bwr/control.ts` |
| 15 | Turbine and generator, basic: HP and LP turbines with Stodola stages, pass-through MSR, shaft, breaker, EHC speed/load channel | `src/bwr/turbine.ts` |

Outside the numbered steps: startup feed valve with its own single-element level controller, pump heat
and the feed pump turbine's drive steam (`src/bwr/pumps.ts`), cold shutdown with dome air and the head vent,
clickable switches on the mimic, the mimic split into an overview and system displays on tabs (room for
RCIC, HPCI, RHR, core spray and more heaters).

## Still to do

### 14. Reactor water cleanup (low priority)
**Models:** RWCU suction from the recirculation loop, regenerative and non-regenerative heat exchangers,
demineraliser, return to the feed line; the reject line to the condenser/radwaste used to lower level during
heat-up. Today only a pumped reject placeholder exists.

**Approach:** fixed flow on/off, heat removed by the non-regen exchanger (component cooling not modelled),
regen exchanger effectiveness; reject flow on a valve.

### 15. Turbine island, the rest (low priority)
Moisture separation and live-steam reheat in the MSR (its drains to the heaters), more LP casings and
heater stages, choked/subsonic control valves against the first-stage pressure, a grid with frequency.

### 16. Remaining auxiliaries (low priority)
Gland seal steam and its condenser, main steam drains to the condenser (warm-up), off-gas train
(recombiner, delay beds, stack: mostly radiological, a flow path here), extraction non-return valves.
Each small, picked as scenarios need them.

### 23. ADS (next)
Automatic depressurisation (BWR/4 ECCS; the isolation condenser is not on a BWR/4, see docs/design-basis.md):
its timer on L1 plus high drywell pressure (and a low-pressure ECCS pump running) opens the SRVs it owns, so
core spray and LPCI get in when HPCI is lost (today the operator opens the SRVs by hand).

## Still open

Sourced numbers for the guesses docs/bwr.md labels illustrative: condenser UA, kinetics coefficients, trip setpoints.
