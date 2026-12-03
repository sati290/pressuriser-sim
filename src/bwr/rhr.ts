// BWR residual heat removal (RHR): the motor-driven pump and heat exchanger that cool the suppression pool,
// cool the reactor in shutdown and, as low pressure coolant injection (LPCI), flood the vessel once it is
// down at low pressure. Pure functions, no DOM. An ES module; imports common.ts and the system modules for
// their constants. See docs/bwr.md, "RHR".
//
// One loop (the plant has two, each with two pumps; redundancy is left out): the pump takes water from the
// suppression pool (pool suction valve) or from the reactor's recirculation loop (shutdown cooling suction
// valve, from the downcomer at its temperature), passes it through the heat exchanger, and sends it to the
// vessel (injection valve, into the recirculation discharge, through the jet pumps into the lower plenum) or back to the pool (return
// valve, the pool cooling and test line). A minimum-flow line from the pump discharge, upstream of the heat
// exchanger, returns to the pool. Modes by line-up: pool cooling (pool suction, return), shutdown cooling
// (shutdown cooling suction, injection), LPCI (pool suction, injection). Service water (its pump and a
// throttling valve on the heat exchanger's outlet) carries the heat away.
//
// Pump: a motor-driven centrifugal pump, developed pressure n²·H0 − KQ·w² (2.2 MPa at shutoff, 1.4 MPa at
// its rated 8600 gpm, 540 kg/s: Peach Bottom UFSAR Table 6.3.1, per LPCI pump at 20 psid); speed 0-1 ramps at ACC per second on a start and DEC on a stop (the motor
// comes up to speed in seconds; the rotor coasts down). Shaft power and pump heat as the other pumps
// (pumps.ts, 80 % efficient at rated). Suction pressure: the pool's head ZP, or the vessel pressure plus the
// head of the water above the recirculation outlet ZV. Lines: injection x·√((pd − P)/KI) into the vessel
// (rated flow at 0.25 MPa, 20 psi above the drywell, with the heat exchanger and the line's losses);
// return to the pool x·√((pd − PATM)/KR) (rated flow from the pool); min-flow x·KM·√(pd − PATM) (about 60
// kg/s fully open at shutoff).
//
// Heat exchanger: counterflow, effectiveness from the number of transfer units (ε-NTU) with UAX against the
// service water at TSW, WSW kg/s with its valve fully open. The water through it is the injection and return
// flow at the suction temperature plus the pump heat.
//
// On/off valves (motor operated, stroke MOVT) and the two pump switches are plant state (rhrSwitch); the
// protection moves them too (rhProtect): LPCI initiation (low-low-low level L1, or high drywell pressure with
// low reactor pressure) starts the pump, opens the
// pool suction and shuts the shutdown cooling suction and the return valve, and opens the injection valve
// once the vessel pressure is below the injection permissive PERM; the injection valve cannot be opened above
// PERM (the low pressure piping is protected); the shutdown cooling suction cannot be opened above SDP
// (an interlock) and the shutdown cooling isolation (low level L3, latched in rps.ts) holds it shut. The
// min-flow valve (command rhm, with M/A in the controller) opens on low flow and shuts on high flow; the service water valve is
// manual (command rsw). Sizes, efficiency, UA and stroke times illustrative (BWR/4 class).
import {clamp,cpL} from '../common.ts';
import {PATM} from './condenser.ts';
import {TSW} from './containment.ts';
import {ZP} from './rcic.ts';
import {pump,shaft,rise} from './pumps.ts';
import {psig} from './steam.ts';
const G=9.81,WRH=540,H0=2.2e6,DPR=1.4e6,KQ=(H0-DPR)/WRH**2,ZV=10,PSP=PATM+995*G*ZP;
const KI=(PSP+DPR-0.25e6)/WRH**2,KR=(PSP+DPR-PATM)/WRH**2,KM=60/Math.sqrt(H0);
const ACC=0.2,DEC=0.1,MOVT=25,UAX=1.2e6,WSW=500,PERM=psig(450),SDP=psig(135);
const RHP=pump(WRH,DPR,995,0.8);
type Sw={pmp:boolean,swp:boolean,pool:boolean,sdc:boolean,inj:boolean,ret:boolean};
type SwKey=keyof Sw;
type VKey='pool'|'sdc'|'inj'|'ret';
const KEYS:SwKey[]=['pmp','swp','pool','sdc','inj','ret'],VK:VKey[]=['pool','sdc','inj','ret'];
// RHR state: sw switches (pump, service water pump, valves), x valve positions 0-1, xm min-flow and xsw service
// water valve positions, n pump speed 0-1, lpi LPCI initiation and inj its injection permissive last step
type Rhr={sw:Sw,x:Record<VKey,number>,xm:number,xsw:number,n:number,lpi:boolean,inj:boolean};
// RHR readings (s.f.rh): n speed, wp pump flow, wi injection, wr return to the pool, wm min-flow, wsd drawn from
// the vessel, pd discharge and ps suction pressure, src 'pool' | 'sdc' | '', Pp shaft power, Ts suction and Th
// heat exchanger inlet temperature, Tx its outlet, Q its heat (W), wsw service water flow, Tsw its outlet,
// x, xm, xsw valve positions, sw switches, perm below the injection permissive
type RhrF={n:number,wp:number,wi:number,wr:number,wm:number,wsd:number,pd:number,ps:number,src:string,Pp:number,
  Ts:number,Th:number,Tx:number,Q:number,wsw:number,Tsw:number,x:Record<VKey,number>,xm:number,xsw:number,sw:Sw,perm:boolean};
// standby line-up: pump stopped, pool suction open, everything else shut
const rhInit=():Rhr=>({sw:{pmp:false,swp:false,pool:true,sdc:false,inj:false,ret:false},x:{pool:1,sdc:0,inj:0,ret:0},xm:0,xsw:0,n:0,lpi:false,inj:false});
// suction: the shutdown cooling line (from the vessel at P) when open, else the pool (open past 5 %)
const rhSuction=(x:Record<VKey,number>,P:number)=>x.sdc>0.05?{src:'sdc',ps:P+995*G*ZV}:x.pool>0.05?{src:'pool',ps:PSP}:{src:'',ps:0};
// pump flows at speed n: suction ps, vessel P; injection xi, return xr, min-flow xm; c the pump curve and line
// constants (default RHR's; core spray, cs.ts, passes its own). Returns {wp, wi, wr, wm, pd}
type Curve={H0:number,KQ:number,KI:number,KR:number,KM:number};
const RHC:Curve={H0,KQ,KI,KR,KM};
const rhFlows=(n:number,P:number,ps:number,xi:number,xr:number,xm:number,c:Curve=RHC)=>{
  const {H0,KQ,KI,KR,KM}=c;
  if(!(n>0))return {wp:0,wi:0,wr:0,wm:0,pd:ps};const top=ps+n*n*H0;
  const lines=(pd:number)=>({wi:xi>0&&pd>P?xi*Math.sqrt((pd-P)/KI):0,wr:xr>0&&pd>PATM?xr*Math.sqrt((pd-PATM)/KR):0,wm:xm>0&&pd>PATM?xm*KM*Math.sqrt(pd-PATM):0});
  const out=(pd:number)=>{const l=lines(pd);return l.wi+l.wr+l.wm},pq=(pd:number)=>Math.sqrt(Math.max(0,top-pd)/KQ);
  let a=ps,b=top;for(let i=0;i<50;i++){const m=(a+b)/2;if(out(m)>pq(m))b=m;else a=m}
  const pd=(a+b)/2,l=lines(pd);return {wp:l.wi+l.wr+l.wm,...l,pd}};
// counterflow heat exchanger: hot w kg/s in at Th, cold wc kg/s in at Tc. Returns the heat (W)
const hxQ=(w:number,Th:number,wc:number,Tc:number)=>{if(!(w>0)||!(wc>0)||!(Th>Tc))return 0;
  const Ch=w*cpL(Th),Cc=wc*cpL(Tc),Cn=Math.min(Ch,Cc),Cr=Cn/Math.max(Ch,Cc),N=UAX/Cn;
  const e=Cr>0.999?N/(1+N):(1-Math.exp(-N*(1-Cr)))/(1-Cr*Math.exp(-N*(1-Cr)));return e*Cn*(Th-Tc)};
// The protection's actions on the switches (sim.ts calls this before rhStep): lpi the LPCI initiation latched
// (on its rising edge: pump on, pool suction open, shutdown cooling suction and return shut), perm the vessel
// below the injection permissive (with lpi: the injection valve opens as it comes in; without perm the valve
// is held shut), sdi the shutdown cooling isolation or interlock (holds its suction shut).
const rhProtect=(rh:Rhr,o:{lpi:boolean,perm:boolean,sdi:boolean})=>{
  if(o.lpi&&!rh.lpi){rh.sw.pmp=true;rh.sw.pool=true;rh.sw.sdc=false;rh.sw.ret=false}
  const ij=o.lpi&&o.perm;if(ij&&!rh.inj)rh.sw.inj=true;
  rh.lpi=o.lpi;rh.inj=ij;if(!o.perm)rh.sw.inj=false;if(o.sdi)rh.sw.sdc=false};
// One step at vessel pressure P: valve travel, pump, heat exchanger. u rhm min-flow demand 0-1, rsw service
// water valve 0-1; Tdc the downcomer (shutdown cooling suction) and Tpool the pool temperature. Returns the readings.
const rhStep=(rh:Rhr,u:{rhm?:number,rsw?:number},P:number,Tdc:number,Tpool:number,dt:number):RhrF=>{
  const r=dt/MOVT;for(const k of VK)rh.x[k]+=clamp((rh.sw[k]?1:0)-rh.x[k],-r,r);
  rh.xm+=clamp(clamp(u.rhm||0,0,1)-rh.xm,-r,r);rh.xsw+=clamp(clamp(u.rsw||0,0,1)-rh.xsw,-r,r);
  rh.n=clamp(rh.n+clamp((rh.sw.pmp?1:0)-rh.n,-DEC*dt,ACC*dt),0,1);if(rh.n<1e-4)rh.n=0;
  const x=rh.x,sc=rhSuction(x,P),Ts=sc.src==='sdc'?Tdc:Tpool,n=rh.n;
  const f=sc.src?rhFlows(n,P,sc.ps,x.inj,x.ret,rh.xm):{wp:0,wi:0,wr:0,wm:0,pd:0};
  const dp=Math.max(0,f.pd-sc.ps),Pp=shaft(RHP,n,f.wp,dp),Th=f.wp>0?Ts+rise(Pp,f.wp,dp,Ts,sc.ps,0.05*WRH):Ts;
  const wh=f.wi+f.wr,wsw=rh.sw.swp?rh.xsw*WSW:0,Q=hxQ(wh,Th,wsw,TSW),Tx=wh>0?Th-Q/(wh*cpL(Th)):Th;
  return {n,wp:f.wp,wi:f.wi,wr:f.wr,wm:f.wm,wsd:sc.src==='sdc'?f.wp:0,pd:f.pd,ps:sc.ps,src:sc.src,Pp,Ts,Th,Tx,Q,wsw,
    Tsw:wsw>0?TSW+Q/(wsw*cpL(TSW)):TSW,x:{...x},xm:rh.xm,xsw:rh.xsw,sw:{...rh.sw},perm:P<PERM}};
// the operator's switch: start or stop a pump, open or shut a valve (the protection may hold it; see rhProtect)
const rhrSwitch=(rh:Rhr,k:SwKey,on:boolean)=>{if(KEYS.includes(k))rh.sw[k]=!!on};
const rhReadings=(rh:Rhr,P=0):RhrF=>({n:rh.n,wp:0,wi:0,wr:0,wm:0,wsd:0,pd:0,ps:0,src:'',Pp:0,Ts:0,Th:0,Tx:0,Q:0,wsw:0,Tsw:TSW,
  x:{...rh.x},xm:rh.xm,xsw:rh.xsw,sw:{...rh.sw},perm:P<PERM});
export type {Rhr,RhrF,Sw as RhSw,SwKey as RhKey};
export {WRH,H0 as RH0,DPR as RDPR,KQ as RKQ,KI as RKI,KR as RKR,KM as RKM,ZV,PSP,ACC as RACC,DEC as RDEC,MOVT as RMOVT,UAX,WSW,PERM,SDP,RHP,KEYS as RKEYS,
  rhInit,rhSuction,rhFlows,hxQ,rhProtect,rhStep,rhrSwitch,rhReadings};
