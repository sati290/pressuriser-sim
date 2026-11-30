// BWR core tests: 1-D kinetics, feedback, fuel, decay heat, control rod groups. Run: npm run test:bwr
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { B, K, common, near, runPlant, run, rated, RATED_U, RATED_C, Q0, P0, QL0, ISO, rodsC, ALLIN } from './helpers.mjs';
import * as CORE from '../../src/bwr/core.ts';
import { Tsat as common_Tsat } from '../../src/common.ts';

describe('bwr: core', () => {
  const WCR0 = B.WCR;
  // rated command and settings with the kinetics in charge (no fixed heat), rods where init made it critical
  const KU = s => { const u = { ...RATED_U, rods: s.core.x.slice(), crd: true }; delete u.heat; return u; };
  const KC = s => { const c = { ...RATED_C(), rods: rodsC(s), crd: true }; delete c.heat; return c; };
  // hot zero power: the critical rod pattern along the withdrawal sequence (positions 00–48)
  const HZP = B.steady(0, WCR0, 0, P0), XC = HZP.x.map(v => v * B.NPOS);
  const STILL = { n: 0, fv: 0, ext: 0, mk: 0, cv: 0, bp: 0, srv: [], crd: true };

  test('rated: critical with all rods out, fuel near 600 °C; steady at dt 0.25 and 2 s with the controllers in A', () => {
    for (const dt of [0.25, 2]) {
      const s = rated(), c = KC(s), k = K.init(c);
      assert.ok(s.core.x.every(x => x > 1 - 1e-9), `all rods out ${s.core.x}`);
      near(s.core.Tf - 273.15, 600, 30, 'fuel temperature');
      near(s.f.ac, 0.38, 0.05, 'core-average void');
      run(s, k, c, 900, dt);
      // all rods out is critical at the calibration point; init's heat balance (vessel losses, the downcomer's
      // own subcooling) differs a little, so the power settles 0.3 % low
      near(s.f.Pth / Q0, 1, 0.005, `power dt=${dt}`);
      near(s.d.P / 1e6, 7.0, 0.002, `pressure dt=${dt}`);
      near(s.d.level, 14.3, 0.02, `level dt=${dt}`);
      assert.equal(B.fault(s), '');
    }
  });

  test('decay heat groups: 6.5 % of the total after long operation, then the (1 + t)^−0.2 shape', () => {
    near(B.DSUM / (1 + B.DSUM), 0.065, 0.001, 'equilibrium share');
    for (const t of [1, 10, 100, 1000, 1e4, 1e5]) {
      const m = B.DF.reduce((a, f, j) => a + f * Math.exp(-B.DL[j] * t), 0) / (1 + B.DSUM);
      near(m / (0.065 * (1 + t) ** -0.2), 1, 0.03, `t=${t}`);
    }
  });

  test('scram from rated: rods in within 3 s, heat follows the decay curve', () => {
    // insertion: nothing for the pilot valve delay, then a steady stroke; 90 % in within 3 s (BWR/4 limit)
    { const s = rated(), u = { ...KU(s), cv: 0.05 }; B.scram(s); runPlant(s, u, 0.15, 0.05);
      assert.ok(s.core.x.every(x => x > 1 - 1e-9), `pilot valve delay ${s.core.x}`);
      runPlant(s, u, 2.5, 0.05); assert.ok(s.core.x.every(x => x < 0.1), `90 % in by 2.65 s: ${s.core.x}`); }
    for (const dt of [0.25, 2]) {
      const s = rated(), u = { ...KU(s), cv: 0.05 }; B.scram(s);
      runPlant(s, u, 4, dt === 2 ? 2 : 0.25);
      assert.deepEqual(s.core.x, ALLIN(), 'rods fully in');
      runPlant(s, u, 6, dt);
      const r10 = s.f.Pth / Q0;
      assert.ok(r10 > 0.6 * B.decayFrac(10) && r10 < 1.1 * B.decayFrac(10), `10 s: ${r10} vs ${B.decayFrac(10)} dt=${dt}`);
      runPlant(s, u, 50, dt);
      near(s.f.Pth / Q0 / B.decayFrac(60), 1, 0.15, `60 s dt=${dt}`);
      assert.ok(s.f.nf < 0.01 * Q0, `fission power small: ${s.f.nf / Q0}`);
    }
  });

  test('closing the steam valve at rated with no scram: the pressure rise collapses voids and power spikes', () => {
    for (const dt of [0.25, 2]) {
      const s = rated(), a0 = s.f.ac; let pk = 0, amin = 1;
      runPlant(s, { ...KU(s), cv: 0 }, 12, dt, x => { pk = Math.max(pk, x.f.Pth); amin = Math.min(amin, x.f.ac); return true; });
      assert.ok(pk > 1.08 * Q0 && pk < 2 * Q0, `power peak ${pk / Q0} dt=${dt}`);
      assert.ok(amin < a0 - 0.01, `fewer voids ${amin} from ${a0}`);
    }
  });

  test('colder feedwater raises the power (inlet subcooling, fewer voids); the controllers follow', () => {
    for (const dt of [0.25, 2]) {
      const s = rated(), c = KC(s), k = K.init(c);
      run(s, k, c, 60, dt); c.ext = 20; c.exl = 100; run(s, k, c, 600, dt); // HP extraction throttled
      assert.ok(s.f.Tfw - 273.15 < 190, `feed colder ${s.f.Tfw - 273.15}`);
      // about 34 K colder: +11 % (a real BWR/4 gains roughly 0.3 % per K of feedwater temperature)
      assert.ok(s.f.Pth > 1.06 * Q0 && s.f.Pth < 1.16 * Q0, `power up ${s.f.Pth / Q0} dt=${dt}`);
      assert.equal(B.fault(s), '');
    }
  });

  test('axial shape: bottom-skewed at rated with all rods out; at hot zero power the rods in from the bottom push it up', () => {
    const C = B.RATED, pk = B.peak(C.s);
    near(pk.pk, 1.5, 0.08, 'rated axial peaking'); assert.ok(pk.zpk < 0.5, `rated peak in the lower half: ${pk.zpk}`);
    const s = rated(); near(s.core.pk, pk.pk, 0.01, 'init lands on the rated shape'); near(s.f.pk, s.core.pk, 1e-12, 'reported');
    near(B.steady(Q0, WCR0, C.dh, P0).rho, 0, 1e-9, 'rated, all rods out: critical');
    // hot zero power: groups 1 and 2 out, critical on group 3, group 4 in; the flux sits above the rod tips
    assert.deepEqual(HZP.x.slice(0, 2), [1, 1], 'deep groups out'); assert.equal(HZP.x[3], 0, 'power group in');
    assert.ok(XC[2] > 10 && XC[2] < 30, `critical on group 3 at ${XC[2]}`);
    const h = B.peak(HZP.s); assert.ok(h.zpk > 0.6 && h.pk < 2.8, `no voids, rods in from below: the flux up high ${h.pk} at ${h.zpk}`);
    // the same rods but group 3 two notches further in: the shape moves further up
    const lo = B.steady(0, WCR0, 0, P0, HZP.x.map((x, g) => g === 2 ? x - 4 / B.NPOS : x));
    assert.ok(lo.rho < 0 && B.peak(lo.s).zpk >= h.zpk, `inserted: subcritical ${lo.rho}, shape up ${B.peak(lo.s).zpk}`);
  });

  test('rod worth: about −12 % all in at hot zero power, about 0.2 $ a notch of group 3 near critical, +6 % all out', () => {
    const f = HZP.v, fb = B.localFb(f.a, f.hs, B.TREF, B.TREF, HZP.s);
    const rho = x => CORE.shapeAt(fb, x, [...HZP.s]);
    near(rho(ALLIN()), -0.12, 0.02, 'all rods in');
    near(rho([1, 1, 1, 1]), 0.062, 0.01, 'all rods out: the rated feedback');
    const up = HZP.x.map((x, g) => g === 2 ? x + B.NOTCH / B.NPOS : x), w = (rho(up) - rho(HZP.x)) / B.BETA;
    assert.ok(w > 0.1 && w < 0.35, `notch worth ${w} $`);
    // rods enter from the bottom: a notch of group 4 in from fully out (the bottom 6 in) is worth more at
    // rated, where the power peaks low, than the top notch of travel
    const R = B.RATED, fr = B.localFb(R.v.a, R.v.hs, B.fuelT(Q0, B.TREF), B.TREF, R.s), rr = x => CORE.shapeAt(fr, x, [...R.s]);
    const out = [1, 1, 1, 1], bot = rr([1, 1, 1, 1 - B.NOTCH / B.NPOS]), top = rr([1, 1, 1, B.NOTCH / B.NPOS]) - rr([1, 1, 1, 0]);
    assert.ok(rr(out) - bot > top, `bottom notch ${rr(out) - bot} vs top notch ${top}`);
  });

  test('rods at rated: group 4 half in takes power off and moves the peak up; a few notches in hardly change the power', () => {
    for (const dt of [0.5, 2]) {
      const s = rated(), c = KC(s), k = K.init(c); const z0 = s.f.zpk;
      run(s, k, c, 30, dt); c.rods = [48, 48, 48, 24]; run(s, k, c, 900, dt);
      near(s.core.x[3] * B.NPOS, 24, 1e-6, 'group 4 at 24');
      assert.ok(s.f.Pth < 0.97 * Q0 && s.f.Pth > 0.85 * Q0, `power down ${s.f.Pth / Q0} dt=${dt}`);
      assert.ok(s.f.zpk > z0 + 0.1, `peak up from ${z0} to ${s.f.zpk} dt=${dt}`);
    }
    // shallow (position 40, the bottom 8 % of the fuel): the power moves up, the boiling starts higher and the
    // voids shrink, which nearly cancels the rods' worth (a known shortcoming: a real core loses a little power)
    const s = rated(), c = KC(s), k = K.init(c); c.rods = [48, 48, 48, 40]; run(s, k, c, 600, 1);
    assert.ok(Math.abs(s.f.Pth / Q0 - 1) < 0.03, `shallow rods: power ${s.f.Pth / Q0}`);
  });

  test('loss of feedwater heating (HP drain valve fails shut) with protection on: about +17 %, no scram', () => {
    // generic BWR/4 safety analyses: about 55 K colder feed raises the power some 15–20 % and stays under the
    // 120 % APRM trip. Before the axial shape the point model gained about +33 % and scrammed.
    for (const dt of [0.5, 2]) {
      const s = B.init({ P: P0, L: 14.3, gen: B.WR, cv: B.cvPos(B.WR, P0), fv: B.fwValve(B.WR, 1, P0), n: 1, tfw: 216, rps: true }), c = KC(s), k = K.init(c);
      run(s, k, c, 30, dt); B.fail(s, 'hdv', true); let pmax = 0;
      run(s, k, c, 900, dt, x => { pmax = Math.max(pmax, x.f.nf * (1 + B.DSUM)); return true; });
      assert.ok(s.f.Tfw - 273.15 < 170, `feed colder ${s.f.Tfw - 273.15} dt=${dt}`);
      assert.ok(s.f.Pth > 1.12 * Q0 && s.f.Pth < 1.2 * Q0, `power ${s.f.Pth / Q0} dt=${dt}`);
      assert.ok(pmax < 1.2 * Q0, `neutron power peak ${pmax / Q0} under the APRM trip dt=${dt}`);
      assert.ok(!s.scram, `no scram dt=${dt}`);
      assert.ok(s.f.pk > B.peak(B.RATED.s).pk + 0.03 && s.f.zpk <= B.peak(B.RATED.s).zpk, `the shape moves down: ${s.f.pk} at ${s.f.zpk}`);
    }
  });

  test('startup: subcritical with the rods in; withdrawing group 3 multiplies the source, critical where steady() says, positive period', () => {
    for (const dt of [0.25, 2]) {
      const s = B.init({ P: P0, L: 14.3, q: 0 });
      // groups 1 and 2 out (768 s each: 8 rods, a rod notch per 4 s), group 3 two notches short of critical;
      // then one notch (of the whole group) past it
      assert.deepEqual(s.core.x, ALLIN(), 'rods in by default with no heat');
      assert.ok(s.f.nf > 0 && s.f.nf < 100, `source level ${s.f.nf} W`);
      assert.ok(s.f.rho < -0.1, `shut down ${s.f.rho}`);
      const u = { ...STILL, rods: [1, 1, (XC[2] - 4) / B.NPOS, 0] };
      runPlant(s, u, 2400, dt);
      assert.deepEqual(s.core.x.slice(0, 2), [1, 1], 'deep groups out');
      assert.ok(s.f.rho < 0 && s.f.nf < 1e4, `still subcritical: ${s.f.rho}, ${s.f.nf} W`);
      u.rods = [1, 1, (XC[2] + B.NOTCH) / B.NPOS, 0]; let per = Infinity;
      runPlant(s, u, 600, dt, x => { per = x.f.per; return x.f.nf < 1e6; });
      assert.ok(s.f.nf >= 1e6, `power rising past 1 MW: ${s.f.nf}`);
      // a notch past critical is about 0.2 $: a stable period of about half a minute
      assert.ok(per > 15 && per < 60, `positive period ${per} s dt=${dt}`);
    }
  });

  test('period meter: a rod notch pulled at 1 MW reads the same period at every time step', () => {
    const at = {};
    for (const dt of [0.25, 2]) {
      const s = B.init({ P: P0, L: 14.3, q: 1e6 }), x = s.core.x.slice(), g = x.findIndex(v => v < 1);
      x[g] += B.NOTCH / B.NROD / B.NPOS; at[dt] = [];
      runPlant(s, { ...STILL, rods: x }, 60, dt, z => { if (Math.abs(z.t % 2) < 1e-9) at[dt].push(z.f.per); });
    }
    at[0.25].forEach((p, i) => near(at[2][i], p, 0.02 * p, `period at ${2 * (i + 1)} s, dt 2 against dt 0.25`));
    assert.ok(at[2].every(p => p > 60 && p < 600), `a positive period of minutes: ${at[2].map(p => p.toFixed(0))}`);
  });

  test('rods move one at a time, a rod notch per 4 s, with the CRD pump running, not at all with it stopped; the scram works either way', () => {
    const s = B.init({ P: P0, L: 14.3, q: 0, rods: [1, 1, 0, 0] });
    runPlant(s, { ...STILL, rods: [1, 1, 0.5, 0], crd: false }, 40, 0.5);
    assert.equal(s.core.x[2], 0, 'no drive water: no motion');
    runPlant(s, { ...STILL, rods: [1, 1, 0.5, 0] }, 40, 0.5);
    near(s.core.x[2] * B.NPOS, 10 * B.NOTCH / B.NROD, 1e-9, 'ten rod notches in 40 s');
    // a target between rod notches goes to the nearest one; one group at a time
    const x = B.init({ P: P0, L: 14.3, q: 0, rods: [1, 1, 0, 0] });
    runPlant(x, { ...STILL, rods: [1, 1, 0.3 / B.NPOS, 1] }, 40, 0.5);
    near(x.core.x[2] * B.NPOS, 0.25, 1e-9, 'nearest rod notch'); near(x.core.x[3] * B.NPOS, 9 * 0.25, 1e-9, 'group 4 got the rest of the 40 s');
    B.scram(s); runPlant(s, { ...STILL, rods: [1, 1, 0.5, 0], crd: false }, 4, 0.25);
    assert.deepEqual(s.core.x, ALLIN(), 'scram on the accumulators');
  });

  test('CRD pump: 3.8 kg/s from the storage tank into the vessel, mass conserved', () => {
    const s = B.init({ P: P0, L: 14.3, q: 0 }), M0 = s.M + s.Mcst;
    runPlant(s, { ...STILL, ...ISO, sj: false, rods: ALLIN() }, 100, 1);
    near(s.f.wcd, B.WCRD, 1e-9, 'flow'); near(s.M + s.Mcst, M0, 1e-3, 'vessel + tank');
  });

  test('rods pulled far past critical at once: prompt critical, the model stops', () => {
    const s = B.init({ P: P0, L: 14.3, q: 0, rods: HZP.x }); s.core.x = [1, 1, 1, 0.2];
    runPlant(s, { ...STILL, rods: s.core.x.slice() }, 5, 0.25);
    assert.equal(B.fault(s), 'prompt');
  });

  test('hot standby: critical at 1.5 % power with the pressure regulator in A; steady at dt 0.25 and 2 s', () => {
    for (const dt of [0.25, 2]) {
      const q = 0.015 * Q0, hb = B.heatBalance(q, P0, 1, B.rpHeatAt(1)), s = B.init({ P: P0, L: 14.3, gen: hb.W, cv: B.cvPos(hb.W, P0), fv: B.fwValve(hb.W, 1, P0), n: 1, tfw: hb.Tfw - 273.15 });
      near(s.f.Pth, q + QL0, 1e-3 * q, 'init power: the heat balance plus the steady loss through the vessel steel');
      assert.deepEqual(s.core.x.slice(0, 2), [1, 1], 'deep groups out'); assert.equal(s.core.x[3], 0, 'power group in');
      assert.ok(s.core.x[2] * B.NPOS > XC[2] && s.core.x[2] * B.NPOS < XC[2] + 12, `critical on group 3 a little above hot zero power: ${s.core.x[2] * B.NPOS}`);
      const c = { ...KC(s), cv: B.cvPos(hb.W, P0) * 100, fv: s.fv * 100 }, k = K.init(c);
      // with the rods fixed the feed flow and the power swing together (cold feed, about a 240 s period,
      // see docs/bwr.md): the mean holds, the swing stays bounded
      let sum = 0, n = 0, lo = Infinity, hi = 0;
      run(s, k, c, 1200, dt, x => { if (x.t > 720) { const p = x.f.Pth / q; sum += p; n++; lo = Math.min(lo, p); hi = Math.max(hi, p); } return true; });
      near(sum / n, 1, 0.08, `mean power holds dt=${dt}`);
      assert.ok(lo > 0.75 && hi < 1.3, `swing bounded: ${lo}–${hi} dt=${dt}`);
      near(s.d.P / 1e6, 7.0, 0.01, `pressure dt=${dt}`);
    }
  });

  test('hot standby as the page starts it (bypass, startup feed valve, CRD running): settled first, it holds within 1 % for 30 min', () => {
    // the page's line-up (index.html, atPower with the bypass and the startup feed valve)
    const { sat, Tsat } = common, Q = 0.015 * Q0, mg = 30, qp = B.rpHeatAt(mg / 100);
    const W = (Q + qp) / (sat(Tsat(P0)).hg - sat(B.THW).hf), wf = W - B.WCRD, x = B.fwValve(wf, 1, P0), wfd = B.fpSteam(wf);
    const sfv = x / Math.sqrt(B.RSU), bp = Math.max(0, W - B.WSJ - wfd) / (B.KB * P0);
    const s = B.init({ P: P0, L: 14.3, gen: W, crd: true, cv: 0, bp, sv: 0, fv: 0, sfv, n: 1, tfw: B.THW - 273.15, mg: mg / 100, mode: 'startup' });
    const c = { rods: rodsC(s), crd: true, rp: true, mg, n: 100, fv: 0, sfv: sfv * 100, fwe: 1, ext: 0, exl: 0, rv: 0, hdv: 50, ldv: 50, mu: 0, rj: 0, rw: 0,
      cv: 0, bp: bp * 100, ms1: true, ms2: true, sv: false, srv: [], pset: P0, lset: 14.3, dpset: 2.2e6, ll: 105, mw: 1200, nset: 1800,
      cp: true, fp: true, hdp: true, cwp: true, cwv: 100, tcw: 20, sj: true, vp: false, vb: false, hv: false,
      auto: { mg: false, n: true, fv: false, sfv: true, rv: true, hdv: true, ldv: true, mu: true, rj: true, rw: true, cv: true, bp: true } };
    c.wset = Math.round(s.f.Wc / K.WCR * 100);
    const k = K.init(c, s), q0 = s.f.Pth, Tfw0 = s.f.Tfw;
    B.settle(s, (p, dt) => K.update(k, p, c, dt), 1800);
    assert.equal(s.t, 0, 'clock from 0'); near(s.f.Pth, q0, 1e-6 * q0, 'heat held'); assert.ok(Math.abs(s.f.rho) < 1e-6, `critical: ${s.f.rho}`);
    assert.ok(s.f.Tfw < Tfw0 - 8, `feed colder than the rated hotwell figure: ${s.f.Tfw - 273.15} °C`);
    c.rods = rodsC(s);
    let lo = Infinity, hi = 0;
    run(s, k, c, 1800, 2, z => { lo = Math.min(lo, z.f.Pth); hi = Math.max(hi, z.f.Pth); });
    assert.ok(lo > 0.99 * q0 && hi < 1.01 * q0, `power within 1 %: ${lo / q0}–${hi / q0}`);
  });

  test('heat-up loses reactivity with the rods held: the head over the core keeps it subcooled at heat-up power', () => {
    // groups 1 and 2 out, group 3 at 40 %, 10 MW, 20 % core flow, saturated inlet, level 14 m, 100 → 286 °C
    const x = [1, 1, 0.4, 0], r = [];
    for (const T of [100, 150, 200, 250, 286]) {
      let a = 1e4, b = 8e6; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (common_Tsat(m) < T + 273.15) a = m; else b = m; }
      const st = CORE.steady(10e6, 0.2 * WCR0, 0, a, x, 14.0); r.push(st.rho);
      if (T <= 200) assert.ok(st.v.ac < 0.002, `no core voids at ${T} °C: ${st.v.ac}`);
    }
    for (let i = 1; i < r.length; i++) assert.ok(r[i] < r[i - 1], `reactivity falls as it heats: ${r.map(v => (v / CORE.BETA).toFixed(2)).join(' → ')} $`);
    assert.ok(r[0] - r[r.length - 1] > 1 * CORE.BETA, `more than 1 $ lost over the heat-up`);
    // at 0.1 MPa, under 4.7 m of still water, the core boils about 10 K above the dome's saturation temperature
    // (less once the chimney flashes: its mixture is lighter)
    const v = CORE.voids(0, 0.2 * WCR0, 0, 0.101325e6, CORE.STGT, 14.0);
    near(common_Tsat(v.pc) - common_Tsat(0.101325e6), 10, 1.5, 'head subcooling at 0.1 MPa (K)');
  });
});
