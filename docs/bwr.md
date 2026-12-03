# BWR vessel model (index.html)

A separate page beside the PWR pressuriser. Same architecture: `src/bwr/sim.ts` is the plant (pure physics),
`src/bwr/control.ts` the automatic control, both ES modules importing `src/common.ts` (steam tables, liquid
properties). Tests: `tests/bwr/*.test.mjs`, one file per system, each a `describe('bwr: <system>')` group (shared helpers in `tests/bwr/helpers.mjs`).

## Code layout

`src/bwr/sim.ts` composes per-system modules, each pure functions over its own part of the state, and
re-exports what the page and tests use (so they import `src/bwr/sim.ts` only):

| Module | System | State it owns |
|---|---|---|
| `src/bwr/vessel.ts` | Vessel geometry, water–steam solve with the downcomer region (`at`, `solve`, `derive`, `dcMass`, `vesselInit`) | `M`, `U`, `Mv`, `Mb`, `Mfl`, `udc`, `d` |
| `src/bwr/core.ts` | 1-D (axial) kinetics, static axial shape (`steady`, `localFb`, `peak`, `GZ`, `STGT`), fuel node, decay heat groups, control rod groups (`rodR`, `cov`, `seq`, `rodsFor`, `shapeAt`), CRD pump flow (`WCRD`), core voids (`voids`, `voidVol`), `coreInit`, `coreStep` (substeps) | `core {n, c[6], cz[6][24], D[7], Tf, x, s[24], a[24], hs[24], fb, pk, zpk, ac, ae, xe, zb, W, dh, rho, per, lr, q, pc}` |
| `src/bwr/recirc.ts` | Recirculation pump and MG set (`mgStep`), jet pump (`jet`), natural circulation head, loop momentum (`resid`, `loopStep`), `recircInit` | `rc {on, ng, dm, Wd, Wc}` |
| `src/bwr/steam.ts` | Rated conditions (`QR`, `PR`, `WR`), main steam line (`steamLine`, `cvPos`, `valveStep`: MSIVs, stop, control and bypass valves), SRVs (`srvStep`), nozzle factor | `ms[2]`, `sv`, `cv`, `bp`, `Pl`, `spr[]` |
| `src/bwr/turbine.ts` | Turbine: expansion lines (`expansion`, `turbineLine`), Stodola stage pressures (`calib`, `stagePs`), turbine work (`work`); shaft and generator (`tgStep`), breaker (`breaker`, `brkTrips`), power–load unbalance and intercept valves (`pluStep`) | `tg {w, brk, lock, iv, PL, plu, trp}` |
| `src/bwr/condenser.ts` | Condenser shell (`condense`, `condSteady`), circulating water (`cwTarget`, `cwStep`), condenser air (`airFlows`, `airStep`, `sjSteam`, `sjCap`, `vpCap`, `blanket`) | `cd {Tc, Ms, Ma}`, `wcw`, `vb` |
| `src/bwr/feed.ts` | Hotwell (`hotwellMix`), condensate pump (`suction`, `cpFlow`), polisher, LP and HP heaters (`stage`, `heaterL`, `heater`, `train`), heater drains (`tubes`, `dumpX`, drain pump `dpFlow`), feed pump, min-flow line, feed valve and startup feed valve; the train solve (`network`) | `Mh`, `Thw`, `n`, `fv`, `sfv`, `xr`, `fpt`, `tlo`, `Tsu`, `Th`, shells `Mhs`, `Mls`, `psh`, `psl`, `Ths`, `Tls`, drain valves `xdh`, `xdl`, failures `fail` |
| `src/bwr/pumps.ts` | Pump heat: shaft power curves (`pump`, `shaft`), temperature rise of the pumped water (`rise`, `beta`), feed pump turbine drive steam (`fptDrop`, `fptCap`); used by src/bwr/feed.ts, src/bwr/recirc.ts and src/bwr/sim.ts | none (`Pfp`, the feed pump's last shaft power, is on the plant state) |
| `src/bwr/vessel.ts` (end) | Vessel steel (`steelStep`), level instruments (`IZ`, `LV`, `toIn`, `fromIn`), bulk-flash void clearance `TAUF` | `Ts`, `Mbf` |
| `src/bwr/containment.ts` | Suppression pool (`poolStep`, `poolLevel`, limits `PLIM`); drywell and wetwell (`dwInit`, `dwStep`, `dwP`, `wwP`); critical break flow (`breakFlow`, `gSat`, sizes `LOCA`), steam through a break (`steamBreak`) | `pool {M, T}`, `dw {Ma, Mv, T, Ts, Mw}`, break area `lb` |
| `src/bwr/rcic.ts` | Reactor core isolation cooling: turbine and governor (`drop`, `icStep`), pump (`flows`, `suction`), on/off valves (`rcicSwitch`, `protect`), injected water (`hInj`, `uInj`); the turbine-pump model takes a spec (`Spec`, `tdStep`), RCIC's by default | `ic {sw, x, xm, n, lo, g, r, gi, tr}` |
| `src/bwr/hpci.ts` | High pressure coolant injection: its spec `HPCI` on the RCIC model, the suction transfer (`hpProtect`) | `hp {sw, x, xm, n, lo, g, r, gi, tr}` |
| `src/bwr/rhr.ts` | Residual heat removal: pump and lines (`rhFlows`, `rhSuction`), heat exchanger (`hxQ`), switches (`rhrSwitch`, `rhProtect`), `rhStep` | `rh {sw, x, xm, xsw, n, lpi, inj}` |
| `src/bwr/cs.ts` | Core spray: pump and lines (on `rhFlows` with its own curve), switches (`csSwitch`, `csProtect`), `csStep` | `cs {sw, x, xm, n, csi, inj}` |
| `src/bwr/ads.ts` | ADS: the valves it owns (`ADSV`), its logic and timers (`adsStep`), the operator's inhibit and reset | `ads {inh, dw, ti, tb, by, on}` |
| `src/bwr/heatup.ts` | Fuel and cladding heat-up of an uncovered core, per axial node (`huStep`, `covF`), the cladding limit `TCL` | `hu {E[24]}` |
| `src/bwr/rps.ts` | Reactor protection: trip list `TRIPS` with setpoints `SP`, mode switch (`rpsMode`), `rpsCheck` (latch and log), `rpsReset`, bypass valve interlock `bpBlock` | `rps {mode, lat, log, off}` |

`step()` runs the systems in this order on the start-of-step state: generator breaker trips and the turbine's
power–load unbalance (src/bwr/turbine.ts), reactor protection (src/bwr/rps.ts), RCIC and HPCI (their protection actions, valves, turbines and pumps; src/bwr/rcic.ts, src/bwr/hpci.ts), RHR (src/bwr/rhr.ts), core spray (src/bwr/cs.ts), ADS (src/bwr/ads.ts), valves
and SRVs, steam line (header pressure; turbine, bypass, air ejector and feed pump turbine flows), CST valves, pump switches and feed train
valve travel, heater drain flows, the condensate/feed train solve (`network`) and the feed pump's
low-suction trip, core and recirculation (substeps), downcomer mixing, circulating water and condenser air
flows, turbine stage pressures (with the last step's extraction flows) and heaters, turbine work and the
shaft (substeps), heater shell inventories, cleanup reject, condenser, hotwell and CST, steel, the fuel heat-up
(src/bwr/heatup.ts; the heat it returns to the water replaces the core's), the break flow (recirculation line break) into the drywell, the drywell and vents, the suppression pool, then the vessel mass and energy and the pressure solve.

## Geometry and constants

| Symbol | Value | Meaning |
|---|---|---|
| `V`, `H`, `A` | 600 m³, 21 m, 28.6 m² | Free fluid volume, inside height, uniform free cross-section V/H |
| `Z` | BAF 5.6, TAF 9.3, SHR 11.5, FW 13.0, NWL 14.3, MSL 16.5 m | Elevations above the inside bottom: active fuel, top of shroud, feedwater sparger, normal water level, main steam nozzle |
| Core heat | from the kinetics (`u.heat` a number: that fixed heat, a test hook) | Heat to the coolant from the fuel node. Rated 3293 MW (`QC`) |
| Main steam line | Dome → line → inboard MSIV → outboard MSIV → header (throttle, pressure `Pl`). Inflow w = √((P² − Pl²)/(`RL` + `RM`/a1² + `RM`/a2²)), a = MSIV position (flow area ∝ position). `DPL` 0.3 MPa dome-to-throttle drop at rated flow (`PL0` 6.7 MPa), each MSIV 15 % of the R | Pipes hold no steam: Pl solved algebraically each step (bisection) so the inflow equals the outflow (a header node would have τ ≈ 0.2 s, too fast for dt 2 s). MSIVs shut and a valve beyond open: Pl = condenser pressure; everything beyond shut: Pl = P. Illustrative numbers (typical of the class), not from one plant |
| Turbine stop + control valves | w_t = `KT`·sv·fcv(cv)·Pl·ψ(Pc/Pl)/ψ*; fcv(x) = 1 − (1 − x)^1.5; `KT` so that valves wide open pass 105 % of rated (`VWO`) at 7.0 MPa dome | Choked ∝ Pl, subsonic factor near the condenser pressure (κ = 1.3). Control valve 84 % open at rated (`cvPos(w, P)` the lift for a flow). The characteristic is an illustrative shape, flattening near full open as a set of sequentially opened valves does. Stop valve: open/shut switch `u.sv`, trips shut in 0.2 s (`SVCLOSE`), opens in 5 s (`SVOPEN`). Control valve strokes in 5 s (`CVRATE`) |
| Bypass valve | w_b = `KB`·bp·Pl·ψ, `KB` = 0.25·WR/PL0 (`BPF` 25 % of rated at the rated throttle pressure, decided), linear; strokes in 0.5 s (`BPRATE`) | From the header straight to the condenser upper shell, throttled at constant enthalpy, so it arrives superheated (h of the dome steam); `condense()` takes any enthalpy. Stroke time illustrative (fast opening on a trip) |
| MSIVs | Two in series, open/shut switches `u.ms1`, `u.ms2`; 4 s stroke each way (`MSRATE`) | Closure 3–5 s is the usual specification. Undefined switch commands hold the valve. Protection hook: `u.trip = {turbine, msiv}` shuts the stop valve / both MSIVs whatever the switches |
| SRVs | `SRV` = 11 valves `{p, w}`: 4 × 1090 psig (7.617 MPa abs) rated 800,000 lb/h (100.8 kg/s), 4 × 1100 psig (7.686 MPa) 808,000 lb/h (101.8 kg/s), 3 × 1110 psig (7.755 MPa) 815,000 lb/h (102.7 kg/s); flow w·P/p × subsonic factor to the pool at 0.1 MPa | From a GE BWR/4 training lesson plan (NRC-hosted; group counts partly illegible in the OCR, read so that capacity ∝ set pressure, which it is for one valve model). Each valve: spring opens it fully above p, recloses below p − `BD` (0.25 MPa, illustrative; not in the source), latch `s.spr[i]`; or opened by hand, `u.srv[i]` true, or by ADS (valves 5–9, `ADSV`; see "ADS"). Open = spring, hand or ADS. No automatic relief logic or low-low set |
| Turbine stages | Throttle (header, Pl, h of the dome steam) → stop and control valves (isenthalpic) → first stage p1 → HP turbine, HP heater extraction at peH → HP exhaust pX → MSR and crossover (pressure drop `DMSR`·(w/w_R)², 0.055 MPa at rated; pass-through: no moisture separation or reheat) → LP inlet pLi → LP turbine, LP heater extraction at peL → condenser Pc. Rated (illustrative): p1 `P1R` 5.90 MPa (88 % of PL0), peH 2.40, pX `PXR` 1.38, pLi `PLIR` 1.325, peL 0.28 MPa | Stodola's cone law for each of the four stage groups, w = K·√((p_in² − p_out²)/(p_in·v_in)), with p·v at the inlet held at its rated value, so p_in = √(p_out² + (w/K)²) solved back from Pc (`stagePs(TK, wt, wsH, wsL, Pc, Pl)`; groups carry wt, wt − wsH, wt − wsH, wt − wsH − wsL; p1 ≤ Pl). K from the rated point (`calib`, `TK` in src/bwr/feed.ts: the rated extraction flows come from the heater design). The step uses the last step's extraction flows. 75 % flow: p1 4.42, peH 1.79, peL 0.21 MPa; 25 %: 1.47, 0.59, 0.07 MPa; at no flow every stage is at Pc. The control valves stay choked ∝ Pl whatever p1 |
| Turbine expansion | `ETAH` 0.83 HP from (p1, h0), `ETAL` 0.87 LP from (pLi, hX) | `expansion(p0, h0, η)` → h(p) = h0 − η·(h0 − h_s(p)), h_s from the inlet entropy (`satS` in common.ts). `turbineLine(ps, h0)` the whole line, carrying the stage pressures `.ps`; extraction leaves at h(pe), the rest exhausts wet at h(Pc) plus the windage heat. `work(wt, h0, line, wsH, wsL, hx)` → {hp, lp} W. Rated: hX 2553, exhaust 1941 kJ/kg; about 1090 MWe gross with the feed pump turbine's steam taken off the header (`PGR` 1102 MWe at the design condenser pressure; 1110 before). Efficiencies chosen for that output with the pass-through MSR |
| Shaft, generator, grid | One shaft at `NR` 1800 rpm; inertia constant `HIN` 5 s on PGR (E = HIN·PGR·ω²); generator `ETAG` 0.985; windage `PW0F`·PGR·ω³ (0.5 %); LP power lags its steam with `TRH` 5 s (MSR and crossover steam) behind the intercept valves iv | `tgStep(tg, hp, lp, PGR, dt)` in substeps of ≤ 0.05 s. Breaker closed: ω = 1 (infinite 60 Hz grid), Pe = ETAG·(hp + iv·PL − windage). Open: dE/dt = hp + iv·PL − windage. Intercept valves shut at once on a turbine trip (stop valve < 90 %) and on the fast closure; breaker open they are governed, open below 102 % and shut above 105 % speed; reopen at `IVRATE` 10 %/s. All illustrative |
| Breaker and turbine protection | Sync check `SYNC` 0.5 %; reverse power (shaft power below windage) for `TRP` 10 s trips it; a turbine trip (stop valve < 10 %) trips it; power–load unbalance `PLU` 40 % (pLi/PLIR − Pe/PGR) fast-closes the control valve (`trip.cvfast` in `valveStep`) and the intercept valves | `breaker(s, close)` the operator's switch (logged; returns '' or 'sync' / 'lock'). A trip locks the breaker open until the operator opens it. Overspeed 110 % and the control valve fast closure scram are in src/bwr/rps.ts. Typical settings, not one plant's |
| Condenser | Shell `VC` 4000 m³ of steam and air at one temperature Tc: Pc = p_sat(Tc) + Ma·R·Tc/VC (Dalton, R = 287); design circulating water `WCW` 38,000 kg/s at `TCW` 20 °C; bundle `UA0` 2.70×10⁸ W/K clean, `UAD` (`UA`) 2.4×10⁸ W/K at the rated air fraction; blanketing UA = UA0/(1 + (ya/`YA`)²), ya = pa/Pc, YA = 0.1; `PCMAX` 0.135 MPa | Steam saturated at Tc. Inflows `[w, h]` split into vapour w·(h − h′)/h_fg at Tc and liquid. Bundle: Q = m·c_p·(Tc − T_in)·(1 − e^(−UA/(m c_p))), w_c = Q/h_fg. Implicit each step: bisection on Tc for ρ″(Tc)·VC = Ms + (vapour − w_c)·dt, the air mass (updated first) held fixed over the solve, so the solve stays one-dimensional; UA follows ya(Tc) inside it. Liquid to the hotwell = inflow − storage change, at h′(Tc). Rated (two heater stages, drains pumped forward): 6.78 kPa (6.52 kPa steam + 0.26 kPa air), 37.7 °C, 2172 MW, CW out 33.7 °C. Illustrative numbers (38 m³/s and ~7 kPa are typical of an 1100 MWe unit; UA chosen to give them). `condSteady(ins, cw, pa)` the steady Tc with air partial pressure pa at the tubes (default `PA0`). Condensate leaves at Tc, i.e. subcooled against Pc when there is air. Fault `'condenser'` above PCMAX (LP exhaust rupture diaphragms) |
| Circulating water | One pump (`u.cwp` on/off) against a fixed system: w = √(`HCW`/(`KSYS` + `KCV`/x²)), HCW 0.15 MPa flat (no pump curve), 10 % of it across the open valve, so x = 1 passes WCW; x = 0.5 passes 33.3 t/s, 0.3 passes 26.8 t/s. First-order lag `TAUCW` 12 s (run-up and coast-down). Inlet temperature `u.tcw`, an operator input | In/out pipe only (decided): no river, cooling tower or pump curve. Butterfly valve `u.cwv` 0–1, no stroke limit (the flow lag covers it). Illustrative numbers. State `s.wcw` |
| Air in-leakage | `WLK` 0.009 kg/s (≈ 15 scfm) × nozzle factor from `PATM` 0.101325 MPa (constant at vacuum, zero at atmospheric); radiolytic gas `WRAD` 0.02 kg/s × Q/QR × main steam share of the steam leaving the vessel | Illustrative. The radiolytic H₂/O₂ is counted as air (R = 287) and is not taken out of the vessel inventory (10⁻⁵ of the steam flow). State `s.cd.Ma` |
| Steam jet air ejector | Removes `VSJ` 10 m³/s of shell-average gas (VSJ·Ma/VC kg/s of air) × clamp((Pm − 0.7 MPa)/0.5 MPa) × clamp((35 kPa − Pc)/10 kPa); motive steam `WSJ` 2.5 kg/s × clamp(Pm/1.2 MPa, 0, 1) | `u.sj` motive steam valve. Pm = `motiveP(s)`, the header pressure Pl (downstream of the MSIVs). The motive steam is a third outlet of the steam header beside the turbine and the bypass (solved with the header pressure in `steamLine`), so it flows with the stop, control and bypass valves all shut; with the MSIVs shut the SJAE has no steam. It goes to the condenser at h″. The extraction pressures follow the turbine flow wt; the heaters are designed on the rated turbine flow `WTR` = WR − WSJ. VSJ is an effective volume: a real ejector draws air-rich gas from the air-cooling section through a much smaller suction. Rated air partial pressure `PA0` = (WLK + WRAD)·R·T/VSJ = 260 Pa |
| Mechanical vacuum pump | `VVP` 2.2 m³/s × clamp((Pc − 7 kPa)/23 kPa, 0, 1) | `u.vp` on/off. From atmosphere (empty condenser, 20 °C water) to 39 kPa in 30 min, 19 kPa in 1 h, 12 kPa in 2 h, ~9 kPa in 5 h |
| Vacuum breaker | `WVB` 20 kg/s × opening × nozzle factor from atmosphere, never filling past atmospheric within a step; strokes in 20 s (`VBRATE`) | `u.vb` open/shut, manual. From rated vacuum to atmospheric in about 5 min. No reverse flow when the shell is above atmospheric |
| Hotwell | `HWM` 600 t capacity, normal half full, `HWD` 4 m deep at full (illustrative); its own mass `Mh` and temperature `Thw` | Mixes the condensate (at Tc), makeup at `TMK` 30 °C, and the condensate pump's draw. Design temperature `THW` 37.7 °C (the condenser at rated; the extraction constants are computed with it). Makeup from the condensate storage tank through the makeup valve, reject to it through the reject valve (`MKMAX` is kept as the controller's range) |
| Condensate storage tank | `CSTM` 1900 t (about 500,000 US gal), `HCST` 12 m tall, level ∝ mass, open to the air (`PATM`); starts 70 % full (`init({cst})`) at `TMK` 30 °C; its own mass `Mcst` and temperature `Tcst` | Makeup valve (CST → condenser): `KMU`·x·√(PATM + ρg·(h − `ZMU`) − Pc), ZMU 3 m, about 100 kg/s fully open from a 70 % full tank under vacuum (`muFlow`), falling to 0 as the tank goes from 2 % to empty (outlet uncovering); enters the hotwell at h′(Tcst). Reject valve (condensate pump discharge → CST): `KRJ`·x·√(Pcd − PATM − ρgh), about 100 kg/s from 2.4 MPa (`rjBack` the back pressure); a branch of `network` at the condensate pump discharge, so the condensate pump carries it (`wcp` = LP line + reject). The CST mixes the reject at h′(Thw); no heat loss to the air. Both valves stroke ≤ 10 %/s (`CRATE`); `u.mu`, `u.rj` demands, `s.xmu`, `s.xrj` positions. Fault `'cst'` when it overfills. Sizes and elevations illustrative; no fill from demineralised water, RCIC draws from it (src/bwr/rcic.ts); no other users (HPCI, CRD) yet |
| Train | Hotwell → condensate pump → polisher → LP heater → feed pump → HP heater → feed valve → check valve; min-flow line from the feed pump discharge to the condenser | Pipes hold no water. `network(o)` solves each step for the condensate pump discharge Pcd, feed pump suction Ps and discharge Pd: bisection on Ps outside (supply from the condensate side falls, the feed pump's draw rises with Ps), on Pd and Pcd inside; each branch flow is monotonic in its node pressures. Every pump passes exactly what the lines downstream take (mass). Overall numbers kept from the original lumped pump: total shutoff `H0` 10 MPa over the hotwell, rated discharge PCD + H0 − `KPU`·W² (KPU 0.24), so the feed valve is still 74.5 % open at rated |
| Condensate pump | ΔP = φ·`HC0` − `KCP`·w², HC0 2.6 MPa, KCP 0.08 Pa/(kg/s)² (0.26 MPa at rated); constant speed, run switch `u.cp` | Suction at the impeller Pin = Pc + ρg·(`ZS` + `HWD`·fraction full), ZS 1 m pit. NPSHa = (Pin − p_sat(Thw))/ρg (3 m at half full, saturated); NPSHr = `NPR`·(w/WR)², NPR 2 m. φ = 1 while NPSHa ≥ NPSHr, falling linearly to 0 at NPSHa = NPSHr/2 (closed form: a quadratic in w², `cpFlow`); times hw/0.02 below 2 % (suction uncovering, vortexing). Stopped: a resistance KCP·w² (check valve: no reverse flow). All illustrative |
| Heater drains | HP shell `VHS` 30 m³, LP shell with drain tank `VLS` 60 m³ (fraction full `Mhs`/`MHS`, `Mls`/`MLS`), saturated at the shell pressure; HP drain valve `KDVH`·x·√(psH − psL) (linear); drain pump f·`HDP0` − `KDPP`·w², HDP0 3.5 MPa, 0.5 MPa lost at rated drains, suction psL + ρg·`ZDT` (5 m), f = level/0.1 below 10 %, discharge valve conductance `KDVL`·x, check valve; both valves half open (`XD0`) at rated; travel 10 %/s (`DRATE`) | HP drains cascade to the LP shell (they flash there: `stage(…, ins)` takes them as heat w·(h − h′(ps))); LP + cascaded drains are pumped into the condensate line after the LP heater (a branch into the feed pump suction node of `network`). Rated: drains 579 kg/s (`WDD`), LP extraction only 163 kg/s, HP heater inlet `THPI` 127.4 °C (LP outlet 126.5 °C mixed with the drains), condensate pump 1209 kg/s; `KFP` re-chosen (0.181) so the feed valve stays 74.5 % open. Tube flooding: above `LFL` 60 % the heated fraction a = (1 − level)/0.4 and the outlet is Tin + a·(T_sat(ps) − TTD − Tin). High-level dump (plant overflow): above `LDU` 80 % a valve opens (fully at 90 %) to the condenser, `KDDH`/`KDDL`·x·√(ps − Pc), sized for 1.4 × the shell's rated drains. With extraction steam the shell is at most at the extraction pressure (non-return valve); flash steam the tubes can't condense vents to the condenser (`f.wv`). `fail(s, 'hdv', on)`: the HP drain valve fails shut (event). All volumes, levels and pump numbers illustrative |
| Polisher, LP heater drop | `KPOL`·w² 0.13 MPa, `KLP`·w² 0.10 MPa at rated | Polisher a pressure drop only (no chemistry) |
| Feed pump | ΔP = n²·`HF0` − `KFP`·w², HF0 = H0 − HC0 = 7.4 MPa, KFP 0.181 (chosen so the rated discharge matches the lumped-pump design point); turbine-driven, run switch `u.fp`, speed `u.n` | Speed state `s.n` changes at most 10 %/s (`NRATE`); stopped, tripped or at zero speed the pump is the resistance KFP·w², so below ~2.5 MPa the condensate pump feeds the vessel through it. Driven by its own turbine on header steam (see "Pump heat"). Shutoff of the two pumps at speed n: `shutoff(n, pc, Mh, dp)` = max(Pin + HC0, drain pump suction + HDP0) + n²·HF0 (10.04 MPa full speed, 7.37 MPa at 80 % on the condensate pump; about 11.2 MPa while the drain pump runs: it injects at the feed pump suction with more head). Low suction pressure trip: Ps < `PLO` 0.7 MPa for `TLO` 5 s sets the latch `s.fpt` (illustrative setting), cleared only by `u.fp` false; while tripped the speed runs down to 0. If Ps would fall below the vapour pressure at the LP heater outlet, the pump cavitates and delivers only what reaches its suction (`f.cav`). |
| Min-flow valve | flow `KR`·xr·√(Pd − Pc), linear; KR sized for `WMIN` = 25 % of rated (447 kg/s) open at 9.9 MPa; stroke ≤ 20 %/s (`RRATE`); `u.rv` demand, `s.xr` position | Returns feed pump discharge water to the condenser at the LP heater outlet enthalpy (it flashes there) |
| HP heater + piping drop | `KLN`·w², KLN = 0.094 Pa/(kg/s)² | 0.3 MPa at rated flow |
| Feed valve | drop w²/(`KV`·x²)², KV = 2.31 (kg/s)/√Pa, quadratic characteristic; stroke ≤ 10 %/s (`FRATE`) | Zero flow if the drop would be negative (check valve). `fwFlow(n, x, P, Mh)` the steady train (condensate pump on, min-flow shut, drain pump at its design opening `DPD`), inverse `fwValve(w, n, P)` (rated drains `WDD` forward). Rated 1788 kg/s at 74.5 % open; 2364 kg/s wide open at 7 MPa (2261 at step 5, the condensate pump short of NPSH; 2400 kg/s before step 5) |
| Startup feed valve | In parallel with the feed valve, same quadratic characteristic, conductance `RSU` = 0.085 of it: the pair pass w = KV·(x² + RSU·xs²)·√ΔP; stroke ≤ 10 %/s | Wide open about 290 kg/s (16 % of rated) with the feed pump holding 2.2 MPa over the dome; `f.wsu` the flow through it (its share of the conductance). Size illustrative (startup and low-power valves are typically 10 to 20 % of rated flow) |
| Feedwater heaters | LP: extraction pressure pe = the LP turbine's stage pressure peL, rated `PEL` 0.28 MPa; HP: the HP turbine's peH, rated `PE` 2.40 MPa (Stodola, see Turbine stages); valve flow `KX`·e·√(pe² − ps²) (`KXL`, `KXT`); shell condenses ws = fw·(h(T_out) − h(T_in))/(h(pe) − h′(ps)); T_out = T_sat(ps) − `TTD` (3 K) | Two stages of the same model (`stage(H, …)`): LP before the feed pump (condensate flow), HP after it (feed flow to the vessel). Extraction pressures are the turbine's stage pressures: they fall with the turbine flow, and a stage that takes more steam draws its own pressure down (less flow through the groups below it). The shell pressure ps is where the valve passes what the shell condenses (bisection on the shell saturation temperature). Design point: rated flows, 5 % drop across each open valve; LP 126.5 °C out (`TLPD`), ws ≈ 163 kg/s with the HP drains cascaded in (375 kg/s without); HP 216 °C out from `THPI`, ws ≈ 417 kg/s (wet steam on the expansion line). `u.exl` and `u.ext` (e) 0–1 valve openings (`exl` defaults to `ext` if absent). HP outlet follows T_out with `TAU.h`. `heaterL`, `heater(wst, e, fw, Tin, line)` → {T, pe, ps, ws, hx, hd}; `train(wst, eL, eH, fw, Tin, line)` the steady train with the drains cascaded and pumped forward; `heaterT(wst, e, fw, Tin)` both valves at e; `heatBalance(Q, P, e)` the steady {W, Tfw}. Drains: see the row above |
| `TAU.c` | 10 s | Subcooled water condenses steam towards saturation |
| `TAU.b` | 0.7 s | Flash voids `Mfl` (steam made beyond what the core boils, as in a depressurisation) leave the mixture |
| `VDC` | 100 m³ | Downcomer + lower plenum liquid (illustrative); mass `dcMass` = VDC·ρ, at most 60 % of the water |
| `TAU.h` | 60 s | Feedwater heater outlet temperature (heater and piping holdup) |
| `TAUF` | 2 s | Voids from bulk flashing (generation beyond what the heat makes: gen − (Q + Q_steel)/h_fg) rise out more slowly than core boiling voids; state `Mbf`, part of the level. Illustrative |
| Vessel steel | `CST` 6×10⁸ J/K (≈1200 t at 500 J/kg/K), `UAS` 1 MW/K to the water, `UAL` 4200 W/K to the drywell at `TDW` 50 °C | One node, implicit exponential (`steelStep`), exact energy split: heat to the water Qs and loss Ql are the step means. About 1 MW lost at rated; lags the water ~10 K at 55 °C/h. Illustrative. Init: steady between water and drywell |
| Level instruments | Instrument zero `IZ` 538 in (13.67 m) above vessel zero; `LV` L8 +44, L7 +29, L4 +17, L3 0, L2 −48, L1 −160 in | Peach Bottom 2/3 for the zero, L3, L2 and L1 (technical specification bases); L8, L7 and L4 keep typical BWR/4 heights (582, 567, 555 in above vessel zero). TAF = −172 in, normal ≈ +25 in. `toIn(z)`, `fromIn(in)`. `s.f.lin` the level in inches. No reference-leg or density errors: the instrument reads the model level |
| Suppression pool | `MPOOL` 3.8×10⁶ kg at `TP0` 32 °C, surface `APOOL` 1100 m²; service water `TSW` 30 °C for the RHR heat exchanger; stop at `TPMAX` 100 °C | Mark I-type, generic. SRV steam condenses completely (mass and h″ into the pool). Limits `PLIM`: 35 °C normal, 43.3 °C (110 °F) scram, 48.9 °C (120 °F) depressurise (typical BWR/4 technical specifications); shown on the page, no automatic action. Pool cooling is RHR's (see RHR). Fault `'pool'` |

## Core (src/bwr/core.ts)

All numbers BWR/4 class (the plant type, docs/design-basis.md); illustrative unless stated.

| Symbol | Value | Meaning |
|---|---|---|
| `QC`, `PRC`, `WCR` | 3293 MW, 7.0 MPa, 12,900 kg/s | Rated power, dome pressure, core flow (BWR/4 ~102 Mlb/h) |
| `LAM`, `BF`, `BETA` | λ 0.0124 … 3.01 /s, U-235 group fractions (Keepin), β = 0.0056 | Six delayed groups; β lowered from 0.0065 for a mid-cycle core with Pu. `LAMBDA` 4×10⁻⁵ s is not needed by the prompt-jump form (kept for reference) |
| `SRC` | 1 W | Source in power units: subcritical power SRC/(β − ρ), ~8 W with the rods all in |
| `AV`, `AD`, `AM` | −1×10⁻³ /% void, −2×10⁻⁵ /K, −2×10⁻⁵ /K | Local void, Doppler (fuel temperature along the shape), moderator (subcooled water). Reference hot zero power, `TREF` = T_sat(7 MPa). GE BWR Technology Manual ch. 1.7 (NRC ML11258A296) gives −1×10⁻³ per % void and −1×10⁻⁵ per °F fuel as typical |
| `NZ`, `M2`, `DEXT` | 24, 65 cm², 0.1 m | Axial nodes, migration area (one group), extrapolation distance beyond the fuel ends |
| `BSK`, `STGT`, `GZ` | 0.35, peaking 1.53 at 44 % height | Rated shape: chopped sine × (1 + BSK·(1 − 2z)); G(z) the fixed k∞ profile (fuel zoning) that gives it at rated with all rods out, k = 1 there |
| `MCF`, `RF` | 5×10⁷ J/K, 1×10⁻⁷ K/W | Fuel node: τ = 5 s, 615 °C average at rated. All heat is deposited in the fuel |
| `DL`, `DF` | λ 1/1.5 … 1/1.5×10⁶ s; Σf = 0.0693 | Seven decay-heat groups driven by fission power; least-squares fit to 0.065·(1 + t)^−0.2 of the total (within 3 % from 1 s to 3 days) |
| `AF`, `LC`, `VCH` | 7.5 m², 3.7 m, 30 m³ | Core flow area (764 bundles × ~0.0098 m²), heated length, chimney + standpipes + separators volume at the exit void |
| `C0`, `VGJ`, `TAUV` | 1.1, 0.25 m/s, 0.7 s | Zuber–Findlay drift flux; voids relax to their targets with TAUV |
| `NG`, `NPOS`, `NOTCH` | 4, 48, 2 | Rod groups; positions 00 (in) … 48 (out) span the active fuel; a notch is 2 positions (6 in) |
| `GW` | 0.045, 0.045, 0.016, 0.058 | k∞ lost where group g covers a node (its share of the rods × a rodded lattice's loss). Groups in withdrawal order: 1, 2 deep (shutdown margin), 3 startup (critical on it), 4 power. Illustrative |
| `XRATED` | all out | Rated rod pattern (the calibration point of GZ) |
| `NROD` | 8 | Rods per group, moved one at a time; a rod notch moves the group NOTCH/NROD = 0.25 positions |
| `RODRATE` | a notch per 4 s | Drive speed of one rod (x per second: 1/96); a group moves at RODRATE/NROD |
| `TSD`, `VSC`, `TSCRAM` | 0.2 s, 1/2.7 per s, 2.9 s | Scram: pilot valve delay, then the accumulators drive every rod in at VSC; all in from fully out by TSCRAM (BWR/4 technical specifications: 90 % in within about 3 s) |
| `WCRD` | 3.8 kg/s | CRD pump flow (60 gpm) from the storage tank into the vessel while the pump runs (`u.crd` true) |

Kinetics: 1-D prompt-jump kinetics on the NZ axial nodes, with the diffusion operator A of the axial shape
below and precursors per node and group in power units, cz_i(z) = Λλ_iC_i(z):
A·φ = (1 − β)·F·φ + Σ_i cz_i + SRC, dcz_i/dt = λ_i(β_i·F·φ − cz_i), F(z) = k∞(z) with the feedback and the rods;
implicit Euler for cz_i, solved together with φ (one tridiagonal solve per 0.05 s substep). φ is the fission
power by node, n = mean φ, the shape s = φ/n. Because the precursors stay where the power was, the shape in a
transient is not the eigenvalue shape of the core as it is now: when the rods come in from below, the flux
there falls with the delayed neutrons rather than moving up at once (see "Control rods" for the scram).
Reported reactivity `core.rho` is a reactivity meter's reading: inverse point kinetics on n,
ρ = β − (Σc_i + SRC)/n with dc_i/dt = λ_i(β_i n − c_i) (`core.c`); steady, it equals 1 − 1/k of the static solve
(subcritical with the source, it reads −SRC/n). The period `core.per` is a period meter's: d(ln n)/dt per substep
through a 3 s lag (TPER), inverted, so it reads the same at every time step. The page calls the core critical within
±0.01 $ (there the stable period is over 1000 s, shown as steady), subcritical or supercritical outside it, and gives
the power trend from the period separately: subcritical with the power rising is the source multiplying after a rod
pull, and right after a fast reactivity change (a rod notch, the voids catching up) the power can briefly move against
the reactivity's sign, as a real reactivity meter shows it (the prompt jump). Prompt critical (1 − 1/k of the current shape at β or above, or
a solve that loses positivity) latches `core.pc` → fault `'prompt'`. Decay groups dD_j/dt = λ_j(f_j n − D_j).
Fuel: MCF·dTf/dt = n + ΣD − (Tf − T_sat)/RF, exact per substep; the heat to the coolant is the fuel
energy balance over the substep.

Axial shape (the fix for the cold-feed response): one-group diffusion over NZ nodes; the static (eigenvalue) form,
−M²φ″ + φ = (k∞(z)/k)φ, φ = 0 at DEXT beyond the fuel ends, finite differences. k∞(z) = G(z)·(1 + f(z))·(1 − R(z)),
f = AV·100·α(z) + AD·(Tc + (Tf − Tc)·s(z) − TREF) + AM·(Tc − h_sub(z)/c_p − TREF), with the node voids α,
the node subcooling h_sub and the lumped fuel temperature Tf spread along the shape s. G(z) is computed once:
G = (A·s*)/(s*·(1 + f_rated)) for the rated target shape s* (STGT) with all rods out (so k = 1 there).
R(z) = Σ_g GW_g·c_g(z), c_g the fraction of node z the group covers: the rods enter from the bottom, so a
group at withdrawn fraction x covers the fuel up to (1 − x)·LC. The static form gives the steady states and
the rod searches (k from the Rayleigh quotient, shifted inverse (Wielandt) iterations); in a transient the
kinetics above solve the same operator with the delayed neutrons. With the fixed-heat test hook (no kinetics)
the shape follows the feedback by two Wielandt iterations a substep. The fission power
is n·s(z) and goes into the coolant along s. `steady(Q, W, Δh, P, x)` solves shape, voids and (without x)
the critical rods along the withdrawal sequence together (init); `seq(t)` the sequence (groups 1 to 4 one
after the other), `rodsFor(f, s, ρ)` the sequence point for reactivity ρ with the shape held, `shapeAt(f, x,
s)` the converged shape and its ρ.

Control rods: four groups of `NROD` = 8 rods (a BWR/4 pulls one of its 137–185 rods at a time through a
sequence of many groups; a group stands for a step of it), bottom entry. The rods move one at a time over the
whole core, a notch per 4 s: a group target is taken to the nearest rod notch (`rodStep`, a quarter position
of the group; a group init left between notches keeps its offset until it is fully in or out), and the group's
position is the mean of its rods'. Its rods are taken as spread evenly over the core (no radial shape), so its
worth goes with that mean and one rod's notch is an eighth of the group's: about 0.03 $ of group 3 near
critical, a period of a few minutes. A group's full travel takes 24 × 8 × 4 s ≈ 13 min. Hot zero power: critical with groups 1 and 2 out,
group 3 near 19, group 4 in; a notch of group 3 there is about 0.2 $ (a period near 30 s). At 100 °C critical
near 11 (about 0.35 $ a notch). All in −0.12 hot (k ≈ 0.89), all out +0.062 (the rated feedback). Rated:
all out. With rods in from below and no voids the shape is top-peaked (about 2.4 at 73 % height at hot zero
power, from the fuel zoning and the rods): bottom-entry rods do not cure
that, they add to it, as in a real BWR at startup; the voids at power bring it down. Group 4 half in at rated:
−6 % power, peak moves up. A few notches of group 4 at rated (shallow rods) move the power up, the
boiling boundary rises and the core-average void falls (0.395 → 0.38 at position 40) enough to cancel their
worth: +1.6 % power at position 40, +3 % at 32. A real core loses a little power to shallow rods. The
one-group axial model (M² 65 cm²) is loosely coupled, so the shape moves far for a small change in
k∞.

Scram from rated (reactivity meter, with the feedback): −0.3 $ at 0.5 s, −0.9 $ at 1 s, −3.6 $ at 1.5 s, −11 $
at 2 s; fission power 77 %, 49 %, 19 %, 6 %. With the rated shape frozen the rods would be worth
−6.8 $ at 1 s; the delayed neutrons put a real core between the two. A real BWR scram also builds up slowly
at first (the worth comes mostly past about 40 % insertion); the model's insertion is a little faster than the
BWR/4 technical specification limits (NUREG-1433: 5 % in by 0.44 s, 20 % by 1.08 s, 50 % by 1.83 s, 90 % by
3.35 s; here 0.34, 0.74, 1.55, 2.63 s). Not compared with a plant's scram curve. The scram speed hardly sets the
turbine trip or load rejection pressure peak: that comes at about 6 s, from the fuel's stored heat (about 9 GJ
in 6 s, fuel time constant 5 s) against 25 % bypass; rods all in at 0.2 s would give 7.40 MPa instead of 7.52. A larger M² (100 cm², closer to a voided lattice) only trims that (+1.2 % at 40), and 150 cm² breaks the
cold-feed calibration, so M² stays.

CRD hydraulics (minimal): the CRD pump (`u.crd`, absent: stopped, so the other systems' tests run without
it; the page starts it running) takes `WCRD` from the storage tank into the downcomer at the tank's
temperature, mixing with the feed. Rods move only while it runs; the scram uses the accumulators (always
charged) and works either way. The scram moves every rod in after `TSD` at `VSC`, from wherever it is.
`init({crd: true})` starts with it running: its water is part of the steam `gen` (the feed is `gen − WCRD`) and of
the downcomer's subcooling, so the page's scenarios start steady with it (without that, at hot standby its 3.8 kg/s
of 30 °C water, a fifth of the feed there, added about 0.007 $ to the start transient).
Why: in a point model a colder feed removed voids at the bottom of the boiling length, where α is steepest
in x, while the extra power went in along the whole height, mostly into the high-quality upper core, so it
restored few voids: 54 K colder feed gave +33 % (a real BWR/4: some 15–20 %, no scram). A cosine or
bottom-peaked fixed shape (+25 to +38 %) or subcooled boiling (+29 to +32 %) did not change that; letting the
shape move down to where the voids were lost does (+17 %).

Core voids (`voids(Q, W, Δh_in, P, s, L)`): the core sits under the water and the chimney, so it boils at the core
exit pressure P_c = P + g·ρ_m·(L − TAF), ρ_m = (1 − α_e)ρ′ + α_e·ρ″ the chimney mixture, L the level (default the
normal water level). Its water needs the extra enthalpy Δh_hd = h′(P_c) − h′(P) on top of the inlet subcooling to
boil. The heat goes in along the shape s; equilibrium quality from the heat so far,
x = (Q·∫s − W·(Δh_in + Δh_hd))/(W·h_fg) (properties at P_c, W at least 100 kg/s); boiling boundary zb where it
reaches 0; α(x) = x/(C0(x + (1 − x)ρ″/ρ′) + ρ″·Vgj/G), G = W/AF; each node's void the mean over four points in
it, the core average the mean of the nodes (each relaxes with TAUV). The node subcooling for the moderator
feedback is counted below saturation at the dome pressure. The chimney is at the dome pressure (its own head left
out): the core water flashes there, so its void α_e is that of x_d = (Q − W·Δh_in)/(W·h_fg(P)); the vessel's
flashing term counts W·x_d as the core's steaming. Without s, the steady shape (`steady`).
Rated: zb 0.242, x_e 0.138, average 39.3 %, exit 67.7 %, P_c − P 13 kPa.

Why the head: without it the core boiled at the dome pressure, and at 0.1 MPa (ρ′/ρ″ ≈ 1600) heat-up power of
10–30 MW made 30–50 % voids (−7 to −11 $), which collapsed as the pressure rose and outweighed Doppler and
moderator (about −1.3 $ from 100 to 286 °C): with the rods held the power rose during heat-up. A real core
heats its water only a few kelvin at heat-up power and boils up to about 10 K above the dome's saturation temperature
at 0.1 MPa (less once the chimney flashes) (1.2 K at 1.5 MPa, 0.3 K at 7 MPa), so it stays subcooled and the reactivity falls as it heats; the
rods come out during heat-up. With the head, groups 1–2 out and group 3 at 40 %, 10 MW and 20 % core flow:
+1.3 $ at 100 °C, +0.6 $ at 200 °C, −0.1 $ hot, no voids until about 250 °C.

`coreStep(k, inp, dt, flow)` runs ceil(dt/0.05) substeps with P, T_sat, Δh_in and T_in held: rods (to
`inp.rods` at the drive speed while `inp.crd`, or the scram),
kinetics, decay, fuel, then `flow(h, k)` (the recirculation substep) and the void relaxation. Returns the
mean heat to the coolant. `coreInit(q, Tc, Tin, v, x)`: steady at heat q (decay groups at equilibrium,
long operation), rods along the sequence where it is critical unless x (array of 4) is given; q ≤ 0 gives
a shut-down core (rods x, default all in) at the source level.

## Pump heat (src/bwr/pumps.ts)

A pump's shaft work all ends up in the water it pumps: its losses heat the water at once, its hydraulic
work later, through the valves and pipes downstream. Mechanical losses (bearings, seals) go to the water
too. Shaft power on a centrifugal power curve with the affinity laws:

P = n³·PR·(C0 + (1 − C0)·w/(n·WR)), PR = WR·ΔPR/(ρR·ηR), and at least w·ΔP/(ρ·EMAX)

with `C0` 0.5 (half the rated power at shutoff), `EMAX` 0.88. The temperature rise of the pumped water w at T,
ΔP its pressure rise: ΔT = (P/w − (1 − βT)·ΔP/ρ)/cp, β the liquid's expansion coefficient (from `liqRho`):
the shaft work per kg less the enthalpy that compression alone adds at constant temperature. Near shutoff the
flow is taken as at least 2 % of rated and the rise capped at `DTMAX` 50 K; no flow, no rise (no casing).

| Pump | Rated flow, ΔP, η | Rated shaft power | Where the heat goes |
|---|---|---|---|
| Recirculation (`RCP`) | 4300 kg/s, 1.6 MPa, 0.85 | 10.7 MW = `QRP` | Vessel water (`U`) and the downcomer mix (`udc`), i.e. the core inlet; nothing with the breaker open |
| Feed (`FPP`) | 1794 kg/s, 6.83 MPa, 0.80 | 16.3 MW | Feed between the feed pump suction `Tm` and the HP heater inlet `f.Thi` (+1.0 K at rated); the min-flow water leaves at `Thi` |
| Condensate (`CPP`) | 1220 kg/s, 2.48 MPa, 0.80 | 3.8 MW | Condensate before the LP heater (+0.2 K), and the reject to the CST |
| Heater drain (`DPP`) | 574 kg/s, 3.0 MPa, 0.75 | 2.4 MW | The drains it forwards (+0.7 K) |
| CRD (`CRDP`, src/bwr/sim.ts) | 3.8 kg/s, P + 1 MPa, 0.5 | 0.06 MW | Its drive water |

Rated design: the rated steam flow is `WR` = (QR + QRP)/(h″ − h_fw) (src/bwr/steam.ts; `QRP` is a constant that a
test checks against `RCP`); the core's rated design point (`RATED`, src/bwr/core.ts) takes the pump heat off the
inlet subcooling; `init` takes the pump's heat off the core heat that makes `gen`; `heatBalance(Q, P, e, qp)`
adds `qp` (`rpHeatAt(n)` = n³·QRP at MG set speed n). The heater design (`design()`, src/bwr/feed.ts) includes
the condensate, drain and feed pump rises, so the rated feed is still 216 °C (`THPI` is the HP heater inlet
after the feed pump, `TMD` the feed pump suction). `train()` adds the rises on the rated curves at full speed,
the feed pump passing at least `WMIN` (the min-flow line in A).

**Feed pump turbine.** It takes saturated steam from the main steam header (a fourth outlet of `steamLine`,
`fd`, beside the turbine, the bypass and the air ejector, so it is lost with the MSIVs) and exhausts to the
condenser. Enthalpy drop Δh = `ETAT`·(h″(Pl) − h_s(pc)), `ETAT` 0.78, h_s the wet steam at the condenser
pressure with the entropy s″(Pl); all of Δh is shaft work. Drive steam = last step's pump shaft power `s.Pfp`
over Δh at last step's header pressure, up to the governor valve's capacity `KFX`·`WFD`·Pl/PL0·ψ (3 × rated
drive flow; `WFD` 21.5 kg/s, 1.2 % of WR, at rated); exhaust h″ − Δh to the condenser. When it gets less
power than the pump took (`f.fsl`), the pump's speed target is cut to n·∛(available/taken) and the speed
follows at `NRATE`; a stopped pump starts only if the turbine can get steam at all. So the energy the feed
gets is taken out of the drive steam, one step late. Rated turbine flow `WTR` = WR − WSJ − WFD; the
condenser design and the Stodola constants include the drive turbine's exhaust, and the gross output is
about 1090 MWe (1110 before). Real BWR/4 feed pump turbines run on reheated crossaround steam at power and
switch to header steam at low load.

Consequences: an MSIV closure is a loss of feed (the feed pump coasts down within seconds; a BWR/4 has
RCIC and HPCI for this; see "RCIC" and "HPCI"); without them the level boils down at about 0.1 m/min after a rated
isolation (L2 after about 8 min) until the vessel is depressurised below the condensate pump's shutoff
(≈ 2.4 MPa with flow), which then feeds through the idle feed pump (tests/bwr/plant.test.mjs).

## Recirculation (src/bwr/recirc.ts)

One loop standing for two loops and 20 jet pumps. Pump on an MG set: speed follows the demand `u.mg`
through the speed limiter (2 %/s, ≥ 20 % while the breaker `u.rp` is closed); breaker open: coastdown
e^(−t/5 s). Two momentum equations, implicit (linearised, numerical Jacobian) per substep:

- drive: `ID`·dWd/dt = n²·HS − KPP·Wd|Wd| − KLP·Wd|Wd| − (1 + KN)·Wd|Wd|/(2ρAN²) + ΔP_suction
- core: `IC`·dWc/dt = ΔP_jet + ΔP_nat − (KC1 + KC2·φ²)·Wc|Wc|/ρ, φ² = 1 + x_e(ρ′/ρ″ − 1)

Jet pump (mixing-section momentum over the throat AT): ΔP_jet = [Wd²/(ρAN) + Ws²/(ρ(AT − AN)) − Wc²/(ρAT)]/AT
− (1 + KS)Ws²/(2ρ(AT − AN)²) + (KDF − KFT)Wc²/(2ρAT²), Ws = Wc − Wd (signed squares). Natural head
g[(LC + HCH)ρ_dc − LC·ρ̄_core − HCH·ρ̄_chimney]. Losses are linear below 2 % of rated drive flow so a
stopped loop settles.

| Symbol | Value | Meaning |
|---|---|---|
| `WDR`, `HPR` | 4300 kg/s, 1.6 MPa | Rated drive flow and pump head (M = 2) |
| `AN`, `AT` | 0.09 m², 0.566 m² | Nozzle and throat areas, 20 jet pumps together |
| `KN`, `KS`, `KDF`, `KFT` | 0.05, 0.1, 0.73, 0.1 | Nozzle, suction, diffuser recovery, throat friction |
| `HS`, `KPP` | 2.0 MPa shutoff, (HS − HPR)/WDR² | Pump curve n²·HS − KPP·W² |
| `KLP`, `KC1`, `KC2` | from the rated point | Drive loop loss; core single-phase (40 %) and two-phase (60 %) losses; rated core Δp 0.171 MPa = jet 0.135 + natural head 0.036 |
| `HCH`, `ID`, `IC` | 5.3 m, 150 /m, 15 /m | Chimney height (TAF to separators), loop inertias L/A |
| `MGRATE`, `NMIN`, `TCD` | 2 %/s, 20 %, 5 s | Speed limiter, minimum speed, coastdown time constant |

## Scram

`scram(s)` latches `s.scram = {t, P0}`: the rods drive fully in (`TSD`, `VSC`) whatever `u.rods` says, and the
kinetics and decay groups give the power (about 5 % at 10 s, 3.3 % at 1 min, within 15 % of `decayFrac`
from 1 min on). `reset(s)` hands the rods back to `u.rods` (the page puts the group sliders at 00 on scram). With the
fixed-heat test hook, P0 = q (default `s.f.Q`) and the heat is P0·`decayFrac`(t − t_scram) as before. `decayFrac(t)` = 0.935·(0.93·e^(−t/2) +
0.06·e^(−t/10) + 0.01·e^(−t/80)) + 0.065·(1 + t)^(−0.2): fission power with the rods in (prompt drop,
then two delayed-neutron tails) plus decay heat in Way–Wigner form for long operation at P0. Gives
100 % at 0, ~7.5 % at 10 s, 3.3 % at 1 min, 1.3 % at 1 h, 0.7 % at a day — rough, not a fitted curve.
`decayFrac` remains for the fixed-heat hook and as the reference curve for the decay groups.

## Reactor protection (src/bwr/rps.ts)

Protection is part of the plant, not a controller: `step()` runs it first, on the start-of-step signals, and it
acts whatever the operator's switches and M/A settings say. Each trip compares one signal with its setpoint;
a trip that fires latches (seals in) and is logged with the sim time. Trips are grouped: any scram trip scrams
(`scram(s)`), any isolation trip shuts both MSIVs (`u.trip.msiv` inside the plant), a turbine trip shuts the
stop valve, a feed pump trip stops the feed pump (its speed runs down at the normal rate). The MSIV and stop
valve position switches are read again after the valves have moved in the step, so a closure scrams in the
same step. `reset(s)` clears every latched trip whose signal has cleared (or that the mode switch now
bypasses) and logs what stays in; the scram clears once no scram trip is left. The page's Scram button is
`manualScram(s)` (logged); the mode switch is `setMode(s, m)` (Shutdown scrams at once). `init({rps: false})`
runs the bare physics (the physics tests do).

Setpoints are typical BWR/4 values from technical specifications and training material, not those of one
plant. Level setpoints are inches above instrument zero.

| Group | Trip | Setpoint | Modes |
|---|---|---|---|
| Scram | Reactor high pressure | 1045 psig (7.31 MPa abs) | all |
| Scram | Reactor low level | L3, 0 in | all |
| Scram | APRM high flux | 120 % (the flow-biased trip's clamp) in Run, 15 % in Startup and Shutdown | all |
| Scram | MSIV closure | either MSIV below 90 % open | Run |
| Scram | Turbine stop valve closure | below 90 % open with first-stage pressure above 30 % of rated | all |
| Scram | Turbine control valve fast closure | the power–load unbalance (load rejection) with first-stage pressure above 30 % | all |
| Scram | Condenser low vacuum | 23 inHg vacuum (23.4 kPa abs) | Run |
| Scram | Mode switch in Shutdown | | Shutdown |
| Scram | Drywell high pressure | 2 psig (0.115 MPa abs) | all |
| MSIV isolation | Reactor low-low level | L2, −48 in (Peach Bottom isolates the MSIVs at L1) | all |
| MSIV isolation | Main steam line low pressure | 850 psig at the header | Run |
| MSIV isolation | Main steam line high flow | 140 % of rated | all |
| MSIV isolation | Condenser low vacuum | 7 inHg vacuum (77.6 kPa abs) | Run (as with the startup bypass switch) |
| Turbine trip | Reactor high level | L8, +44 in | all |
| Turbine trip | Condenser low vacuum | 22.5 inHg vacuum (25.1 kPa abs) | all |
| Turbine trip | Turbine overspeed | 110 % of 1800 rpm | all |
| Feed pump trip | Reactor high level | L8, +44 in | all |
| RCIC initiation | Reactor low-low level | L2, −48 in: opens the RCIC steam supply and injection valves (on the way down) | all |
| RCIC trip | Reactor high level | L8, +44 in: holds the RCIC steam supply valve shut; clears by itself at L2 (the initiation clears itself at L8, so each start is logged) | all |
| RCIC turbine trip | RCIC turbine overspeed | 125 % (5625 rpm): the turbine's mechanical trip slams the trip and throttle valve shut itself (inside the step); the protection logs it and holds the valve shut until reset | all |
| RCIC turbine trip | RCIC low pump suction pressure | pump turning with neither suction open (or the CST empty and the pool suction shut): trips the trip and throttle valve | all |
| RCIC isolation | RCIC low steam pressure | 60 psig (0.52 MPa abs): holds both RCIC steam isolation valves shut | all |
| RCIC isolation | RCIC steam line high flow | 300 % of rated steam flow (`WS` 2.4 kg/s) through the flow element for 3 s (time delay `d`; rides through a start): holds both isolation valves shut | all |
| HPCI initiation | Reactor low-low level | L2, −48 in: opens the HPCI steam supply and injection valves (on the way down) | all |
| HPCI initiation | Drywell high pressure | 2 psig: the same, as the pressure rises through it | all |
| HPCI trip | Reactor high level | L8, +44 in: trips the turbine (stop valve) and shuts the injection valve; clears by itself at L2, where the initiation opens the stop valve again and HPCI restarts (BWR/4 STS bases B 3.3.5.1) | all |
| HPCI turbine trip | HPCI turbine overspeed | 125 % (5000 rpm), as RCIC's, on its stop valve | all |
| HPCI turbine trip | HPCI low pump suction pressure | pump turning with neither suction open: trips the stop valve | all |
| HPCI isolation | HPCI low steam pressure | 100 psig (0.79 MPa abs): holds both HPCI steam isolation valves shut | all |
| HPCI isolation | HPCI steam line high flow | 300 % of rated steam flow (`WS` 17 kg/s) for 3 s | all |
| HPCI suction transfer | CST low level | below 5 % full: opens the pool suction, then shuts the CST suction once the pool's is open | all |
| HPCI suction transfer | Pool high level | +0.18 m (7 in) above normal: the same | all |
| LPCI initiation | Reactor low-low-low level | L1, −160 in: starts the RHR pump, opens the pool suction, shuts the shutdown cooling suction and the return valve; the injection valve opens once the vessel is below 450 psig (3.20 MPa abs) | all |
| LPCI initiation | Drywell high pressure and reactor low pressure | 2 psig with the vessel below 450 psig: the same (Peach Bottom UFSAR 6.4, as core spray) | all |
| Core spray initiation | Reactor low-low-low level | L1: starts the core spray pump, opens its pool suction; the injection valve opens once the vessel is below 450 psig | all |
| Core spray initiation | Drywell high pressure and reactor low pressure | 2 psig with the vessel below 450 psig: the same | all |
| Shutdown cooling isolation | Reactor low level | L3, 0 in: holds the shutdown cooling suction valve shut | all |
| RHR interlocks | Reactor pressure | shutdown cooling suction held shut above 135 psig (1.03 MPa abs), injection valve above 450 psig (not latched) | all |
| Bypass valves | Condenser low vacuum interlock | shut while below 7 inHg vacuum (not latched) | all |

APRM reads the neutron (fission) power scaled to rated thermal power, not the heat through the fuel: a
power spike trips it before the fuel heats up. One logic channel: no one-out-of-two-twice voting, no channel
tests, no instrument errors or delays (the signals are the model's own values). After a scram the feedwater
controller sets its level setpoint down by `SDL` 0.45 m for `SDT` 600 s and ramps it back over `SDR` 1200 s
(see Control), so the shrink and refill do not overshoot to L8.

## RCIC (src/bwr/rcic.ts)

Reactor core isolation cooling keeps the core covered when the vessel is isolated from the condenser or the
feed is lost. Generic BWR/4: 600 gpm (`WIC` 37.9 kg/s) against the vessel from about 1 to 7.9 MPa.

- Steam: from the main steam line upstream of the inboard MSIV, through an inboard (in the drywell) and an
  outboard isolation valve, the steam supply valve, the trip and throttle valve and the governor valve, to the
  turbine, which exhausts to the suppression pool (mass and the exhaust enthalpy into the pool). The governor
  valve passes at most `KG`·g·P·(subsonic factor against `PEX` 0.15 MPa), about 7 kg/s at 7 MPa fully open,
  the lowest opening along the line limiting it; each kilogram does `ETA` 0.3 of the isentropic drop to PEX at
  rated speed. Rated: about 2.4 kg/s at 7.9 MPa, the governor valve about 30 % open.
- Turbine and shaft: the torque of an impulse wheel falls linearly with speed, to nothing at `NRUN` 2.2 times
  rated: steam power ws·Δh·n·(NRUN − n)/(NRUN − 1). Shaft inertia constant `H` 1.5 s (kinetic energy at rated
  speed over the pump's rated shaft power): 2H·dn/dt = steam torque − pump torque − friction `TF` 0.02, per
  unit. A pump without suction takes `DRY` 5 % of its rated power at rated speed. Integrated in sub-steps of
  `SUB` 0.05 s (the pump's power curve refitted as ∝ n³ every `PFIT` 0.25 s), so the result does not depend
  on the sim step.
- Governor: the turbine's own (mechanical-hydraulic, so it lives in the plant and acts within the sim step;
  the flow controller in control.ts gives it the speed demand `ric`, 0–1 of `NR` 4500 rpm). Its speed reference
  ramps towards the demand at `ACC` 5 %/s up, `DEC` 20 %/s down, restarting from the actual speed whenever
  there is no steam path; proportional-integral on the speed error (`KGV` 10, `TIG` 1 s) sets the governor
  valve, whose actuator follows with `TGV` 0.25 s. Its oil comes from a shaft-driven pump: below `NOIL` 25 %
  speed the valve's spring holds it open, so a start begins with the governor valve wide open (throttled by the
  steam supply valve, still stroking) and the governor takes over as the turbine comes up to speed: a start
  peaks below 101 % and at about 150 % of rated steam flow. Short of steam (low pressure) the valve is wide
  open and the speed falls to what the steam can turn.
- Overspeed: the mechanical trip at `OVS` 125 % acts inside the sub-steps: it slams the trip and throttle
  valve shut in `TTC` 0.5 s and sets the trip latch `tr`; the readings flag `ot` for the protection, which logs
  it and holds the valve shut until reset. The operator then opens the valve again (`rcicSwitch(s, 'tt',
  true)`, which clears the latch). A lost suction unloads the pump: at rated the speed rises a few percent
  before the low suction pressure trip shuts the trip and throttle valve; it does not reach 125 %.
- Failures (`fail(s, k)`): `icg` the governor valve fails wide open (at rated, the speed reaches 125 % within
  about 1.5 s and the overspeed trip stops it); `icb` a guillotine break of the steam line outside
  containment, between the outboard isolation valve and the steam supply valve and downstream of the flow
  element: critical flow `CN`·P·`AL` (Napier's rule, 4 in schedule 80, about 75 kg/s at 7 MPa) times the
  lower isolation valve opening, lost to the room (not modelled), and no steam to the turbine. The high steam
  flow isolation shuts the line in about 3 + 15 s: about 0.8 t of steam lost at rated pressure.
- Pump: developed pressure n²·`H0` − `KQ`·w² (9.6 MPa shutoff, 8.4 MPa at rated), 75 % efficient at rated
  (pumps.ts). Suction from the condensate storage tank (CST suction valve; its outlet uncovers below 2 %) or
  the suppression pool (pool suction valve); with both open the CST feeds it (a valve counts as open past 5 %, so a changeover leaves no gap). Injection through the injection
  valve into the feed line outside containment (0.3 MPa line loss at rated flow), joining the feed in the
  downcomer at the suction temperature plus the pump heat; min-flow line back to the pool (`KM`, about 8 kg/s
  fully open, valve `rmf`).
- Valves: isolation, steam supply, trip and throttle, injection and the two suctions are on/off motor-operated
  valves stroking in `MOVT` 15 s (the trip and throttle valve closes in `TTC` 0.5 s when tripped); their switch
  positions are plant state (`s.ic.sw`, `rcicSwitch(s, k, open)`), worked by the operator and by the protection
  (initiation opens steam supply and injection; the L8 trip shuts the steam supply; overspeed and low suction
  pressure trip the trip and throttle valve; low steam pressure and high steam flow shut both isolation valves; a
  low CST level, below 5 %, transfers the suction to the pool as HPCI's does, a generic BWR/4 feature not confirmed
  for Peach Bottom). Standby line-up:
  isolation valves and CST suction open, the rest shut; started below 0.52 MPa it is isolated.
- Control (control.ts, "RCIC flow control"): the speed demand from a proportional-integral on the injection flow (`icset`, 38 kg/s)
  gives the speed demand (gain `KR` 0.0015 per kg/s, integral 3 s; the integral does not run more than 10 %
  ahead of the actual speed, and tracks the speed while the steam supply valve is shut). The min-flow valve
  is open/shut, as in the plant: it opens as the injection falls below 5 kg/s while the turbine turns and shuts
  above 9 kg/s. Both have M/A.

After a rated MSIV closure (tests/bwr/rcic.test.mjs) the level reaches L2 after about 10 min, RCIC starts and
reaches about 38 kg/s within a minute, the level recovers to L8 (trip), falls back to L2 and RCIC starts
again: it cycles between L2 and L8, the SRVs carrying the rest of the decay heat to the pool. RCIC adds a
steam load; it does not stop the pressure from lifting the SRVs. Sizes, efficiencies and stroke times
illustrative. Not modelled: exhaust back pressure from the pool and its high exhaust pressure trip, the gland
seal and barometric condenser, the lube oil cooling, the electrical overspeed trip (only the mechanical one),
the room temperature and steam line differential pressure isolations, the room and secondary containment the
break steam goes to, water in the steam line on a start, the test return line to the CST, the governor's ramp
generator details, valves closing against a break slower than their stroke.

## HPCI (src/bwr/hpci.ts)

High pressure coolant injection: the large turbine-driven pump of the emergency core cooling systems, for a
loss of feed or a small break with the vessel at pressure. It is the RCIC machine (src/bwr/rcic.ts: steam
supply, turbine and governor, pump, on/off valves, min-flow line, suction from the CST or the pool, injection
into the feed line), about eight times larger, through the shared `tdStep` with its own `Spec`:

| Constant | HPCI | RCIC | Meaning |
|---|---|---|---|
| `W` | 315 kg/s (5000 gpm) | 37.85 kg/s (600 gpm) | Rated flow |
| `H0`, `DPR` | 9.6, 8.4 MPa | the same | Shutoff and rated developed pressure: rated flow against the vessel near 7.9 MPa (1120 psig) |
| `KM` | about 40 kg/s fully open | about 8 kg/s | Min-flow line to the pool |
| `ETA` | 0.35 | 0.3 | Turbine efficiency on the isentropic drop to the 0.15 MPa exhaust |
| `KG` | 7.5×10⁻⁶ (about 54 kg/s at 7 MPa) | 1×10⁻⁶ | Governor valve capacity, ∝ P |
| `NOIL` | 0 (auxiliary oil pump) | 0.25 (shaft-driven oil pump) | Speed with full governor oil; below it the governor valve stands open |
| `AL`, `WS` | 0.0479 m² (10 in), 17 kg/s | 0.0074 m² (4 in), 2.4 kg/s | Steam line area (break flow), rated steam flow (high flow setpoint base) |
| `NR` | 4000 rpm | 4500 rpm | Rated speed |
| `MOVT` | 20 s | 15 s | On/off valve stroke |

At 7.9 MPa it injects rated flow on about 17 kg/s of steam (3.7 MW of shaft power); at 150 psig (1.14 MPa)
the steam can only turn it at about 52 % speed, which still passes more than rated flow. Its exhaust heats the
pool: about 35 MW while it runs at rated pressure.

Protection (rps.ts) works its switches as for RCIC: initiation at L2 (steam supply and injection valves open),
the L8 trip (unlike RCIC's: it trips the stop valve and shuts the injection valve, the steam supply staying open; it
clears itself at L2, where the initiation opens the stop valve again and HPCI restarts), overspeed and low suction pressure (its stop valve,
the model's trip and throttle valve, tripped), isolation below 100 psig and on high steam flow (both isolation
valves held shut). Failures `hpg` (governor valve open) and `hpb` (steam line break, about 490 kg/s at 7 MPa;
about 7 t lost before the isolation valves close in 3 + 20 s). Its suction transfers to the pool by itself on a low CST level
(below 5 %) or a high pool level (+0.18 m): the pool suction opens and, once it is fully open, the CST
suction shuts; the transfer stays latched until reset.

Control (control.ts, "HPCI flow control"): RCIC's controller with the gain scaled to the pump (`KRH` = KR × 37.85/315,
the same speed change for the same fraction of rated flow), setpoint `hpset` (315 kg/s); the min-flow valve
opens (open/shut) as the injection falls below 40 kg/s while the turbine turns, and shuts above 70 kg/s. Both have M/A.

After a rated MSIV closure with RCIC out of service (tests/bwr/hpci.test.mjs) the level reaches L2 after about
10 minutes, HPCI reaches rated flow within about 30 s and refills the vessel to L8 in about 4 minutes. The
cold storage-tank water condenses steam: the pressure falls about 2.5 MPa. With RCIC and HPCI both in service
(the page's isolation events) the same happens; the water then heats up again with the decay heat and no
steam leaves until the SRVs lift, so it expands: the level climbs from L8 towards the steam lines and,
untouched, reaches them (the model stops) about half an hour after the closure. Operators avoid this by
controlling the level well below L8 with the HPCI and RCIC flow, or by taking HPCI out (its isolation valves).
Not modelled, besides RCIC's list: the booster pump, the auxiliary oil pump's own start (oil is always there) and the full-flow test line to the
CST (the pressure control mode), the HPCI room isolation.

## Containment and breaks (src/bwr/containment.ts)

Mark I-type primary containment for the loss-of-coolant accident. Volumes and the design pressure are typical
of the class; the rest is illustrative.

| Constant | Value | Meaning |
|---|---|---|
| `VDW` | 4500 m³ | Drywell free volume: nitrogen (as air, `RAIR` 287 J/kg/K) and water vapour (`RV` 461.5), one temperature |
| `VWW` | 3400 m³ | Wetwell air space at the normal pool level; shrinks by `poolLevel × APOOL` |
| `ZSUB` | 1.1 m | Vent downcomer submergence: the vents pass gas once the drywell is that head above the wetwell |
| `AVT` | 10 m² | Vent effective area (Cd·A, losses in it); flow √(2ρΔp), capped at what equalises the two in the step |
| `AVB`, `DPVB` | 1 m², 0.5 psi | Wetwell–drywell vacuum breakers |
| `HAS`, `CDS` | 2 MW/K, 2×10⁹ J/K | Drywell structures: heat (condensation) coefficient and heat capacity, one node |
| `PDES` | 56 psig | Design pressure (shown, no action); the model stops above 1 MPa (fault `'containment'`) |

Drywell (`dwStep`, sub-steps of 0.25 s): the break water flashes isenthalpically to the drywell pressure; its steam
joins the gas, the rest drains to the pool at its saturation enthalpy. The gas's energy (air `cv` 718, vapour
`u = 2374.5 kJ/kg + 1.41 kJ/kg/K × (T − 0 °C)`, a fit to saturated vapour) is solved for the temperature at which
the vapour is at most saturated (any excess condenses and drains), with the heat to the structures implicit.
Vents carry gas in its proportion: the steam condenses in the pool (mass and enthalpy), the air collects in the
wetwell at the pool temperature with the pool's own vapour pressure. At rest: 50 °C, 30 % humidity, atmospheric;
nothing changes without a break (no drywell coolers; the vessel's insulation loss stays to a fixed 50 °C).

Break flow (`breakFlow`): HEM critical mass flux for saturated water, `gSat(P)`, tabulated at load from the
steam tables (isentropic expansion, maximised over the throat pressure: 6.4, 18, 26.5 t/m²/s at 1, 4, 7 MPa);
subcooled water adds its Bernoulli term, G² = G_sat(p_sat(T))² + 2ρ(P − p_sat(T)); at most √(2ρ(P − p_b)). The
recirculation line break (`loca(s, A)`, sizes `LOCA` 0.0046, 0.018, 0.39 m²: 3 in, 6 in, the 28 in
double-ended suction line) takes downcomer water (at most half the downcomer in a step) into the drywell.
The core flow is not changed by it. The suction line leaves the downcomer below the jet pumps' suction inlets
(`Z.JP`, two-thirds core height, 8.1 m): water above `Z.JP` drains out through it, but the jet pumps hold the
water inside the shroud and in them up to `Z.JP`, so the vessel can be reflooded to there and no higher. As the
level comes down to `Z.JP` (over `DZB` 0.5 m) the break passes steam instead (`steamBreak`: choked, 0.636·√(Pρ″)
per m², or √(2ρ″Δp) below the choked ratio). Once the vessel is below the drywell the water above `Z.JP` still
runs out under its own head over the break (`ZBK` 4 m), its height over `Z.JP` drained within `TSPL` 2 s, at
most the break area's gravity flow; drywell gas (air) flows back into the vessel when it is below the drywell,
and out with the break steam otherwise.

Main steam line break (`fail(s, 'msb')`, src/bwr/steam.ts `mslbFlow`): a fifth outlet of the steam header,
downstream of the outboard MSIV, choked into the steam tunnel at atmospheric pressure, `KBK·Pl` with `KBK` =
rated steam flow at the rated header pressure (one line's two ends through their flow restrictors). It counts in
the line flow the high flow isolation reads. Steam only, lost.

Validation (tests/bwr/loca.test.mjs): at rated, a 3 in break scrams on drywell pressure in about 5 s, HPCI
refills the vessel to L8 and the drywell settles near 10 psig; a 6 in break falls to about −110 in (between L2 and L1), depressurises
through the break, LPCI injects after about 6 minutes; the double-ended break uncovers the core in under 10 s
with the drywell near 30 psig (its reflood: "Core spray"); a main steam line break (about 1.8× rated steam flow) isolates within 5 s.

## RHR (src/bwr/rhr.ts)

Residual heat removal: one loop (the plant has two, of two pumps each). A motor-driven pump takes water from
the pool (pool suction valve) or from the recirculation loop (shutdown cooling suction valve: downcomer water at
`d.Tdc`), through the heat exchanger to the vessel (injection valve, into the recirculation discharge line, whence
the jet pumps carry it into the lower plenum: it joins the core region, not the downcomer; Peach Bottom UFSAR 6.4) or back
to the pool (return valve); a min-flow line from the pump discharge, upstream of the exchanger, returns to the
pool. The line-up picks the mode: pool cooling (pool → pool), shutdown cooling (vessel → vessel), LPCI (pool →
vessel).

| Constant | Value | Meaning |
|---|---|---|
| `WRH` | 540 kg/s (8600 gpm) | Rated flow (Peach Bottom UFSAR Table 6.3.1, per LPCI pump at 20 psid) |
| `H0`, `DPR` | 2.2, 1.4 MPa | Developed pressure at shutoff and at rated flow: n²·H0 − KQ·w² |
| `KI` | rated flow into the vessel at 0.25 MPa (20 psi over the drywell) | Injection line, exchanger included: w = x·√((pd − P)/KI) |
| `KR` | rated flow from the pool | Return line: w = x·√((pd − PATM)/KR) |
| `KM` | about 60 kg/s fully open | Min-flow line |
| `ZV` | 10 m | Water head over the shutdown cooling suction |
| `ACC`, `DEC` | 0.2, 0.1 /s | Pump speed ramps (start, coast-down) |
| `MOVT` | 25 s | On/off valve stroke |
| `UAX` | 1.2 MW/K | Heat exchanger, counterflow ε-NTU |
| `WSW` | 500 kg/s at `TSW` 30 °C | Service water, valve fully open |
| `PERM`, `SDP` | 450, 135 psig | Injection permissive, shutdown cooling interlock |

Pump: 80 % efficient at rated, about 1.1 MW of shaft power, all of it heat in the water (pumps.ts). With both
flows at rated the exchanger's effectiveness is about 0.38 on the service water side: 0.79 MW per kelvin of
inlet difference (about 13 MW cooling a 47 °C pool, about 100 MW on shutdown cooling at 160 °C). The
service water valve is a hand valve (command `rsw`); throttling it is how the operator holds the cooldown
rate. The min-flow valve has M/A (control.ts, "RHR minimum flow"): open/shut, it opens once the flow through the
exchanger has been below 60 kg/s for 10 s while the pump turns (the BWR/4 LPCI min-flow delay, so a shutdown
cooling start does not draw down the vessel) and shuts above 120 kg/s.

Protection (rps.ts): LPCI initiation at L1, or on high drywell pressure with the vessel below 450 psig (Peach
Bottom UFSAR 6.4; latched), starts the pump and lines it up from the pool; the
injection valve opens as the vessel comes below the 450 psig permissive (the operator may shut it again) and
can't be opened above it. The shutdown cooling suction can't be opened above 135 psig, and the L3 isolation
holds it shut. From L1 at 0.5 MPa it injects about 560 kg/s and brings the level back to L3 in about two
minutes, to L8 in about three (tests/bwr/rhr.test.mjs); it does not stop by itself at L8, as in the plant.

Not modelled: the second loop and second pumps, LPCI loop selection (LPCI is taken to inject into the intact loop) and the recirculation discharge valve closure that keeps LPCI from bypassing the core,
containment and drywell spray, the heat exchanger bypass and the injection throttle valve (flow is set by the
line-up only), steam condensing mode, keep-fill and water hammer, the pump's own suction and cavitation limits,
shutdown cooling's flushing and warm-up, the service water pump's own curve (a fixed 500 kg/s).

## Core spray (src/bwr/cs.ts)

Low-pressure ECCS with LPCI. Reference Peach Bottom 2/3 (docs/design-basis.md; UFSAR 6.4): two loops of two
50 % pumps, each loop 6250 gpm against 105 psid vessel to drywell, from the suppression pool to a sparger ring
inside the shroud above the core, spraying into the tops of the fuel assemblies. One loop and one pump here
(the ground rules: one of each).

| Constant | Value | Meaning |
|---|---|---|
| `WCS` | 392 kg/s (6250 gpm) | Rated flow, at `CPR` 105 psi over atmospheric (the drywell at rest) |
| `CH0`, `CDPR` | 2.6, 1.86 MPa | Developed pressure at shutoff and at rated flow (shutoff illustrative: no injection above about 2.5 MPa) |
| `CKI` | rated flow at 105 psid | Injection line: w = x·√((pd − P)/KI), none while the pump is below the vessel (check valve) |
| `CKM` | about 40 kg/s fully open at shutoff | Min-flow line to the pool |
| `CACC`, `CDEC` | 0.2, 0.1 /s | Pump speed ramps |
| `CMOVT` | 20 s | On/off valve stroke |

Pump heat as the other pumps (pumps.ts). Suction: the pool's head. The full-flow test line back to the pool is left out
(no room for it on the display, and nothing to show that the min-flow line does not).

Protection (rps.ts): initiation (latched) on L1, or high drywell pressure together with the vessel below 450 psig
(so a small break that keeps the pressure up starts LPCI but not core spray); it starts the pump and opens the
pool suction; the injection valve opens as the vessel comes below the 450 psig permissive and can't be opened
above it. The min-flow valve has M/A (control.ts, "Core spray minimum flow"): open while the pump turns and the
injection is below `CSMO` 60 kg/s, shut above `CSMS` 120 kg/s, held between.

The spray reaches the uncovered fuel from the top (it takes heat node by node down the core, "Fuel heat-up")
and the rest of it falls to the water; it enters the vessel's mass and energy like the other injections.

Validation (tests/bwr/cs.test.mjs): rated flow at 105 psid, none above shutoff, 40 kg/s on min-flow. The 28 in
double-ended suction break at rated: the core uncovers in a few seconds; core spray initiates on drywell
pressure as the vessel depressurises and injects within a minute; with LPCI the vessel refloods to the jet
pumps within 5 minutes and stays there, two-thirds of the core covered, the top third cooled by the spray and
the steam; peak cladding about 360 °C (300–600 °C at dt 0.5 and 1 s). The same break without core spray: the
top of the core passes 1204 °C after about 10 minutes and the model stops. A 3 in break: LPCI initiates on
drywell pressure, core spray does not. A 6 in break with HPCI failed: core spray starts at L1 and runs on
min-flow with the injection valve shut until the operator opens five SRVs; it injects below 450 psig and the
vessel refloods above the fuel, the cladding below 600 °C.

## ADS (src/bwr/ads.ts)

The automatic depressurisation system opens five of the SRVs to blow the vessel down to the suppression pool when
the level is low and the high-pressure injection has not held it, so that LPCI and core spray can inject. Peach
Bottom 2/3 (UFSAR ch. 6.4.2 and Table 6.3.1, ADAMS ML23173A020): five ADS valves of 800,000 lb/h, opened on
coincident low water level, high drywell pressure and the discharge pressure of a low-pressure ECCS pump, after a
time delay; the drywell signal is bypassed an extended time after the low level signal. The plant's timer values
and pump permissives are not in the public UFSAR, so the generic BWR/4 values are used (NUREG-1433 Table
3.3.5.1-1, as quoted in TSTF-592, ML23178A184); the logic follows the BWR/4 standard technical specification bases
B 3.3.5.1 (ML072120076). A Peach Bottom operator exam (ML083540178) confirms that stopping the low-pressure pumps
ends a blowdown.

| Item | Value | Note |
|---|---|---|
| ADS valves | `ADSV` = SRVs 5–9 (indices 4–8): the four at 1100 psig and one at 1110 psig, about 100 kg/s each at their set pressure | Peach Bottom has five; which of ours is a choice. Their springs and hand switches act as before |
| Initiation | L1 and L3 (confirmatory) and high drywell pressure (2 psig, the protection's setpoint) | the drywell signal seals in |
| Drywell bypass | `ADS_TB` 13 min of L1 without the drywell signal | low water level actuation timer (STS ≤ 13 min); seals in. For a break outside the drywell or a stuck-open relief path |
| Initiation timer | `ADS_TI` 120 s | STS ≤ 120 s; long enough for HPCI to recover the level. Resets if a signal clears before it times out; seals in when it does |
| Pump permissive | core spray discharge above `ADS_PCS` 137 psig or LPCI above `ADS_PLP` 112 psig | STS values; not sealed in, so stopping both pumps closes the valves. A pump on min-flow is enough |
| Inhibit | `adsInhibit(s, on)` | the timer does not run and the valves stay shut while inhibited |
| Reset | `adsReset(s)` | clears the seal-ins and timers; signals still in start them again (how an operator delays a blowdown) |

State `s.ads {inh, dw, ti, tb, by, on}` (switch, drywell seal-in, timers in s run, bypass and initiation seal-ins);
readings `s.f.ads {l1, l3, dw, by, perm, ti, tb, on, open, inh}`, the timers as time left. The events (timer started,
timed out, bypass, inhibit, reset) go to the protection's log. With `init({rps:false})` ADS does nothing.

Validation (tests/bwr/ads.test.mjs): the logic step by step (timer, seal-ins, pump permissive, confirmatory L3,
bypass, reset, inhibit). A 3 in recirculation line break at rated with HPCI's steam isolated: RCIC cannot keep up,
L1 at about 18 minutes, ADS opens the five valves 120 s later, core spray and LPCI inject within about 2 minutes
of the blowdown and refill the vessel (the core uncovers for a few minutes, the cladding below 1000 °C). The same
with ADS inhibited: the vessel stays above 450 psig, nothing low-pressure injects and the cladding passes 900 °C
within the hour.

## Fuel heat-up (src/bwr/heatup.ts)

The energy each of the core's 24 axial nodes stores above its covered state, `E` (J), one lumped fuel-and-cladding
temperature T = Tsat + E/C (C = (fuel `MCF` + cladding `CZR` 2×10⁷ J/K)/24; the radial profile inside the rod
is left out). The part of a node below the two-phase level is covered: its heat goes to the water and what it
stored comes out within `TQ` 10 s (the quench). The part above is uncovered: its heat goes into E, less what
the coolant takes:

- steam rising from the water below (the vessel's steaming, less what the heat-up itself returned to the water
  last step: that heat is the steam's superheat, not new steam), marching up: each node gives
  `HST`·A·(T − Tsteam), 25 W/m²/K over its share of `AH` 6700 m², no more than heats the steam (cp 2500 J/kg/K)
  to the node's temperature;
- core spray marching down from the top: `HSP`·A·(T − Tsat), 60 W/m²/K, no more than boiling the spray
  from its inlet enthalpy takes.

The heat taken goes to the vessel's water and steam (the steam's superheat counts as steaming the water), so the
vessel's energy balance stays exact. The model stops (fault `'clad'`) when a node passes `TCL` 1204 °C
(2200 °F, 10 CFR 50.46). The page shades each uncovered node by its temperature and shows the peak. Left out:
zircaloy–steam oxidation (its heat and the hydrogen), the hot rod and radial peaking, radiation to the channel
boxes, the rewetting front and the counter-current flow limit at the upper tie plate. Coefficients and areas
are illustrative (BWR/4 class: 764 assemblies of 8×8 rods).

## State and step

State: total mass `M`, total internal energy `U`, steam mass `Mv` (dome + voids, always saturated), void
steam `Mb` (part of `Mv`), flash voids `Mfl`, downcomer specific internal energy `udc`, the core `core` and
recirculation `rc` states, main steam valve positions `ms[0]`, `ms[1]` (MSIVs), `sv`, `cv`, `bp` and the header
pressure `Pl`, SRV spring latches `spr[]`, protection `rps {mode, lat, log}`; feedwater train: feed valve
position `fv`, heater outlet temperature `Th`, hotwell mass `Mh`.

Each step (`step(s, u, dt)`):
1. Each main steam valve moves toward its demand at its stroke rate (`valveStep`); `steamLine` gives the header pressure and the turbine and bypass flows; each SRV spring latch from P; an SRV is open if its spring, `u.srv[i]` or ADS holds it (ADS runs after the low-pressure pumps, on their discharge pressures).
2. Flows at the start-of-step pressure: steam out (main steam + SRVs) at h″, feedwater in at h(T_fw, P)
   with T_fw the heater outlet `Th` and the flow from `fwFlow` (pump speed, feed valve position after its
   travel, hotwell), heat Q. `M` and `U` updated; `Mv` loses the steam that left. Hotwell: Mh += (return
   + makeup − feed)·dt; heater outlet relaxes towards `heaterT(wst, e)`.
3. Core and recirculation substeps (above) with Δh_in = u′ − u_dc and T_in the downcomer temperature;
   then the downcomer mixes: Mdc·du_dc/dt = fw·(u_fw − u_dc) + (W − fw)·(u_core − u_dc), exact per step
   (W < fw: the surplus feed spills into the core region).
4. If the core-region water (U − Mv·u″ − Mdc·u_dc)/(M − Mv − Mdc) is below u′, it condenses steam: deficit
   D/(u″ − u′)·(1 − e^(−dt/τc)).
5. Pressure solve on the saturation temperature T (Illinois regula falsi): at trial T the steam has
   u″(T); if the core-region water would be above u′(T) it flashes to equilibrium,
   Mv = (U − Mdc·u_e − (M − Mdc)·u′)/(u″ − u′) with u_e = min(u_dc, u′(T)) (a downcomer above saturation
   flashes too); the residual V − V_water − Mv/ρ″ rises with T. Water volume from the compressed-liquid
   density at the mean water temperature (`liqRho`, `Tuf` from common.ts). Because u_dc is held while T
   changes, a pressure rise leaves the downcomer further below saturation.
6. Voids: Mb = ρ″·(AF·LC·ac + VCH·ae) + Mfl, Mfl relaxing to max(0, gen − W·x_e)·τb.

Air in the dome and the head vent (cold shutdown). The dome may hold air `Ma` (none at power): it shares
the steam's volume at the steam temperature T (Dalton), so the solve above is unchanged and only the pressure
changes: P = p_sat(T) + Ma·R·T/(V − V_water), R = 287 J/kg/K; `d.ps` is the steam's partial pressure, `d.pa`
the air's. `init({air: true, Tl})` starts the water and dome at Tl with air filling the dome to atmospheric
pressure. The water evaporates into the dome (T follows the water as before), but it boils only at the
saturation temperature of the whole pressure: the core's inlet subcooling is taken against u′(T_sat(P)), so
there are no core voids at 40 °C under air. The reactor head vent (`u.hv`, an on/off switch, manual only) is a
line from the top of the head to the drywell, effective area `KHV` = Cd·A 1.2e-3 m² (about a 2-in line;
illustrative): w = KHV·√(2ρ|P − PATM|), the dome gas out (air and steam in their mass proportion) or drywell
air in at 50 °C below atmospheric, each step capped at what brings the dome to atmospheric pressure (the
flow is steep near zero difference). The steam line and the SRVs carry dome air off with their steam in the
dome's proportion (their flows are solved as steam, rough with much air); the steam line's goes to the
condenser shell's air, the SRVs' is lost. The vent's steam leaves the plant. On a heat-up with the vent open
the rising vapour pressure drives the air out; the 2-in vent lags, so at 30 MW (about 40 °C/h) the dome is
about 0.12 MPa with a fifth of its air left at 99 °C (tests/bwr/vent.test.mjs). `s.f.hv`, `whva` (air out,
negative in), `whvs` (steam out), `wam` (air with the steam). Not modelled: air dissolved in the water,
nitrogen, the vent's real routing (to the drywell equipment drain sump or a main steam line in plants).

Level = (V_water + Mb/ρ″)/A, the downcomer level (the voids inside the shroud push their volume into the
downcomer); collapsed level = V_water/A. `d.Tl`/`d.sub` are the core region, `d.Tdc`/`d.subdc` the
downcomer, `d.Tm` the mean, `d.E` the downcomer's deficit below saturation. Mass and energy are conserved exactly
(the vessel is rigid, so there is no external work; the tests check both).

Air balance each step (`airStep`): dMa/dt = w_in − V_r·Ma/VC with w_in (leakage, radiolytic, breaker) and V_r (SJAE + vacuum pump, their capacity factors at the start-of-step Pc) held over the step, integrated exactly: Ma' = Me + (Ma − Me)·e^(−V_r·dt/VC), Me = w_in·VC/V_r. `s.f.wain` and `s.f.waout` are the air flows in and out; their integral closes the air mass exactly.

`fault(s)`: `'clad'` cladding past 1204 °C ("Fuel heat-up"), `'dry'` level below 1 m (the bottom head), `'flooded'` level at the steam nozzle, `'critical'` above
21.5 MPa, `'hotwell'` hotwell over capacity (condenser flooding), `'range'` if the solve fails.

Command `u` = {rods array of 4 group positions 0–1, withdrawn fraction (undefined, or an undefined entry:
the group stays), crd CRD pump running (absent: stopped; the rods move only with it), heat W (a number: fixed heat, test hook), rp
recirculation breaker (undefined: keep), mg 0–1 MG set speed demand (undefined: keep), n 0–1 pump speed, fv 0–1
feed valve demand, ext 0–1 HP heater extraction, exl 0–1 LP heater extraction (absent: = ext), cp, fp pump run
switches (absent: running), rv 0–1 min-flow valve demand, hdv, ldv 0–1 HP drain valve and drain pump valve
demands (absent: 0.5), hdp drain pump run switch (absent: running), mu, rj 0–1 CST makeup and reject valve
demands (they replace the old mk flow), ms1, ms2, sv booleans (MSIV and stop valve switches, true open;
undefined holds), cv 0–1 control valve and bp 0–1 bypass demands, rw 0–1 cleanup reject, rhm 0–1 RHR min-flow valve, rsw 0–1 RHR service water valve, csm 0–1 core spray min-flow valve,
trip {turbine, msiv, bypass} (extra protection hook; the protection's own trips act whatever it says), srv[],
cwp CW pump on, cwv 0–1 CW valve, tcw K CW inlet, sj SJAE motive steam open, vp vacuum pump on, vb vacuum
breaker open, hv reactor head vent open}. Absent cwp, cwv, tcw, sj mean the normal running line-up (on, open, 20 °C, in service); absent
vp, vb mean off and shut. The protection's L8 feed pump trip stops the feed pump while it is latched; an
outside trip can act through the same fields (cwp false is a CW pump trip, fp false a feed pump trip). `s.f`
adds `Pl` (header pressure), `wt` (turbine flow), `wb` (bypass flow), and the valve positions; `wst` = wt + wb
is the main steam line flow (what the feedwater controller's steam-flow signal measures). `s.f` records what
was applied, with the feed train's fw, Tfw, Pd (feed pump discharge), Ps (its suction), Pcd (condensate pump
discharge), wp, wcp, wr (feed pump, condensate pump, min-flow), npsh, phi, cav, fpt, pe/ps/ws (HP extraction
pressure, shell, steam), pel/psl/wsl and Tlp (LP), Tt (HP target), ret (condensate return), mk (net makeup
wmu − wrj), Mh, hw (hotwell fraction); drains: LH, LL (shell fractions full), aH, aL (heated tube fractions),
wdh (HP drains to LP), wd (pumped forward), wduh, wdul (dumps to the condenser), wv (LP vent), Tm (HP heater
inlet), xdh, xdl, hdp, hdvf; CST: wmu, wrj (makeup, reject kg/s), xmu, xrj, Mcst, cst (fraction full), Tcst;
condenser: Pc, Tc, pa (air partial pressure), ya, Ma, wcw, Tcwi (inlet), Tcw (outlet), wsj (motive steam), sjc
and vpc (capacity factors), wlk, wrad, wvb, wain, waout (air kg/s); core: Pth (fission + decay), nf, rho, per
(period), Tf, ac, ae, xe, Wc, dhin, rods (group positions 0–1), pc; crd, wcd (CRD pump flow); recirculation: rp, ng, mg, Wd; wrw, hrw (cleanup reject); trip
{scram, iso, turb, fwp} (latched protection groups). `fault` adds `'prompt'`, `'pool'` and `'cst'`. `fail(s,
'hdv', on)` fails the HP drain valve shut. Turbine: p1, pX, pLi (stage pressures), spd (shaft speed,
fraction), brk, lock (breaker), iv (intercept valves), plu (fast closure), Pm, Pw (shaft power, windage), Php,
Plp (HP and LP steam work), Pgen (electrical output); `breaker(s, close)` the operator's breaker switch. Vessel
air: `d.P` is the total, `d.ps`, `d.pa`, `d.Ma`; `u.hv` head vent. `API` 15.

## Control (src/bwr/control.ts)

- Rods: manual only (`c.rods`, four group positions 00–48), as in real BWRs; `c.crd` the CRD pump switch. Recirculation breaker `c.rp`: a plain switch.
- Core flow (MG set speed, M/A `mg`): speed demand = KW·(wset·WCR − Wc) + I, KW = 2.3×10⁻⁵ per kg/s
  (10 % of rated flow → 3 %), integral 5 s, anti-windup 0 … 1. Only when `c.wset` is given. With the pump
  breaker open the integral tracks the MG set's actual speed (no windup while the pump makes no flow).

- Pressure regulator (GE EHC scheme, simplified): steam flow demand D (fraction of rated) = KP·(P − pset) + I,
  KP = 3.4×10⁻⁶ /Pa (0.1 MPa → 34 % of rated), integral time 30 s. Control valve: min(D, load limit `c.ll`,
  default 105 %); bypass: D − turbine flow reference, the reference being the control valve's flow demand (its
  slider's flow when in M) times the measured stop valve position, so a turbine trip hands the whole demand to
  the bypass. Each flow becomes a lift through the valve characteristic at the rated throttle pressure (no
  pressure compensation): `cvLift(D)`, bp = (D − ref)/0.25. The brief suggested the measured turbine flow for
  the bypass; with the page's 2 s step that lags a step and the two valves chase each other, so the reference
  is used. Anti-windup: rising stops when no valve in A can pass more; falling stops at D = 0 (I falls only as
  far as −KP·e, so the pressure still returns to the setpoint after a big transient). With both valves in M the
  integral tracks the flow the two sliders pass. The real EHC senses throttle pressure; this one the dome.
  Constants duplicated from src/bwr/steam.ts (`WR`, `PL0`, `KT`, `BPF`); a test checks they match.
- MSIVs and the turbine stop valve: switches, always manual.
- Feedwater, three-element cascade: flow demand F = main steam flow + KL·(lset − level) + I, KL = 800 kg/s
  per m, integral time 60 s, 0 … 2500 kg/s; then a flow controller on the feed valve, characterised on √flow:
  x = KXS·(√F − √fw) + I, KXS = KX·2√WR (KX = 10⁻⁴ per kg/s, the same gain as a linear loop at rated flow),
  integral time 4 s, anti-windup at 0 and 1 (the level integral also holds while the valve is saturated). The
  quadratic valve passes flow nearly as the square of its opening; a loop on the flow error itself had a gain
  that vanished near shut, so after an isolation it closed the valve ever more slowly and leaked enough cold feed
  to reach L8. SRV flow is not in the steam signal, so after a valve closure the level term alone has to call
  for feedwater. Level setpoint setdown after a scram: lset − `SDL` (0.45 m) for `SDT` 600 s, ramped back over
  `SDR` 1200 s, kept in the controller memory (`k.sdt`, the scram time) so a reset of the scram does not snap
  the setpoint back up; `setdown(k, s)`. Selector `c.fwe` (1 or 3, default 3): single-element drops the
  steam-flow feedforward (F = KL·e + I, same gains), as plants run at low power where the steam flow signal is
  small; changing it adds or removes the present steam flow to the integral, so F does not step. Operator-selected
  only (real systems transfer at about 20 to 25 % steam flow, and fall back to single-element on a bad flow signal).
- Startup level control (startup feed valve, M/A `sfv`): single-element, F_s = KLS·(lset − level) + I_s, KLS = 200
  kg/s per m, integral 120 s, 0 … 350 kg/s (`WSMAX`), then a flow controller on the startup valve against the
  startup line's flow `f.wsu`, on √flow with gain KXSU = KXS/√RSU (the same loop gain as the main one), integral
  4 s. Same setpoint and scram setdown as the main controller. In M the level integral holds the line's measured
  flow and the valve integral the slider. Why a separate, softer loop: at low pressure the cold feed's subcooling
  collapses core voids, so more feed first lowers the level (inverse response) and the void fraction per kelvin of
  subcooling is large. With the main controller (800 kg/s per m, tuned for rated) at 1 MPa and 200 MW the feed
  cycled between ~0 and ~220 kg/s every ~250 s and the level 14.17 … 14.48 m, growing; on the startup valve it
  holds within 0.01 m. Transfer up: main valve to A (single-element; its integral has tracked the measured total
  flow, and its flow loop works on the total, so it stays shut while the startup valve passes the flow), startup
  valve to M and closed in steps (the main flow loop picks the flow up), then three-element. With both in A the
  two level integrals share the error. `init(c, p)` with the plant state preloads both level integrals for the
  plant's initial steam flow, split between the valves by their openings.
- Hotwell level, split range: mk = (condensate pump flow − reject − return) + KH·(0.5 − hotwell fraction) + I,
  KH = 1000 kg/s per unit fraction, integral 300 s, ±100 kg/s, setpoint fixed at half full. The makeup valve
  demand is mk/100 above 0, the reject valve's −mk/100 below 0 (1 % per kg/s, about each valve's flow at a 70 %
  full CST), so they are never both asked open. Each valve has M/A (`auto.mu`, `auto.rj`; absent keys follow
  `auto.mk`); with both in M the integral holds the operators' net (mu − rj, % read as kg/s). The reject is
  left out of the feedforward because it is the loop's own output. A PI on an integrating level overshoots
  from an initial offset: from 60 % full it undershoots to about 46.6 % and settles in about 40 min.
- Feed pump speed: n = KN·(dpset − (Pd − P)) + I, KN = 1.5×10⁻⁸ /Pa, integral 10 s, 0 … 1: holds the pump
  discharge 2.2 MPa (default) above the dome, as turbine-driven feed pumps are run, so the feed valve keeps a
  steady drop at any vessel pressure. While the pump is stopped or tripped (switch, low-suction trip, L8) the
  integral tracks its actual speed.
- Heater extraction valves (LP and HP): manual only. Pump run switches: manual only.
- Turbine speed/load channel (EHC): a third limit on the control valves beside the pressure
  regulator and the load limit; the valves take the lowest, the bypass the rest of the pressure demand.
  Breaker closed: the load reference ramps to `c.mw` (MWe) at `LRATE` 5 MWe/s and becomes a flow demand
  through `MWR` (1115 MWe per unit of rated steam flow) plus a MW trim (integral `TIMW` 20 s, ±15 %, only
  while this channel holds the valves). Without `c.mw` it does not limit. Breaker open: proportional speed
  governor, droop `DROOP` 5 %, gain cut to `HIN`/dt at large steps (2.5 at dt 2 s, so the loop with the 5 s
  shaft stays stable); the speed reference ramps to `c.nset` (rpm, default 1800) at `ACC` 0.5 %/s and follows
  the actual speed while the stop valve is shut. The breaker itself is an operator action on the plant.
- Circulating water (pump, valve, inlet temperature), SJAE motive steam, vacuum pump and vacuum breaker:
  manual only, passed through by `command()` (no controller: the CW valve is set open and left there in
  normal operation, so an M/A would have nothing to do).
- Heater drain levels: each valve x = KD·(level − 0.5) + I, KD 4 (a quarter of the shell over the setpoint
  strokes it fully), integral 30 s, direct acting, anti-windup at 0 and 1: the HP drain valve on the HP
  shell, the drain pump valve on the LP shell/drain tank. A loop whose key is absent from `c.auto` runs in A.
- Feed pump minimum flow: rv = clamp((`WMIN` − fw)/WMIN, 0, 1), proportional only on the forward feed
  flow (WMIN 447 kg/s, 25 % of rated): fully open at no forward flow, shut above 25 %.
- `init(c)` preloads the integrators from the operator's settings, so an actuator that starts in A starts
  from its slider.
- SRVs: no automatic logic in the controller; `u.srv` passes the operator's per-valve hand openings
  through. The springs act in the plant.
- In M an actuator's integral holds the operator's value (for the level loop, the measured feed flow net
  of the steam-flow feedforward; for makeup, net of its feedforward), so the demand — the notch — is the operator's value plus the proportional correction for
  the present error. At balance the notch sits on the slider; switching to A starts from the notch.
- On the page each controller is one box in the "Automatic control" card, like a unit in a control rack:
  the actuators it drives (chips, filled while in A), 3–5 readouts of the signals it works on, and its
  setpoints. A controller driving several actuators is one box (pressure regulator: control and bypass
  valves, with the load and speed sets; feedwater: feed and startup feed valves; heater drains; hotwell
  makeup and reject). `dem.ls` is the level setpoint in use after any scram setdown, for that readout.
  Each M/A switch's tooltip has a second line saying what drives its automatic demand.

## Validation numbers (tests/bwr/)

- Kinetics at rated: critical with all rods out (the power settles 0.3 % under the init heat balance), fuel 615 °C, void 39.5 %, axial peaking 1.53 at 44 % height; steady at dt 0.25 and 2 s.
- Control valve shut at rated, no scram: power peaks 1.50× within 12 s with the other valves fixed 1.37× in 5 s
  with the controllers; core void 0.395 → 0.38; pressure past 15 MPa and core uncovered after ~80 s. With scram: level
  13.8 … 15.4 m, pressure peak 7.62 MPa.
- Lose feedwater heating with everything in A (rods fixed): HP drain valve fails shut: feed 47 K colder,
  power +16 %, no scram; HP extraction to 20 %: 27 K, +9 %; both extraction valves to 20 %: 34 K and +11 %
  at 1 min, 51 K and +17 % at 5 min, no trip. The turbine's stage pressures rise as the
  extractions fall, which limits the loss of heating.
- Turbine and generator (tests/bwr/turbine.test.mjs): rated about 1090 MWe, first stage 5.87 MPa (all rods out leaves the power 0.3 % under the heat balance). Load rejection at
  rated in A: fast closure and scram in the same step, speed peaks 105 % (dt 0.25 and 2 s), no overspeed trip,
  back to 1800 rpm (1793 rpm at dt 2) on the governor; pressure peaks 7.52 MPa, no SRV lifts (7.60 at dt 2, just
  under the lowest set pressure 7.62).
  Turbine trip at rated: the breaker trips at once, the intercept valves shut, no overspeed; pressure peaks 7.52 MPa
  (7.60 at dt 2), as for the load rejection; the shaft coasts
  down (61 % after 20 min). Load set 800 MWe at rated: output 800 MWe, the bypass 90 % open, HP extraction
  1.79 MPa, feed 200 °C; back to 1200: 1110 MWe. Turbine roll from hot standby at 5 % power: 1800 rpm in
  about 4 min, breaker closes on the sync check.
- Scram from rated: no motion for 0.2 s, 90 % in by 2.65 s, all in by 2.9 s; 5 % at 10 s, 3.3 % at 60 s (decayFrac 3.3 %).
- Startup: rods in, 8 W; groups 1, 2 out, group 3 two notches short of critical still subcritical (about 170 W,
  the meter reading −1.0 $: the source is spread evenly, much of it where the rods are); a notch
  past critical gives a stable period of about 28 s. Critical near position 19 hot, 11 at 100 °C.
- Hot standby 1.5 %: groups 1, 2 out, group 3 a few notches above its hot zero power position, group 4 in;
  holds within 5 % for 20 min with the pressure regulator.
- Hot standby as the page starts it (bypass, startup feed valve, CRD running): init's heat balance puts the feed at
  the rated hotwell temperature (38 °C) with the min-flow valve shut, but at 1.5 % the condenser settles near 20 °C,
  the feed near 25 °C and the min-flow valve nearly wide open, so the power wandered +10 % in the first minutes.
  The page now runs the plant for 30 min with the core's heat held (`settle`), then makes the core critical there
  (`recritical`: `coreInit` at the settled flow and inlet subcooling, rods along the sequence) and starts the clock
  at 0; the power then holds within 1 % for 30 min (0.3 % seen). About 1 s at the scenario button.
- Rods at rated: group 4 to 24 → power −6 %, peak from 44 % to about 60 % height; to 40 → +1.6 % (see above).
- CRD pump: 3.8 kg/s, vessel + tank mass conserved; rods don't move with it stopped, the scram still works.
- Startup heat-up with the CRD pump running (fixed heat held to a heat-up rate, page startup line-up): the 3.8 kg/s
  leaves the 10 kg/s cleanup reject wide open from about 4 MPa even at 40 °C/h; level peaks 14.52 m at 40 °C/h,
  14.59 at 50, 14.69 at 55 (L8 14.79 m; without the CRD flow 14.50 and 14.52 at 50 and 55 °C/h); about 58 °C/h trips L8.
- Startup level control (tests/bwr/level.test.mjs): 1 MPa, 200 MW, main three-element: level swing > 0.15 m and feed
  swing > 100 kg/s; on the startup valve < 0.02 m and < 10 kg/s (dt 0.25 and 2 s). Transfer at 300 MW (startup valve
  → main single-element → startup valve closed 2 % per 10 s → three-element): level within 14.22 … 14.38 m, no
  step in the flow demand on the selector.
- Flow control: 40 % core flow → 58.4 % power, MG set ~26 %; back to 100 %.
- Pump trip at rated: coastdown, power dips to ~37 %, settles at 52 % on 33 % natural circulation.
- Natural circulation alone at 30 % heat: 31 % flow.
- Downcomer at rated: 9.1 K subcooled (Δh_in 46.5 kJ/kg); a feed temperature step reaches the core inlet
  with the ~6 s mixing time; mass and energy exact through closure + scram with kinetics.

- Rated heat balance (3293 MW, 216 °C feed, 7.0 MPa → 1788 kg/s) stays steady at dt 0.25 and 2 s, with the
  pump at full speed, the feed valve 74.5 % open, the heater at 216 °C and the hotwell half full.
- Steam line (tests/bwr/steam.test.mjs): 0.3 MPa dome-to-throttle at rated, control valve 84 % open, 105 % wide
  open, bypass 25 % at 6.7 MPa (26 % with the turbine shut, the header nearer dome pressure). Rated with
  everything in A steady at dt 0.25 and 2 s. Turbine trip at rated, no scram: bypass fully open 0.75 s after the
  trip (dt 0.25; two steps at dt 2), all 11 SRVs open within 20 s and pressure passes 8 MPa. With a scram: peak
  7.18 MPa (7.42 at dt 2), no SRV lifts, back to 7.0 MPa on the bypass (decay heat about 25 kg/s after 20 min).
  Load limit 80 % at rated: turbine 80 %, bypass 17 % of rated, pressure at the setpoint. MSIV closure: no
  steam past the MSIVs, no condensate. Startup with the stop valve shut: the bypass in A holds 1 MPa.
- MSIV closure at rated heat: the swell shrinks > 0.08 m and the void volume > 2 m³ in 6 s (core void
  collapse from the downcomer subcooling), pressure > 7.4 MPa. With no scram,
  pressure climbs past the feed pump's 10 MPa shutoff head in about 30 s, feed stops although the valve opens
  fully, and the core uncovers after about 80 s. With a scram, only the 1090 psig bank lifts and pressure
  peaks just above 7.6 MPa; the feed cools to the hotwell temperature (no extraction steam) and the level peaks about 1.6 m
  above normal (about 1.2 m with the pump speed in A). Isolation at 200 MW: the lowest bank cycles 7.35–7.62 MPa, about one lift per 45 s.
- Both extraction valves to 20 % at rated: feed about 38 K colder after 1 min, 72 K after 6 min (one stage: 35 and 54 K). With everything in
  A the steam flow settles 12 % lower and the level hardly moves; in M the falling pressure lets the pump
  deliver more, and the vessel floods in under 3 min.
- Pump speed in A through a depressurisation to 1 MPa: discharge held 2.2 MPa above the dome, speed down to
  about 55 %. The level wanders ±0.3 m there: at 1 MPa the core voids swing with the feed's subcooling,
  against the level controller.
- Hotwell: without makeup it drains during an isolation (relief steam does not return); with makeup in A it
  stays half full.
- CST (tests/bwr/cst.test.mjs): makeup fully open 100 kg/s at 70 % full under vacuum, less with the vacuum lost;
  reject fully open at rated 80–120 kg/s; whole-plant water (vessel + hotwell + condenser steam + heater shells +
  CST) changes only by SRV discharge, to 1 kg, at dt 0.25 and 2 s; an empty CST gives no makeup and the hotwell
  drains under an open SRV. A full hotwell with the steam valve open is the `'hotwell'` fault.
- Cold feedwater (about 100 kg/s at the hotwell temperature, no heat): pressure falls ~0.35 MPa/min, subcooling < 1 K.
- Condensate and feed train (tests/bwr/feed.test.mjs): rated suction 2.41 MPa, condensate pump discharge 2.52 MPa,
  feed pump discharge 9.23 MPa, LP heater 126.5 °C out, extractions 405 kg/s (HP) and
  165 kg/s (LP, the cascaded HP drains flash there and do much of its heating), gross output about 1100 MWe; condensate pump stopped at rated: the feed pump cavitates at once and
  trips after 5 s, stays tripped until its switch is cycled, then runs back up at 10 %/s; condensate pump
  alone feeds a vessel at 0.5 MPa through the idle feed pump, nothing above its 2.6 MPa shutoff; min-flow
  valve in A fully open with the feed valve shut, pump flow ≥ 0.9·WMIN.
- Heater drains (tests/bwr/feed.test.mjs): rated drains 579 kg/s pumped forward, levels held at 50 % through
  the 3293 → 2000 MW load step in A (dt 0.25 and 2 s), no dump. HP drain valve failed shut at rated: shell
  levels off near 83 % on its dump, about 57 % of the tubes flooded, feed about 158 °C after 10 min, steam
  flow 12 % lower; repaired, back to 216 °C. Drain pump stopped: LP shell dumps ~615 kg/s, LP outlet ~67 °C,
  the HP extraction takes ~610 kg/s and draws its pressure down to 2.08 MPa, feed ~203 °C, power +4 %,
  output ~1053 MWe. Whole-loop mass (vessel, hotwell, condenser steam, both shells) conserved
  to 1 g with a dump and an SRV open.
- Startup 30 MW from 100 °C, valve shut: 60–110 K/h, level up > 0.8 m in an hour from expansion.
- Load step 3293 → 2000 MW with both controllers in A: pressure and level back to setpoint within 20 min.

- Circulating water and air (tests/bwr/cw.test.mjs, tests/bwr/air.test.mjs): loss of the CW pump at rated
  takes the condenser to 0.135 MPa in about 28 s (15 kPa at 10 s); CW inlet 10/20/30/35 °C gives 4.6/7.3/11.9/15.1
  kPa at rated; CW valve 50 %/30 % gives 7.9/9.3 kPa. SJAE holds 260 Pa of air (11.6 kg) at rated, removing the
  104 kg/h that leaks and arrives with the steam; without its motive steam the air builds at 104 kg/h and the
  back pressure reaches 19 kPa in 1 h, 52 kPa in 4 h. Vacuum pump pull-down above; startup: after an hour on
  the vacuum pump, 30 kg/s of steam with the SJAE in service brings the shell to < 4 kPa within 30 min.
  The air mass integral closes exactly at dt 0.25 and 2 s.

- End to end (tests/bwr/startup.test.mjs): from the cold shutdown scenario a scripted operator lines up the pumps,
  goes critical on group 3 near 08 at 40 °C, heats up, shuts the vent at 95 °C, opens the MSIVs, brings in the air
  ejector, rolls and syncs the turbine near 5 %, transfers the feed to the main valve, pulls the rods and raises
  the flow to rated, holds an hour (99.7 %, about 1095 MWe, feed 216 °C), and scrams (144 MW at 10 s, the level through
  L3 to 13.5 m, the generator off on reverse power). It moves one rod a notch at a time, as a real operator does:
  the heat-up stays at most 44 °C/h over any hour, under 45 MW, with periods over 110 s and the level between L3
  and L8. When the groups moved as gangs (a whole group a notch, about 0.3 $ near critical) the same operator
  got periods near 11 s, power spikes to about 150 MW and a swell at 0.2 MPa up to L8 that tripped the feed pump.

## Plant layout

The mimic draws the whole plant, one of each component (no redundant trains), on five displays: an
overview and one per system (Reactor, Turbine, Condensate and feed, ECCS and containment), on tabs and
joined by off-page connector tags (docs/mimic-controls.md, "Displays"). The list below is the whole-plant
layout that the Reactor and Turbine displays show their parts of; Condensate and feed is laid out on its
own, as one straight run. It spans the page width with
the controls below it; the canvas is at least 1180 px wide and scrolls sideways on smaller screens (phones:
use landscape). There is no separate phone layout. Solid parts are modelled; dashed grey parts are layout only (docs/roadmap.md orders what is left).

- Inside the primary containment (dotted outline): vessel, SRVs and suppression pool, one recirculation
  loop (suction from the downcomer, pump below the core, back to one jet pump in the downcomer; modelled), the
  inboard MSIV. Feed check valve where the feed line leaves containment.
- Main steam (modelled, solid): inboard and outboard MSIV, then a tee for the bypass line (down into the
  condenser upper shell, solid) and the reheat steam (up to the MSR, dashed), then the turbine stop valve and
  the control valve. Header pressure shown over the tee.
- Turbine hall (solid): HP turbine → crossover up into the moisture separator reheater (its drains and
  reheat steam dashed: the MSR is a pressure drop) → LP turbine (double flow, exhausts down into the
  condenser) → generator on the same shaft. The shaft speed is shown over the LP turbine, the output and the
  breaker state under the generator.
- Condenser: shell, tube bundle with circulating water in/out, air removal to the steam jet air ejector
  (off-gas; its motive steam comes from the main steam header over the turbine hall) and the mechanical
  vacuum pump (startup), vacuum breaker on the exhaust hood, hotwell at the bottom (the model's hotwell).
  All modelled (solid).
- Heater drains (solid): HP drain from the HP heater down through its
  valve to the LP heater, LP drain up to the drain tank, drain pump and its discharge valve into the
  condensate line just before the feed pump. The high-level dumps to the condenser are not drawn (their
  flows are labelled at the heaters).
- Condensate and feed (solid): hotwell → condensate pump → polisher → LP heater (extraction from the
  LP turbine) → feed pump (min-flow line back into the condenser shell) → HP heater (extraction from the HP
  turbine casing) → feed valve → containment. The condensate storage tank (solid) stands right of the hotwell: makeup line from its foot
  into the hotwell through its valve, reject line from the condensate pump discharge under the hotwell into the
  tank's bottom, each valve labelled with its flow.

Not on the layout yet, for the steam/feed circuit: MSR drain lines, the MSR/heater non-return
valves, the off-gas train (recombiner, delay beds, stack), turbine gland
seal steam and its condenser, circulating water pumps and the cooling tower or river, reactor water cleanup (RWCU), the CRD pump
and hydraulic control units (modelled minimally, not drawn), main steam drains to the condenser, the generator's line to the grid (the breaker state is labelled). Core spray is drawn on
the ECCS and containment display between RCIC and HPCI (pool suction, pump, injection valve, min-flow to the pool),
its riser and sparger ring on the Reactor display; RHR is drawn under the vessel on the ECCS and containment display (suctions from the pool and the
vessel bottom, pump, heat exchanger with its service water, min-flow and return to the pool, injection into
the vessel), with a small graphic on the overview; RCIC and HPCI are drawn on the ECCS and containment display (HPCI
right of RCIC, its steam line above RCIC's), their steam branches and isolation valves on the Reactor display
(HPCI's above RCIC's, its riser nearer the vessel so they don't cross) with their injection into the feed
line, their CST suction tags on Condensate and feed, a small graphic for each on the overview.

## Not modelled

Radial and 3-D neutronics (one-group 1-D axial kinetics only: no
radial shape, xenon, burnup or pin peaking; generic feedback coefficients), individual rod positions (four groups of 8 rods moved one at a time, their worth taken from the group's mean position, with
illustrative worths; no rod worth minimiser, rod sequence control or rod blocks; shallow rods give back their
worth through the voids, see "Control rods"), CRD hydraulics beyond the pump flow (accumulators always charged,
no drive water pressure or flow control, no scram discharge volume), subcooled
boiling, core bypass flow,
separate recirculation loops and jet pumps, recirculation flow-control valves and limits, downcomer
stratification and steam carry-under, protection beyond the trips listed (no end-of-cycle recirculation pump trip, single logic channel: no
one-out-of-two-twice voting or channel tests; ADS on one trip system, no manual initiation push buttons, its nitrogen
accumulators always charged), steam-line inventory and pressure waves (the header is
algebraic), separate main steam lines (one line stands for four), several control/bypass valves (one each),
steam superheat,
air dissolved in the water (dome air is modelled, see "State and step"), separate vessel and internals temperatures
(one steel node), turbine details (one HP and one LP turbine, p·v held in the cone law, choked control valves,
pass-through MSR, no gland seal, drains, exhaust hood or rotor stresses; an infinite grid, gross output only),
circulating water pump curve, river or cooling tower
(an in/out pipe with a set inlet temperature), air distribution in the condenser (one shell-average air
fraction; no air-cooling section), SJAE stages and inter/after-condensers, off-gas train, moisture separation
and reheat, more than two heater stages, drain coolers, heater shell steam volume and heat capacity (the
shell pressure follows the steam flow at once; one throttled extraction line per stage, where real
extraction lines have only isolation and non-return valves), redundant pumps (one condensate pump stands for
the condensate and booster pumps, one feed pump for three), the feed pump turbine's crossaround steam supply, its minimum speed and own
controls (it always runs on header steam), pump casings (no heat-up of a dead-headed pump), polisher chemistry, condensate and feed water inventory in
the pipes, reactor water cleanup (only a pumped reject placeholder to the condenser), drywell coolers and sprays, hydrogen, pool swell and vent clearing loads, a second RHR loop and containment spray, a second core spray loop and its full-flow test line; fuel heat-up beyond the lumped nodes ("Fuel heat-up"), two-phase water carried out of a steam line break. Level control: no automatic single/three-element transfer and no signal validation; the startup
level controller's gains are illustrative, tuned on the 1 MPa case. Voids from bulk flashing beyond what the core boils rise out with one
time constant (2 s, illustrative).
