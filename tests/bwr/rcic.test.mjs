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
    lo.sw.ss = false; for (let t = 0; t < 120; t++) f = IC.icStep(lo, { ric: 1 }, 1e6, 1e6, 300, 305, 1);
    assert.equal(f.n, 0, 'stopped without steam within two minutes');
  });

  test('protection: L2 initiates, L8 trips and clears at L2, low steam pressure isolates', () => {
    const OK = { P: 7e6, lin: 35, aprm: 0, ms: 1, sv: 1, fsp: 0, spd: 0, plu: false, Pl: 6.7e6, Pc: 7e3, wst: 0 };
    const r = R.rpsInit('run');
    assert.equal(R.rpsCheck(r, { ...OK, lin: -50 }, 1).ric, true, 'L2 initiation');
    assert.equal(R.rpsCheck(r, { ...OK, lin: 50 }, 2).rct, true, 'L8 trip');
    assert.equal(R.rpsCheck(r, { ...OK, lin: 30 }, 3).rct, true, 'the L8 trip stays in above L2');
    assert.equal(R.rpsCheck(r, { ...OK, lin: -50 }, 4).rct, false, 'and clears at L2');
    assert.equal(R.rpsCheck(r, { ...OK, P: 0.4e6 }, 5).rci, true, 'isolation below 60 psig');
    // the plant: valves move with the protection
    const ic = IC.icInit(true);
    IC.protect(ic, { init: true, trip: false, iso: false }); assert.ok(ic.sw.ss && ic.sw.inj, 'initiation opens steam supply and injection');
    IC.protect(ic, { init: false, trip: true, iso: false }); assert.equal(ic.sw.ss, false, 'trip shuts the steam supply');
    IC.protect(ic, { init: false, trip: false, iso: true }); assert.ok(!ic.sw.i1 && !ic.sw.i2, 'isolation shuts both isolation valves');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, cst: 0.04 }, 6).icx, true, 'suction transfer on a low CST level');
    const ix = IC.icInit(true); IC.protect(ix, { init: false, trip: false, iso: false, xfer: true });
    assert.ok(ix.sw.pool && ix.sw.cst, 'pool suction opening first');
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

  // rated, RCIC (or HPCI) running a test injection on its flow controller, the protection on
  const running = (sw, dt) => {
    const s = ratedP(), c = RATED_C(), k = K.init(c, s); sw(s, 'ss', true); sw(s, 'inj', true);
    for (let t = 0; t < 120; t += dt) BS.step(s, K.update(k, s, c, dt), dt);
    return { s, c, k };
  };

  test('turbine: a start with the governor valve open on its spring neither overspeeds nor trips on high flow', () => {
    for (const dt of [0.25, 2]) {
      let nmax = 0, wl = 0;
      const ic = IC.icInit(true); ic.sw.ss = true; ic.sw.inj = true;
      assert.equal(ic.g, 1, 'governor valve open at standby (no oil)');
      for (let t = 0; t < 120; t += dt) { const f = IC.icStep(ic, { ric: 1 }, 7.9e6, 1e6, 300, 305, dt); nmax = Math.max(nmax, f.n); wl = Math.max(wl, f.wl); }
      assert.ok(nmax < 1.02, `dt ${dt}: speed peaks at ${nmax.toFixed(3)}`);
      assert.ok(wl < 2 * IC.RCIC.WS, `dt ${dt}: steam flow peaks at ${(wl / IC.RCIC.WS * 100).toFixed(0)} % of rated`);
      assert.ok(ic.g > 0.2 && ic.g < 0.5, `governor holds rated speed throttled (${ic.g.toFixed(2)})`);
    }
  });

  test('overspeed: the governor valve fails open, the mechanical trip shuts the trip and throttle valve', () => {
    for (const dt of [0.25, 1, 2]) {
      const { s, c, k } = running(BS.rcicSwitch, dt);
      assert.ok(s.f.ic.n > 0.8 && !s.f.ic.tr, 'running');
      BS.fail(s, 'icg', true);
      let nmax = 0, t1 = 0;
      for (let t = 0; t < 60; t += dt) { BS.step(s, K.update(k, s, c, dt), dt); nmax = Math.max(nmax, s.f.ic.nx); if (!t1 && s.f.ic.tr) t1 = t + dt; }
      assert.ok(t1 > 0 && t1 <= 3, `dt ${dt}: tripped after ${t1} s`);
      assert.ok(nmax > IC.OVS && nmax < 1.35, `dt ${dt}: speed peaks at ${(nmax * 100).toFixed(0)} %`);
      assert.ok(s.f.ic.x.tt === 0 && s.f.ic.ws === 0 && s.f.ic.n < 0.1, `dt ${dt}: no steam, coasting down`);
      assert.ok(s.f.trip.rtt && s.rps.log.some(e => /RCIC turbine overspeed/.test(e.text)), 'logged and latched');
      // repaired, the valve stays shut until the trip is reset and the operator opens it
      BS.fail(s, 'icg', false); BS.rcicSwitch(s, 'tt', true);
      BS.step(s, K.update(k, s, c, dt), dt); assert.equal(s.ic.sw.tt, false, 'held shut while the trip is in');
      BS.reset(s); BS.rcicSwitch(s, 'tt', true);
      for (let t = 0; t < 120; t += dt) BS.step(s, K.update(k, s, c, dt), dt);
      assert.ok(!s.f.trip.rtt && s.f.ic.n > 0.8 && s.f.ic.n < 1.01, `dt ${dt}: runs again (${s.f.ic.n.toFixed(2)})`);
    }
  });

  test('loss of suction: the governor holds the speed under the overspeed trip; the low suction trip stops the turbine', () => {
    const dt = 0.25, { s, c, k } = running(BS.rcicSwitch, dt);
    BS.rcicSwitch(s, 'cst', false);
    let nmax = 0;
    for (let t = 0; t < 40; t += dt) { BS.step(s, K.update(k, s, c, dt), dt); nmax = Math.max(nmax, s.f.ic.nx); }
    assert.ok(nmax < IC.OVS, `speed peaks at ${(nmax * 100).toFixed(0)} %`);
    assert.ok(s.f.trip.rtt && s.rps.lat.icS && !s.rps.lat.icO, 'low suction pressure trip, no overspeed');
    assert.equal(s.f.ic.x.tt, 0, 'trip and throttle valve shut');
  });

  test('steam line break: high flow isolates after 3 s, the isolation valves close against it', () => {
    for (const dt of [0.25, 1, 2]) {
      const s = ratedP(), c = RATED_C(), k = K.init(c, s);
      for (let t = 0; t < 10; t += dt) BS.step(s, K.update(k, s, c, dt), dt);
      const M0 = s.M, pool0 = s.pool.M; BS.fail(s, 'icb', true);
      let wb = 0, lost = 0, ti = 0, te = 0;
      for (let t = 0; t < 60; t += dt) {
        BS.step(s, K.update(k, s, c, dt), dt); const f = s.f.ic; wb = Math.max(wb, f.wb); lost += f.wb * dt;
        if (!ti && s.f.trip.rci) ti = t + dt; if (ti && !te && f.wb === 0) te = t + dt;
      }
      near(wb, 75, 10, `dt ${dt}: about 75 kg/s through the break`);
      assert.ok(ti >= 3 && ti <= 3 + 2 * dt + 1, `dt ${dt}: isolated after ${ti} s`);
      assert.ok(te > ti + 10 && te < ti + IC.MOVT + 2 * dt, `dt ${dt}: break flow stops ${te - ti} s later`);
      assert.ok(lost > 500 && lost < 1500, `dt ${dt}: ${lost.toFixed(0)} kg of steam lost`);
      assert.equal(s.f.ic.ws, 0, 'none reaches the turbine');
      assert.ok(Math.abs(s.pool.M - pool0) < 1, 'the break steam does not go to the pool');
      assert.ok(s.rps.log.some(e => /RCIC steam line high flow/.test(e.text)), 'logged');
      // the reset holds while the break is there: reopening the isolation valves isolates again
      BS.reset(s); assert.ok(!s.rps.lat.icW, 'resets once the flow is gone');
      BS.rcicSwitch(s, 'i1', true); BS.rcicSwitch(s, 'i2', true);
      for (let t = 0; t < 40; t += dt) BS.step(s, K.update(k, s, c, dt), dt);
      assert.ok(s.rps.lat.icW && !s.ic.sw.i1, `dt ${dt}: isolated again`);
    }
  });

  test('protection: the high flow trip waits 3 s; overspeed and low suction trip the trip and throttle valve', () => {
    const OK = { P: 7e6, lin: 35, aprm: 0, ms: 1, sv: 1, fsp: 0, spd: 0, plu: false, Pl: 6.7e6, Pc: 7e3, wst: 0 };
    const r = R.rpsInit('run');
    assert.equal(R.rpsCheck(r, { ...OK, icw: 3.5 }, 10).rci, false, 'not at once');
    assert.equal(R.rpsCheck(r, { ...OK, icw: 3.5 }, 12).rci, false, 'not after 2 s');
    assert.equal(R.rpsCheck(r, { ...OK, icw: 0.5 }, 12.5).rci, false, 'the flow drops back');
    assert.equal(R.rpsCheck(r, { ...OK, icw: 3.5 }, 13).rci, false, 'and comes back: the delay starts again');
    assert.equal(R.rpsCheck(r, { ...OK, icw: 3.5 }, 16).rci, true, 'trips after 3 s');
    const q = R.rpsInit('run');
    assert.equal(R.rpsCheck(q, { ...OK, icot: true }, 1).rtt, true, 'overspeed');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, ics: true }, 1).rtt, true, 'low suction');
    const ic = IC.icInit(true); IC.protect(ic, { init: false, trip: false, iso: false, tt: true });
    assert.ok(!ic.sw.tt && ic.tr, 'the turbine trip shuts the trip and throttle valve');
    IC.rcicSwitch(ic, 'tt', true); assert.ok(ic.sw.tt && !ic.tr, 'the operator opens it again');
  });
});
