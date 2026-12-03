// Core spray (src/bwr/cs.ts), the fuel heat-up of an uncovered core (src/bwr/heatup.ts) and the reflood limit of a
// recirculation suction break (sim.ts): the pump on its own, the heat-up on its own, then the plant at rated power
// with the protection on through a double-ended break and a 6 in break with HPCI lost.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as CS from '../../src/bwr/cs.ts';
import * as HU from '../../src/bwr/heatup.ts';
import * as BS from '../../src/bwr/sim.ts';
import * as common from '../../src/common.ts';
import { K, near, P0, W0, FV0, CV0, RATED_C } from './helpers.mjs';

describe('bwr: core spray', () => {
  const psig = P => (P - 101325) / 6894.757, C = T => T - 273.15;
  // rated, settled 10 s, then the event; on(s, t, c) each step (c the settings, to work the panel); stops at a fault
  const run = (event, seconds, dt = 1, on) => {
    const s = BS.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 }), c = RATED_C(), k = K.init(c, s);
    for (let t = 0; t < 10; t += dt) BS.step(s, K.update(k, s, c, dt), dt);
    const t0 = s.t; event(s);
    let fault = '';
    for (let t = 0; t < seconds; t += dt) {
      if (on) on(s, s.t - t0, c);
      BS.step(s, K.update(k, s, c, dt), dt); fault = BS.fault(s); if (fault) break;
    }
    return { s, t0, fault, at: k => { const e = s.rps.log.find(e => e.text === k); return e ? e.t - t0 : null; } };
  };
  // the pump running, lined up, with the injection valve x open, at vessel pressure P (steady)
  const pumpAt = (P, x = 1) => {
    const cs = CS.csInit(); cs.sw.pmp = true; cs.sw.inj = x > 0; let f;
    for (let i = 0; i < 120; i++) f = CS.csStep(cs, { csm: 0 }, P, 305, 1);
    return f;
  };

  test('pump: 6250 gpm at 105 psid over the drywell, nothing above its shutoff head, 40 kg/s on min-flow', () => {
    near(pumpAt(CS.CPR).wi, CS.WCS, 0.02 * CS.WCS, 'rated flow into the vessel at 105 psid');
    near(CS.WCS, 392, 3, '6250 gpm');
    assert.equal(pumpAt(3e6).wi, 0, 'above the shutoff head the check valve stays shut');
    assert.ok(pumpAt(1.5e6).wi > 0.4 * CS.WCS, 'some flow at 1.5 MPa');
    const cs = CS.csInit(); cs.sw.pmp = true; let f; for (let i = 0; i < 60; i++) f = CS.csStep(cs, { csm: 1 }, 7e6, 305, 1);
    near(f.wm, 40, 2, 'min-flow: about 40 kg/s at shutoff');
  });

  test('heat-up: an uncovered node heats on its own heat, a covered one quenches; the energy is all accounted for', () => {
    const hu = HU.huInit(), s = new Array(BS.NZ).fill(1), Ts = 400, q = 60e6;
    let r = HU.huStep(hu, { q, s, L: BS.Z.TAF + 5, Ts, wst: 0, wsp: 0, dhs: 0 }, 1);
    near(r.Qf, q, 1, 'covered: all the heat to the water');
    near(r.f.pct, Ts, 1e-6, 'at saturation');
    let stored = 0;
    for (let i = 0; i < 100; i++) { r = HU.huStep(hu, { q, s, L: BS.Z.BAF, Ts, wst: 0, wsp: 0, dhs: 0 }, 1); stored += q - r.Qf; }
    near(r.f.pct - Ts, 100 * q / BS.NZ / HU.CN, 1, 'uncovered, no cooling: adiabatic, q/C per second');
    let back = 0; for (let i = 0; i < 300; i++) { r = HU.huStep(hu, { q: 0, s, L: BS.Z.TAF + 5, Ts, wst: 0, wsp: 0, dhs: 0 }, 1); back += r.Qf; }
    near(back, stored, 1e-6 * stored, 'reflooded: the stored heat comes back to the water');
    near(r.f.pct, Ts, 1, 'quenched');
    // spray takes the heat of the top nodes first
    for (let i = 0; i < 100; i++) HU.huStep(hu, { q, s, L: BS.Z.BAF, Ts, wst: 0, wsp: 0, dhs: 0 }, 1);
    r = HU.huStep(hu, { q, s, L: BS.Z.BAF, Ts, wst: 0, wsp: 300, dhs: 2.4e6 }, 1);
    assert.ok(r.f.Qsp > 0 && r.f.T[BS.NZ - 1] < r.f.T[0] + 1e-9, 'spray cools from the top');
  });

  test('3 in break: drywell high pressure at full reactor pressure starts neither core spray nor LPCI (Peach Bottom)', () => {
    const { s, at } = run(s => BS.loca(s, BS.LOCA[0]), 120);
    assert.equal(at('Drywell high pressure and reactor low pressure: LPCI initiation'), null, 'LPCI not');
    assert.equal(at('Drywell high pressure and reactor low pressure: core spray initiation'), null, 'core spray not');
    assert.ok(!s.f.trip.csi && s.f.cs.n === 0, 'pump stopped');
  });

  test('double-ended recirculation suction break: the core uncovers, LPCI and core spray reflood it to two-thirds height and hold the cladding far below 1204 °C', () => {
    for (const dt of [0.5, 1]) {
      let pct = 0, tu = null, tcs = null, tr = null;
      const { s, fault, at } = run(s => BS.loca(s, BS.LOCA[2]), 900, dt, (s, t) => {
        pct = Math.max(pct, s.f.hu.pct); if (tu == null && s.f.hu.unc > 0.2) tu = t;
        if (tcs == null && s.f.cs.wi > 100) tcs = t; if (tr == null && t > 60 && s.d.level > BS.Z.JP) tr = t;
      });
      assert.equal(fault, '', `dt ${dt}: runs on`);
      assert.ok(tu != null && tu < 15, `dt ${dt}: core uncovered after ${tu} s`);
      assert.ok(at('Drywell high pressure and reactor low pressure: core spray initiation') != null, 'core spray initiated');
      assert.ok(tcs != null && tcs < 60, `dt ${dt}: core spray injects after ${tcs} s`);
      assert.ok(tr != null && tr < 300, `dt ${dt}: reflooded to the jet pumps after ${tr} s`);
      near(s.d.level, BS.Z.JP + 0.1, 0.3, `dt ${dt}: held at two-thirds core height`);
      assert.ok(C(pct) > 300 && C(pct) < 600, `dt ${dt}: peak cladding ${C(pct).toFixed(0)} °C`);
      assert.ok(s.f.cs.wi > 0.95 * BS.WCS && s.f.rh.wi > 500, 'both still injecting');
    }
  });

  test('the same break without core spray: the top of the core heats past 1204 °C and the model stops', () => {
    const { s, fault, t0 } = run(s => BS.loca(s, BS.LOCA[2]), 1800, 1, s => BS.csSwitch(s, 'pmp', false));
    assert.equal(fault, 'clad');
    assert.ok(s.t - t0 > 300, `after ${(s.t - t0).toFixed(0)} s`);
    assert.ok(s.f.hu.zp > BS.NZ * 2 / 3, 'in the uncovered top third');
  });

  test('6 in break with HPCI lost: core spray starts at L1 but cannot inject until the operator opens SRVs', () => {
    let tL1 = null, tin = null, pct = 0, Pin = 0;
    const { s, fault } = run(s => { BS.fail(s, 'hpb'); BS.loca(s, BS.LOCA[1]); }, 900, 1, (s, t, c) => {
      if (tL1 == null && s.f.lin < BS.SP.L1) tL1 = t;
      if (tL1 != null && t > tL1 + 60) c.srv = Array(BS.NV).fill(false).map((_, i) => i < 5);
      if (tL1 != null && t > tL1 + 30 && t < tL1 + 60) {
        assert.ok(s.f.cs.n > 0.99 && s.f.cs.wi === 0 && s.f.cs.x.inj === 0, 'running on min-flow, injection valve shut');
        assert.ok(s.f.cs.xm > 0.5, 'min-flow valve open');
      }
      if (tin == null && s.f.cs.wi > 50) { tin = t; Pin = s.d.P; }
      pct = Math.max(pct, s.f.hu.pct);
    });
    assert.ok(fault === '' || fault === 'flooded', `no clad fault (${fault})`);
    assert.ok(tL1 != null && tL1 < 300, `L1 after ${tL1} s`);
    assert.ok(tin != null && psig(Pin) < 450, `injects below 450 psig (${psig(Pin).toFixed(0)} psig)`);
    assert.ok(s.f.cs.xm === 0, 'min-flow shut on high flow');
    assert.ok(C(pct) < 600, `peak cladding ${C(pct).toFixed(0)} °C`);
    assert.ok(s.d.level > BS.Z.TAF, 'reflooded above the fuel');
  });
});
