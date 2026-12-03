// BWR fuel and cladding heat-up when the core uncovers (a loss-of-coolant accident, a boil-off): per axial node,
// the energy the fuel rods store above their covered state, cooled by the steam rising through the core and by
// core spray. Pure functions, no DOM. An ES module; imports common.ts and the core and vessel modules for their
// geometry. See docs/bwr.md, "Fuel heat-up".
//
// Each of the core's NZ axial nodes holds the energy E (J) its rods hold above the covered state, one lumped
// fuel-and-cladding temperature T = Tsat + E/C (C the node's share of the fuel's and the cladding's heat capacity;
// the radial profile inside the rod is left out: a few seconds after the uncovery it has flattened). The part
// of a node below the two-phase level is covered: its heat goes to the water, and what it had stored comes out
// within TQ (the quench). The part above is uncovered: its heat goes into E, less what the coolant takes:
// - steam rising from the water below (the vessel's steaming, at least nothing), marching up the core: each
//   node gives HST·A·(T − Ts) to it, no more than heats the steam to the node's temperature, and the steam
//   leaves each node hotter by that heat (cps CPS);
// - core spray falling from the sparger onto the top of the fuel, marching down: each node gives HSP·A·(T − Tsat)
//   to the spray, no more than what the spray still has to take (boiling it from its inlet enthalpy).
// The heat taken goes to the vessel's water and steam (the steam's superheat is not carried: it counts as
// steaming the water). Zircaloy–steam oxidation (its heat, the hydrogen), the hot rod and radial peaking,
// radiation to the channel boxes, the rewetting front and the counter-current flow limit at the upper tie plate
// are left out. Heat capacity, areas and coefficients illustrative (BWR/4 class: 764 assemblies of 8×8 rods).
import {clamp} from '../common.ts';
import {NZ,MCF,LC} from './core.ts';
import {Z} from './vessel.ts';
// heated area of the core's rods (m²), cladding heat capacity added to the fuel's MCF (J/K), steam cooling and
// spray coefficients (W/m²/K), steam heat capacity (J/kg/K), quench time (s), the cladding limit (1204 °C, 2200 °F:
// 10 CFR 50.46), at which the model stops
const AH=6700,CZR=2e7,HST=25,HSP=60,CPS=2500,TQ=10,TCL=1204+273.15;
const CN=(MCF+CZR)/NZ,AN=AH/NZ,DZ=LC/NZ;
// heat-up state: E stored energy above the covered state per node (J), index 0 at the bottom
type Heatup={E:number[]};
// readings (s.f.hu): T node temperatures (K), pct the peak, zp its node, cov covered fraction per node, Qst heat to
// the steam, Qsp to the spray, Qq the quench (W), unc uncovered core fraction
type HeatupF={T:number[],pct:number,zp:number,cov:number[],Qst:number,Qsp:number,Qq:number,unc:number};
const huInit=():Heatup=>({E:new Array<number>(NZ).fill(0)});
// covered fraction of node i under the two-phase level L (m)
const covF=(i:number,L:number)=>clamp((L-Z.BAF-i*DZ)/DZ,0,1);
// One step. o: q heat to the coolant (W), s the axial shape (mean 1), L two-phase level (m), Ts the saturation
// temperature (K), wst steam rising through the core (kg/s), wsp spray flow onto the core (kg/s) and dhs what each kg
// takes to boil (J/kg). Updates hu.E; returns {Qf the heat to the vessel's fluid over the step (W), readings}.
const huStep=(hu:Heatup,o:{q:number,s:number[],L:number,Ts:number,wst:number,wsp:number,dhs:number},dt:number):{Qf:number,f:HeatupF}=>{
  const E=hu.E,cov=new Array<number>(NZ),qe=1-Math.exp(-dt/TQ);let dE=0,Qst=0,Qsp=0,Qq=0,unc=0;
  for(let i=0;i<NZ;i++){cov[i]=covF(i,o.L);unc+=(1-cov[i])/NZ}
  const T=(i:number)=>o.Ts+E[i]/CN,gain=new Array<number>(NZ).fill(0);
  // steam up the uncovered nodes
  {const w=Math.max(0,o.wst);let Tst=o.Ts;
   for(let i=0;i<NZ;i++){const u=1-cov[i];if(u<=0||!(w>0))continue;const dT=Math.max(0,T(i)-Tst),h=Math.min(HST*AN*u*dT,w*CPS*dT);gain[i]-=h;Qst+=h;Tst+=h/(w*CPS)}}
  // spray down the uncovered nodes
  {let cap=Math.max(0,o.wsp)*Math.max(0,o.dhs);
   for(let i=NZ-1;i>=0&&cap>0;i--){const u=1-cov[i];if(u<=0)continue;const h=Math.min(HSP*AN*u*Math.max(0,T(i)-o.Ts),cap);gain[i]-=h;Qsp+=h;cap-=h}}
  for(let i=0;i<NZ;i++){
    const qi=Math.max(0,o.q)*o.s[i]/NZ,u=1-cov[i],qq=E[i]*cov[i]*qe/dt;
    const e=Math.max(0,E[i]+(qi*u+gain[i]-qq)*dt);dE+=e-E[i];Qq+=qq;E[i]=e}
  let pct=o.Ts,zp=0;const Tn=E.map((e,i)=>{const t=o.Ts+e/CN;if(t>pct){pct=t;zp=i}return t});
  return {Qf:o.q-dE/dt,f:{T:Tn,pct,zp,cov,Qst,Qsp,Qq,unc}}};
const huReadings=(Ts:number,L:number):HeatupF=>{const cov=[...Array(NZ)].map((_,i)=>covF(i,L));
  return {T:new Array<number>(NZ).fill(Ts),pct:Ts,zp:0,cov,Qst:0,Qsp:0,Qq:0,unc:cov.reduce((a,c)=>a+(1-c)/NZ,0)}};
export type {Heatup,HeatupF};
export {AH,CZR,HST,HSP,CPS,TQ,TCL,CN,AN,DZ,huInit,covF,huStep,huReadings};
