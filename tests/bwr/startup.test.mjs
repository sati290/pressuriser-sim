// BWR end to end, with protection on: cold shutdown (40 °C, vented) → startup → rated power → steady
// operation → scram. A scripted operator works the page's controls from the cold shutdown scenario's
// line-up (index.html, scCold) the way the page's "Things to try" describes, with checks at each stage.
// LOG=1 node --test tests/bwr/startup.test.mjs prints the operator's log and the protection event log; DT=0.5
// (or 1) runs it at a smaller time step than the default 2 s (the page's step at 1000×).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../../src/common.ts';
import * as B from '../../src/bwr/sim.ts';
import * as K from '../../src/bwr/control.ts';

describe('bwr: startup', () => {
  const DT = +(process.env.DT || 2), C = T => T - 273.15, MW = 1e6, QR = 3293e6, H = 3600;
  const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);
  // level instrument setpoints in m above the vessel bottom (src/bwr/vessel.ts: inches above instrument zero)
  const lvl = B.fromIn, L3 = lvl(B.LV.L3), L2 = lvl(B.LV.L2), L8 = lvl(B.LV.L8);

  // the cold shutdown scenario: every pump stopped, every actuator in M and shut, in the controller's units
  // (pset, dpset in Pa)
  const coldStart = () => {
    const s = B.init({ air: true, Tl: 40, L: 14.0, q: 0, rods: [0, 0, 0, 0], rp: false, mg: 0, ms: 0, sv: 0, vac: false, mode: 'shutdown' });
    s.xdh = s.xdl = s.wcw = 0;
    const c = { rods: [0, 0, 0, 0], crd: false, rp: false, mg: 20, n: 0, fv: 0, sfv: 0, fwe: 1, ext: 0, exl: 0, rv: 0, hdv: 0, ldv: 0, mu: 0, rj: 0, rw: 0,
      cv: 0, bp: 0, ms1: false, ms2: false, sv: false, srv: [], pset: 7e6, lset: 14.0, dpset: 2.2e6, ll: 105, mw: 1200, nset: 1800,
      cp: false, fp: false, hdp: false, cwp: false, cwv: 0, tcw: 20, sj: false, vp: false, vb: false, hv: true,
      auto: { mg: false, n: false, fv: false, sfv: false, rv: false, hdv: false, ldv: false, mu: false, rj: false, rw: false, cv: false, bp: false } };
    c.wset = Math.round(s.f.Wc / K.WCR * 100);
    return { s, c, k: K.init(c, s) };
  };

  // the operator's rod moves, one rod a notch at a time, as on a real rod select panel (each group is NROD
  // rods; one rod's notch moves the group NOTCH/NROD positions): out on the first group not yet fully out
  // (1 → 4), in on the last of groups 3 and 4 not fully in.
  const STEP = B.NOTCH / B.NROD;
  const pull = c => { const g = c.rods.findIndex(x => x < B.NPOS); if (g >= 0) c.rods[g] = Math.min(B.NPOS, c.rods[g] + STEP); };
  const insert = c => { for (let g = B.NG - 1; g >= 2; g--) if (c.rods[g] > 0) { c.rods[g] = Math.max(0, c.rods[g] - STEP); return; } };

  test('cold, vented → startup → rated power → steady operation → scram, with protection on', () => {
    const { s, c, k } = coldStart(), log = [], ev = {}, hist = [];
    let t = 0, last = 0;
    const stat = () => ({ h: (t / H).toFixed(2), T: C(s.d.Tl).toFixed(1), P: (s.d.P / 1e6).toFixed(3), L: s.d.level.toFixed(2), Q: (s.f.Pth / MW).toFixed(1),
      rods: c.rods.join(','), mode: s.rps.mode, scram: !!s.scram, air: s.Ma.toFixed(1), Pc: (s.f.Pc / 1e3).toFixed(1), steam: s.f.wst.toFixed(0),
      byp: s.f.wb.toFixed(0), feed: s.f.fw.toFixed(0), su: (s.f.wsu || 0).toFixed(0), rej: (s.f.wrw || 0).toFixed(1), rpm: (s.tg.w * 1800).toFixed(0),
      MWe: (s.f.Pgen / MW).toFixed(0), flow: (s.f.Wc / K.WCR * 100).toFixed(0), Tfw: C(s.f.Tfw).toFixed(0) });
    const mark = n => { ev[n] = t; log.push(n + ' ' + JSON.stringify(stat())); };
    const step = (n, dt = DT, each) => {
      for (let i = 0; i < Math.round(n / dt); i++) {
        B.step(s, K.update(k, s, c, dt), dt); t += dt; if (each) each();
        const f = B.fault(s); if (f) throw new Error(`model fault '${f}' at ${JSON.stringify(stat())}`);
      }
      if (t - last >= 1800) { last = t; log.push(JSON.stringify(stat())); }
    };
    const noScram = what => assert.equal(s.scram, null, `${what}: no scram (${s.rps.log.slice(-3).map(e => e.text).join('; ')})`);
    // the operator's period: the fission power's e-folding time since the last look
    let nf0 = s.f.nf, tn = 0;
    const period = () => { const r = Math.log(s.f.nf / nf0), dt = t - tn; nf0 = s.f.nf; tn = t; return r > 1e-6 ? dt / r : Infinity; };
    // rods on power, at each look (every 10 or 30 s): a step in on a power over hi or a period under 20 s; a step
    // out, at most one per every seconds, while the power is under lo and not rising faster than a period of
    // slow seconds. The first look after a pull (the prompt jump) is not judged.
    let tp = -1e9, minPer = Infinity;
    const rods = (lo, hi = lo, every = 120, slow = 300) => {
      const p = period(); if (t - tp <= 10) return; minPer = Math.min(minPer, p);
      if (p < 20 || s.f.Pth > hi) insert(c); else if (s.f.Pth < lo && p > slow && t - tp >= every) { pull(c); tp = t; }
    };
    const max = { Q: 0, rate: 0, L: 0 }, min = { L: Infinity };
    const track = () => { max.L = Math.max(max.L, s.d.level); min.L = Math.min(min.L, s.d.level); };

    try {
      // 1. cold shutdown: the mode switch in Shutdown holds a scram; the dome is air at atmospheric pressure
      step(60);
      assert.ok(s.scram && s.rps.lat.mode, 'scram held in Shutdown');
      near(s.d.P, B.PATM, 100, 'vented to atmosphere'); near(C(s.d.Tl), 40, 0.1, 'cold');
      const air0 = s.Ma; assert.ok(air0 > 150, `air in the dome: ${air0} kg`);
      // line-up: the CRD pump (the cleanup reject in A takes its flow back out), the recirculation pump's breaker
      // (the MG set to its 20 % minimum), the circulating water, the condensate pump and the feed and drain
      // controllers in A as in the Startup scenario (feed pump and drain pump on, startup feed valve in A),
      // the vacuum pump
      c.crd = true; c.auto.rw = true; c.rp = true; c.cwp = true; c.cwv = 100; c.cp = c.fp = c.hdp = true; c.vp = true;
      Object.assign(c.auto, { n: true, sfv: true, rv: true, hdv: true, ldv: true, mu: true, rj: true, cv: true, bp: true });
      step(300);
      assert.ok(s.f.wcd > 3 && s.f.Wc > 0.15 * K.WCR, `CRD flow ${s.f.wcd} kg/s, core flow ${s.f.Wc / K.WCR}`);
      near(s.d.P, B.PATM, 100, 'still vented');
      // mode switch to Startup, reset; groups 1 and 2 fully out: still subcritical
      B.setMode(s, 'startup'); B.reset(s); assert.equal(s.scram, null, 'reset in Startup');
      // (8 rods each, a rod notch per 4 s: about 13 min a group)
      c.rods = [48, 48, 0, 0];
      while (s.core.x[1] < 1) { step(60); assert.ok(t < H, 'groups 1 and 2 out within the hour'); }
      assert.deepEqual(s.core.x.slice(0, 2), [1, 1], 'groups 1 and 2 out'); assert.ok(s.f.rho < 0, 'subcritical');

      // 2. approach to critical: group 3 a step at a time, waiting 2 min after each for the prompt jump and the
      // source multiplication to settle, until the power rises on a steady period past 100 kW
      for (;;) {
        if (period() > 300) pull(c);
        step(60); period(); step(30); if (s.f.nf > 1e5) break; assert.ok(t < 2 * H, 'critical within two hours');
      }
      mark('critical');
      assert.ok(c.rods[2] >= 4 && c.rods[2] <= 14, `cold, critical near group 3 at 08: ${c.rods[2]}`);
      noScram('approach to critical');

      // 3. heat-up on the rods: every 10 s the operator moves the rods to keep the power within 0.7–1.5 times a
      // target, and every 15 min trims the target for about 40 °C/h over the last hour (the limit is 55 °C, 100 °F,
      // in any hour); the vent shut once steam blows from it, then the MSIVs open (the bypass waits for 7 MPa),
      // the air ejector on once there is steam to drive it, the vacuum pump off once the ejector has the vacuum
      let Q = 25 * MW, n = 0;
      while (s.d.P < 6.95e6) {
        step(10, DT, track); n++; hist.push([t, s.d.Tl]);
        const a = hist.find(h => h[0] >= t - H), rate = (s.d.Tl - a[1]) / (t - a[0]) * H;
        max.Q = Math.max(max.Q, s.f.Pth); if (t - ev.critical > H) max.rate = Math.max(max.rate, rate);
        if (n % 90 === 0 && t - ev.critical > H) Q = clamp(Q * (rate > 45 ? 0.9 : rate < 35 ? 1.1 : 1), 10 * MW, 50 * MW);
        rods(0.7 * Q, 1.5 * Q);
        if (c.hv && s.f.whvs > 0.05 && s.d.Tl > 368.15) { c.hv = false; mark('vent shut'); ev.air = s.Ma; ev.Tv = s.d.Tl; }
        if (!c.hv && !c.ms1 && s.d.P > 0.2e6) { c.ms1 = c.ms2 = true; mark('MSIVs open'); }
        if (!c.sj && c.ms1 && s.d.P > 1.0e6) { c.sj = true; mark('air ejector on'); }
        if (c.sj && c.vp && s.f.Pc < 15e3) { c.vp = false; mark('vacuum pump off'); }
        noScram('heat-up'); assert.ok(t < 12 * H, 'heat-up within 12 h');
      }
      mark('rated pressure');
      log.push(`heat-up: max rate ${max.rate.toFixed(1)} °C/h, max power ${(max.Q / MW).toFixed(0)} MW, shortest period ${minPer.toFixed(0)} s, level ${min.L.toFixed(2)}–${max.L.toFixed(2)} m`);
      assert.ok(ev.Tv > 353 && ev.Tv < 374, `vent shut near 100 °C: ${C(ev.Tv)}`);
      assert.ok(ev.air < 0.5 * air0, `most of the air out through the vent: ${ev.air} of ${air0} kg`);
      assert.ok(s.Ma < 1, `the rest carried out through the steam lines: ${s.Ma} kg`);
      assert.ok(!c.vp && s.f.Pc < 10e3, `the air ejector holds the vacuum: ${s.f.Pc} Pa`);
      const hu = (t - ev.critical) / H;
      assert.ok(hu > (286 - 40) / 55 && hu < 9, `heat-up ${hu.toFixed(1)} h at under 55 °C/h`);
      assert.ok(max.rate < 55, `heat-up rate within the 55 °C/h limit: ${max.rate}`);
      assert.ok(max.Q < 0.05 * QR, `heat-up power: ${max.Q / MW} MW`);
      assert.ok(minPer > 30, `period never under 30 s: ${minPer}`);
      assert.ok(min.L > L3 && max.L < L8, `level between L3 and L8: ${min.L}–${max.L}`);

      // 4. at 7 MPa on the bypass: the level setpoint to normal, then about 5 % power on the rods
      c.lset = 14.3; step(600); nf0 = s.f.nf;
      while (s.f.Pth < 0.045 * QR) { rods(0.05 * QR, 0.05 * QR, 30, 150); step(30); assert.ok(t - ev['rated pressure'] < 2 * H, '5 % within 2 h'); }
      mark('5 % on the bypass'); noScram('5 % on the bypass');
      near(s.d.P, 7e6, 0.03e6, 'the bypass holds 7 MPa'); assert.ok(s.f.wb > 30, `steam through the bypass: ${s.f.wb} kg/s`);
      assert.ok(s.f.wsu > 20 && s.fv === 0, `the startup feed valve feeds: ${s.f.wsu} kg/s`);
      // turbine roll: reset the low-vacuum turbine trip, open the stop valve; the governor takes it to 1800 rpm
      B.reset(s); c.sv = true;
      while (s.tg.w < 0.995) { rods(0.05 * QR, 0.06 * QR, 30, 150); step(30); assert.ok(t - ev['5 % on the bypass'] < 600, `at speed within 10 min: ${JSON.stringify(stat())}`); }
      mark('at speed'); noScram('turbine roll');
      assert.ok((t - ev['5 % on the bypass']) / 60 < 8, 'rolled in about 3½ min');
      // breaker onto the grid; mode switch to Run; extraction steam to the heaters
      assert.equal(B.breaker(s, true), '', 'breaker closes at speed');
      B.setMode(s, 'run'); c.ext = c.exl = 100;
      for (let i = 0; i < 10; i++) { rods(0.05 * QR, 0.07 * QR, 30, 150); step(30); }
      mark('on the grid'); noScram('on the grid');
      assert.ok(s.f.Pgen > 0 && s.f.wb < 1, `the turbine took the bypass steam: ${s.f.Pgen / MW} MWe`);

      // 5. power ascension: rods to about 12 %; feed onto the main valve (single-element), the startup valve shut
      while (s.f.Pth < 0.12 * QR) { rods(0.13 * QR, 0.13 * QR, 30, 150); step(30); assert.ok(t - ev['on the grid'] < 2 * H, '12 % within 2 h'); }
      mark('12 %'); noScram('12 %');
      c.auto.fv = true; step(120);
      c.auto.sfv = false; c.sfv = s.sfv * 100;
      while (c.sfv > 0) { c.sfv = Math.max(0, c.sfv - 2); step(10); }
      mark('startup valve shut'); noScram('feed transfer');
      near(s.f.fw, s.f.wst, 0.15 * s.f.wst, 'the main feed valve passes the feed');
      // rest of the rods out, then the core flow on the MG set to 100 % at 1 %/min; three-element above 25 %
      c.auto.mg = true; c.wset = Math.round(s.f.Wc / K.WCR * 100);
      while (c.rods[3] < B.NPOS || c.wset < 100) {
        if (c.rods[3] < B.NPOS) rods(1.05 * QR, 1.05 * QR, 30, 150); else c.wset = Math.min(100, c.wset + 0.5);
        if (c.fwe === 1 && s.f.Pth > 0.25 * QR) { c.fwe = 3; mark('three-element'); }
        step(30, DT, track); noScram('power ascension'); assert.ok(t < 20 * H, 'power ascension');
      }
      mark('rods out, 100 % flow');

      // 6. steady operation: settle for half an hour, then an hour that has to be steady
      step(1800); noScram('settling at rated');
      const P = { lo: Infinity, hi: 0 }, L = { lo: Infinity, hi: 0 };
      step(H, DT, () => { P.lo = Math.min(P.lo, s.f.Pth); P.hi = Math.max(P.hi, s.f.Pth); L.lo = Math.min(L.lo, s.d.level); L.hi = Math.max(L.hi, s.d.level); });
      mark('an hour at rated'); noScram('rated');
      near(s.f.Pth / QR, 1, 0.01, 'rated power'); assert.ok(P.hi - P.lo < 0.005 * QR, `steady: ${P.lo / MW}–${P.hi / MW} MW`);
      near(s.d.P, 7e6, 0.01e6, 'pressure'); assert.ok(L.lo > 14.25 && L.hi < 14.35, `level ${L.lo}–${L.hi}`);
      near(C(s.f.Tfw), 216, 2, 'feed heated'); assert.ok(s.f.Pgen > 1080 * MW && s.f.Pgen < 1130 * MW, `output ${s.f.Pgen / MW} MWe`);
      assert.ok(s.f.wb < 1 && !s.f.wsrv, 'no bypass or SRV steam');
      // nothing tripped on the way up: the only entries after the reset are operator actions
      const trips = s.rps.log.filter(e => e.t > 60 && /→/.test(e.text)); assert.deepEqual(trips, [], 'no protective action on the way up');

      // 7. scram: rods in within 3 s, the power to decay heat; the turbine stays on the grid until reverse power
      // trips the generator; the bypass holds the pressure, the level drops past L3 and the feed brings it back
      const ts = t; B.manualScram(s); c.rods = [0, 0, 0, 0];
      let Pmax = 0, Lmin = Infinity, Lmax = 0, x10;
      const watch = () => { Pmax = Math.max(Pmax, s.d.P); Lmin = Math.min(Lmin, s.d.level); Lmax = Math.max(Lmax, s.d.level); if (!x10 && t - ts >= 10) x10 = s.f.Pth; };
      step(3.5, 0.25, watch); assert.deepEqual(s.core.x, [0, 0, 0, 0], 'all rods in within 3.5 s');
      step(60 - 3.5, 0.25, watch); step(840, DT, watch);
      mark('15 min after the scram');
      log.push(`scram: ${(x10 / MW).toFixed(0)} MW at 10 s, pressure max ${(Pmax / 1e6).toFixed(3)} MPa, level ${Lmin.toFixed(2)}–${Lmax.toFixed(2)} m`);
      assert.ok(x10 < 0.08 * QR, `power at 10 s: ${x10 / QR}`); assert.ok(s.f.Pth < 0.02 * QR && s.f.nf < 1e-3 * QR, `decay heat at 15 min: ${s.f.Pth / QR}`);
      assert.ok(Pmax < 7.2e6, `no pressure spike: ${Pmax}`); assert.ok(s.d.P > 6.4e6 && s.d.P < 7.05e6 && s.f.wb < 1, `the pressure drifts down slowly with the bypass shut (the feed pump turbine and the air ejector draw more steam than the decay heat makes): ${s.d.P}`);
      assert.ok(Lmin > L2, `level stays above L2 (no isolation): ${Lmin}`); assert.ok(Lmax < L8, `no overfill: ${Lmax}`);
      assert.ok(s.d.level > L3 && s.d.level < 14.3, `level back above L3, near the setdown: ${s.d.level}`);
      assert.equal(s.tg.brk, false, 'generator tripped'); assert.ok(s.ms.every(x => x > 0.99), 'MSIVs open');
      assert.ok(s.rps.log.some(e => e.text === 'Manual scram'));
    } finally {
      if (process.env.LOG) console.log([...log, ...s.rps.log.map(e => `${(e.t / H).toFixed(3)} h ${e.text}`)].join('\n'));
    }
  });
});
