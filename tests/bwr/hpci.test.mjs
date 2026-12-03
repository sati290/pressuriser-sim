// HPCI (src/bwr/hpci.ts on the shared turbine-pump model in src/bwr/rcic.ts, and its wiring in sim.ts, rps.ts,
// control.ts): the pump and turbine on their own, the protection, then the plant after an MSIV closure at rated.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as IC from '../../src/bwr/rcic.ts';
import * as HP from '../../src/bwr/hpci.ts';
import * as R from '../../src/bwr/rps.ts';
import * as BS from '../../src/bwr/sim.ts';
import { B, K, near, P0, W0, FV0, CV0, RATED_C, RATED_U } from './helpers.mjs';

describe('bwr: hpci', () => {
  const S = HP.HPCI;
  const ratedP = () => BS.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 });
  const run = (sw, P, n = 120) => { const hp = IC.icInit(true, S); Object.assign(hp.sw, sw); let f; for (let t = 0; t < n; t++) f = IC.tdStep(S, hp, 1, 0, P, 1e6, 300, 305, 1); return { hp, f }; };

  test('pump and turbine: 5000 gpm near rated pressure, on about 15 kg/s of steam; still injecting at 150 psig', () => {
    const ps = 0.15e6, at = P => IC.flows(1, P, ps, 1, 0, S).wi;
    near(at(ps + S.DPR - 0.3e6), HP.WHP, 1, 'rated flow at 8.1 MPa above suction');
    assert.equal(at(ps + S.H0 + 0.1e6), 0, 'nothing past shutoff');
    near(IC.flows(1, 7e6, ps, 0, 1, S).wm, 40, 6, 'min-flow line about 40 kg/s fully open');
    let { f } = run({ ss: true, inj: true }, 7.9e6);
    near(f.n, 1, 0.01, 'rated speed at 7.9 MPa'); assert.ok(f.wi > 0.95 * HP.WHP, `rated flow at 7.9 MPa (${f.wi.toFixed(0)} kg/s)`);
    assert.ok(f.ws > 12 && f.ws < 20, `about 15 kg/s of steam (got ${f.ws.toFixed(1)})`);
    ({ f } = run({ ss: true, inj: true }, 1.14e6));
    assert.ok(f.n < 1, 'short of steam at 150 psig'); assert.ok(f.wi > HP.WHP, `rated flow at 150 psig (${f.wi.toFixed(0)} kg/s)`);
    // eight times RCIC's flow
    near(HP.WHP / IC.WIC, 8.3, 0.1, 'HPCI to RCIC flow');
  });

  test('protection: L2 initiates, L8 trips and clears at L2, low steam pressure isolates, low CST level transfers the suction', () => {
    const OK = { P: 7e6, lin: 35, aprm: 0, ms: 1, sv: 1, fsp: 0, spd: 0, plu: false, Pl: 6.7e6, Pc: 7e3, wst: 0, cst: 0.7, Lp: 0 };
    const r = R.rpsInit('run');
    assert.equal(R.rpsCheck(r, { ...OK, lin: -50 }, 1).hpi, true, 'L2 initiation');
    assert.equal(R.rpsCheck(r, { ...OK, lin: 50 }, 2).hpt, true, 'L8 trip');
    assert.equal(R.rpsCheck(r, { ...OK, lin: 30 }, 3).hpt, true, 'the L8 trip stays in above L2');
    assert.equal(R.rpsCheck(r, { ...OK, lin: -50 }, 4).hpt, false, 'and clears at L2');
    assert.equal(R.rpsCheck(r, { ...OK, P: 0.7e6 }, 5).hpo, true, 'isolation below 100 psig');
    assert.equal(R.rpsCheck(r, { ...OK, P: 0.7e6 }, 5).rci, false, 'RCIC still in service there (60 psig)');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, cst: 0.04 }, 6).hpx, true, 'transfer on a low CST level');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, Lp: 0.2 }, 6).hpx, true, 'transfer on a high pool level');
    // the plant: the transfer opens the pool suction, then shuts the CST suction once the pool's is open
    const hp = IC.icInit(true, S), o = { init: false, trip: false, iso: false, xfer: true };
    HP.hpProtect(hp, o); assert.ok(hp.sw.pool && hp.sw.cst, 'pool suction opening, CST suction still open');
    for (let t = 0; t < 30; t++) { IC.tdStep(S, hp, 0, 0, 7e6, 1e6, 300, 305, 1); HP.hpProtect(hp, o); }
    assert.ok(hp.sw.pool && !hp.sw.cst, 'then the CST suction shuts');
    // the L8 trip trips the stop valve and shuts the injection valve (steam supply stays open); the next L2
    // initiation opens the stop valve again
    const h8 = IC.icInit(true, S), q = { init: false, trip: false, iso: false, xfer: false };
    HP.hpProtect(h8, { ...q, init: true }); HP.hpProtect(h8, { ...q, trip: true });
    assert.ok(h8.sw.ss && !h8.sw.tt && h8.tr && !h8.sw.inj, 'L8: stop valve tripped, injection shut, steam supply open');
    HP.hpProtect(h8, { ...q, init: true }); assert.ok(h8.sw.tt && !h8.tr && h8.sw.inj, 'L2: restarts');
    const ho = IC.icInit(true, S); ho.sw.tt = false; ho.tr = true;
    HP.hpProtect(ho, { ...q, init: true }); assert.ok(!ho.sw.tt && ho.tr, 'an overspeed trip is not reset by an initiation');
    assert.ok(!BS.init({ P: 0.7e6, L: 14.3 }).hp.sw.i1 && BS.init({ P: 0.7e6, L: 14.3 }).ic.sw.i1, 'started at 0.7 MPa: HPCI isolated, RCIC not');
  });

  test('MSIV closure at rated, RCIC out of service: HPCI starts at L2 and refills to L8 in minutes', () => {
    const s = ratedP(), c = RATED_C(), k = K.init(c, s), dt = 1; BS.rcicSwitch(s, 'i1', false);
    for (let i = 0; i < 10; i++) BS.step(s, K.update(k, s, c, dt), dt);
    c.ms1 = false; c.ms2 = false;
    let t2 = 0, t8 = 0, wmax = 0, Pmin = Infinity, Mc0 = 0, Tp0 = 0, wsum = 0;
    for (let i = 0; i < 1500 && !t8; i++) {
      BS.step(s, K.update(k, s, c, dt), dt); assert.equal(BS.fault(s), '', 'no fault');
      const f = s.f, t = (i + 1) * dt;
      if (!t2 && f.trip.hpi) { t2 = t; Mc0 = s.Mcst; Tp0 = f.Tp; }
      if (t2) { wmax = Math.max(wmax, f.hp.wi); Pmin = Math.min(Pmin, s.d.P); wsum += f.hp.src === 'cst' ? f.hp.wp * dt : 0; }
      if (t2 && f.trip.hpt) t8 = t;
      assert.equal(f.ic.wi, 0, 'RCIC out of service');
    }
    assert.ok(t2 > 300 && t2 < 900, `L2 after ${t2} s`);
    assert.ok(t8 - t2 < 400, `L8 ${t8 - t2} s after the start`);
    assert.ok(wmax > 300 && wmax < 360, `injection near 5000 gpm (peak ${wmax.toFixed(0)} kg/s)`);
    assert.ok(Pmin < 5.5e6, `the cold water brings the pressure down (to ${(Pmin / 1e6).toFixed(2)} MPa)`);
    near(Mc0 - s.Mcst, wsum, 0.01 * wsum, 'the CST loses what HPCI takes');
    assert.ok(s.f.Tp > Tp0 + 0.1, 'its exhaust warms the pool');
    assert.ok(s.rps.log.some(e => /HPCI trip/.test(e.text)) && s.rps.log.some(e => /HPCI initiation/.test(e.text)), 'logged');
  });

  test('mass: the CST loses what the pump takes, the pool gains the exhaust and the min-flow', () => {
    const a = B.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 }), b = structuredClone(a);
    for (const k of ['ss', 'inj']) BS.hpciSwitch(a, k, true);
    const u = { ...RATED_U, hpc: 1, hmf: 0.5 };
    let wp = 0, wx = 0;
    for (let t = 0; t < 60; t++) { BS.step(a, u, 1); BS.step(b, u, 1); const hp = a.f.hp; assert.equal(hp.src, 'cst'); wp += hp.wp; wx += hp.ws + hp.wm; }
    assert.ok(wp > 5000, `pumped ${wp.toFixed(0)} kg`);
    near(b.Mcst - a.Mcst, wp, 0.01 * wp, 'CST');
    near(a.pool.M - b.pool.M, wx, 0.01 * wx + 1, 'pool');
  });

  test('flow control: holds the setpoint, min-flow shut while injecting', () => {
    for (const dt of [1, 2]) {
      const s = ratedP(), c = { ...RATED_C(), hpset: 200 }, k = K.init(c, s);
      for (const key of ['ss', 'inj']) BS.hpciSwitch(s, key, true);
      const w = [];
      for (let i = 0; i < 240 / dt; i++) { BS.step(s, K.update(k, s, c, dt), dt); if (s.f.hp.x.ss > 0.999 && s.f.hp.n > 0.3) w.push([s.f.hp.wi, s.f.hp.wm]); }
      const tail = w.slice(Math.floor(w.length / 2)), ws = tail.map(v => v[0]);
      assert.ok(Math.max(...ws) - Math.min(...ws) < 15, `dt ${dt}: steady flow ${Math.min(...ws).toFixed(0)}–${Math.max(...ws).toFixed(0)} kg/s`);
      near(ws.reduce((a, b) => a + b, 0) / ws.length, 200, 8, `dt ${dt}: mean flow at the setpoint`);
      assert.ok(tail.every(v => v[1] < 0.5), `dt ${dt}: min-flow shut`);
    }
  });

  test('overspeed and steam line break: the same trips as RCIC, at HPCI size', () => {
    for (const dt of [0.25, 2]) {
      let s = ratedP(), c = RATED_C(), k = K.init(c, s);
      for (const key of ['ss', 'inj']) BS.hpciSwitch(s, key, true);
      for (let t = 0; t < 120; t += dt) BS.step(s, K.update(k, s, c, dt), dt);
      assert.ok(s.f.hp.n > 0.8 && !s.f.hp.tr, 'running');
      BS.fail(s, 'hpg', true); let nmax = 0;
      for (let t = 0; t < 30; t += dt) { BS.step(s, K.update(k, s, c, dt), dt); nmax = Math.max(nmax, s.f.hp.nx); }
      assert.ok(nmax > S.OVS && nmax < 1.35 && s.f.hp.x.tt === 0, `dt ${dt}: overspeed trip at ${(nmax * 100).toFixed(0)} %`);
      assert.ok(s.f.trip.htt && s.rps.log.some(e => /HPCI turbine overspeed/.test(e.text)), 'logged');
      s = ratedP(); c = RATED_C(); k = K.init(c, s); BS.fail(s, 'hpb', true);
      let wb = 0, lost = 0;
      for (let t = 0; t < 60; t += dt) { BS.step(s, K.update(k, s, c, dt), dt); wb = Math.max(wb, s.f.hp.wb); lost += s.f.hp.wb * dt; }
      near(wb, 490, 60, `dt ${dt}: about 490 kg/s through the break`);
      assert.ok(s.f.trip.hpo && s.f.hp.wb === 0 && lost < 10000, `dt ${dt}: isolated, ${lost.toFixed(0)} kg lost`);
      assert.ok(s.rps.log.some(e => /HPCI steam line high flow/.test(e.text)), 'logged');
    }
  });
});
