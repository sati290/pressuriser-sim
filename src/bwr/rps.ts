// BWR reactor protection: the reactor protection system (RPS) scram trips, the main steam isolation
// logic and the turbine and feed pump trips. Pure functions, no DOM. An ES module; imports common.ts and
// the system modules for their constants only. sim.ts runs it inside step(): protection is part of the
// plant, not a controller, so it has no M/A and acts whatever the operator's switches say. See docs/bwr.md.
//
// Each trip compares one signal from the start-of-step state with its setpoint. A trip that fires latches
// (seals in) and is logged; it stays in until the operator resets it and its signal has cleared. Some trips
// are bypassed by the mode switch (Shutdown, Startup, Run) or by low power, as in the plant. Setpoints are
// typical BWR/4 values from technical specifications and training material; plants differ, so they are
// labelled typical, not those of one plant, except where the reference unit's (Peach Bottom 2/3) are known:
// the level setpoints L3, L2, L1 (inches above its instrument zero, vessel.ts) and the ECCS initiation logic.
import {psig} from './steam.ts';
import {LV} from './vessel.ts';
import {CXF,PXF} from './hpci.ts';
// condenser pressure from inches of mercury vacuum (against a standard atmosphere)
const inHgVac=(x:number)=>101325-x*3386.39;
// Setpoints (Pa abs, fractions of rated, inches above instrument zero):
//  scram: high dome pressure 1045 psig; low level L3; APRM high flux 120 % in Run (the flow-biased trip's
//  clamp) and 15 % in Startup; MSIVs below 90 % open (Run only); turbine stop valve below 90 % open with
//  first-stage pressure above 30 % power; low condenser vacuum 23 inHg (Run only); mode switch to Shutdown.
//  isolation (closes both MSIVs): low-low level L2 (some BWR/4s use L1); main steam line low pressure
//  850 psig at the header (Run only); main steam line high flow 140 % of rated; low condenser vacuum 7 inHg
//  (bypassed outside Run, as with the startup bypass switch).
//  turbine control valve fast closure (the power–load unbalance, on a load rejection) with first-stage
//  pressure above 30 % (as the stop valve closure).
//  turbine: high level L8 (also trips the feed pump); low condenser vacuum 22.5 inHg; overspeed 110 %.
//  bypass valves: close while the condenser vacuum is below 7 inHg (an interlock, not latched).
//  RCIC (rcic.ts): initiation on low-low level L2 (opens the steam supply and injection valves); high level
//  L8 trip (holds the steam supply valve shut); turbine trip (trips the trip and throttle valve) on overspeed
//  (the turbine's mechanical trip, 125 %, acts on the valve itself and is logged here) and on low pump suction
//  pressure (the pump turning with no suction); isolation (holds both steam isolation valves shut) on low
//  steam supply pressure 60 psig and on steam line high flow, 300 % of rated steam flow for 3 s (the delay
//  rides through a start). The L8 trip clears by itself when the level falls back through L2, as in BWR/4
//  logic, so RCIC restarts; the others need a reset. Suction transfer to the pool on a low CST level (5 %), as
//  HPCI's (generic BWR/4).
//  HPCI (hpci.ts): the same initiation, turbine and high flow trips; its L8 trip trips the turbine (the stop
//  valve) and shuts the injection valve, and clears itself at L2 the same way, HPCI then restarting (BWR/4
//  standard technical specification bases, B 3.3.5.1); isolation on low steam supply pressure 100 psig; suction
//  transfer to the pool on a low CST level (5 %) or a high pool level (+0.18 m, 7 in), which opens the pool
//  suction and then shuts the CST suction.
//  High drywell pressure 2 psig (containment.ts; a break inside the drywell): scram and HPCI initiation
//  (BWR/4: RCIC starts on level only; the drywell signal's other isolations are of systems not modelled). Not
//  bypassed in any mode; it resets once the drywell is back below 2 psig.
//  RHR (rhr.ts): LPCI initiation on low-low-low level L1, or high drywell pressure together with reactor
//  pressure below 450 psig (Peach Bottom UFSAR 6.4: as core spray) (starts the pump, lines it up to the vessel from
//  the pool; the injection valve opens below its pressure permissive); shutdown cooling isolation (holds its
//  suction valve shut) on low level L3. Both need a reset. Above 135 psig the shutdown cooling suction is
//  held shut by an interlock (rhr.ts; not latched, as it is at power).
//  Core spray (cs.ts): initiation on L1, or on high drywell pressure together with reactor pressure below 450 psig; it starts the pump and lines it up from the pool, the
//  injection valve opening below the permissive. Needs a reset.
const SP=Object.freeze({dw:psig(2),icP:psig(60),hpP:psig(100),P:psig(1045),aprmRun:1.20,aprmSU:0.15,ms:0.9,sv:0.9,fsp:0.30,vacScram:inHgVac(23),
  plow:psig(850),wHigh:1.40,vacIso:inHgVac(7),vacTurb:inHgVac(22.5),ovsp:1.10,vacBP:inHgVac(7),tdW:3,L3:LV.L3,L2:LV.L2,L1:LV.L1,L8:LV.L8,csP:psig(450)});
const MODES=['shutdown','startup','run'];
// Trip list: key, group (scram | iso | turb | fwp), text for the log and the annunciator, the modes it is
// active in (all if absent), and the test on the signals g.
type Group='scram'|'iso'|'turb'|'fwp'|'ric'|'rct'|'rtt'|'rci'|'icx'|'hpi'|'hpt'|'htt'|'hpo'|'hpx'|'lpi'|'rso'|'csi';
// protection signals (sim.ts rpsSignals): dome pressure P, level lin (in), APRM fraction aprm, MSIV ms and stop valve sv
// positions, first-stage pressure fraction fsp, shaft speed spd, power–load unbalance plu, header Pl and condenser Pc
// pressures, steam flow fraction wst, ics, hps RCIC and HPCI pumps turning without suction, cst CST fraction full,
// Lp pool level above normal (m), icot, hpot RCIC and HPCI overspeed trips acting, icw, hpw their steam line flows
// (fraction of rated steam flow), Pdw drywell pressure (Pa abs); mode is set by rpsCheck
type Signals={P:number,lin:number,aprm:number,ms:number,sv:number,fsp:number,spd:number,plu:boolean,Pl:number,Pc:number,wst:number,ics?:boolean,
  hps?:boolean,cst?:number,Lp?:number,icot?:boolean,hpot?:boolean,icw?:number,hpw?:number,Pdw?:number,mode?:string};
// d: time delay (s): the signal must stay in that long before the trip fires
type Trip={k:string,g:Group,t:string,m?:string[],d?:number,f:(g:Signals)=>boolean};
const TRIPS:Trip[]=[
  {k:'P',g:'scram',t:'Reactor high pressure',f:(g:Signals)=>g.P>SP.P},
  {k:'L3',g:'scram',t:'Reactor low level (L3)',f:(g:Signals)=>g.lin<SP.L3},
  {k:'aprm',g:'scram',t:'APRM high flux',f:(g:Signals)=>g.aprm>(g.mode==='run'?SP.aprmRun:SP.aprmSU)},
  {k:'msc',g:'scram',t:'MSIV closure',m:['run'],f:(g:Signals)=>g.ms<SP.ms},
  {k:'tsv',g:'scram',t:'Turbine stop valve closure',f:(g:Signals)=>g.sv<SP.sv&&g.fsp>SP.fsp},
  {k:'tcv',g:'scram',t:'Turbine control valve fast closure',f:(g:Signals)=>!!g.plu&&g.fsp>SP.fsp},
  {k:'vac',g:'scram',t:'Condenser low vacuum',m:['run'],f:(g:Signals)=>g.Pc>SP.vacScram},
  {k:'mode',g:'scram',t:'Mode switch in Shutdown',m:['shutdown'],f:()=>true},
  {k:'dw',g:'scram',t:'Drywell high pressure',f:(g:Signals)=>(g.Pdw||0)>SP.dw},
  {k:'L2',g:'iso',t:'Reactor low-low level (L2)',f:(g:Signals)=>g.lin<SP.L2},
  {k:'plow',g:'iso',t:'Main steam line low pressure',m:['run'],f:(g:Signals)=>g.Pl<SP.plow},
  {k:'wHigh',g:'iso',t:'Main steam line high flow',f:(g:Signals)=>g.wst>SP.wHigh},
  {k:'vacIso',g:'iso',t:'Condenser low vacuum (isolation)',m:['run'],f:(g:Signals)=>g.Pc>SP.vacIso},
  {k:'L8',g:'turb',t:'Reactor high level (L8)',f:(g:Signals)=>g.lin>SP.L8},
  {k:'vacT',g:'turb',t:'Condenser low vacuum (turbine)',f:(g:Signals)=>g.Pc>SP.vacTurb},
  {k:'ovsp',g:'turb',t:'Turbine overspeed',f:(g:Signals)=>g.spd>SP.ovsp},
  {k:'L8f',g:'fwp',t:'Reactor high level (L8): feed pump trip',f:(g:Signals)=>g.lin>SP.L8},
  {k:'L2r',g:'ric',t:'Reactor low-low level (L2): RCIC initiation',f:(g:Signals)=>g.lin<SP.L2},
  {k:'L8r',g:'rct',t:'Reactor high level (L8): RCIC trip',f:(g:Signals)=>g.lin>SP.L8},
  {k:'icO',g:'rtt',t:'RCIC turbine overspeed',f:(g:Signals)=>!!g.icot},
  {k:'icS',g:'rtt',t:'RCIC low pump suction pressure',f:(g:Signals)=>!!g.ics},
  {k:'icC',g:'icx',t:'CST low level: RCIC suction to the pool',f:(g:Signals)=>g.cst!=null&&g.cst<CXF},
  {k:'icP',g:'rci',t:'RCIC low steam pressure: isolation',f:(g:Signals)=>g.P<SP.icP},
  {k:'icW',g:'rci',t:'RCIC steam line high flow: isolation',d:3,f:(g:Signals)=>(g.icw||0)>SP.tdW},
  {k:'L2h',g:'hpi',t:'Reactor low-low level (L2): HPCI initiation',f:(g:Signals)=>g.lin<SP.L2},
  {k:'dwh',g:'hpi',t:'Drywell high pressure: HPCI initiation',f:(g:Signals)=>(g.Pdw||0)>SP.dw},
  {k:'L8h',g:'hpt',t:'Reactor high level (L8): HPCI trip',f:(g:Signals)=>g.lin>SP.L8},
  {k:'hpO',g:'htt',t:'HPCI turbine overspeed',f:(g:Signals)=>!!g.hpot},
  {k:'hpS',g:'htt',t:'HPCI low pump suction pressure',f:(g:Signals)=>!!g.hps},
  {k:'hpP',g:'hpo',t:'HPCI low steam pressure: isolation',f:(g:Signals)=>g.P<SP.hpP},
  {k:'hpW',g:'hpo',t:'HPCI steam line high flow: isolation',d:3,f:(g:Signals)=>(g.hpw||0)>SP.tdW},
  {k:'hpC',g:'hpx',t:'CST low level: HPCI suction to the pool',f:(g:Signals)=>g.cst!=null&&g.cst<CXF},
  {k:'hpL',g:'hpx',t:'Pool high level: HPCI suction to the pool',f:(g:Signals)=>g.Lp!=null&&g.Lp>PXF},
  {k:'L1l',g:'lpi',t:'Reactor low-low-low level (L1): LPCI initiation',f:(g:Signals)=>g.lin<SP.L1},
  {k:'dwl',g:'lpi',t:'Drywell high pressure and reactor low pressure: LPCI initiation',f:(g:Signals)=>(g.Pdw||0)>SP.dw&&g.P<SP.csP},
  {k:'L1c',g:'csi',t:'Reactor low-low-low level (L1): core spray initiation',f:(g:Signals)=>g.lin<SP.L1},
  {k:'dwc',g:'csi',t:'Drywell high pressure and reactor low pressure: core spray initiation',f:(g:Signals)=>(g.Pdw||0)>SP.dw&&g.P<SP.csP},
  {k:'sdL',g:'rso',t:'Reactor low level (L3): shutdown cooling isolation',f:(g:Signals)=>g.lin<SP.L3}];
const GROUP:Record<Group,string>={scram:'Scram',iso:'MSIV isolation',turb:'Turbine trip',fwp:'Feed pump trip',ric:'RCIC initiation',rct:'RCIC trip',rtt:'RCIC turbine trip',rci:'RCIC isolation',icx:'RCIC suction transfer',
  hpi:'HPCI initiation',hpt:'HPCI trip',htt:'HPCI turbine trip',hpo:'HPCI isolation',hpx:'HPCI suction transfer',lpi:'LPCI initiation',rso:'Shutdown cooling isolation',csi:'Core spray initiation'};
const LOGN=60;
// protection state: mode switch, latched trips by key, event log [{t, text}], off (tests only: no protection),
// on the time each delayed trip's signal came in (by key)
type Rps={mode:string,lat:Record<string,boolean>,log:{t:number,text:string}[],off:boolean,on?:Record<string,number>};
const rpsInit=(mode='run',off=false):Rps=>({mode,lat:{},log:[],off,on:{}});
const on=(tr:Trip,g:Signals)=>!tr.m||tr.m.includes(g.mode as string);
const log=(r:Rps,t:number,text:string)=>{r.log.push({t,text});if(r.log.length>LOGN)r.log.splice(0,r.log.length-LOGN)};
// latched groups: {scram, iso, turb, fwp, ric, rct, rtt, rci, icx, hpi, hpt, htt, hpo, hpx, lpi, rso, csi} booleans
const groups=(r:Rps)=>{const o:Record<Group,boolean>={scram:false,iso:false,turb:false,fwp:false,ric:false,rct:false,rtt:false,rci:false,icx:false,hpi:false,hpt:false,htt:false,hpo:false,hpx:false,lpi:false,rso:false,csi:false};for(const tr of TRIPS)if(r.lat[tr.k])o[tr.g]=true;return o};
// check every trip against the signals g (adds g.mode); latch and log the ones that fire. Returns groups().
const rpsCheck=(r:Rps,g:Signals,t:number)=>{
  if(r.off)return groups(r);
  g.mode=r.mode;const was=groups(r);
  // the RCIC and HPCI L8 trips clear themselves once the level is back below L2, the initiations once the level
  // is past L8 (so each start is logged)
  if(r.lat.L8r&&g.lin<SP.L2){delete r.lat.L8r;log(r,t,'RCIC L8 trip cleared at L2')}
  if(r.lat.L2r&&g.lin>SP.L8)delete r.lat.L2r;
  if(r.lat.L8h&&g.lin<SP.L2){delete r.lat.L8h;log(r,t,'HPCI L8 trip cleared at L2')}
  if(r.lat.L2h&&g.lin>SP.L8)delete r.lat.L2h;
  const tm=r.on??(r.on={});
  for(const tr of TRIPS){if(r.lat[tr.k])continue;
    if(!(on(tr,g)&&tr.f(g))){delete tm[tr.k];continue}
    // a delayed trip fires once its signal has stayed in for d seconds
    if(tr.d){tm[tr.k]??=t;if(t-tm[tr.k]<tr.d)continue}
    delete tm[tr.k];r.lat[tr.k]=true;log(r,t,tr.t)}
  const now=groups(r);
  for(const k of Object.keys(now) as Group[])if(now[k]&&!was[k])log(r,t,`→ ${GROUP[k]}`);
  return now;
};
// reset: clears every latched trip whose signal has cleared (or that its mode now bypasses); those still
// present stay in. Returns the trips left latched.
const rpsReset=(r:Rps,g:Signals,t:number)=>{
  g.mode=r.mode;const left:string[]=[];
  for(const tr of TRIPS)if(r.lat[tr.k]){if(on(tr,g)&&tr.f(g))left.push(tr.t);else delete r.lat[tr.k]}
  log(r,t,left.length?`Reset: still in: ${left.join(', ')}`:'Reset');
  return left;
};
// the mode switch; to Shutdown scrams at once
const rpsMode=(r:Rps,mode:string,t:number)=>{if(!MODES.includes(mode)||mode===r.mode)return;r.mode=mode;log(r,t,`Mode switch to ${mode[0].toUpperCase()+mode.slice(1)}`)};
// bypass valve interlock (not latched): shut while the condenser vacuum is low
const bpBlock=(r:Rps,Pc:number)=>!r.off&&Pc>SP.vacBP;
// latched trips with their text, for the page
const rpsActive=(r:Rps)=>TRIPS.filter(tr=>r.lat[tr.k]).map(tr=>({k:tr.k,g:tr.g,t:tr.t}));
export type {Rps,Signals,Group,Trip};
export {log as rpsLog,SP,MODES,TRIPS,GROUP,inHgVac,rpsInit,rpsCheck,rpsReset,rpsMode,bpBlock,rpsActive,groups};
