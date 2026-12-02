// BWR reactor core isolation cooling (RCIC): a turbine-driven pump that keeps the core covered when the
// vessel is isolated from the condenser (MSIVs shut) or the feed is lost. Pure functions, no DOM. An ES
// module; imports common.ts and the system modules for their constants. See docs/bwr.md, "RCIC".
//
// Steam leaves the vessel upstream of the MSIVs, through an inboard isolation valve (inside the drywell)
// and an outboard one, then the steam supply valve, to the turbine, which exhausts to the suppression pool.
// The turbine drives the pump on one shaft. The pump takes water from the condensate storage tank (CST
// suction valve) or the suppression pool (pool suction valve; with both open the CST, which stands higher,
// feeds it) and delivers it through the injection valve into the feed line and the vessel, with a
// minimum-flow line back to the pool. Generic BWR/4: 600 gpm (37.9 kg/s) against the vessel from about 1
// to 7.9 MPa, the turbine at up to 4500 rpm on about 2 kg/s of steam.
//
// On/off valves (motor operated): isolation, steam supply, injection and the two suctions. Their switch
// positions are plant state (rcicSwitch): the operator works them, and the protection moves them too
// (initiation opens the steam supply and injection valves at L2; the L8 trip and the low suction pressure
// trip hold the steam supply shut; the low steam pressure isolation holds both isolation valves shut).
// Each strokes in MOVT seconds. The min-flow valve is modulating (command rmf, with M/A in the controller).
//
// Turbine and governor: the command ric is the speed demand (0-1 of rated). The governor holds the speed
// there as long as the steam can drive the pump; the steam it can get is the steam supply valve's
// capacity KG·x·P (choked, with the subsonic factor against the exhaust), each kilogram doing
// ETA·Δh_s of work (Δh_s the isentropic drop from dome steam to the exhaust pressure PEX). Short of steam the
// speed falls to what the steam can turn. The speed moves at most ACC per second up and DEC down (the
// governor's ramp on a start, the coast-down without steam). The shaft is fast against the step: the steam
// flow is the pump's shaft power over the work per kilogram. Speed in rpm: NR × speed.
//
// Pump: developed pressure n²·H0 − KQ·w² (shutoff 9.6 MPa, 8.4 MPa at rated flow and speed); shaft power and
// pump heat as the other pumps (pumps.ts, 75 % efficient at rated). Suction pressure: the CST's head (its
// outlet uncovers below 2 %) or the pool's (ZP of water). Injection: a check valve into the feed line, flow
// x·√((pd − P)/KI) (0.3 MPa of line loss at rated flow); min-flow to the pool x·KM·√(pd − PATM) (about 8 kg/s
// fully open). The injected water joins the feed in the downcomer at the suction temperature plus the pump
// heat. Sizes, efficiencies and stroke times illustrative.
//
// HPCI (hpci.ts) is the same machine, larger: the turbine, governor, pump and valves here take a spec (Spec;
// RCIC is the default), so the two share one model.
import {sat,Tsat,clamp,satS,liqRho,hLiq} from '../common.ts';
import {subF} from './steam.ts';
import {PATM} from './condenser.ts';
import {CSTM,HCST} from './feed.ts';
import {pump,shaft,rise} from './pumps.ts';
import type {Pump} from './pumps.ts';
const WIC=37.85,H0=9.6e6,DPR=8.4e6,KQ=(H0-DPR)/WIC**2,KI=0.3e6/WIC**2,KM=8/Math.sqrt(8e6);
const ETA=0.3,KG=1e-6,PEX=0.15e6,NR=4500,ACC=0.05,DEC=0.2,MOVT=15,ZCST=2,ZP=3,G=9.81;
const ICP=pump(WIC,DPR,995,0.75);
// a turbine-driven injection pump: W rated flow (kg/s), H0 shutoff and DPR rated developed pressure (Pa), KQ, KI,
// KM pump curve, injection line and min-flow constants, ETA turbine efficiency, KG steam supply valve
// capacity, NR rated speed (rpm), ACC, DEC speed ramps (per s), MOVT on/off valve stroke (s), P the pump (pumps.ts)
type Spec={W:number,H0:number,DPR:number,KQ:number,KI:number,KM:number,ETA:number,KG:number,NR:number,ACC:number,DEC:number,MOVT:number,P:Pump};
const RCIC:Spec=Object.freeze({W:WIC,H0,DPR,KQ,KI,KM,ETA,KG,NR,ACC,DEC,MOVT,P:ICP});
type Sw={i1:boolean,i2:boolean,ss:boolean,inj:boolean,cst:boolean,pool:boolean};
type SwKey=keyof Sw;
const KEYS:SwKey[]=['i1','i2','ss','inj','cst','pool'];
// RCIC state: sw switch positions, x valve positions 0-1, xm min-flow valve, n speed 0-1, lo level below L2
// last step (initiation fires on the way down)
type Ric={sw:Sw,x:Record<SwKey,number>,xm:number,n:number,lo:boolean};
// RCIC readings (s.f.ic): n speed, rpm, ws steam kg/s, dh work per kg, wp pump flow, wi injection, wm min-flow,
// pd discharge pressure, ps suction pressure, src suction 'cst' | 'pool' | '', Pp shaft power, Ti injected
// water temperature, hx exhaust enthalpy, x valve positions, xm, sw switches
type RicF={n:number,rpm:number,ws:number,dh:number,wp:number,wi:number,wm:number,pd:number,ps:number,src:string,
  Pp:number,Ti:number,hx:number,x:Record<SwKey,number>,xm:number,sw:Sw};
// standby line-up: isolation valves open (shut when the dome is below the isolation pressure), CST suction
// open, steam supply, injection and pool suction shut
const icInit=(open=true):Ric=>{const sw:Sw={i1:open,i2:open,ss:false,inj:false,cst:true,pool:false};
  const x={} as Record<SwKey,number>;for(const k of KEYS)x[k]=sw[k]?1:0;return {sw,x,xm:0,n:0,lo:false}};
// isentropic drop from dome steam at P to the exhaust, times the efficiency eta
const drop=(P:number,eta=ETA)=>{if(!(P>PEX))return 0;const T1=Tsat(P),h1=sat(T1).hg,s1=satS(T1)[1],T2=Tsat(PEX),q=sat(T2),hf=q.hf,hg=q.hg,[sf,sg]=satS(T2);
  return eta*Math.max(0,h1-(hf+clamp((s1-sf)/(sg-sf),0,1)*(hg-hf)))};
// pump flows at speed n against the vessel at P: suction ps, injection valve xi, min-flow xm. Returns
// {wp, wi, wm, pd}
const flows=(n:number,P:number,ps:number,xi:number,xm:number,sp:Spec=RCIC)=>{
  const top=ps+n*n*sp.H0;if(!(n>0))return {wp:0,wi:0,wm:0,pd:ps};
  const out=(pd:number)=>(xi>0&&pd>P?xi*Math.sqrt((pd-P)/sp.KI):0)+(xm>0&&pd>PATM?xm*sp.KM*Math.sqrt(pd-PATM):0);
  const pq=(pd:number)=>Math.sqrt(Math.max(0,top-pd)/sp.KQ);
  let a=ps,b=top;for(let i=0;i<50;i++){const m=(a+b)/2;if(out(m)>pq(m))b=m;else a=m}
  const pd=(a+b)/2,wi=xi>0&&pd>P?xi*Math.sqrt((pd-P)/sp.KI):0,wm=xm>0&&pd>PATM?xm*sp.KM*Math.sqrt(pd-PATM):0;
  return {wp:wi+wm,wi,wm,pd}};
// suction: source and pressure from the valve positions (open past 5 %; no throttling), the CST mass and the pool
const suction=(x:Record<SwKey,number>,Mcst:number)=>{
  const cst=x.cst>0.05&&Mcst>0.02*CSTM,pool=x.pool>0.05;
  if(cst)return {src:'cst',ps:PATM+995*G*(HCST*Mcst/CSTM+ZCST)};
  if(pool)return {src:'pool',ps:PATM+995*G*ZP};
  return {src:'',ps:0}};
// The protection's actions on the switches (sim.ts calls this before step): init true opens the steam
// supply and injection valves (the level has just fallen through L2), trip holds the steam supply shut,
// iso the isolation valves.
const protect=(ic:Ric,o:{init:boolean,trip:boolean,iso:boolean})=>{
  if(o.init){ic.sw.ss=true;ic.sw.inj=true}
  if(o.trip)ic.sw.ss=false;if(o.iso){ic.sw.i1=false;ic.sw.i2=false}};
// One step at dome pressure P of the machine sp: valve travel, governor, pump. dem speed demand 0-1, mf
// min-flow demand 0-1; Mcst the CST mass, Tcst, Tpool its water temperatures. Returns the readings.
const tdStep=(sp:Spec,ic:Ric,dem0:number|undefined,mf:number|undefined,P:number,Mcst:number,Tcst:number,Tpool:number,dt:number):RicF=>{
  const r=dt/sp.MOVT;
  for(const k of KEYS)ic.x[k]+=clamp((ic.sw[k]?1:0)-ic.x[k],-r,r);
  ic.xm+=clamp(clamp(mf||0,0,1)-ic.xm,-r,r);
  const x=ic.x,sc=suction(x,Mcst),xs=Math.min(x.i1,x.i2,x.ss),dh=xs>0?drop(P,sp.ETA):0;
  // steam the supply valve can pass, and the power it gives
  const wcap=sp.KG*xs*P*subF(P,PEX),Pav=wcap*dh;
  const at=(n:number)=>{const f=sc.src?flows(n,P,sc.ps,x.inj,ic.xm,sp):{wp:0,wi:0,wm:0,pd:0};return {...f,Pp:shaft(sp.P,n,f.wp,Math.max(0,f.pd-sc.ps))}};
  // the fastest the steam can turn the pump (bisection on the speed)
  const dem=clamp(dem0||0,0,1);let nmax=0;if(Pav>0){if(at(Math.max(dem,ic.n)).Pp<=Pav)nmax=Math.max(dem,ic.n);else{let a=0,b=1.25;for(let i=0;i<30;i++){const m=(a+b)/2;if(at(m).Pp<=Pav)a=m;else b=m}nmax=a}}
  const tgt=Math.min(dem,nmax);
  ic.n=clamp(ic.n+clamp(tgt-ic.n,-sp.DEC*dt,sp.ACC*dt),0,1.25);if(ic.n<1e-4)ic.n=0;
  // coasting down (or above what the steam can turn) the rotor gives up its energy as work, not as pump heat
  const n=ic.n,f=at(n),ws=dh>0?Math.min(wcap,f.Pp/dh):0,Ts=sc.src==='pool'?Tpool:Tcst,Ph=Math.min(f.Pp,ws*dh);
  const Ti=f.wp>0?Ts+rise(Ph,f.wp,Math.max(0,f.pd-sc.ps),Ts,sc.ps,0.05*sp.W):Ts;
  return {n,rpm:n*sp.NR,ws,dh,wp:f.wp,wi:f.wi,wm:f.wm,pd:f.pd,ps:sc.ps,src:sc.src,Pp:f.Pp,Ti,hx:sat(Tsat(P)).hg-dh,x:{...x},xm:ic.xm,sw:{...ic.sw}}};
// RCIC: u ric speed demand 0-1, rmf min-flow demand 0-1
const icStep=(ic:Ric,u:{ric?:number,rmf?:number},P:number,Mcst:number,Tcst:number,Tpool:number,dt:number):RicF=>tdStep(RCIC,ic,u.ric,u.rmf,P,Mcst,Tcst,Tpool,dt);
// enthalpy of the injected water at the vessel pressure
const hInj=(f:RicF,P:number)=>hLiq(f.Ti,P),uInj=(f:RicF,P:number)=>hLiq(f.Ti,P)-P/liqRho(f.Ti,P);
// the operator's switch: open or shut one valve (the protection may hold it shut; see protect)
const rcicSwitch=(ic:Ric,k:SwKey,open:boolean)=>{if(KEYS.includes(k))ic.sw[k]=!!open};
const icReadings=(ic:Ric,sp:Spec=RCIC):RicF=>({n:ic.n,rpm:ic.n*sp.NR,ws:0,dh:0,wp:0,wi:0,wm:0,pd:0,ps:0,src:'',Pp:0,Ti:0,hx:0,x:{...ic.x},xm:ic.xm,sw:{...ic.sw}});
export type {Ric,RicF,Sw,SwKey,Spec};
export {WIC,H0,DPR,KQ,KI,KM,ETA,KG,PEX,NR,ACC,DEC,MOVT,ZCST,ZP,ICP,RCIC,KEYS,icInit,drop,flows,suction,protect,tdStep,icStep,hInj,uInj,rcicSwitch,icReadings};
