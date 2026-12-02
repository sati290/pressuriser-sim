// RCIC (src/bwr/rcic.ts and its wiring in sim.ts, rps.ts, control.ts): the pump and turbine on their own, then
// the plant after an MSIV closure at rated, with the protection on.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as IC from '../../src/bwr/rcic.ts';
import * as R from '../../src/bwr/rps.ts';
import * as BS from '../../src/bwr/sim.ts';
import { B, K, near, P0, W0, FV0, CV0, RATED_C, RATED_U } from './helpers.mjs';

describe('bwr: rcic', () => {
  const PS = 0.15e6;
  const ratedP = () => BS.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 });
  // rated, then both MSIVs shut; on(s, t) each step. HPCI is taken out of service (its inboard isolation valve
  // shut), so RCIC alone holds the level (tests/bwr/hpci.test.mjs has the two together)
  const isolate = (seconds, dt = 1, on) => {
    const s = ratedP(), c = RATED_C(), k = K.init(c, s); BS.hpciSwitch(s, 'i1', false);
    for (let i = 0; i < 10 / dt; i++) BS.step(s, K.update(k, s, c, dt), dt);
    c.ms1 = false; c.ms2 = false;
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      BS.step(s, K.update(k, s, c, dt), dt); assert.equal(BS.fault(s), '', 'no fault'); if (on) on(s, (i + 1) * dt);
    }
    return { s, c, k };
  };

  test('pump: rated flow against the vessel at rated speed, more at low pressure, none past shutoff', () => {
    const at = P => IC.flows(1, P, PS, 1, 0).wi;
    // 8.4 MPa developed at rated flow, 0.3 MPa of it lost in the line
    near(at(PS + IC.DPR - 0.3e6), IC.WIC, 0.1, 'rated flow at 8.1 MPa above suction');
    assert.ok(at(1.1e6) > at(3e6) && at(3e6) > at(7.4e6), 'more flow at lower vessel pressure');
    assert.equal(at(PS + IC.H0 + 0.1e6), 0, 'nothing past shutoff');
    const f = IC.flows(1, 7e6, PS, 0, 1);
    assert.equal(f.wi, 0, 'injection valve shut: no injection');
    near(f.wm, 8, 1.5, 'min-flow line about 8 kg/s fully open');
  });

  test('turbine: the steam it takes, and no more speed than the steam can give', () => {
    const ic = IC.icInit(true); ic.sw.ss = true; ic.sw.inj = true;
    let f; for (let t = 0; t < 120; t++) f = IC.icStep(ic, { ric: 1 }, 7e6, 1e6, 300, 305, 1);
    near(f.n, 1, 0.01, 'rated speed at 7 MPa');
    near(f.wi, IC.flows(1, 7e6, f.ps, 1, 0).wi, 0.5, 'the pump curve at rated speed');
    assert.ok(f.wi > IC.WIC, 'above rated flow below the rated vessel pressure');
    assert.ok(f.ws > 1.5 && f.ws < 3.5, `about 2 kg/s of steam (got ${f.ws.toFixed(2)})`);
    // at 1 MPa the steam cannot hold rated speed
    const lo = IC.icInit(true); lo.sw.ss = true; lo.sw.inj = true;
    for (let t = 0; t < 120; t++) f = IC.icStep(lo, { ric: 1 }, 1e6, 1e6, 300, 305, 1);
    assert.ok(f.n < 1 && f.n > 0.2, `short of steam at 1 MPa: speed ${f.n}`);
    assert.ok(f.wi > 0, 'still injecting at 1 MPa');
    // steam supply shut: it coasts down
    lo.sw.ss = false; for (let t = 0; t < 60; t++) f = IC.icStep(lo, { ric: 1 }, 1e6, 1e6, 300, 305, 1);
    assert.equal(f.n, 0, 'stopped without steam');
  });

  test('protection: L2 initiates, L8 trips and clears at L2, low steam pressure isolates', () => {
    const OK = { P: 7e6, lin: 35, aprm: 0, ms: 1, sv: 1, fsp: 0, spd: 0, plu: false, Pl: 6.7e6, Pc: 7e3, wst: 0 };
    const r = R.rpsInit('run');
    assert.equal(R.rpsCheck(r, { ...OK, lin: -40 }, 1).ric, true, 'L2 initiation');
    assert.equal(R.rpsCheck(r, { ...OK, lin: 60 }, 2).rct, true, 'L8 trip');
    assert.equal(R.rpsCheck(r, { ...OK, lin: 30 }, 3).rct, true, 'the L8 trip stays in above L2');
    assert.equal(R.rpsCheck(r, { ...OK, lin: -40 }, 4).rct, false, 'and clears at L2');
    assert.equal(R.rpsCheck(r, { ...OK, P: 0.4e6 }, 5).rci, true, 'isolation below 60 psig');
    // the plant: valves move with the protection
    const ic = IC.icInit(true);
    IC.protect(ic, { init: true, trip: false, iso: false }); assert.ok(ic.sw.ss && ic.sw.inj, 'initiation opens steam supply and injection');
    IC.protect(ic, { init: false, trip: true, iso: false }); assert.equal(ic.sw.ss, false, 'trip shuts the steam supply');
    IC.protect(ic, { init: false, trip: false, iso: true }); assert.ok(!ic.sw.i1 && !ic.sw.i2, 'isolation shuts both isolation valves');
    assert.ok(!BS.init({ P: 0.3e6, L: 14.3 }).ic.sw.i1, 'starts isolated below the isolation pressure');
  });

  test('MSIV closure at rated: RCIC starts at L2, injects rated flow, trips at L8 and starts again', () => {
    let wmax = 0, starts = 0, wasOn = false, Lmin = Infinity, Mcst0, pool = 0, cst = 0;
    const { s } = isolate(3600, 1, (s) => {
      const ic = s.f.ic; wmax = Math.max(wmax, ic.wi); Lmin = Math.min(Lmin, s.f.lin);
      const on = ic.sw.ss; if (on && !wasOn) starts++; wasOn = on;
      cst += ic.src === 'cst' ? ic.wp : 0; pool += ic.ws;
    });
    assert.ok(wmax > 36 && wmax < 45, `injection near the 600 gpm rating (peak ${wmax.toFixed(1)} kg/s)`);
    assert.ok(starts >= 2, `started on L2 at least twice in an hour (got ${starts})`);
    assert.ok(s.rps.log.some(e => /RCIC trip/.test(e.text)), 'L8 trip logged');
    assert.ok(s.rps.log.some(e => /RCIC initiation/.test(e.text)), 'L2 initiation logged');
    assert.ok(Lmin > BS.LV.L1, `level stays above L1 (lowest ${Lmin.toFixed(0)} in)`);
    assert.ok(pool > 0 && cst > 0, 'steam to the pool, water from the CST');
  });

  test('mass: the CST loses what the pump takes, the pool gains the exhaust and the min-flow', () => {
    // two copies of the same plant at rated, one with RCIC started by hand (a test run, injecting), same fixed command
    const a = B.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 }), b = structuredClone(a);
    for (const k of ['ss', 'inj']) BS.rcicSwitch(a, k, true);
    const u = { ...RATED_U, ric: 1, rmf: 0.5 };
    let wp = 0, wx = 0;
    for (let t = 0; t < 120; t++) { BS.step(a, u, 1); BS.step(b, u, 1); const ic = a.f.ic; assert.equal(ic.src, 'cst'); wp += ic.wp; wx += ic.ws + ic.wm; }
    assert.ok(wp > 1000, `pumped ${wp.toFixed(0)} kg`);
    near(b.Mcst - a.Mcst, wp, 0.01 * wp, 'CST');
    near(a.pool.M - b.pool.M, wx, 0.01 * wx + 1, 'pool');
  });

  test('flow control: steady at the setpoint at dt 1 and 2, min-flow shut while injecting', () => {
    for (const dt of [1, 2]) {
      const w = [];
      isolate(1200, dt, (s) => { const ic = s.f.ic; if (ic.n > 0.5 && ic.x.ss > 0.999) w.push([ic.wi, ic.wm]); });
      assert.ok(w.length > 60 / dt, `ran long enough at dt ${dt}`);
      const tail = w.slice(Math.floor(w.length / 2)), ws = tail.map(v => v[0]);
      const lo = Math.min(...ws), hi = Math.max(...ws);
      assert.ok(hi - lo < 3, `dt ${dt}: steady flow, ${lo.toFixed(1)}–${hi.toFixed(1)} kg/s`);
      near(ws.reduce((a, b) => a + b, 0) / ws.length, 38, 1.5, `dt ${dt}: mean flow at the setpoint`);
      assert.ok(tail.every(v => v[1] < 0.5), `dt ${dt}: min-flow shut while injecting`);
    }
  });
});
