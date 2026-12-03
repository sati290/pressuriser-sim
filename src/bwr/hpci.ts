// BWR high pressure coolant injection (HPCI): the large turbine-driven pump of the emergency core cooling
// systems, for a loss of feed or a small break at pressure. Pure functions, no DOM. An ES module; imports the
// RCIC module, whose turbine, governor, pump and valves it shares (rcic.ts, Spec). See docs/bwr.md, "HPCI".
//
// The same line-up as RCIC, about eight times the size: steam from the main steam line upstream of the MSIVs
// through an inboard and an outboard isolation valve and the steam supply valve to the turbine, exhaust to the
// suppression pool; the pump takes water from the condensate storage tank (CST suction valve) or the pool
// (pool suction valve) and injects it through the injection valve into the feed line, with a minimum-flow
// line back to the pool. Generic BWR/4: 5000 gpm (315 kg/s) against the vessel from about 1.1 to 7.9 MPa
// (150 to 1120 psig), the turbine at up to 4000 rpm on about 15 kg/s of steam at rated.
//
// Protection (rps.ts) works the switches as for RCIC: initiation at L2 or high drywell pressure opens the steam
// supply and injection valves, the low steam pressure isolation (100 psig) holds both isolation valves shut, the
// overspeed and low suction pressure trips trip the stop valve. Unlike RCIC's, the L8 trip trips the turbine (the
// stop valve) and shuts the injection valve, the steam supply valve staying open; the next L2 initiation resets
// the stop valve and HPCI restarts (BWR/4 standard technical specification bases, B 3.3.5.1). HPCI also transfers its suction on its own: on a low
// CST level or a high pool level the pool suction opens, and once it is open the CST suction shuts (the pool
// stays the source until the operator changes it back after a reset). Sizes, efficiency and stroke times
// illustrative.
import {pump} from './pumps.ts';
import {protect} from './rcic.ts';
import type {Spec,Ric} from './rcic.ts';
const WHP=315,H0=9.6e6,DPR=8.4e6;
const HPCI:Spec=Object.freeze({W:WHP,H0,DPR,KQ:(H0-DPR)/WHP**2,KI:0.3e6/WHP**2,KM:40/Math.sqrt(8e6),ETA:0.35,KG:7.5e-6,NR:4000,ACC:0.05,DEC:0.2,MOVT:20,P:pump(WHP,DPR,995,0.75),
  H:1.5,NOIL:0,OVS:1.25,AL:0.0479,WS:17});
// suction transfer: CST below CXF of full, or the pool PXF m above its normal level
const CXF=0.05,PXF=0.18;
// The protection's actions on the HPCI switches: as RCIC's (rcic.ts protect; tt trips its stop valve, the
// trip and throttle valve of the shared model; xfer the suction transfer), except the L8 trip (trip): it trips the
// stop valve and shuts the injection valve, and the next initiation opens the stop valve again (resets its latch)
// unless another turbine trip holds it.
const hpProtect=(hp:Ric,o:{init:boolean,trip:boolean,iso:boolean,tt?:boolean,xfer:boolean})=>{
  if(o.init&&hp.l8){hp.sw.tt=true;hp.tr=false;hp.l8=false}
  protect(hp,{init:o.init,trip:false,iso:o.iso,tt:o.tt,xfer:o.xfer});
  if(o.trip){hp.sw.tt=false;hp.tr=true;hp.sw.inj=false;hp.l8=true}};
export {WHP,HPCI,CXF,PXF,hpProtect};
