// BWR primary containment: the suppression pool (roadmap step 12), the drywell and wetwell air space, and the
// critical flow of a break into the drywell (the loss-of-coolant accident). Pure functions, no DOM.
// An ES module; imports common.ts. See docs/bwr.md, "Suppression pool".
import {sat,inv,Tsat,satS,liqRho,clamp} from '../common.ts';
// Mark I-type pool (generic BWR/4): about 3800 m³ of water (MPOOL kg) over a free surface APOOL m²,
// normally at 32 °C (90 °F). The SRV tailpipes discharge under water through quenchers: the steam
// condenses completely, so the pool gains the steam's mass and enthalpy. Pool cooling is RHR's (rhr.ts),
// against service water at TSW. Limits shown on the page (typical BWR/4 technical specifications): 95 °F (35 °C) normal
// maximum, 110 °F (43.3 °C) scram required, 120 °F (48.9 °C) depressurise; near 100 °C the pool would
// boil and pressurise the containment, which is not modelled, so the model stops there.
const MPOOL=3.8e6,APOOL=1100,TP0=32+273.15,TSW=30+273.15,TPMAX=100+273.15;
const PLIM=Object.freeze({normal:35+273.15,scram:(110-32)/1.8+273.15,depress:(120-32)/1.8+273.15});
const Thp=inv((T:number)=>sat(T).hf);
// one step: pool {M, T}; flows [w kg/s, h J/kg] in (SRV and turbine exhaust steam, min-flow and return
// water; a negative w is water drawn out at the pool's own enthalpy, h ignored). Returns {M, T}
const poolStep=(p:{M:number,T:number},fl:[number,number][],dt:number)=>{
  const hp=sat(p.T).hf;let M=p.M,U=p.M*hp;
  for(const [w,h] of fl){M+=w*dt;U+=w*dt*(w<0?hp:h)}
  return {M,T:Thp(U/M)}};
// pool water level above its normal level (m)
const poolLevel=(M:number)=>(M-MPOOL)/(sat(TP0).rf*APOOL);
export {MPOOL,APOOL,TP0,TSW,TPMAX,PLIM,poolStep,poolLevel};
// ---- drywell and wetwell (loss-of-coolant accident) ----
// Mark I-type primary containment (generic BWR/4): the drywell around the vessel, VDW m³ of gas (nitrogen,
// taken as air, and water vapour), vents to the torus with their downcomers under ZSUB m of pool water, and
// the wetwell air space above the pool, VWW m³ at the normal pool level (it shrinks as the pool rises).
// Drywell: one well-mixed gas space at one temperature, with the water vapour never above saturation (what
// is above condenses at once and falls as water). A break's water flashes to the drywell pressure (isenthalpic):
// the steam joins the gas, the rest falls out at its saturation temperature. Whatever water it holds (the
// unflashed water, the condensate) drains to the pool within the step (Mark I drywells spill over into the vents; the pool
// takes it). The steam and air are ideal gases (u of the vapour linear in T, fitted to the saturated vapour
// at 0–150 °C). Heat goes to the drywell's structures (steel and concrete, one node of heat capacity CDS,
// coefficient HAS: condensation on cool walls), implicit in the step. The drywell coolers and the vessel's
// insulation losses (vessel.ts, to a fixed 50 °C) are left out: without a break nothing changes.
// Vents: when the drywell is above the wetwell by more than the downcomers' submergence, gas flows through
// effective area AVT (Cd·A, the vent and downcomer losses in it) as √(2ρΔp); the steam condenses in the pool,
// the air collects in the wetwell air space (at the pool temperature, with the pool's own vapour). Each step's
// flow is capped at what brings the two to the submergence head. Wetwell–drywell vacuum breakers open at DPVB
// and return air the same way (effective area AVB). Volumes and the 56 psig design pressure: typical Mark I;
// vent area, submergence, structure heat capacity and coefficient: illustrative.
const VDW=4500,VWW=3400,ZSUB=1.1,AVT=10,AVB=1,DPVB=3.4e3,HAS=2e6,CDS=2e9,RV=461.5,CVA=718,CPL=4186;
const PDES=(56+14.696)*6894.757;
const PATMC=0.101325e6,TDW0=50+273.15,RHA=0.3,RAIR=287;
// vapour and liquid internal energies (J/kg, the steam tables' reference: liquid at 0 °C ≈ 0)
const uv=(T:number)=>2.3745e6+1410*(T-273.15),ul=(T:number)=>CPL*(T-273.15),ua=(T:number)=>CVA*(T-273.15);
// drywell state: Ma air (N2), Mv vapour (kg), T gas, Ts structures (K); wetwell air Mw (kg)
type Dw={Ma:number,Mv:number,T:number,Ts:number,Mw:number};
// at rest: 50 °C, 30 % humidity, atmospheric; the wetwell at atmospheric over a pool at Tp
const dwInit=(Tp=TP0):Dw=>{const T=TDW0,pv=RHA*sat(T).p;
  return {Ma:(PATMC-pv)*VDW/(RAIR*T),Mv:pv*VDW/(RV*T),T,Ts:T,Mw:Math.max(0,PATMC-sat(Tp).p)*VWW/(RAIR*Tp)}};
// wetwell air space volume and pressure over the pool p {M, T}
const wwV=(p:{M:number})=>Math.max(100,VWW-poolLevel(p.M)*APOOL);
const wwP=(dw:Dw,p:{M:number,T:number})=>dw.Mw*RAIR*p.T/wwV(p)+sat(p.T).p;
const dwP=(dw:Dw)=>(dw.Ma*RAIR+dw.Mv*RV)*dw.T/VDW;
// One step: break water (or steam) in at wb kg/s with stagnation enthalpy hb; the pool p {M, T} at the start
// of the step. Updates dw; returns {P drywell, Pw wetwell (Pa), wv vent gas flow, wvs its steam, hvs that steam's
// enthalpy, wvb vacuum breaker air flow, wl water drained to the pool at hl (kg/s, J/kg)}
// (in sub-steps of at most DSUB s: the vents are explicit and a large break fills the drywell within a second)
const DSUB=0.25;
const dwStep=(dw:Dw,wb:number,hb:number,p:{M:number,T:number},dt:number)=>{
  const n=Math.max(1,Math.ceil(dt/DSUB-1e-9)),h=dt/n,pp={M:p.M,T:p.T},o={P:0,Pw:0,wv:0,wvs:0,hvs:0,wvb:0,wl:0,hl:0,T:0,Ts:0,Q:0};
  let El=0,Ev=0;
  for(let i=0;i<n;i++){const r=dwSub(dw,wb,hb,pp,h);
    // the pool as the drywell sees it within the step: its mass grows with what drains and vents into it
    pp.M+=(r.wvs+r.wl)*h;o.wv+=r.wv/n;o.wvs+=r.wvs/n;o.wvb+=r.wvb/n;o.wl+=r.wl/n;o.Q+=r.Q/n;El+=r.wl*r.hl;Ev+=r.wvs*r.hvs;Object.assign(o,{P:r.P,Pw:r.Pw,T:r.T,Ts:r.Ts})}
  o.hl=o.wl>0?El/n/o.wl:0;o.hvs=o.wvs>0?Ev/n/o.wvs:0;return o};
const dwSub=(dw:Dw,wb:number,hb:number,p:{M:number,T:number},dt:number)=>{
  const P0=dwP(dw),Pw0=wwP(dw,p),Vw=wwV(p),Mg=dw.Ma+dw.Mv,ya=dw.Ma/Mg,G=9.81;
  // vents (drywell → pool) and vacuum breakers (wetwell → drywell) on the start-of-step pressures
  let wv=0,wvb=0;const dpv=P0-Pw0-995*G*ZSUB,dpb=Pw0-P0-DPVB;
  if(dpv>0)wv=Math.min(AVT*Math.sqrt(2*Mg/VDW*dpv),dpv/(P0/Mg+ya*RAIR*p.T/Vw)/dt);
  else if(dpb>0)wvb=Math.min(AVB*Math.sqrt(2*Pw0/(RAIR*p.T)*dpb),dpb/(RAIR*p.T/Vw+RAIR*dw.T/VDW)/dt);
  const T=dw.T,was=wv*ya,wvs=wv*(1-ya),hvs=uv(T)+RV*T;
  // the break's water flashes to the drywell pressure: the steam joins the gas, the rest falls out at once
  // (the steam valued as the drywell's own ideal-gas vapour at that temperature, so the flash conserves energy:
  // wf·hgb + wr·hf0 = wb·hb)
  const Tb=Tsat(P0),hfb=sat(Tb).hf,hgb=uv(Tb)+RV*Tb,xb=clamp((hb-hfb)/(hgb-hfb),0,1),wf=wb*xb,wr=wb-wf,hf0=Math.min(hb,hfb);
  // the gas's energy before, then what comes in and goes out (flows carry enthalpy)
  const E=(Ma:number,Mv:number,Mt:number,T:number)=>Ma*ua(T)+Mv*uv(T)+(Mt-Mv)*ul(T);
  let Ma=dw.Ma-was*dt+wvb*dt,Mt=dw.Mv-wvs*dt+wf*dt;Mt=Math.max(0,Mt);Ma=Math.max(0,Ma);
  const U=E(dw.Ma,dw.Mv,dw.Mv,T)-was*dt*(ua(T)+RAIR*T)-wvs*dt*hvs+wvb*dt*(ua(p.T)+RAIR*p.T)+wf*dt*hgb;
  // vapour at temperature x: what is there, up to saturation
  const mv=(x:number)=>Math.min(Mt,sat(x).p*VDW/(RV*x));
  const f=(x:number)=>E(Ma,mv(x),Mt,x)+HAS*dt*(x-dw.Ts)-U;
  let a=274,b=700;if(f(a)>0)b=a;else for(let i=0;i<60;i++){const m=(a+b)/2;if(f(m)>0)b=m;else a=m}
  const T1=(a+b)/2,Mv=mv(T1),Q=HAS*(T1-dw.Ts);
  dw.Ts+=Q*dt/CDS;dw.Ma=Ma;dw.Mv=Mv;dw.T=T1;dw.Mw+=was*dt-wvb*dt;dw.Mw=Math.max(0,dw.Mw);
  // the condensate and the unflashed water drain to the pool (mixed)
  const wc=(Mt-Mv)/dt,hc=ul(T1)+PATMC/1000,wl=wc+wr,hl=wl>0?(wc*hc+wr*hf0)/wl:0;
  return {P:dwP(dw),Pw:wwP(dw,p),wv,wvs,hvs,wvb,wl,hl,T:T1,Ts:dw.Ts,Q}};
// ---- break flow ----
// Critical (choked) flow of water from a vessel at P through a break of area A, as the homogeneous
// equilibrium model (HEM, isentropic expansion to the throat, the flux maximised over the throat pressure)
// for saturated water, tabulated at load; subcooled water adds its Bernoulli term to the saturated flux at its
// saturation pressure, G² = G_sat(p_sat(T))² + 2ρ(P − p_sat(T)) (the usual extension); never more than the
// single-phase flow into the back pressure pb, √(2ρ(P − pb)). HEM is the low (conservative-for-inventory)
// estimate for short breaks; real break flows can be up to about twice it. Returns kg/s.
const GP:number[]=[],GV:number[]=[];
{const hem=(P0:number)=>{const T0=Tsat(P0),q=sat(T0),h0=q.hf,s0=satS(T0)[0];let best=0;
   for(let p=P0*0.99;p>0.05e6;p*=0.99){const T=Tsat(p),r=sat(T),hf=r.hf,hg=r.hg,rf=r.rf,rg=r.rg,[sf,sg]=satS(T),x=(s0-sf)/(sg-sf),h=hf+x*(hg-hf),v=(1-x)/rf+x/rg,G=Math.sqrt(2*Math.max(0,h0-h))/v;if(G>best)best=G;else if(best>0)break}
   return best};
 for(let P=0.12e6;P<18e6;P*=1.15){GP.push(P);GV.push(hem(P))}}
const gSat=(P:number)=>{if(P<=GP[0])return GV[0]*P/GP[0];let i=0;while(i<GP.length-2&&GP[i+1]<P)i++;const w=Math.min(1,(P-GP[i])/(GP[i+1]-GP[i]));return GV[i]+w*(GV[i+1]-GV[i])};
const breakFlow=(A:number,P:number,T:number,pb:number)=>{
  if(!(A>0)||!(P>pb))return 0;const ps=Math.min(P,sat(T).p),rho=liqRho(T,P);
  const G=Math.sqrt(gSat(ps)**2+2*rho*(P-ps));return A*Math.min(G,Math.sqrt(2*rho*(P-pb)))};
// steam through a break of area A m² from P into pb (Pa), steam density rg: choked, the ideal-gas critical flux
// 0.636·√(P·ρg) for saturated steam (γ ≈ 1.135), while pb is below the critical pressure ratio 0.577; above it
// the subsonic √(2ρg(P − pb)), whichever is smaller
const steamBreak=(A:number,P:number,rg:number,pb:number)=>!(A>0)||!(P>pb)?0:A*Math.min(0.636*Math.sqrt(P*rg),Math.sqrt(2*rg*(P-pb)));
// break sizes on the page (m²): about a 3 in and a 6 in line, and the double-ended guillotine break of a
// 28 in recirculation suction line (both ends, the design basis accident: 4.2 ft²)
const LOCA=Object.freeze([0.0046,0.018,0.39]);
export type {Dw};
export {VDW,VWW,ZSUB,AVT,AVB,DPVB,HAS,CDS,PDES,dwInit,dwStep,dwP,wwP,wwV,gSat,breakFlow,steamBreak,LOCA};
