# BWR design basis: GE BWR/4 with a Mark I containment

Decision (Attila, 2026-12-03): the BWR page models a real plant type, a **General Electric BWR/4 with a Mark I
containment**. Design questions (which systems exist, how they are lined up, how they start and stop, what
the setpoints are) are settled by how that plant type works, not by a generic or invented BWR.

**Reference unit (suggested, not decided):** Peach Bottom 2 and 3 (Browns Ferry 1–3 are close sisters). Use
it where the plant type alone doesn't settle a question. Attila named the type, not a unit, so a later choice
of another BWR/4 Mark I unit replaces this line only.

The simplifications in docs/roadmap.md, "Ground rules", still apply on top of this: one of each component (no
redundant trains or divisions), simple realistic controls, manual control primary. Where the model departs from
the reference plant, docs/bwr.md, "Not modelled", and the page notes say so.

## Sources

Public material for this plant type, in order of use:

- US NRC, *GE BWR/4 Technology Manual* (NRC Technical Training Center, R-304B): systems, line-ups,
  logic and setpoints.
- US NRC, *State-of-the-Art Reactor Consequence Analyses (SOARCA)*, NUREG/CR-7110 Vol. 1 and NUREG-1935:
  Peach Bottom plant data and accident sequences (station blackout, RCIC and HPCI behaviour, containment).
- NUREG-1433, *Standard Technical Specifications, General Electric Plants (BWR/4)*: trip setpoints,
  scram times, suppression pool limits.
- Fukushima Daiichi reports (Units 2–4 are BWR/4 Mark I; Unit 1 is a BWR/3 with an isolation condenser):
  e.g. INPO 11-005, the IAEA Director General's report (2015), NEA/OECD BSAF: long-term RCIC operation,
  loss of all AC and DC, containment venting.
- Peach Bottom and Browns Ferry Updated Final Safety Analysis Reports (on NRC ADAMS) for unit numbers.

Used so far: Peach Bottom UFSAR Chapter 6 (ADAMS ML23173A020: Table 6.3.1 ECCS flows, 6.4 HPCI, LPCI and core
spray); Peach Bottom technical specification bases, Amendments 141/143 (ML011380123: level setpoints L3, L2, L1 and
their instrument zero); BWR/4 standard technical specification bases B 3.3.5.1 (ML072120076: HPCI L8 trip and
restart, suction transfer order, min-flow valve logic; ADS logic, seal-ins, inhibit and timer reset); TSTF-592 (ML23178A184: generic
BWR/4 ADS timer and pump permissive values).

## What it means for the systems

Already in line with a BWR/4 Mark I:

| System | BWR/4 | In the sim |
|---|---|---|
| Recirculation | Two loops, jet pumps, MG-set speed control | One loop and one jet pump stand for two ✓ |
| Rated power | 3293 MWt at Peach Bottom and Browns Ferry as licensed (both since uprated) | `QC` 3293 MW ✓ |
| Feed | Turbine-driven feed pumps | One turbine-driven feed pump ✓ |
| RCIC | Turbine-driven, 600 gpm, L2 start, L8 trip (steam supply valve) | ✓ (`src/bwr/rcic.ts`) |
| HPCI | Turbine-driven, 5000 gpm from 1170 to 150 psig, L2 or high drywell start, L8 turbine trip (stop and injection valves) with restart at L2, CST → pool transfer | ✓ (`src/bwr/hpci.ts`) |
| LPCI | A mode of RHR (BWR/4; BWR/5 and later have a separate LPCI); Peach Bottom: 8600 gpm per pump at 20 psid into the recirculation loops, through the jet pumps; L1, or high drywell with low reactor pressure | ✓ (`src/bwr/rhr.ts`) |
| Level instruments | Peach Bottom: instrument zero 538 in above vessel zero; L3 0, L2 −48, L1 −160 in | ✓ (`src/bwr/vessel.ts`) |
| Containment | Mark I: drywell, vents into a torus suppression pool | ✓ (`src/bwr/containment.ts`) |
| SRVs | Spring safety mode, pneumatic relief mode, discharge to the pool | ✓ (no relief setpoints or low-low set) |
| ADS | Peach Bottom: five SRVs; L1, confirmatory L3, high drywell (bypassed after a time on low level), a low-pressure pump's discharge pressure, then a timer; inhibit and reset | ✓ (`src/bwr/ads.ts`; STS timer and permissive values) |

Still to do, and what the plant type fixes:

- **Core spray:** part of BWR/4 ECCS (two loops, motor-driven, from the pool or CST to a sparger above the
  core). One loop here, per the ground rules.
- **Isolation condenser:** not on a BWR/4 (BWR/2 and BWR/3 only; RCIC takes its place). Dropped from the
  deferred list.
- Anything new (RWCU, turbine island, auxiliaries) follows the BWR/4 line-up in the Technology Manual.
