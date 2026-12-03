// BWR automatic depressurisation system (ADS): the logic that opens a set of the safety/relief valves to blow the
// vessel down to the suppression pool when the level is low and the high-pressure injection has not held it, so
// that the low-pressure pumps (LPCI, core spray) can inject. Pure functions, no DOM. An ES module; imports the
// system modules for their constants. sim.ts runs it inside step(), after the low-pressure pumps and before the
// SRVs; like the protection (rps.ts) it is part of the plant, with no M/A. See docs/bwr.md, "ADS".
//
// Reference plant Peach Bottom 2/3 (docs/design-basis.md). Its UFSAR (ch. 6.4.2, Table 6.3.1) gives five of the
// SRVs as ADS valves (800,000 lb/h each), opened on coincident reactor low water level, high drywell pressure and
// the discharge pressure of a low-pressure ECCS pump (LPCI or core spray), after a time delay; the drywell signal
// is bypassed an extended time after the low level signal. Its timer values and pump permissives are not in the
// public UFSAR, so the generic BWR/4 values are used (standard technical specifications, NUREG-1433 Table
// 3.3.5.1-1 as in TSTF-592): initiation timer 120 s, low water level actuation timer (the drywell bypass) 13 min,
// core spray discharge pressure 137 psig, LPCI 112 psig. The logic (BWR/4 STS bases B 3.3.5.1): low-low-low level
// L1, confirmed by low level L3, and high drywell pressure (or the bypass timer timed out) start the initiation
// timer; when it times out and a low-pressure pump's discharge pressure is up, all the ADS valves open. The drywell
// signal, the bypass timer and the initiation are each sealed in until the operator resets the logic; the pump
// permissive is not (Peach Bottom: stopping the pumps closes the valves). Resetting with the signals still in
// restarts the timer (how the operator delays a blowdown); the inhibit switch blocks it altogether.
//
// One logic channel (the plant has two trip systems, each opening all the valves); no manual initiation push
// buttons (the operator opens the same valves with their own switches).
import {psig} from './steam.ts';
// the ADS valves (indices into steam.ts SRV): five of the eleven, the four at 1100 psig and one at 1110
const ADSV=Object.freeze([4,5,6,7,8]);
// timers (s): initiation TI, low water level actuation (drywell bypass) TB; pump discharge permissives (Pa abs)
const TI=120,TB=13*60,PCS=psig(137),PLP=psig(112);
// ADS state: inh the inhibit switch; dw the drywell signal sealed in; ti initiation timer (s, null: not timing);
// tb the bypass timer (s, null: not timing); by the bypass sealed in; on the initiation sealed in (timed out)
type Ads={inh:boolean,dw:boolean,ti:number|null,tb:number|null,by:boolean,on:boolean};
// readings (s.f.ads): l1, l3 the level signals, dw the drywell signal (sealed), by the bypass, perm a low-pressure
// pump's discharge pressure up, ti and tb the timers' remaining time (s, null: not timing), on initiated,
// open the valves held open by ADS, inh the inhibit switch
type AdsF={l1:boolean,l3:boolean,dw:boolean,by:boolean,perm:boolean,ti:number|null,tb:number|null,on:boolean,open:boolean,inh:boolean};
const adsInit=():Ads=>({inh:false,dw:false,ti:null,tb:null,by:false,on:false});
// one step: signals lin (level, in), L1, L3 their setpoints, dwh the drywell above its high setpoint, pcs, plp the
// core spray and LPCI pump discharge pressures (Pa abs); log(text) records an event. Returns the readings.
const adsStep=(a:Ads,g:{lin:number,L1:number,L3:number,dwh:boolean,pcs:number,plp:number},dt:number,log:(t:string)=>void):AdsF=>{
  const l1=g.lin<g.L1,l3=g.lin<g.L3,perm=g.pcs>PCS||g.plp>PLP;
  if(g.dwh&&!a.dw)a.dw=true;
  // the bypass timer runs while L1 is in; it resets if L1 clears before it times out
  if(!a.by){if(l1){a.tb=(a.tb??0)+dt;if(a.tb>=TB){a.by=true;a.tb=null;log('ADS drywell pressure bypass timed out')}}else a.tb=null}
  const ready=l1&&l3&&(a.dw||a.by)&&!a.inh;
  if(!a.on){
    if(ready){if(a.ti==null)log('ADS initiation timer started');a.ti=(a.ti??0)+dt;if(a.ti>=TI){a.on=true;a.ti=null;log('ADS initiation timed out')}}
    else a.ti=null}
  const open=a.on&&!a.inh&&perm;
  return {l1,l3,dw:a.dw,by:a.by,perm,ti:a.ti==null?null:Math.max(0,TI-a.ti),tb:a.tb==null?null:Math.max(0,TB-a.tb),on:a.on,open,inh:a.inh};
};
// the operator's reset: clears the seal-ins and both timers; signals still present seal in again and restart
// the timers on the next step
const adsReset=(a:Ads)=>{a.dw=false;a.by=false;a.on=false;a.ti=null;a.tb=null};
// the operator's inhibit switch: while inhibited the timer does not run and the valves are not opened by ADS
const adsInhibit=(a:Ads,on:boolean)=>{a.inh=!!on;if(a.inh)a.ti=null};
const adsReadings=(a:Ads):AdsF=>({l1:false,l3:false,dw:a.dw,by:a.by,perm:false,ti:null,tb:null,on:a.on,open:false,inh:a.inh});
export type {Ads,AdsF};
export {ADSV,TI as ADS_TI,TB as ADS_TB,PCS as ADS_PCS,PLP as ADS_PLP,adsInit,adsStep,adsReset,adsInhibit,adsReadings};
