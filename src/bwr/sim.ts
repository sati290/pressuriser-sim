// BWR plant model: pure physics, no DOM, no automatic control. step() takes final actuator commands
// (from the operator or from control.ts; the plant can't tell). An ES module. It composes the
// per-system modules, each with pure functions and its own part of the state:
//   vessel.ts    reactor vessel geometry and the water–steam solve
//   steam.ts     rated conditions, main steam line and turbine/bypass valves, safety/relief valves
//   turbine.ts   HP and LP turbines (stage pressures), MSR, generator, shaft speed, grid breaker
//   condenser.ts main condenser, circulating water, condenser air removal
//   feed.ts      hotwell, condensate pump, polisher, LP heater, feed pump, min-flow line, HP heater,
//                    feed valve, heater drains, condensate storage tank
//   containment.ts suppression pool, drywell and wetwell, break flow (loss-of-coolant accident)
//   rps.ts       reactor protection: scram, isolation, turbine and feed pump trips (latched, logged)
//   core.ts      1-D axial kinetics, fuel, decay heat, control rod groups and drives, core voids
//   recirc.ts    recirculation pump on its MG set, jet pump, core flow, natural circulation
//   rcic.ts      reactor core isolation cooling: turbine-driven pump from the CST or pool into the feed line
//   hpci.ts      high pressure coolant injection: the same machine as RCIC, larger, with its suction transfer
//   rhr.ts       residual heat removal: pool cooling, shutdown cooling and low pressure coolant injection (LPCI)
// Equations and constants are described in docs/bwr.md.
import {sat,Tsat,clamp,hLiq,cpL,liqRho} from '../common.ts';
import {V,H,A,Z,TAU,VDC,solve,derive,dcMass,vesselInit,RAIR,KHV,vent} from './vessel.ts';
import {CST,UAS,UAL,TDW,steelStep,INCH,IZ,LV,toIn,fromIn,TAUF,RWMAX} from './vessel.ts';
import {SP,MODES,TRIPS,GROUP,inHgVac,rpsInit,rpsCheck,rpsReset,rpsMode,bpBlock,rpsActive,groups} from './rps.ts';
import {MPOOL,APOOL,TP0,TSW,TPMAX,PLIM,poolStep,poolLevel,VDW,VWW,ZSUB,PDES,dwInit,dwStep,dwP,wwP,breakFlow,gSat,steamBreak,LOCA} from './containment.ts';
import type {Dw} from './containment.ts';
import {QR,QRP,PR,TFR,WR,SRV,NV,PB,BD,subF,wSRV,srvStep} from './steam.ts';
import {DPL,PL0,VWO,KT,BPF,KB,fcv,fcvInv,MSRATE,SVCLOSE,SVOPEN,CVRATE,BPRATE,steamLine,cvPos,valveStep,KBK,mslbFlow} from './steam.ts';
import {VC,WCW,TCW,CPW,UA,PCMAX,condense,condSteady} from './condenser.ts';
import {expansion,turbineLine,stagePs,work,P1R,PXR,PLIR,ETAH,ETAL,NR,HIN,ETAG,PW0F,TRH,IVRATE,PLU,SYNC,TRP,tgInit,tgStep,breaker as tgBreaker,brkTrips,pluStep} from './turbine.ts';
import {UA0,RA,PATM,WLK,WRAD,VSJ,WSJ,VVP,WVB,VBRATE,PA0,PSB0,PSB1,PSJ0,PSJ1,PVP0,PVP1,pAir,yAir,blanket,sjSteam,sjCap,vpCap,airFlows,cwStep,cwTarget,TAUCW} from './condenser.ts';
import type {Voids,Core} from './core.ts';
import type {VDerived,Derived,VState} from './vessel.ts';
import type {Rps,Group,Signals} from './rps.ts';
import type {Loop} from './recirc.ts';
import type {Tg,Stages,Line} from './turbine.ts';
import type {Shell} from './condenser.ts';
import type {Ric,RicF,SwKey} from './rcic.ts';
import {WIC,NR as NRIC,RCIC,icInit,protect,icStep,tdStep,uInj,hInj,rcicSwitch as icSwitch,icReadings} from './rcic.ts';
import {WHP,HPCI,hpProtect} from './hpci.ts';
import type {Rhr,RhrF,RhKey} from './rhr.ts';
import type {Heatup,HeatupF} from './heatup.ts';
import type {Cs,CsF,CsKey} from './cs.ts';
import {WCS,csInit,csProtect,csStep,csSwitch as csSw,csReadings} from './cs.ts';
import {TCL,huInit,huStep,huReadings} from './heatup.ts';
import type {Ads,AdsF} from './ads.ts';
import {ADSV,ADS_TI,ADS_TB,ADS_PCS,ADS_PLP,adsInit,adsStep,adsReset,adsInhibit,adsReadings} from './ads.ts';
import {WRH,PERM,SDP,UAX,WSW,rhInit,rhProtect,rhStep,rhrSwitch as rhSwitch,rhReadings} from './rhr.ts';
import {NZ,STGT,GZ,RATED,steady,localFb,peak,fuelT,TREF,QC,WCR,BETA,LAMBDA,SRC,AV,AD,AM,MCF,RF,NG,NPOS,NOTCH,NROD,rodStep,GW,XRATED,RODRATE,TSD,VSC,TSCRAM,WCRD,DSUM,DL,DF,VCH,AF,LC,WMIN,voids,voidVol,cov,rodR,seq,rodsFor,coreInit,coreStep} from './core.ts';
import {WDR,HPR,HS,KPP,MGRATE,NMIN,TCD,mgStep,loopStep,recircInit,ERP,RCP,rpHeat,rpHeatAt} from './recirc.ts';
import {C0 as PC0,EMAX,DTMAX,ETAT,KFX,pump,shaft,beta,rise,fptDrop,fptCap} from './pumps.ts';
import {WTR,H0,KPU,KLN,KV,FRATE,NRATE,HWM,MKMAX,TMK,THW,PCD,TTD,PE,KXT,fwFlow,fwValve,heater,heaterT,heatBalance,hotwellMix,
  PEL,KXL,TLPD,HC0,HF0,KCP,KPOL,KLP,KFP,ZS,HWD,NPR,PLO,TLO,WMIN as WMINF,KR,RRATE,network,shutoff,heaterL,train,suction,cpFlow,
  THPI,HDP0,ZDT,KDPP,KDVL,KDVH,KDDH,KDDL,WSD,WSLD,WDD,VHS,VLS,LFL,LDU,XD0,MHS,MLS,DPD,mixT,dpFlow,tubes,dumpX,Thf,
  CSTM,HCST,CRATE,KMU,KRJ,muFlow,rjBack,RSU,TK,PGR,lineAt,WFD,TMD,CPP,FPP,DPP,ECP,EFP,EDP,fpSteam} from './feed.ts';
// The plant state. Valves 0–1: ms MSIVs, sv stop, cv control, bp bypass, fv feed, sfv startup feed, xr min-flow,
// xdh, xdl heater drain, xmu, xrj makeup and reject, vb vacuum breaker; n feed pump speed, fpt its low-suction trip
// (tlo its timer); vessel totals M, U, Mv, voids Mb (Mfl from flashing), downcomer udc, dome air Ma, readings d;
// core, rc recirculation loop, tg shaft, cd condenser shell, pool, rps protection; Ts steel, Th heater outlet,
// Thw hotwell water (Mh), Tsu feed pump suction, psh, psl, Ths, Tls, Mhs, Mls heater shells, Mcst, Tcst storage
// tank, wcw circulating water flow, Pl header pressure, Pfp feed pump shaft power, spr SRV spring latches,
// scram {t, P0} (null: none), fail failed equipment, ic RCIC, hp HPCI, rh RHR, dw drywell and wetwell, lb recirculation
// line break area (m², 0 none), dwh drywell above the high pressure setpoint last step, f what the last step applied and read
type State={t:number,wcw:number,vb:number,ms:number[],sv:number,cv:number,bp:number,fv:number,sfv:number,n:number,
  xr:number,fpt:boolean,tlo:number,xdh:number,xdl:number,Mhs:number,Mls:number,fail:Record<string,boolean>,
  Mcst:number,Tcst:number,xmu:number,xrj:number,Mh:number,spr:boolean[],scram:{t:number,P0:number}|null,
  tau:{c:number,b:number,h:number},rc:Loop,core:Core,Mb:number,Mfl:number,Mbf?:number,M:number,U:number,Mv:number,udc:number,
  d:Derived,Ma?:number,rps:Rps,Ts:number,pool:{M:number,T:number},Pfp:number,tg:Tg,Pl:number,cd:Shell,Thw:number,
  Tsu:number,psh:number,psl:number,Ths:number,Tls:number,Th:number,ic:Ric,hp:Ric,rh:Rhr,cs:Cs,hu:Heatup,dw:Dw,lb:number,dwh:boolean,ads:Ads,f:Readings};
// what step applied and the readings (s.f)
type Readings={Q:number,fw:number,Tfw:number,hfw:number,hg:number,wst:number,wsrv:number,nsrv:number,open:boolean[],
  spr:boolean[],gen:number,cond:number,ms:number[],sv:number,cv:number,bp:number,Pl:number,wt:number,wb:number,
  n:number,fv:number,sfv:number,wsu:number,ext:number,Tt:number,pe:number,ps:number,ws:number,Pd:number,
  ret:number,Tret:number,mk:number,Mh:number,hw:number,Thw:number,Pc:number,Tc:number,wc:number,Qc:number,
  Tcw:number,wcw:number,Pgen:number,wx:number,hx:number,Tcwi:number,cwp:boolean,cwv:number,pa:number,ya:number,
  Ma:number,wsj:number,sj:boolean,vp:boolean,vb:number,sjc:number,vpc:number,wlk:number,wrad:number,wvb:number,
  wain:number,waout:number,Vsj:number,Vvp:number,Ts:number,Qs:number,Ql:number,Tp:number,Mp:number,Lp:number,
  lin:number,wrw:number,hrw?:number,trip:Record<Group,boolean>,exl:number,pel:number,
  psl:number,wsl:number,Tlp:number,Ps:number,Pcd:number,wp:number,wr:number,wcp:number,xr:number,cp:boolean,
  fp:boolean,fpt:boolean,npsh:number,phi:number,cav:boolean,Tm:number,wdh:number,wd:number,wduh:number,wdul:number,
  wv?:number,LH:number,LL:number,aH:number,aL:number,xdh:number,xdl:number,hdp:boolean,hdvf:boolean,wmu:number,
  wrj:number,xmu:number,xrj:number,Mcst:number,cst:number,Tcst:number,crd:boolean,wcd:number,hv:boolean,
  whva:number,whvs:number,wam:number,wba:number,Qrp:number,Pfp:number,Pcp:number,Pdp:number,Pcrd:number,dTfp:number,
  dTcp:number,dTdp:number,dTcd:number,Thi:number,wfd:number,hfd:number,fsl:boolean,p1:number,pX:number,pLi:number,
  spd:number,brk:boolean,lock:boolean,iv:number,plu:boolean,Pm:number,Pw:number,Php:number,Plp:number,Pth:number,
  nf:number,rho:number,per:number,Tf:number,ac:number,ae:number,xe:number,Wc:number,dhin:number,rods:number[],
  pk:number,zpk:number,prompt:boolean,sh:number[],rp:boolean,ng:number,mg:number,Wd:number,ic:RicF,hp:RicF,rh:RhrF,cs:CsF,hu:HeatupF,Qw:number,ads:AdsF,
  dw:DwF,wlb:number,wbs:number,wbk:number};
// drywell readings (s.f.dw): P drywell, Pw wetwell pressure (Pa abs), T gas, Ts structures (K), wv vent flow, wvs its steam,
// wvb vacuum breaker flow, wl water drained to the pool (kg/s), Q heat to the structures (W)
type DwF={P:number,Pw:number,T:number,Ts:number,wv:number,wvs:number,wvb:number,wl:number,Q:number};
// init options (see init)
type InitOpts={P:number,L:number,Tl?:number,gen?:number,q?:number,tfw?:number,cv?:number,bp?:number,ms?:number,sv?:number,
  fv?:number,sfv?:number,n?:number,hw?:number,ext?:number,exl?:number,xr?:number,xdh?:number,xdl?:number,hs?:number,ls?:number,
  cst?:number,xmu?:number,xrj?:number,vac?:boolean,ts?:number,tpool?:number,mode?:string,rps?:boolean,tau?:Partial<State['tau']>,
  air?:boolean,rp?:boolean,mg?:number,rods?:number[]|null,brk?:boolean,spd?:number,crd?:boolean};
// the final command (see step); every field optional
type Command={rods?:(number|null|undefined)[],crd?:boolean,heat?:number,n?:number,fv?:number,sfv?:number,ext?:number,exl?:number,
  cp?:boolean,fp?:boolean,rv?:number,hdv?:number,ldv?:number,hdp?:boolean,mu?:number,rj?:number,ms1?:boolean,ms2?:boolean,sv?:boolean,
  cv?:number,bp?:number,trip?:{turbine?:boolean,msiv?:boolean,bypass?:boolean},srv?:boolean[],cwp?:boolean,cwv?:number,tcw?:number,
  sj?:boolean,vp?:boolean,vb?:boolean,rw?:number,rp?:boolean,mg?:number,hv?:boolean,ric?:number,rmf?:number,
  hpc?:number,hmf?:number,rhm?:number,rsw?:number,csm?:number};
// heater drain valves (HP drain valve, LP drain pump discharge valve) travel at most DRATE per second
const DRATE=0.1;
// recirculation suction break: the level band above the jet pump suction inlets over which the break's flow turns from
// water to steam (m), the spill time (s) and the break's elevation (m, the suction nozzle below the core); illustrative
const DZB=0.5,TSPL=2,ZBK=4;
// the level (m) below which the vessel is taken as dry: the model stops (fault 'dry')
const ZDRY=1.0;
// Scram: the rods go in and core heat falls to the fission tail plus decay heat, a fraction of the
// power at the scram P0 after t seconds. Fission (93.5 % of steady power): prompt drop as the rods
// insert, then the delayed-neutron tail (a 10 s and an 80 s group). Decay heat 6.5 % at the scram,
// falling as (1 + t)^−0.2 (Way–Wigner form, long operation at P0 assumed). Rough: about 7 % at 10 s,
// 3.3 % at 1 min, 1.3 % at 1 h, 0.6 % at a day.
const decayFrac=(t:number)=>{t=Math.max(0,t);return 0.935*(0.93*Math.exp(-t/2)+0.06*Math.exp(-t/10)+0.01*Math.exp(-t/80))+0.065*(1+t)**-0.2};
// hotwell makeup water enthalpy
const HMK=sat(TMK).hf;
// CRD pump (pumps.ts): constant speed, from the storage tank to about 1 MPa over the vessel (its
// flow control valve takes the rest), 50 % efficient; its heat warms the drive water (about 60 kW)
const CRDP=pump(WCRD,PR+1e6-PATM,995,0.5);
// SJAE motive steam supply pressure: the main steam header
const motiveP=(s:{Pl?:number,d:Derived})=>s.Pl??s.d.P;
// o: {P Pa, L m two-phase level, Tl °C water temperature (default saturated), gen kg/s steaming the
// voids start in equilibrium with, cv control valve and bp bypass valve positions 0–1 (default shut), ms MSIV
// and sv stop valve positions 0–1 (default open), fv feed valve and sfv startup feed valve positions 0–1, n pump speed 0–1, tfw °C heater
// outlet (default the hotwell temperature), hw hotwell fraction full (default 0.5), ext, exl 0–1 HP and LP
// extraction valves the condenser starts steady with (default 1; exl defaults to ext), xr min-flow valve 0–1,
// xdh, xdl heater drain valves 0–1 (default the design 0.5), hs, ls HP and LP heater shell fraction full
// (default 0.5), cst condensate storage tank fraction full (default 0.7; its water at TMK), xmu, xrj makeup and
// reject valves, vac false for a condenser open to atmosphere (full of air at 0.1 MPa; default: under vacuum,
// air at its steady value with the SJAE in service), ts °C vessel steel (default steady between water and
// drywell), tpool °C suppression pool (default 32), mode switch 'shutdown' | 'startup' | 'run' (default run at
// 6 MPa and above, else startup), rps false to run without protection (tests of the bare physics), tau overrides, crd true with the CRD pump
// running (its drive water is part of the steam o.gen; default stopped),
// air true for a vessel vented to atmosphere (cold shutdown): the water at Tl, saturated steam at Tl and air
// filling the dome to atmospheric pressure (P is then ignored)}
const init=(o:InitOpts)=>{
  if(o.air)o={...o,P:sat((o.Tl??20)+273.15).p};
  const s={t:0,wcw:WCW,vb:0,ms:[o.ms??1,o.ms??1],sv:o.sv??1,cv:o.cv||0,bp:o.bp||0,fv:o.fv||0,sfv:o.sfv||0,n:o.n||0,
    xr:o.xr||0,fpt:false,tlo:0,xdh:o.xdh??XD0,xdl:o.xdl??XD0,Mhs:(o.hs??0.5)*MHS,Mls:(o.ls??0.5)*MLS,fail:{},
    Mcst:(o.cst??0.7)*CSTM,Tcst:TMK,xmu:o.xmu||0,xrj:o.xrj||0,
    Mh:(o.hw??0.5)*HWM,spr:Array<boolean>(NV).fill(false),scram:null,tau:{...TAU,...o.tau}} as State; // the rest is filled in below
  // core and recirculation: steady at heat o.q (default: the heat that makes the steam o.gen from feed
  // at o.tfw), pump breaker o.rp (default closed) at MG set speed o.mg (default 1), critical with the
  // rods at o.rods (array of NG group positions 0–1, withdrawn fraction; default the critical pattern along
  // the withdrawal sequence that init solves for; with no heat, all in). Core flow and voids are solved
  // together; the voids set the void steam Mb inside the level.
  // The downcomer starts steady too: feed mixed with the separator return, subcooled by (fw·(u′ − u_fw) − Qrp)/W
  // (the recirculation pump's heat Qrp warms it).
  let dh0=0;
  // With o.crd the CRD pump runs: its drive water (storage tank water at TMK, warmed by the pump) joins the feed
  // in the downcomer, and the feed is the steam o.gen less it.
  {const P=o.P,T=Tsat(P),q=sat(T),uf=q.uf,hg=q.hg,rf=q.rf,rg=q.rg,Tfw=o.tfw!=null?o.tfw+273.15:T,hfw=hLiq(Tfw,P),ufw=hfw-P/liqRho(Tfw,P),cp=cpL(T);
   const wcd=o.crd?WCRD:0,dcd=P+1e6-PATM,Tcd=TMK+rise(wcd>0?shaft(CRDP,1,wcd,dcd):0,wcd,dcd,TMK,PATM),hcd=hLiq(Tcd,P),ucd=hcd-P/liqRho(Tcd,P);
   const gen=o.gen||0,fw=Math.max(0,gen-wcd),Q0=gen>0?fw*(hg-hfw)+wcd*(hg-hcd)+UAL*UAS/(UAS+UAL)*(T-TDW):0;
   let W=WCR,v!:Voids,dh!:number,rc!:Loop;const rp=o.rp??true,mg=o.mg??1;
   // the recirculation pump's heat makes part of the steam: the core gives the rest
   let Qp=rp?rpHeatAt(Math.max(mg,NMIN)):0,Q=o.q??Math.max(0,Q0-Qp);
   // vented (air in the dome): the core water boils at the saturation temperature of atmospheric pressure
   const Pv=o.air?PATM:P,dha=o.air?sat(Tsat(PATM)).uf-uf:0;
   for(let i=0;i<8;i++){dh=Math.max(0,fw*(uf-ufw)+wcd*(uf-ucd)-Qp)/Math.max(W,WMIN,fw+wcd);v=voids(Q,W,dh+dha,Pv,undefined,o.L);
     rc=recircInit(rp,mg,{rd:liqRho(T-dh/cp,P),rc:rf,rg,ac:v.ac,ae:v.ae,xe:v.xe});W=rc.Wc;
     Qp=rpHeat(rc,liqRho(T-dh/cp,P));if(o.q==null)Q=Math.max(0,Q0-Qp)}
   s.rc=rc;s.core=coreInit(Q,T,T-dh/cp,v,o.rods);s.core.W=W;s.core.dh=dh+dha;s.Mb=rg*voidVol(s.core);s.Mfl=0;dh0=dh}
  vesselInit(s,{...o,dh:dh0});
  if(o.air){const d0=s.d as VDerived,e=solve({M:s.M,U:s.U,Mv:s.Mv,T0:d0.T,Mdc:d0.Mdc,udc:s.udc}) as VState;s.Ma=Math.max(0,PATM-e.P)*(V-e.Vl)/(RAIR*e.T);s.d=derive(s,e)}
  const dI=s.d as VDerived; // the vessel solve has a valid state here
  s.rps=rpsInit(o.mode??(o.P>=6e6?'run':'startup'),o.rps===false);
  // RCIC and HPCI in their standby line-ups (each isolated below its low steam pressure setting), RHR in standby
  s.ic=icInit(dI.P>=SP.icP);s.hp=icInit(dI.P>=SP.hpP,HPCI);s.rh=rhInit();
  s.Ts=o.ts!=null?o.ts+273.15:(UAS*dI.Tl+UAL*TDW)/(UAS+UAL);s.pool={M:MPOOL,T:o.tpool!=null?o.tpool+273.15:TP0};
  // drywell and wetwell at rest, no break
  s.dw=dwInit(s.pool.T);s.lb=0;s.dwh=false;s.hu=huInit();s.cs=csInit();s.ads=adsInit();
  // condenser and hotwell start steady for the initial steam flow (turbine exhaust; the heater drains are
  // pumped forward)
  // the feed pump's shaft power on the initial train (pumps running, rated condenser and hotwell), and the
  // drive steam that supplies it
  const P=dI.P,hg=sat(dI.T).hg,vac=o.vac!==false,sjf=(pc:number)=>vac?(Pl:number)=>sjSteam(Pl,pc):null;
  {const nw=network({cp:true,n:s.n,x:s.fv,xs:s.sfv,xr:s.xr,P,pc:PCD,Mh:s.Mh,Thw:THW,dp:DPD});s.Pfp=shaft(FPP,s.n,nw.wp,nw.Pd-nw.Ps)}
  const fdf=(pc:number)=>s.Pfp>0?(Pl:number)=>{const dh=fptDrop(Pl,pc);return dh>0?Math.min(fptCap(Pl,pc,WFD),s.Pfp/dh):0}:null;
  let Tc=TCW+0.1,ht!:ReturnType<typeof train>,sl=steamLine(P,PCD,s,P,sjf(PCD),fdf(PCD));
  // air: steady against the SJAE in service (in-leakage plus radiolytic gas, taken ∝ the initial steam
  // flow), or (vac false) a shell open to atmosphere, full of air at the circulating water temperature
  const MaV=(T:number)=>{const c=sjCap(P,sat(T).p+PA0);return c>0?(WLK+WRAD*Math.min(1,sl.w/WR))*VC/(VSJ*c):0};
  // the turbine's stage pressures depend on the extraction flows and these on the stage pressures: iterate,
  // starting from the extractions in their rated proportion; the windage heat goes to the exhaust steam
  // (breaker closed, at grid speed, when steam passes the turbine)
  const brk=o.brk??sl.wt>0.02*WR;
  let wsH=0,wsL=0,w0=0,line!:Line,pc=PCD,wk={hp:0,lp:0};
  for(let i=0;i<10;i++){const pa=pAir(MaV(Tc),Tc);pc=sat(Tc).p+pa;sl=steamLine(P,pc,s,P,sjf(pc),fdf(pc));w0=sl.wt;
    if(!i){wsH=w0/WTR*WSD;wsL=w0/WTR*WSLD}
    line=turbineLine(stagePs(TK,w0,wsH,wsL,pc,sl.Pl),hg);
    ht=train(w0,o.exl??o.ext??1,o.ext??1,sl.w,Tc,line);wsH=Math.min(ht.hp.ws,w0);wsL=Math.min(ht.lp.ws,w0-wsH);
    const wx=w0-wsH-wsL,hx=line(pc)+(brk&&wx>10?PW0F*PGR/wx:0);wk=w0>0?work(w0,hg,line,wsH,wsL,line(pc)):{hp:0,lp:0};
    Tc=sl.w>0?condSteady([[wx,hx],[sl.wb,hg],[sl.wsj,hg],[sl.wfd,hg-fptDrop(sl.Pl,pc)]],undefined,pa):TCW+0.1}
  // shaft and generator: on the grid at rated speed, the LP power steady
  s.tg=tgInit({brk,w:o.spd??(brk?1:0),PL:wk.lp});
  if(!vac)Tc=TCW;
  const Ma=vac?MaV(Tc):(PATM-sat(Tc).p)*VC/(RA*Tc);
  s.Pl=sl.Pl;
  s.cd={Tc,Ms:sat(Tc).rg*VC,Ma};s.Thw=Tc;s.Tsu=sl.w>0?ht.Tm:Tc;
  // heater shells saturated at their initial pressures (the hotwell temperature with no extraction)
  s.psh=ht.hp.ps||sat(Tc).p;s.psl=ht.lp.ps||sat(Tc).p;s.Ths=ht.hp.ps?Thf(ht.hp.hd):Tc;s.Tls=ht.lp.ps?Thf(ht.lp.hd):Tc;
  s.Th=o.tfw!=null?o.tfw+273.15:Tc;
  const pa0=pAir(Ma,Tc),Pc=sat(Tc).p+pa0;
  s.f={Q:0,fw:0,Tfw:s.Th,hfw:0,hg:0,wst:0,wsrv:0,nsrv:0,open:Array<boolean>(NV).fill(false),spr:Array<boolean>(NV).fill(false),gen:o.gen||0,cond:0,
    ms:s.ms.slice(),sv:s.sv,cv:s.cv,bp:s.bp,Pl:s.Pl,wt:sl.wt,wb:sl.wb,
    n:s.n,fv:s.fv,sfv:s.sfv,wsu:0,ext:0,Tt:s.Th,pe:0,ps:0,Pd:Pc,ret:0,Tret:Tc,mk:0,Mh:s.Mh,hw:s.Mh/HWM,Thw:Tc,
    Pc,Tc,wc:0,Qc:0,Tcw:TCW,wcw:WCW,Pgen:brk?ETAG*(wk.hp+wk.lp-PW0F*PGR):0,wx:0,hx:0,
    ...tbF(line.ps,s.tg,{Pm:wk.hp+wk.lp,Pw:PW0F*PGR*s.tg.w**3},wk),ws:wsH,wsl:wsL,
    Tcwi:TCW,cwp:true,cwv:1,pa:pa0,ya:pa0/Pc,Ma,wsj:0,sj:vac,vp:false,vb:0,sjc:0,vpc:0,wlk:0,wrad:0,wvb:0,wain:0,waout:0,Vsj:0,Vvp:0,
    Ts:s.Ts,Qs:0,Ql:0,Tp:s.pool.T,Mp:s.pool.M,Lp:0,lin:toIn(dI.level),wrw:0,trip:groups(s.rps),
    exl:0,pel:0,psl:0,Tlp:Tc,Ps:Pc,Pcd:Pc,wp:0,wr:0,wcp:0,xr:s.xr,cp:false,fp:false,fpt:false,npsh:0,phi:1,cav:false,
    Tm:s.Tsu,wdh:0,wd:0,wduh:0,wdul:0,LH:s.Mhs/MHS,LL:s.Mls/MLS,aH:1,aL:1,xdh:s.xdh,xdl:s.xdl,hdp:false,hdvf:false,
    wmu:0,wrj:0,xmu:s.xmu,xrj:s.xrj,Mcst:s.Mcst,cst:s.Mcst/CSTM,Tcst:s.Tcst,crd:!!o.crd,wcd:o.crd?WCRD:0,hv:!!o.air,whva:0,whvs:0,wam:0,wba:0,
    Qrp:rpHeat(s.rc),Pfp:s.Pfp,Pcp:0,Pdp:0,Pcrd:0,dTfp:0,dTcp:0,dTdp:0,dTcd:0,Thi:s.Tsu,wfd:sl.wfd,hfd:0,fsl:false,...coreR(s.core,s.rc),ic:icReadings(s.ic),hp:icReadings(s.hp,HPCI),rh:rhReadings(s.rh,dI.P),cs:csReadings(s.cs,dI.P,s.pool.T),hu:huReadings(dI.T,dI.level),Qw:0,ads:adsReadings(s.ads),
    dw:{P:dwP(s.dw),Pw:wwP(s.dw,s.pool),T:s.dw.T,Ts:s.dw.Ts,wv:0,wvs:0,wvb:0,wl:0,Q:0},wlb:0,wbs:0,wbk:0};
  return s;
};
// turbine readings into s.f: stage pressures p1 first stage, pX HP exhaust, pLi LP inlet; spd shaft speed
// (fraction of rated), brk generator breaker closed, lock tripped open, iv intercept valves, plu fast
// closure in, Pm shaft power, Pw windage, Php, Plp the HP and LP steam work (W)
const tbF=(ps:Stages,tg:Tg,q:{Pm:number,Pw:number},wk:{hp:number,lp:number})=>({p1:ps.p1,pX:ps.pX,pLi:ps.pLi,spd:tg.w,brk:tg.brk,lock:tg.lock,iv:tg.iv,plu:tg.plu,Pm:q.Pm,Pw:q.Pw,Php:wk.hp,Plp:wk.lp});
// core readings into s.f: Pth core thermal power (fission + decay, W), nf fission power, rho reactivity,
// per period (s), Tf fuel temperature, pk axial peaking, zpk its height (fraction of the core), sh the shape, ac core-average void, ae exit void, xe exit quality, Wc core
// flow, dhin inlet subcooling (J/kg), rods group positions 0–1 (withdrawn fraction), st time since the scram
// started driving them (null when not scrammed), prompt: prompt critical
// recirculation: rp pump breaker closed, ng pump (MG set) speed 0–1, mg speed demand, Wd drive flow
const coreR=(k:Core,r:Loop)=>({Pth:k.q,nf:k.n,rho:k.rho,per:k.per,Tf:k.Tf,ac:k.ac,ae:k.ae,xe:k.xe,Wc:k.W,dhin:k.dh,rods:k.x.slice(),prompt:k.pc,pk:k.pk,zpk:k.zpk,sh:k.s,
  rp:r.on,ng:r.ng,mg:r.dm,Wd:r.Wd});
// One step. u is the final command, SI: {rods array of NG control rod group position demands 0–1 (withdrawn
// fraction; manual only; undefined, or an undefined entry: the group stays where it is); crd CRD pump run
// switch (true running; absent or false stopped, so the other systems' tests run without its flow; stopped,
// the rods can't be moved, the scram still works); heat W fixed net heat into the water (a test hook: if it is a number the
// core heat is that value and the kinetics stand still); n 0–1 feed pump speed;
// fv 0–1 feed valve demand; sfv 0–1 startup feed valve demand (absent: shut); ext 0–1 HP heater extraction valve; exl 0–1 LP heater extraction valve
// (absent: the same as ext); cp, fp condensate and feed pump run switches (absent: running); rv 0–1
// min-flow valve demand; hdv 0–1 HP heater drain valve demand, ldv 0–1 LP drain pump discharge valve demand
// (absent: the design opening 0.5), hdp heater drain pump run switch (absent: running);
// mu, rj 0–1 makeup valve (CST → condenser) and reject valve (condensate pump discharge → CST) demands
// (f.mk is the net makeup, makeup − reject);
// ms1, ms2 inboard and outboard MSIV and sv turbine stop valve switches (true open, false shut; left
// undefined, the valve stays where it is); cv 0–1 turbine control valve and bp 0–1 bypass valve demands;
// trip {turbine, msiv, bypass} protection hook: shuts the stop valve / the MSIVs / the bypass whatever the
// switches; srv array, true for each SRV opened by hand; circulating water and
// condenser air removal: cwp CW pump running, cwv 0–1 CW valve, tcw K CW inlet temperature, sj SJAE motive
// steam valve open, vp mechanical vacuum pump running, vb vacuum breaker open (booleans)}. An absent cwp,
// cwv, tcw or sj means the normal running line-up (pump on, valve open, 20 °C, SJAE in service); absent vp
// and vb mean off and shut. These are also the hooks for protection: a CW pump trip is cwp false, a feed
// pump trip fp false (the protection's own L8 feed pump trip stops it too).
// rhm 0–1 RHR min-flow valve, rsw 0–1 RHR service water valve. rw 0–1 reactor water cleanup reject to the condenser.
// rp recirculation pump breaker (true closed; undefined keeps it), mg 0–1 MG set speed demand.
// After scram(s) the rods drive fully in (all in TSCRAM from fully out) and the kinetics follow; with the fixed-heat hook
// the heat is the decay curve and u.heat is ignored until reset(s).
// Each command is clamped to its range; the valves move toward their demands at their stroke rates; each
// SRV's spring opens it on pressure whatever the command. Feed flow follows from the pump, the valve and
// the vessel pressure; it enters at the heater outlet temperature. The main steam passes the MSIVs to the
// header; from there the stop and control valves feed the turbine (HP, MSR, LP), which exhausts to the condenser,
// and the bypass valve feeds the condenser directly (throttled at constant enthalpy: superheated there); the condensate collects in the hotwell, which the feed pump draws from.
const step=(s:State,u:Command,dt:number)=>{
  const d=s.d as VDerived,P=d.P,tau=s.tau,pc0=s.f.Pc;
  const q=sat(d.T),hg=q.hg,ug=q.ug,uf=q.uf,hf=q.hf,rf=q.rf,rg=q.rg; // sat() reuses one object: copy fields first
  // turbine and generator on the start-of-step state: the breaker trips on a turbine trip or reverse power;
  // the power–load unbalance (a load rejection) fast-closes the control and intercept valves, before the
  // protection reads it
  const tg=s.tg,lg=(text:string)=>s.rps.log.push({t:s.t,text});
  brkTrips(tg,s.sv,s.f.Pm||0,s.f.Pw||0,dt,lg);pluStep(tg,s.f.pLi||0,tg.brk?s.f.Pgen:0,PGR,s.sv,dt);
  // reactor protection on the start-of-step signals: the latched turbine trip and isolation shut their
  // valves this step; the MSIV and stop valve position switches are read after the valves have moved,
  // with the turbine first-stage pressure from before the step
  const sg=rpsSignals(s);let pr=rpsCheck(s.rps,sg,s.t);
  const ut=u.trip||{};
  valveStep(s,{...u,trip:{turbine:ut.turbine||pr.turb,msiv:ut.msiv||pr.iso,bypass:ut.bypass||bpBlock(s.rps,pc0),cvfast:tg.plu}},dt);
  pr=rpsCheck(s.rps,{...sg,ms:Math.min(...s.ms),sv:s.sv},s.t);
  if(pr.scram&&!s.scram)scram(s,s.f.Q);
  // RCIC (rcic.ts): the protection's actions on its valves (initiation as the level falls through L2), then
  // valve travel, governor and pump at the start-of-step pressure; its steam leaves the vessel upstream of
  // the MSIVs, its water joins the feed
  // (HPCI also starts as the drywell pressure rises through its high setpoint; RCIC does not)
  {const lo=toIn(d.level)<SP.L2,dh=(sg.Pdw||0)>SP.dw;protect(s.ic,{init:!s.rps.off&&lo&&!s.ic.lo,trip:pr.rct,iso:pr.rci,tt:pr.rtt,xfer:pr.icx});s.ic.lo=lo;
   hpProtect(s.hp,{init:!s.rps.off&&(lo&&!s.hp.lo||dh&&!s.dwh),trip:pr.hpt,iso:pr.hpo,tt:pr.htt,xfer:pr.hpx});s.hp.lo=lo;s.dwh=dh}
  const ic=icStep(s.ic,u,P,s.Mcst,s.Tcst,s.pool.T,dt,{gov:s.fail.icg,brk:s.fail.icb}),wic=ic.wi,ufic=wic>0?uInj(ic,P):0,hfic=wic>0?hInj(ic,P):0;
  // HPCI (hpci.ts): the same, on the CST that RCIC has left it
  const hp=tdStep(HPCI,s.hp,u.hpc,u.hmf,P,s.Mcst-(ic.src==='cst'?ic.wp*dt:0),s.Tcst,s.pool.T,dt,{gov:s.fail.hpg,brk:s.fail.hpb}),whp=hp.wi,ufhp=whp>0?uInj(hp,P):0,hfhp=whp>0?hInj(hp,P):0;
  const wcs=(ic.src==='cst'?ic.wp:0)+(hp.src==='cst'?hp.wp:0);
  // RHR (rhr.ts): LPCI initiation, the injection permissive and the shutdown cooling isolation and interlock
  // on its valves, then the pump and heat exchanger; it draws downcomer water (shutdown cooling) and injects
  // into the recirculation discharge, whence the jet pumps carry it into the lower plenum: into the core region,
  // not the downcomer (Peach Bottom UFSAR 6.4: LPCI enters through the jet pumps)
  rhProtect(s.rh,{lpi:!s.rps.off&&pr.lpi,perm:s.rps.off||P<PERM,sdi:!s.rps.off&&(pr.rso||P>SDP)});
  const rh=rhStep(s.rh,u,P,d.Tdc,s.pool.T,dt),whr=rh.wi,wsd=rh.wsd,hfrh=whr>0?hLiq(rh.Tx,P):0,hsd=wsd>0?hLiq(d.Tdc,P):0;
  // core spray (cs.ts): initiation and the injection permissive on its valves, then the pump; its water enters the
  // core region from the sparger above the fuel (not the downcomer), cooling any uncovered fuel on its way (heatup.ts)
  csProtect(s.cs,{csi:!s.rps.off&&pr.csi,perm:s.rps.off||P<PERM});
  const cs=csStep(s.cs,u,P,s.pool.T,dt),wci=cs.wi,hci=wci>0?hLiq(cs.Th,P):0;
  // ADS (ads.ts): its logic on the start-of-step level and drywell pressure and this step's low-pressure pump
  // discharge pressures; it opens its SRVs on their pneumatic side, as the operator's switches do
  const ads=s.rps.off?adsReadings(s.ads):adsStep(s.ads,{lin:sg.lin,L1:SP.L1,L3:SP.L3,dwh:(sg.Pdw||0)>SP.dw,pcs:cs.pd,plp:rh.pd},dt,text=>s.rps.log.push({t:s.t,text}));
  const man=SRV.map((_,i)=>!!(u.srv&&u.srv[i])||ads.open&&ADSV.includes(i));
  // SRVs: spring on pressure (with blowdown), or opened by hand or by ADS
  const {open,wsrv,nsrv}=srvStep(s.spr,man,P);
  // main steam line: header pressure and the turbine and bypass flows at the start-of-step pressures
  // the SJAE's motive steam is tapped off the header (downstream of the MSIVs, upstream of the stop and
  // bypass valves): a third outlet of the header, so it has steam whenever the MSIVs are open
  // the feed pump turbine's drive steam: what last step's pump shaft power needs at this step's drop (from
  // the last header pressure), up to its governor valve's capacity; a fourth outlet of the header
  const Pfp0=s.Pfp||0,dfd=fptDrop(s.Pl??P,pc0),fd=Pfp0>0&&dfd>0?(Pl:number)=>Math.min(fptCap(Pl,pc0,WFD),Pfp0/dfd):null;
  // a main steam line break (event s.fail.msb) is a fifth outlet of the header, into the steam tunnel; its flow
  // passes the MSIVs and the flow elements, so it counts in the line flow the high flow isolation reads (the
  // dome air and radiolytic gas it carries are lost to the tunnel, not sent to the condenser)
  const sj=u.sj??true,sl=steamLine(P,pc0,s,s.Pl,sj?(Pl:number)=>sjSteam(Pl,pc0):null,fd,s.fail.msb?mslbFlow:null),wst=sl.w;s.Pl=sl.Pl;
  const wfd=sl.wfd,hfd=hg-dfd;
  // reactor head vent (u.hv open), and the dome air (if any) that the steam line and the SRVs carry off
  // with their steam, in the dome's proportion (the steam flows are solved as steam: rough with much air)
  const hv=u.hv?1:0,vn=vent({d,Ma:s.Ma},hv,dt),Ma0=s.Ma||0;
  let wam=0;if(Ma0>0&&wst+wsrv>0)wam=Math.min((wst+wsrv)*Ma0/Math.max(1e-6,V-d.Vl)/rg,Math.max(0,Ma0/dt-vn.wa));
  // feedwater train: valve travel, pump and valve flow against the vessel pressure, hotwell, heater
  const ext=clamp(u.ext||0,0,1),exl=clamp(u.exl??u.ext??0,0,1);
  // condensate storage tank: makeup by the tank's head and the condenser vacuum; the reject valve
  // is a branch of the train solve at the condensate pump discharge
  s.xmu+=clamp(clamp(u.mu||0,0,1)-s.xmu,-CRATE*dt,CRATE*dt);s.xrj+=clamp(clamp(u.rj||0,0,1)-s.xrj,-CRATE*dt,CRATE*dt);
  const wmu=Math.min(muFlow(s.xmu,s.Mcst,pc0),s.Mcst/dt);
  // pump switches; the feed pump's low-suction trip holds it stopped until its switch is cycled; the
  // protection's L8 trip stops it while latched
  const cp=u.cp!==false,fp=u.fp!==false;if(!fp){s.fpt=false;s.tlo=0}
  // short of drive steam (MSIVs shut, low header pressure) the pump slows to what the steam can turn
  // (a stopped pump starts only if its turbine can get steam at all)
  const Pmx=dfd>0?fptCap(sl.Pl,pc0,WFD)*dfd:0,fsl=Pfp0>0?wfd*dfd<0.999*Pfp0:!(Pmx>0);
  const nlim=fsl?(Pfp0>0?s.n*Math.cbrt(Math.max(0,wfd*dfd/Pfp0)):0):1;
  s.n+=clamp((fp&&!s.fpt&&!pr.fwp?Math.min(nlim,clamp(u.n||0,0,1)):0)-s.n,-NRATE*dt,NRATE*dt);const n=s.n;
  s.fv+=clamp(clamp(u.fv||0,0,1)-s.fv,-FRATE*dt,FRATE*dt);
  s.sfv=(s.sfv||0)+clamp(clamp(u.sfv||0,0,1)-(s.sfv||0),-FRATE*dt,FRATE*dt);
  s.xr+=clamp(clamp(u.rv||0,0,1)-s.xr,-RRATE*dt,RRATE*dt);
  // heater drains (step 6): valve travel (the HP drain valve fails shut on the event s.fail.hdv); flows on
  // the start-of-step shell pressures and levels. HP drains cascade to the LP shell, both shells dump to
  // the condenser above 80 % full; the drain pump forwards the LP drains into the condensate line.
  const hdp=u.hdp!==false;
  s.xdh=s.fail.hdv?0:s.xdh+clamp(clamp(u.hdv??XD0,0,1)-s.xdh,-DRATE*dt,DRATE*dt);
  s.xdl+=clamp(clamp(u.ldv??XD0,0,1)-s.xdl,-DRATE*dt,DRATE*dt);
  const LH=s.Mhs/MHS,LL=s.Mls/MLS,hdH=sat(s.Ths).hf,hdL0=sat(s.Tls).hf;
  let wdh=KDVH*s.xdh*Math.sqrt(Math.max(0,s.psh-s.psl)),wduh=KDDH*dumpX(LH)*Math.sqrt(Math.max(0,s.psh-pc0));
  {const k=(wdh+wduh)*dt>s.Mhs?s.Mhs/((wdh+wduh)*dt):1;wdh*=k;wduh*=k}
  const wdul0=KDDL*dumpX(LL)*Math.sqrt(Math.max(0,s.psl-pc0));
  const Tfw=s.Th,hfw=hLiq(Tfw,P);
  // the whole train at once: condensate pump, polisher, LP heater, drain pump, feed pump, min-flow line,
  // HP heater, feed valve
  const dp={on:hdp,x:s.xdl,Pin:s.psl+992*9.81*ZDT,f:clamp(LL/0.1,0,1)};
  const pv=sat(s.Tsu).p,nw=network({cp,n,x:s.fv,xs:s.sfv,xr:s.xr,P,pc:pc0,Mh:s.Mh,Thw:s.Thw,pv,dp,rj:{x:s.xrj,Pb:rjBack(s.Mcst)}}),fw=nw.fw,Pd=nw.Pd;
  if(fp&&!s.fpt){s.tlo=nw.Ps<PLO?s.tlo+dt:0;if(s.tlo>=TLO)s.fpt=true}
  // core: kinetics, fuel, voids and the recirculation loop in substeps at the start-of-step pressure.
  // The core inlet is downcomer water: inlet subcooling u′ − u_dc, at the downcomer temperature.
  // Recirculation: pump breaker u.rp (true closed; undefined keeps it), MG set speed demand u.mg 0–1
  // (undefined keeps it).
  const k=s.core,rc=s.rc,fix=Number.isFinite(u.heat),W0=k.W,gc0=k.W*(k.xd??k.xe);
  if(u.rp!=null)rc.on=!!u.rp;if(u.mg!=null)rc.dm=clamp(u.mg,0,1);
  // (with air in the dome the core water boils at the saturation temperature of the whole pressure)
  k.dh=Math.max(0,(Ma0>0?sat(Tsat(P)).uf:uf)-Math.min(s.udc,uf));
  const Tin=d.Tdc,lpc={rd:liqRho(Tin,P),rc:rf,rg,ac:0,ae:0,xe:0};
  const hq=coreStep(k,{P,L:d.level,Tc:d.T,dh:k.dh,Tin,rods:u.rods,crd:u.crd===true,scram:!!s.scram,heat:fix?(s.scram?s.scram.P0*decayFrac(s.t-s.scram.t):u.heat):undefined},dt,
    (h:number,c:Core)=>{mgStep(rc,h);lpc.ac=c.ac;lpc.ae=c.ae;lpc.xe=c.xe;loopStep(rc,lpc,h);return rc.Wc});
  const Q=hq,Qrp=rpHeat(rc,lpc.rd);
  // fuel heat-up (heatup.ts): the uncovered part of the core keeps its heat, less what the rising steam and the
  // spray take; Qw is what reaches the water and steam
  const hu=huStep(s.hu,{q:Q,s:k.s,L:d.level,Ts:d.T,wst:Math.max(0,(s.f.gen||0)-((s.f.hu?.Qst||0)+(s.f.hu?.Qsp||0))/(hg-hf)),wsp:wci,dhs:wci>0?hg-hci:0},dt),Qw=hu.Qf;
  // downcomer: the feed and the separator return (core-region water) mix into it and the core flow draws
  // it off (exact for the step; when the core flow is below the feed flow the surplus feed spills over
  // into the core region)
  // The CRD pump's drive and cooling water (from the storage tank, at its temperature) joins the feed there.
  // The recirculation pump's heat goes into the water the core flow draws from the downcomer; the CRD
  // pump's warms its drive water.
  const crd=u.crd===true,wcd=crd?Math.min(WCRD,s.Mcst/dt):0,dcd=P+1e6-PATM,Pcrd=wcd>0?shaft(CRDP,1,wcd,dcd):0;
  const dTcd=rise(Pcrd,wcd,dcd,s.Tcst,PATM),hcd=hLiq(s.Tcst+dTcd,P),ucd=hcd-P/liqRho(s.Tcst+dTcd,P);
  const Md=dcMass(d.Tdc,P,d.Ml);
  {const W=Math.max(0,(W0+k.W)/2),fi=fw+wcd+wic+whp,Wi=Math.max(W,fi),ufw=hfw-P/liqRho(Tfw,P),ur=sat(d.Tl).uf;
   if(Wi>0){const ut=(fw*ufw+wcd*ucd+wic*ufic+whp*ufhp+Math.max(0,W-fi)*ur+Qrp)/Wi;s.udc=ut+(s.udc-ut)*Math.exp(-Wi*dt/Md)}}
  // circulating water (flow lags the pump and valve) and condenser air: in-leakage, radiolytic gas with the
  // main steam, vacuum breaker; removal by the SJAE and the mechanical vacuum pump. The SJAE motive steam is
  // tapped off the steam header (downstream of the MSIVs, so isolated with them, upstream of the stop and
  // bypass valves; solved with the steam line above) and reaches the condenser at its supply enthalpy.
  const cwp=u.cwp??true,cwv=clamp(u.cwv??1,0,1),Tcwi=u.tcw??TCW;s.wcw=cwStep(s.wcw,cwp,cwv,dt);
  s.vb+=clamp((u.vb?1:0)-s.vb,-VBRATE*dt,VBRATE*dt);
  const Pm=motiveP(s),vp=!!u.vp,wsj=sl.wsj,fsj=wsj>0?1:0,wt=sl.wt,wb=sl.wb;
  const af=airFlows(pc0,s.cd.Tc,{Q,share:wst+wsrv>0?(wst-sl.wbk)/(wst+wsrv):0,sj:fsj,Pm,vp,vb:s.vb,dt});
  // turbine (turbine.ts): stage pressures from the turbine flow, the last step's extraction flows and the
  // condenser pressure (Stodola), the expansion line through the HP turbine, the MSR and the LP turbine;
  // extractions to the LP heater (condensate flow; the cascaded HP drains flash in its shell) and the HP
  // heater (feed flow, entering at the condensate and pumped drains mixed), the rest to the condenser.
  // Flooded tubes heat less.
  // Pump heat (pumps.ts): the condensate pump warms the condensate before the LP heater, the drain pump
  // the drains it forwards, the feed pump the feed before the HP heater (Tm its suction, Tp the HP inlet).
  const dpc=nw.Pcd-nw.Pin,Pcp=cp?shaft(CPP,1,nw.wcp,dpc):0,dTcp=rise(Pcp,nw.wcp,dpc,s.Thw,nw.Pin,0.02*CPP.W),Tcp=s.Thw+dTcp;
  const aH=tubes(LH),aL=tubes(LL),line=turbineLine(stagePs(TK,wt,s.f.ws||0,s.f.wsl||0,pc0,sl.Pl),hg),lp=heaterL(wt,exl,nw.wl,Tcp,line,wdh>0?[[wdh,hdH]]:[],aL);
  const hdL=lp.ps>0?lp.hd:hdL0,Td=Thf(hdL),ddp=nw.Ps-dp.Pin,Pdp=hdp&&nw.wd>0?shaft(DPP,1,nw.wd,ddp):0,dTdp=rise(Pdp,nw.wd,ddp,Td,dp.Pin,0.02*DPP.W);
  const Tm=mixT(nw.wl,lp.T,nw.wd,dTdp>0?sat(Td+dTdp).hf:hdL);
  const dfp=nw.Pd-nw.Ps,Pfp=shaft(FPP,n,nw.wp,dfp),dTfp=rise(Pfp,nw.wp,dfp,Tm,nw.Ps,0.02*FPP.W),Tp=Tm+dTfp;s.Pfp=Pfp;
  const ht=heater(wt,ext,fw,Tp,line,[],aH),Tt=ht.T;
  const ws=Math.min(ht.ws,wt),wsl=Math.min(lp.ws,wt-ws);s.Tsu=Tm;
  // shell inventories; the LP dump takes only what the shell holds
  // (the LP shell's vent takes the flash steam the condensate can't condense; it comes out of its drains)
  const wv=Math.min(lp.wv,Math.max(0,s.Mls/dt+wsl+wdh-nw.wd)),wdul=Math.max(0,Math.min(wdul0,s.Mls/dt+wsl+wdh-nw.wd-wv));
  s.Mhs+=(ws-wdh-wduh)*dt;s.Mls+=(wsl+wdh-nw.wd-wdul-wv)*dt;
  if(ht.ps>0){s.psh=ht.ps;s.Ths=Thf(ht.hd)}if(lp.ps>0){s.psl=lp.ps;s.Tls=Thf(lp.hd)}
  s.Th=Tt+(s.Th-Tt)*Math.exp(-dt/tau.h);
  // shaft and generator: the steam's work in the two turbines drives the shaft (LP lagged, through the
  // intercept valves); on the grid the generator turns it into electricity, off it the speed changes. The
  // windage heats the exhaust steam.
  const wx=wt-ws-wsl,hx0=wx>0?line(pc0):0,wk=wt>0?work(wt,hg,line,ws,wsl,hx0):{hp:0,lp:0};
  const tq=tgStep(tg,wk.hp,wk.lp,PGR,dt),Pgen=tq.Pe,hx=hx0+(wx>10?tq.Pw/wx:0);
  // reactor water cleanup reject: vessel water to the condenser (it flashes there)
  const wrw=Math.min(clamp(u.rw||0,0,1)*RWMAX,0.1*Math.max(0,d.Ml)/dt),hrw=hLiq(d.Tl,P);
  // condenser: exhaust steam, the heaters' high-level dumps and vent, the min-flow recirculation, bypass
  // steam and SJAE steam (both at the dome enthalpy) and the cleanup reject in, condensate down to the hotwell
  // (and the feed pump turbine's exhaust; the min-flow water leaves the feed pump with its heat)
  const hr=sat(Tp).hf,cd=condense(s.cd,[[wx,hx],[wduh,hdH],[wdul,hdL],[wv,sat(Thf(hdL)).hg],[nw.wr,hr],[wb,hg],[wsj,hg],[wrw,hrw],[wfd,hfd]],dt,{w:s.wcw,T:Tcwi},af);
  const hcst=sat(s.Tcst).hf,hw=hotwellMix({M:s.Mh,T:s.Thw},[[cd.wl,sat(cd.Tc).hf],[wmu,hcst],[-nw.wcp,0]],dt);
  {const c=hotwellMix({M:s.Mcst,T:s.Tcst},[[nw.wrj,sat(Tcp).hf],[-wmu-wcd-wcs,0]],dt);s.Mcst=c.M;s.Tcst=c.T}
  const mk=wmu-nw.wrj;
  s.Mh=hw.M;s.Thw=hw.T;
  // recirculation line break (event, s.lb m²) into the drywell; the drywell takes it, vents to the pool
  // (containment.ts). The break is in the recirculation suction line, below the core: once the downcomer has
  // drained to it, the water inside the shroud can only leave over the jet pump suction inlets (Z.JP, two-thirds of
  // the core height), the lower plenum and core being a U-tube behind the jet pumps. So water (downcomer water, at
  // its critical flow; at most half the downcomer's water in one step) leaves only while the level is above Z.JP,
  // and no more than what is above it; as the level comes within DZB of Z.JP, and below it, steam takes its place (its
  // critical flow, at the dome enthalpy), the drained downcomer's path. One level stands for both the downcomer
  // and the shroud (uniform area), so the downcomer's own water below Z.JP stays in the vessel. Water above Z.JP
  // also spills out by its weight whatever the pressures (within TSPL, at most what its head over the break at ZBK
  // pushes through the break's area), which is what holds the level at Z.JP against the injection.
  const fsb=s.lb>0?clamp((Z.JP+DZB-d.level)/DZB,0,1):0,wab=Math.max(0,d.level-Z.JP)*A*d.rl*(d.level>0?d.collapsed/d.level:0);
  const wsp=s.lb>0?Math.min(wab*(1-Math.exp(-dt/TSPL))/dt,s.lb*d.rl*Math.sqrt(2*9.81*Math.max(0,d.level-ZBK))):0;
  const wlb=Math.min(Math.max(breakFlow(s.lb,P,d.Tdc,dwP(s.dw)),wsp)*(1-fsb),0.5*Md/dt,wab/dt),hlb=wlb>0?hLiq(d.Tdc,P):0;
  const wbs=fsb>0?steamBreak(s.lb,P,rg,dwP(s.dw))*fsb:0;
  // flows at the start-of-step pressure: steam leaves at h″, feedwater joins the water, heat into the water
  // RCIC and HPCI steam line breaks: their steam leaves at the dome enthalpy, lost to the room
  const wso=wst+wsrv+vn.ws+ic.ws+hp.ws+ic.wb+hp.wb+wbs,mo=Math.min(wso*dt,0.5*s.M),fmo=Math.min(1,mo/(wso*dt||1));
  // vessel steel: heat from (or to) the water, losses to the drywell
  const st=steelStep(s.Ts,d.Tl,dt);s.Ts=st.Ts;
  const wbd=wbs*fmo,dws=dwStep(s.dw,wlb+wbd,wlb+wbd>0?(wlb*hlb+wbd*hg)/(wlb+wbd):0,s.pool,dt);
  // suppression pool: the SRV steam and the RCIC and HPCI turbines' exhaust condense in it; their min-flows
  // and RHR's min-flow and return line return to it, and their pool suctions draw from it
  const pl=poolStep(s.pool,[[wsrv*fmo,hg],[ic.ws*fmo,ic.hx],[ic.wm,hLiq(ic.Ti,PATM)],[ic.src==='pool'?-ic.wp:0,0],
    [hp.ws*fmo,hp.hx],[hp.wm,hLiq(hp.Ti,PATM)],[hp.src==='pool'?-hp.wp:0,0],
    [rh.wr,hLiq(rh.Tx,PATM)],[rh.wm,hLiq(rh.Th,PATM)],[rh.src==='pool'?-rh.wp:0,0],
    [cs.wm,hLiq(cs.Th,PATM)],[-cs.wp,0],
    [dws.wvs,dws.hvs],[dws.wl,dws.hl]],dt);s.pool={M:pl.M,T:pl.T};
  let M=s.M+(fw+wcd+wic+whp+whr+wci-wsd-wrw-wlb)*dt-mo,U=s.U+fw*dt*hfw+wcd*dt*hcd+wic*dt*hfic+whp*dt*hfhp+(whr*hfrh+wci*hci-wsd*hsd-wlb*hlb)*dt-wrw*dt*hrw-mo*hg+(Qw+Qrp+st.Qw)*dt,Mv=Math.max(0,s.Mv-mo);
  // subcooled core-region water condenses steam, relaxing towards saturation at the start-of-step steam
  // temperature (the downcomer's subcooling is carried into the core first)
  let mc=0;{const Ml=M-Mv,ue=Math.min(s.udc,uf),D=(Ml-Md)*uf-(U-Mv*ug-Md*ue);
    if(Mv>0&&D>0)mc=Math.min(D/(ug-uf)*(1-Math.exp(-dt/tau.c)),0.9*Mv);Mv-=mc}
  const e=solve({M,U,Mv,T0:d.T,Mdc:Md,udc:s.udc});
  if(!e){s.d={err:'range',P:0};s.t+=dt;return}
  s.udc=e.ue; // a downcomer above saturation has flashed
  // voids inside the level: the core and chimney voids from the core thermal-hydraulics, plus the
  // steam that flashing makes beyond what the core boils (a depressurisation flashes water throughout
  // the vessel: the downcomer and lower plenum too, and those bubbles have further to go), which rises
  // out with TAUF
  // (the core's steaming, with what its water flashes in the chimney as it rises out of the core's head (see voids), is taken as the larger of its start- and end-of-step values: after a scram it falls
  // within a step, while the vessel still boils off the stored heat, which is not flashing)
  const gen=(e.Mv-Mv-mc)/dt,g=Math.max(0,gen-Math.max(gc0,k.W*k.xd))*TAUF;
  s.Mfl=g+(s.Mfl-g)*Math.exp(-dt/TAUF);
  s.Mb=Math.min(sat(e.T).rg*voidVol(k)+s.Mfl,0.9*e.Mv);
  Object.assign(s,{M,U,Mv:e.Mv});s.t+=dt;
  // dome air: out through the vent (in, below atmospheric) and with the steam; the steam line's share goes
  // to the condenser shell's air, the SRVs' to the pool (lost)
  // an uncovered recirculation suction break is an open path between the dome and the drywell for gas: while the
  // drywell is above the vessel (cold injection condensing the steam) its gas flows back in, as air (its nitrogen
  // share; the drywell vapour coming back is left out), at most what evens the two out within two steps; while
  // steam leaves through the break the dome air goes with it, in the dome's proportion
  let wba=0;
  if(fsb>0){const dw=s.dw,Pd=dwP(dw),Vv=Math.max(1e-6,V-d.Vl);
    if(Pd>P){const mg=dw.Ma+dw.Mv,ya=mg>0?dw.Ma/mg:0;wba=Math.min(s.lb*fsb*Math.sqrt(2*mg/VDW*(Pd-P))*ya,0.5*(Pd-P)*Vv/(RAIR*d.T)/dt,0.5*dw.Ma/dt)}
    else if(Ma0>0&&wbs>0)wba=-Math.min(wbs*fmo*Ma0/Vv/rg,0.5*Ma0/dt);
    dw.Ma-=wba*dt}
  if(Ma0>0||vn.wa<0||wba>0){s.Ma=Math.max(0,Ma0-(vn.wa+wam-wba)*dt);if(s.Ma<1e-3)s.Ma=0;s.cd.Ma+=wam*dt*(wst>0?(wst-sl.wbk)/(wst+wsrv):0)}
  s.d=derive(s,e);
  s.f={Q,fw,Tfw,hfw,hg,wst,wsrv,nsrv,open,spr:s.spr.slice(),gen,cond:mc/dt,
    ms:s.ms.slice(),sv:s.sv,cv:s.cv,bp:s.bp,Pl:sl.Pl,wt,wb,
    n,fv:s.fv,sfv:s.sfv,wsu:nw.wsu,ext,Tt,pe:ht.pe,ps:ht.ps,ws,Pd,ret:cd.wl,Tret:cd.Tc,mk,Mh:s.Mh,hw:s.Mh/HWM,Thw:s.Thw,
    Pc:cd.Pc,Tc:cd.Tc,wc:cd.wc,Qc:cd.Q,Tcw:cd.Tout,wcw:s.wcw,Pgen,wx,hx,...tbF(line.ps,tg,tq,wk),
    Tcwi,cwp,cwv,pa:cd.pa,ya:cd.ya,Ma:s.cd.Ma,wsj,sj,vp,vb:s.vb,sjc:fsj*sjCap(Pm,pc0),vpc:vp?vpCap(pc0):0,
    wlk:af.wlk,wrad:af.wrad,wvb:af.wvb,wain:af.wi,waout:cd.wout,Vsj:af.Vsj,Vvp:af.Vvp,
    Ts:s.Ts,Qs:st.Qw,Ql:st.Ql,Tp:pl.T,Mp:pl.M,Lp:poolLevel(pl.M),lin:toIn(s.d.level),wrw,hrw,trip:pr,
    exl,pel:lp.pe,psl:lp.ps,wsl,Tlp:lp.T,Ps:nw.Ps,Pcd:nw.Pcd,wp:nw.wp,wr:nw.wr,wcp:nw.wcp,xr:s.xr,cp,fp,fpt:s.fpt,npsh:nw.A,phi:nw.phi,cav:nw.cav,
    Tm,wdh,wd:nw.wd,wduh,wdul,wv,LH:s.Mhs/MHS,LL:s.Mls/MLS,aH,aL,xdh:s.xdh,xdl:s.xdl,hdp,hdvf:!!s.fail.hdv,
    wmu,wrj:nw.wrj,xmu:s.xmu,xrj:s.xrj,Mcst:s.Mcst,cst:s.Mcst/CSTM,Tcst:s.Tcst,crd,wcd,hv:!!hv,whva:vn.wa,whvs:vn.ws,wam,wba,
    Qrp,Pfp,Pcp,Pdp,Pcrd,dTfp,dTcp,dTdp,dTcd,Thi:Tp,wfd,hfd,fsl,...coreR(k,rc),ic,hp,rh,cs,hu:hu.f,Qw,ads,
    dw:{P:dws.P,Pw:dws.Pw,T:dws.T,Ts:dws.Ts,wv:dws.wv,wvs:dws.wvs,wvb:dws.wvb,wl:dws.wl,Q:dws.Q},wlb,wbs,wbk:sl.wbk};
};
// scram from heat q (W; default the last applied net heat, taken as core power; none if not positive);
// a second scram keeps the first; reset hands the heat back to the command
const scram=(s:State,q=s.f.Q)=>{if(!s.scram)s.scram={t:s.t,P0:Math.max(0,q)}};
// Protection signals from the plant state at the start of a step: dome pressure, level in inches above
// instrument zero, APRM (the fission power as a fraction of its rated value), MSIV and stop
// valve positions, turbine first-stage pressure (fraction of rated), shaft speed, the power–load unbalance,
// header and condenser pressures, main steam line flow fraction, RCIC and HPCI pumps turning with no suction,
// CST fraction full, pool level, RCIC and HPCI overspeed trips acting, their steam line flows (of rated steam)
const rpsSignals=(s:State):Signals=>({P:s.d.P,lin:toIn((s.d as VDerived).level),aprm:s.core?s.core.n*(1+DSUM)/QR:Math.max(0,s.f.Q)/QR,ms:Math.min(...s.ms),sv:s.sv,
  fsp:(s.f.p1||0)/P1R,spd:s.tg?s.tg.w:0,plu:!!(s.tg&&s.tg.plu),Pl:s.Pl,Pc:s.f.Pc,wst:(s.f.wst||0)/WR,ics:!!(s.f.ic&&s.f.ic.n>0.05&&!s.f.ic.src),
  hps:!!(s.f.hp&&s.f.hp.n>0.05&&!s.f.hp.src),icot:!!s.f.ic?.ot,hpot:!!s.f.hp?.ot,icw:(s.f.ic?.wl||0)/RCIC.WS,hpw:(s.f.hp?.wl||0)/HPCI.WS,cst:s.Mcst/CSTM,Lp:poolLevel(s.pool.M),Pdw:s.dw?dwP(s.dw):undefined});
// reset: the protection resets every trip whose signal has cleared; the scram resets once no scram trip is
// left in, and the heat goes back to the command
const reset=(s:State)=>{rpsReset(s.rps,rpsSignals(s),s.t);if(!groups(s.rps).scram)s.scram=null};
// the reactor mode switch (Shutdown scrams)
const setMode=(s:State,m:string)=>{rpsMode(s.rps,m,s.t);const pr=rpsCheck(s.rps,rpsSignals(s),s.t);if(pr.scram&&!s.scram)scram(s,s.f.Q)};
// the operator's generator breaker switch: close (with the sync check) or open (a load rejection at power);
// returns '' or why it did not close ('sync', 'lock')
const breaker=(s:State,close:boolean)=>tgBreaker(s.tg,close,text=>s.rps.log.push({t:s.t,text}));
// the operator's RCIC valve switches (rcic.ts): k 'i1' | 'i2' (inboard, outboard isolation) | 'ss' (steam supply) |
// 'inj' | 'cst' | 'pool'; the protection may hold a valve shut against it
const rcicSwitch=(s:State,k:SwKey,open:boolean)=>icSwitch(s.ic,k,open);
// the operator's HPCI valve switches, the same keys
const hpciSwitch=(s:State,k:SwKey,open:boolean)=>icSwitch(s.hp,k,open);
// the operator's RHR switches (rhr.ts): k 'pmp' (pump) | 'swp' (service water pump) | 'pool' | 'sdc' (shutdown
// cooling suction) | 'inj' | 'ret' (return to the pool); the protection may hold a valve against it
const rhrSwitch=(s:State,k:RhKey,on:boolean)=>rhSwitch(s.rh,k,on);
// the operator's core spray switches (cs.ts): k 'pmp' (pump) | 'pool' (suction) | 'inj' (injection)
const csSwitch=(s:State,k:CsKey,on:boolean)=>csSw(s.cs,k,on);
// the operator's ADS controls (ads.ts): the inhibit switch, and the reset (clears the seal-ins and restarts the
// timers if the signals are still in); both logged
const adsInhibitSw=(s:State,on:boolean)=>{if(s.ads.inh!==!!on)s.rps.log.push({t:s.t,text:on?'ADS inhibited':'ADS inhibit off'});adsInhibit(s.ads,on)};
const adsResetSw=(s:State)=>{adsReset(s.ads);s.rps.log.push({t:s.t,text:'ADS reset'})};
// the operator's scram button: logged with the protection's events
const manualScram=(s:State,q?:number)=>{if(!s.scram)s.rps.log.push({t:s.t,text:'Manual scram'});scram(s,q)};
// equipment failures (events): fail(s, 'hdv', true) fails the HP heater drain valve shut (its actuator
// lost: it closes at once and ignores its demand); 'icg' / 'hpg' the RCIC / HPCI governor valve fails wide
// open; 'icb' / 'hpb' a break of the RCIC / HPCI steam line outside containment (rcic.ts); 'msb' a main steam
// line break outside containment (steam.ts); false repairs it
const fail=(s:State,k:string,on=true)=>{s.fail[k]=!!on};
// loss-of-coolant accident (event): a break of area A m² (0 repairs it) in the recirculation suction line, inside the
// drywell; the page offers the sizes LOCA
const loca=(s:State,A:number)=>{s.lb=Math.max(0,A||0)};
// why the model must stop, or '' while the state is valid
const fault=(s:State)=>{
  const d=s.d;
  // a prompt-critical excursion first: it is what throws the vessel out of range within the step
  if(s.core&&s.core.pc)return 'prompt';
  if(d.err)return 'range';
  if(s.f.hu&&s.f.hu.pct>TCL)return 'clad';
  if(d.level<ZDRY)return 'dry';
  if(d.level>=Z.MSL)return 'flooded';
  if(d.P>21.5e6)return 'critical';
  if(s.Mh>HWM)return 'hotwell';
  if(s.Mcst>CSTM)return 'cst';
  if(s.f.Pc>PCMAX)return 'condenser';
  if(s.pool.T>TPMAX)return 'pool';
  if(s.dw&&dwP(s.dw)>1e6)return 'containment';
  return '';
};
// Critical again where the plant is: the core re-initialised steady at its present heat, core flow and inlet
// subcooling, with the rods along the withdrawal sequence that make it critical there (precursors, decay heat and
// fuel at equilibrium). For a scenario start: run the plant first with the heat held (u.heat, the core standing
// still) so the feed train, condenser and controllers settle, then call this so the core starts steady with them.
const recritical=(s:State)=>{const k=s.core,d=s.d as VDerived,T=d.T,P=d.P,Q=k.q,W=k.W,dh=k.dh;
  const v=voids(Q,W,dh,P,undefined,d.level),c=coreInit(Q,T,T-dh/cpL(T),v,null);c.W=W;c.dh=dh;s.core=c;
  s.f={...s.f,...coreR(c,s.rc)}};
// Settle a scenario start: run the plant for sec seconds (steps of dt) under the command cmd(s, dt) gives (the
// controllers) with the core's heat held where it is, then make the core critical there (recritical) and start the
// clock at 0. The feed train, condenser, hotwell and level start where they would settle, not where init's
// heat balance put them (at low power the condenser and hotwell run colder than its rated figures).
const settle=(s:State,cmd:(s:State,dt:number)=>Command,sec:number,dt=2)=>{const Q=s.f.Pth;
  for(let i=0;i<Math.round(sec/dt);i++){step(s,{...cmd(s,dt),heat:Q},dt);if(fault(s))return}
  recritical(s);s.t=0};
// the condensate pump suction pressure the page reads for the shutoff-head message
const PC=PCD;
const API=25;
export type {State,Readings,InitOpts,Command,DwF,CsF,HeatupF};
export {VDW,VWW,ZSUB,PDES,dwP,wwP,breakFlow,gSat,LOCA,loca,KBK,mslbFlow};
export {ADSV,ADS_TI,ADS_TB,ADS_PCS,ADS_PLP,adsInhibitSw as adsInhibit,adsResetSw as adsReset};
export {WIC,NRIC,rcicSwitch,WHP,hpciSwitch,WRH,PERM,SDP,UAX,WSW,rhrSwitch,WCS,csSwitch,TCL};
const NHP=HPCI.NR;
export {NHP};
export {CST,UAS,UAL,TDW,INCH,IZ,LV,toIn,fromIn,TAUF,MPOOL,APOOL,TP0,TSW,TPMAX,PLIM,poolLevel};
export {UA0,RA,PATM,WLK,WRAD,VSJ,WSJ,VVP,WVB,PA0,PSB0,PSB1,PSJ0,PSJ1,PVP0,PVP1,pAir,yAir,blanket,sjSteam,sjCap,vpCap,cwTarget,TAUCW,motiveP};
export {PEL,KXL,TLPD,HC0,HF0,KCP,KPOL,KLP,KFP,ZS,HWD,NPR,PLO,TLO,WMINF as WMIN,KR,RRATE,network,shutoff,heaterL,train,suction,cpFlow,
  THPI,HDP0,KDPP,KDVL,KDVH,KDDH,KDDL,WSD,WSLD,WDD,VHS,VLS,LFL,LDU,XD0,MHS,MLS,DRATE,DPD,tubes,dumpX,dpFlow,fail,
  CSTM,HCST,CRATE,KMU,KRJ,muFlow,rjBack};
export {RAIR,KHV,vent};
export {QRP,WFD,TMD,CPP,FPP,DPP,ECP,EFP,EDP,fpSteam,ERP,RCP,rpHeat,rpHeatAt,PC0,EMAX,DTMAX,ETAT,KFX,pump,shaft,beta,rise,fptDrop,fptCap,CRDP,
  API,V,H,A,Z,QR,PR,TFR,SRV,NV,PB,BD,TAU,H0,KPU,KLN,KV,RSU,FRATE,NRATE,HWM,MKMAX,TMK,THW,PC,PCD,TTD,WR,PE,KXT,
  ETAG,VC,WCW,TCW,CPW,UA,PCMAX,expansion,condense,condSteady,breaker,
  turbineLine,stagePs,work,P1R,PXR,PLIR,ETAH,ETAL,NR,HIN,PW0F,TRH,IVRATE,PLU,SYNC,TRP,TK,PGR,lineAt,
  WTR,fwFlow,fwValve,heater,heaterT,heatBalance,subF,wSRV,decayFrac,init,step,scram,reset,fault,rpsSignals,setMode,manualScram,recritical,settle,SP,MODES,TRIPS,GROUP,inHgVac,rpsActive,RWMAX,
  DPL,PL0,VWO,KT,BPF,KB,fcv,fcvInv,MSRATE,SVCLOSE,SVOPEN,CVRATE,BPRATE,steamLine,cvPos,
  NZ,STGT,GZ,RATED,steady,localFb,peak,fuelT,TREF,QC,WCR,BETA,LAMBDA,SRC,AV,AD,AM,MCF,RF,NG,NPOS,NOTCH,NROD,rodStep,GW,XRATED,RODRATE,TSD,VSC,TSCRAM,WCRD,DSUM,DL,DF,VCH,AF,LC,VDC,voids,voidVol,cov,rodR,seq,rodsFor,WDR,HPR,HS,KPP,MGRATE,NMIN,TCD};
