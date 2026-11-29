// BWR pump shaft power, the heat it leaves in the pumped water, and the feed pump's drive turbine. Pure
// functions, no DOM. An ES module; imports common.ts and steam.ts. See docs/bwr.md, "Pump heat".
//
// A pump's shaft work all ends up in the water it pumps: the part that raises the pressure (hydraulic
// work) and the losses in the pump (friction, recirculation inside the impeller), which heat the water
// at once. The hydraulic part is dissipated later, in the valves and pipes downstream. Mechanical losses
// (bearings, seals) are a percent or two and are taken as heat to the water too.
// Shaft power: a centrifugal pump's power curve, rising from about half its rated power at shutoff to its
// rated power at rated flow, scaled with speed by the affinity laws:
//   P = n³·PR·(C0 + (1 − C0)·w/(n·WR)),  PR = WR·ΔPR/(ρR·ηR)
// and never below the hydraulic power w·ΔP/ρ over EMAX (no pump does better). n speed 0–1, w flow,
// ΔP developed pressure. Rated flows, pressures and efficiencies are illustrative (BWR/4 class).
import {sat,Tsat,clamp,liqRho,cpL,satS} from '../common.ts';
import type {Rec} from '../common.ts';
import {PL0,subF} from './steam.ts';
const C0=0.5,EMAX=0.88,DTMAX=50;
// a pump: rated flow W kg/s, developed pressure dp Pa, density rho, efficiency eta; P its rated shaft power
const pump=(W:number,dp:number,rho:number,eta:number)=>Object.freeze({W,dp,rho,eta,P:W*dp/(rho*eta)});
type Pump=ReturnType<typeof pump>;
// shaft power (W) at speed n 0–1, flow w kg/s, developed pressure dp Pa, density rho
const shaft=(p:Rec,n:number,w:number,dp:number,rho=p.rho)=>{if(!(n>0))return 0;const x=Math.max(0,w)/(n*p.W);
  return Math.max(n**3*p.P*(C0+(1-C0)*x),Math.max(0,w*dp)/(rho*EMAX))};
// volumetric expansion coefficient of the liquid, 1/K
const beta=(T:number,P:number)=>-(Math.log(liqRho(T+0.5,P))-Math.log(liqRho(T-0.5,P)));
// temperature rise (K) of water w kg/s at T (suction pressure P) that takes shaft power Psh while its
// pressure rises by dp. The water's enthalpy rises by Psh/w; of that, (1 − βT)·dp/ρ is the rise in
// enthalpy that compression alone gives at constant temperature, the rest heats it:
//   ΔT = (Psh/w − (1 − βT)·dp/ρ)/cp.
// An isentropic pump would still warm the water by βT·dp/(ρ·cp) (about 0.4 K over a feed pump). The
// water a pump passes near shutoff can't carry the heat away (the minimum-flow line is there for that):
// the flow is taken as at least wmin and the rise capped at DTMAX. No flow, no rise (the model has no
// pump casing to heat).
const rise=(Psh:number,w:number,dp:number,T:number,P:number,wmin=0)=>{if(!(Psh>0)||!(w>1e-6))return 0;const r=liqRho(T,P),b=beta(T,P);
  return clamp((Psh/Math.max(w,wmin)-(1-b*T)*Math.max(0,dp)/r)/cpL(T),0,DTMAX)};
// ---- feed pump turbine ----
// The feed pump is turbine-driven (BWR/4). Its turbine takes steam from the main steam header (beside
// the main turbine's stop valve, so it loses steam when the MSIVs shut) and exhausts to the main
// condenser. Real BWR/4 feed pump turbines run on reheated steam from the crossaround at power and switch
// to header steam at low load; here they always use header steam. The turbine expands its steam from the
// header (saturated, dome enthalpy) to the condenser with isentropic efficiency ETAT: its drop
//   Δh = ETAT·(h″(Pl) − h_s(pc)),  h_s wet steam at the condenser with the entropy s″(Pl),
// and turns all of Δh into shaft work (no mechanical loss): the drive steam flow is the pump's shaft power
// over Δh, the exhaust (h″ − Δh) goes to the condenser. Its governor valve passes at most KFX times the
// rated drive flow at the rated header pressure, ∝ Pl (choked) with the subsonic factor; when the steam it
// can get gives less power than the pump takes, the pump slows (its speed falls to the cube root of the
// power ratio, at the feed pump's speed rate).
const ETAT=0.78,KFX=3;
// enthalpy drop (J/kg) from header pressure Pl to condenser pressure pc
const fptDrop=(Pl:number,pc:number)=>{if(!(Pl>pc))return 0;const T1=Tsat(Pl),h1=sat(T1).hg,s1=satS(T1)[1],T2=Tsat(pc),q=sat(T2),hf=q.hf,hg=q.hg,[sf,sg]=satS(T2);
  return ETAT*Math.max(0,h1-(hf+clamp((s1-sf)/(sg-sf),0,1)*(hg-hf)))};
// governor valve capacity (kg/s) at header pressure Pl against condenser pc, for rated drive flow wfd
const fptCap=(Pl:number,pc:number,wfd:number)=>KFX*wfd*Pl/PL0*subF(Pl,pc);
export {C0,EMAX,DTMAX,ETAT,KFX,pump,shaft,beta,rise,fptDrop,fptCap};
export type {Pump};
