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
// Turbine and governor: the steam passes, after the steam supply valve, the trip and throttle valve (on/off,
// motor-operated, with a trip latch: a turbine trip slams it shut in TTC seconds and it stays shut until the
// operator opens it again) and the governor valve, which throttles it. The governor valve passes
// KG·g·P (choked, with the subsonic factor against the exhaust PEX), the lowest opening along the line
// limiting it; each kilogram does ETA·Δh_s of work at rated speed (Δh_s the isentropic drop from dome steam to
// PEX), and the turbine's torque falls linearly with speed to nothing at NRUN times rated (an impulse wheel):
// steam power ws·ETA·Δh_s·n·(NRUN − n)/(NRUN − 1). The shaft (turbine and pump) has inertia constant H (its
// kinetic energy at rated speed over the pump's rated shaft power): 2H·dn/dt = steam torque − pump torque, in
// per unit of the rated torque, less a little friction TF. A pump that has lost its suction takes DRY of its rated power at rated speed.
// The governor is the turbine's own (mechanical-hydraulic, so it acts within the sim step, which can be 2 s):
// its speed reference ramps towards the speed demand ric (0–1 of rated) at ACC per second up, DEC down, and
// starts again from the speed whenever there is no steam path; a proportional-integral law on the speed error
// (KGV, integral TIG) sets the governor valve, whose actuator follows with time constant TGV. Its oil comes
// from a shaft-driven pump (RCIC): below NOIL of rated speed the oil pressure is short and the valve's spring
// holds it open, so the turbine starts with the valve wide open and the governor takes it over as it comes up
// to speed. HPCI has an auxiliary oil pump (NOIL 0): its governor holds the valve from the start. The shaft and
// governor are integrated in sub-steps of at most SUB seconds. Speed in rpm: NR × speed.
// Overspeed: the mechanical overspeed trip on the shaft trips the trip and throttle valve the moment the speed
// passes OVS (inside the sub-steps); the readings flag it (ot) for the protection, which logs it and holds the
// valve shut until reset.
// Failures (events, sim.ts fail): gov, the governor valve fails wide open (its actuator lost); brk, a
// guillotine break of the steam line outside containment, between the outboard isolation valve and the steam
// supply valve, downstream of the steam line flow element: steam leaves through both open ends at the critical
// flow CN·P·A of the line area AL, throttled by the isolation valves' opening (flow ∝ the lower opening), and
// none reaches the turbine. The break's steam is lost to the room (not modelled further). The protection's
// high steam flow isolation, on the line flow (turbine plus break) through the flow element, shuts the
// isolation valves against it.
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
// turbine and governor (see above): NRUN runaway speed, H inertia constant (s), KGV governor gain (valve per unit
// speed error), TIG its integral time (s), TGV valve actuator time constant (s), NOIL speed with full governor
// oil (RCIC's shaft-driven pump), OVS mechanical overspeed trip, TTC trip and throttle valve closing time (s),
// DRY a pump's power without suction (of rated, at rated speed), TF bearing and seal friction (per unit
// torque, so a coasting shaft stops), SUB sub-step (s), PFIT how often the pump's power curve is refitted
// within a step (s), CN critical steam flow per
// unit area and pressure (Napier's rule, kg/s per Pa·m²), AL steam line flow area (4 in schedule 80, m²)
const NRUN=2.2,TF=0.02,H=1.5,KGV=10,TIG=1,TGV=0.25,NOIL=0.25,OVS=1.25,TTC=0.5,DRY=0.05,SUB=0.05,PFIT=0.25,CN=1.457e-3,AL=0.0074;
const ICP=pump(WIC,DPR,995,0.75);
// a turbine-driven injection pump: W rated flow (kg/s), H0 shutoff and DPR rated developed pressure (Pa), KQ, KI,
// KM pump curve, injection line and min-flow constants, ETA turbine efficiency, KG steam supply valve
// capacity (governor valve), NR rated speed (rpm), ACC, DEC speed reference ramps (per s), MOVT on/off valve stroke
// (s), P the pump (pumps.ts), H shaft inertia constant (s), NOIL speed with full governor oil (0: auxiliary oil
// pump), OVS overspeed trip (of rated), AL steam line area (m²), WS rated steam flow (kg/s, at full speed near
// 7.9 MPa: the high steam flow setpoint's base)
type Spec={W:number,H0:number,DPR:number,KQ:number,KI:number,KM:number,ETA:number,KG:number,NR:number,ACC:number,DEC:number,MOVT:number,P:Pump,
  H:number,NOIL:number,OVS:number,AL:number,WS:number};
const RCIC:Spec=Object.freeze({W:WIC,H0,DPR,KQ,KI,KM,ETA,KG,NR,ACC,DEC,MOVT,P:ICP,H,NOIL,OVS,AL,WS:2.4});
type Sw={i1:boolean,i2:boolean,ss:boolean,tt:boolean,inj:boolean,cst:boolean,pool:boolean};
type SwKey=keyof Sw;
const KEYS:SwKey[]=['i1','i2','ss','tt','inj','cst','pool'];
// RCIC state: sw switch positions, x valve positions 0-1, xm min-flow valve, n speed 0-1, lo level below L2
// last step (initiation fires on the way down), g governor valve 0-1, r governor speed reference, gi its
// integral, tr trip and throttle valve tripped (closing fast; cleared when the operator opens it), l8 (HPCI) the
// trip came from the L8 trip, so the next L2 initiation resets it
type Ric={sw:Sw,x:Record<SwKey,number>,xm:number,n:number,lo:boolean,g:number,r:number,gi:number,tr:boolean,l8?:boolean};
// RCIC readings (s.f.ic): n speed, rpm, ws steam kg/s, dh work per kg, wp pump flow, wi injection, wm min-flow,
// pd discharge pressure, ps suction pressure, src suction 'cst' | 'pool' | '', Pp shaft power, Ti injected
// water temperature, hx exhaust enthalpy, x valve positions, xm, sw switches, g governor valve, wb steam out of
// the break, wl steam line flow through the flow element (ws + wb), ot the overspeed trip acted this step, tr
// the trip and throttle valve tripped, nx the highest speed within the step
type RicF={n:number,rpm:number,ws:number,dh:number,wp:number,wi:number,wm:number,pd:number,ps:number,src:string,
  Pp:number,Ti:number,hx:number,x:Record<SwKey,number>,xm:number,sw:Sw,g:number,wb:number,wl:number,ot:boolean,tr:boolean,nx:number};
// standby line-up: isolation valves open (shut when the dome is below the isolation pressure), trip and
// throttle valve and CST suction open, steam supply, injection and pool suction shut; the governor valve
// open on its spring (RCIC) or shut (HPCI)
const icInit=(open=true,sp:Spec=RCIC):Ric=>{const sw:Sw={i1:open,i2:open,ss:false,tt:true,inj:false,cst:true,pool:false};
  const x={} as Record<SwKey,number>;for(const k of KEYS)x[k]=sw[k]?1:0;return {sw,x,xm:0,n:0,lo:false,g:sp.NOIL>0?1:0,r:0,gi:0,tr:false}};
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
// iso the isolation valves, tt (a turbine trip) trips the trip and throttle valve, xfer (the suction transfer
// latched: CST low level, and for HPCI pool high level) opens the pool suction and, once that is fully open,
// shuts the CST suction.
const protect=(ic:Ric,o:{init:boolean,trip:boolean,iso:boolean,tt?:boolean,xfer?:boolean})=>{
  if(o.init){ic.sw.ss=true;ic.sw.inj=true}
  if(o.trip)ic.sw.ss=false;if(o.iso){ic.sw.i1=false;ic.sw.i2=false}
  if(o.tt){ic.sw.tt=false;ic.tr=true}
  if(o.xfer){ic.sw.pool=true;if(ic.x.pool>0.999)ic.sw.cst=false}};
// One step at dome pressure P of the machine sp: valve travel, governor and shaft, pump. dem speed demand 0-1,
// mf min-flow demand 0-1; Mcst the CST mass, Tcst, Tpool its water temperatures; fl the failures in force
// (gov governor valve failed open, brk steam line break). Returns the readings.
const tdStep=(sp:Spec,ic:Ric,dem0:number|undefined,mf:number|undefined,P:number,Mcst:number,Tcst:number,Tpool:number,dt:number,fl:{gov?:boolean,brk?:boolean}={}):RicF=>{
  const r=dt/sp.MOVT;
  // (a tripped trip and throttle valve closes in the sub-steps below)
  for(const k of KEYS)if(!(k==='tt'&&ic.tr))ic.x[k]+=clamp((ic.sw[k]?1:0)-ic.x[k],-r,r);
  ic.xm+=clamp(clamp(mf||0,0,1)-ic.xm,-r,r);
  const x=ic.x,sc=suction(x,Mcst),xi=Math.min(x.i1,x.i2),dh=drop(P,sp.ETA);
  // the break: critical flow out of the severed line, throttled by the isolation valves; the turbine gets none
  const wb=fl.brk&&P>PATM?CN*P*sp.AL*xi:0;
  // governor valve fully open: the steam it can pass
  const wcap=fl.brk||!(dh>0)?0:sp.KG*P*subF(P,PEX),Pr=sp.P.P;
  const at=(n:number)=>{if(!sc.src)return {wp:0,wi:0,wm:0,pd:0,Pp:DRY*Pr*n**3};const f=flows(n,P,sc.ps,x.inj,ic.xm,sp);return {...f,Pp:shaft(sp.P,n,f.wp,Math.max(0,f.pd-sc.ps))}};
  const dem=clamp(dem0||0,0,1),m=Math.max(1,Math.ceil(dt/SUB-1e-9)),h=dt/m,ag=1-Math.exp(-h/TGV);
  let n=ic.n,g=ic.g,ws=0,Ws=0,ot=false,c3=0,nx=n;
  for(let i=0;i<m;i++){
    // the pump's power ∝ n³ about the speed at the last refit (every PFIT seconds)
    if(i%Math.max(1,Math.round(PFIT/h))===0){const nr=Math.max(n,0.3);c3=at(nr).Pp/nr**3}
    // the governor: reference ramp (restarting from the speed with no steam path), PI on the speed error
    const xs=Math.min(xi,x.ss,x.tt);
    if(xs<1e-3||wcap<=0)ic.r=n;else ic.r+=clamp(dem-ic.r,-sp.DEC*h,sp.ACC*h);
    const e=ic.r-n,v=KGV*e+ic.gi;if(!(v>1&&e>0||v<0&&e<0))ic.gi=clamp(ic.gi+KGV/TIG*e*h,0,1);
    const oil=sp.NOIL>0?clamp(n/sp.NOIL,0,1):1,gc=clamp(KGV*e+ic.gi,0,1);
    g+=((fl.gov?1:oil*gc+(1-oil))-g)*ag;
    // steam and shaft
    const w=wcap*Math.min(xs,g),ts=w*dh*(NRUN-n)/((NRUN-1)*Pr),tp=c3*n*n/Pr;
    ws+=w*h;Ws+=ts*Pr*n*h;n=Math.max(0,n+h*(ts-tp-(n>0?TF:0))/(2*sp.H));
    // the mechanical overspeed trip
    nx=Math.max(nx,n);if(n>sp.OVS&&!ic.tr){ic.sw.tt=false;ic.tr=true;ot=true}
    if(ic.tr)x.tt=Math.max(0,x.tt-h/TTC);
  }
  if(n<1e-4)n=0;ic.n=n;ic.g=g;ws/=dt;Ws/=dt;
  const f=at(n),Ts=sc.src==='pool'?Tpool:Tcst;
  const Ti=f.wp>0?Ts+rise(f.Pp,f.wp,Math.max(0,f.pd-sc.ps),Ts,sc.ps,0.05*sp.W):Ts;
  return {n,rpm:n*sp.NR,ws,dh,wp:f.wp,wi:f.wi,wm:f.wm,pd:f.pd,ps:sc.ps,src:sc.src,Pp:f.Pp,Ti,hx:sat(Tsat(P)).hg-(ws>0?Ws/ws:0),x:{...x},xm:ic.xm,sw:{...ic.sw},
    g,wb,wl:ws+wb,ot,tr:ic.tr,nx}};
// RCIC: u ric speed demand 0-1, rmf min-flow demand 0-1
const icStep=(ic:Ric,u:{ric?:number,rmf?:number},P:number,Mcst:number,Tcst:number,Tpool:number,dt:number,fl:{gov?:boolean,brk?:boolean}={}):RicF=>tdStep(RCIC,ic,u.ric,u.rmf,P,Mcst,Tcst,Tpool,dt,fl);
// enthalpy of the injected water at the vessel pressure
const hInj=(f:RicF,P:number)=>hLiq(f.Ti,P),uInj=(f:RicF,P:number)=>hLiq(f.Ti,P)-P/liqRho(f.Ti,P);
// the operator's switch: open or shut one valve (the protection may hold it shut; see protect)
// (opening the trip and throttle valve resets its trip latch)
const rcicSwitch=(ic:Ric,k:SwKey,open:boolean)=>{if(KEYS.includes(k))ic.sw[k]=!!open;if(k==='tt'&&open)ic.tr=false};
const icReadings=(ic:Ric,sp:Spec=RCIC):RicF=>({n:ic.n,rpm:ic.n*sp.NR,ws:0,dh:0,wp:0,wi:0,wm:0,pd:0,ps:0,src:'',Pp:0,Ti:0,hx:0,x:{...ic.x},xm:ic.xm,sw:{...ic.sw},g:ic.g,wb:0,wl:0,ot:false,tr:ic.tr,nx:ic.n});
export type {Ric,RicF,Sw,SwKey,Spec};
export {NRUN,TF,H,PFIT,KGV,TIG,TGV,NOIL,OVS,TTC,DRY,SUB,CN,AL,WIC,H0,DPR,KQ,KI,KM,ETA,KG,PEX,NR,ACC,DEC,MOVT,ZCST,ZP,ICP,RCIC,KEYS,icInit,drop,flows,suction,protect,tdStep,icStep,hInj,uInj,rcicSwitch,icReadings};
