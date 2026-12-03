// BWR core spray: the motor-driven pump that sprays suppression pool water onto the top of the fuel once the
// vessel is down at low pressure (low-pressure emergency core cooling, with LPCI). Pure functions, no DOM. An ES
// module; imports common.ts and the system modules for their constants. See docs/bwr.md, "Core spray".
//
// Reference plant Peach Bottom 2/3 (docs/design-basis.md; UFSAR ch. 6.4): two independent loops of two 50 %
// pumps, each loop 6250 gpm against 105 psid between the vessel and the drywell, from the suppression pool to a
// sparger ring inside the shroud above the core whose nozzles spray into the tops of the fuel assemblies; a
// motor-operated injection valve outside containment and a testable check valve inside; a full-flow test line
// back to the pool; a minimum-flow valve that opens on low flow and shuts on high flow. The test line is left out
// here (no room for it on the display, and nothing to show that the min-flow line does not). Initiation on low-low-low
// level (L1), or high drywell pressure together with low reactor pressure (rps.ts).
//
// One loop and one pump here (the ground rules: one of each). Pump: n²·H0 − KQ·w², rated WCS at DPR; the
// shutoff head H0 is illustrative (about 350 psid over the pool, so it cannot inject above about 2.5 MPa);
// speed 0-1 ramps at ACC per second on a start and DEC on a stop. Shaft power and pump heat as the other
// pumps (pumps.ts, 80 % efficient at rated). Suction: the pool's head (rhr.ts PSP). Lines: injection
// x·√((pd − P)/KI) into the vessel (the check valve: none while the pump is below vessel pressure; rated flow
// with the vessel 105 psi above the drywell at atmospheric); min-flow x·KM·√(pd − PATM) (about 40 kg/s fully
// open at shutoff).
//
// On/off valves (motor operated, stroke MOVT) and the pump switch are plant state (csSwitch); the protection
// moves them too (csProtect): the initiation starts the pump and opens the suction, and
// opens the injection valve once the vessel is below the permissive PERM (rhr.ts, 450 psig); the injection
// valve cannot be opened above PERM. The min-flow valve is modulating (command csm, with M/A in the controller).
import {clamp} from '../common.ts';
import {PATM} from './condenser.ts';
import {PSP,PERM,rhFlows} from './rhr.ts';
import {pump,shaft,rise} from './pumps.ts';
import {psig} from './steam.ts';
const GPM=0.0630902*0.995;
const WCS=6250*GPM,DPR=1.86e6,H0=2.6e6,KQ=(H0-DPR)/WCS**2,PR=PATM+psig(105)-psig(0);
const KI=(PSP+DPR-PR)/WCS**2,KM=40/Math.sqrt(H0);
const ACC=0.2,DEC=0.1,MOVT=20;
const CSP=pump(WCS,DPR,995,0.8);
type Sw={pmp:boolean,pool:boolean,inj:boolean};
type SwKey=keyof Sw;
type VKey='pool'|'inj';
const KEYS:SwKey[]=['pmp','pool','inj'],VK:VKey[]=['pool','inj'];
// core spray state: sw switches (pump, valves), x valve positions 0-1, xm min-flow valve position, n pump speed 0-1,
// csi initiation and inj its injection permissive last step
type Cs={sw:Sw,x:Record<VKey,number>,xm:number,n:number,csi:boolean,inj:boolean};
// readings (s.f.cs): n speed, wp pump flow, wi injection (onto the core), wm min-flow, pd discharge and
// ps suction pressure, Pp shaft power, Ts suction (pool) and Th discharge temperature, x, xm valve positions, sw
// switches, perm below the injection permissive
type CsF={n:number,wp:number,wi:number,wm:number,pd:number,ps:number,Pp:number,Ts:number,Th:number,
  x:Record<VKey,number>,xm:number,sw:Sw,perm:boolean};
// standby line-up: pump stopped, suction open, injection valve shut
const csInit=():Cs=>({sw:{pmp:false,pool:true,inj:false},x:{pool:1,inj:0},xm:0,n:0,csi:false,inj:false});
// The protection's actions on the switches (sim.ts calls this before csStep): csi the initiation latched (on its
// rising edge: pump on, suction open), perm the vessel below the injection permissive (with csi:
// the injection valve opens as it comes in; without perm it is held shut)
const csProtect=(cs:Cs,o:{csi:boolean,perm:boolean})=>{
  if(o.csi&&!cs.csi){cs.sw.pmp=true;cs.sw.pool=true}
  const ij=o.csi&&o.perm;if(ij&&!cs.inj)cs.sw.inj=true;
  cs.csi=o.csi;cs.inj=ij;if(!o.perm)cs.sw.inj=false};
// One step at vessel pressure P: valve travel, pump. u csm min-flow demand 0-1; Tpool the pool temperature.
const csStep=(cs:Cs,u:{csm?:number},P:number,Tpool:number,dt:number):CsF=>{
  const r=dt/MOVT;for(const k of VK)cs.x[k]+=clamp((cs.sw[k]?1:0)-cs.x[k],-r,r);
  cs.xm+=clamp(clamp(u.csm||0,0,1)-cs.xm,-r,r);
  cs.n=clamp(cs.n+clamp((cs.sw.pmp?1:0)-cs.n,-DEC*dt,ACC*dt),0,1);if(cs.n<1e-4)cs.n=0;
  const x=cs.x,on=x.pool>0.05,ps=on?PSP:0,n=cs.n;
  const f=on?rhFlows(n,P,ps,x.inj,0,cs.xm,{H0,KQ,KI,KR:1,KM}):{wp:0,wi:0,wr:0,wm:0,pd:0};
  const dp=Math.max(0,f.pd-ps),Pp=shaft(CSP,n,f.wp,dp),Th=f.wp>0?Tpool+rise(Pp,f.wp,dp,Tpool,ps,0.05*WCS):Tpool;
  return {n,wp:f.wp,wi:f.wi,wm:f.wm,pd:f.pd,ps,Pp,Ts:Tpool,Th,x:{...x},xm:cs.xm,sw:{...cs.sw},perm:P<PERM}};
// the operator's switch: start or stop the pump, open or shut a valve (the protection may hold it; see csProtect)
const csSwitch=(cs:Cs,k:SwKey,on:boolean)=>{if(KEYS.includes(k))cs.sw[k]=!!on};
const csReadings=(cs:Cs,P=0,Tpool=0):CsF=>({n:cs.n,wp:0,wi:0,wm:0,pd:0,ps:0,Pp:0,Ts:Tpool,Th:Tpool,x:{...cs.x},xm:cs.xm,sw:{...cs.sw},perm:P<PERM});
export type {Cs,CsF,Sw as CsSw,SwKey as CsKey};
export {WCS,DPR as CDPR,H0 as CH0,KQ as CKQ,KI as CKI,KM as CKM,PR as CPR,ACC as CACC,DEC as CDEC,MOVT as CMOVT,CSP,KEYS as CKEYS,
  csInit,csProtect,csStep,csSwitch,csReadings};
