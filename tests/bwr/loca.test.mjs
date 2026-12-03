// Loss-of-coolant accident and main steam line break (src/bwr/containment.ts, the break flows and the drywell; their
// wiring in sim.ts and rps.ts): the critical flow and the drywell on their own, then the plant at rated power
// with the protection on.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/bwr/containment.ts';
import * as BS from '../../src/bwr/sim.ts';
import * as common from '../../src/common.ts';
import { K, near, P0, W0, FV0, CV0, RATED_C } from './helpers.mjs';

describe('bwr: loca', () => {
  const ratedP = () => BS.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 });
  const psig = P => (P - 101325) / 6894.757;
  // rated, settled 10 s, then the event; on(s, t) each step; stops at a fault (returned)
  const run = (event, seconds, dt = 1, on) => {
    const s = ratedP(), c = RATED_C(), k = K.init(c, s);
    for (let t = 0; t < 10; t += dt) BS.step(s, K.update(k, s, c, dt), dt);
    const t0 = s.t; event(s);
    let fault = '';
    for (let t = 0; t < seconds; t += dt) {
      BS.step(s, K.update(k, s, c, dt), dt); fault = BS.fault(s); if (fault) break; if (on) on(s, s.t - t0);
    }
    return { s, t0, fault, at: k => { const e = s.rps.log.find(e => e.text === k); return e ? e.t - t0 : null; } };
  };

  test('critical flow: the HEM flux for saturated water, more for subcooled, none without a pressure difference', () => {
    near(C.gSat(7e6), 26450, 300, 'about 26.5 t/m²/s at 7 MPa');
    near(C.gSat(1e6), 6440, 150, 'about 6.4 t/m²/s at 1 MPa');
    const T = common.Tsat(7e6);
    assert.ok(C.breakFlow(0.01, 7e6, T - 20, 0.1e6) > C.breakFlow(0.01, 7e6, T, 0.1e6) * 1.2, 'subcooled water flows faster');
    near(C.breakFlow(0.02, 7e6, T, 0.1e6), 0.02 * C.gSat(7e6), 1, 'saturated: the flux times the area');
    assert.equal(C.breakFlow(0.02, 0.2e6, 380, 0.2e6), 0, 'none at the back pressure');
  });

  test('drywell: at rest nothing changes; a steam-water flow pressurises it and the vents pass it to the pool', () => {
    const p = { M: C.MPOOL, T: C.TP0 }, dw = C.dwInit(p.T), P0d = C.dwP(dw);
    near(P0d, 101325, 1, 'atmospheric');
    for (let i = 0; i < 100; i++) C.dwStep(dw, 0, 0, p, 2);
    near(C.dwP(dw), P0d, 1, 'steady with no break');
    let r; for (let i = 0; i < 60; i++) { r = C.dwStep(dw, 300, 1.27e6, p, 1); p.M += (r.wvs + r.wl); }
    assert.ok(psig(r.P) > 2 && psig(r.P) < 56, `pressurised to ${psig(r.P).toFixed(1)} psig`);
    assert.ok(r.wv > 0 && r.wvs > 0, 'the vents pass gas and steam');
    assert.ok(psig(r.Pw) > 1, 'the wetwell air is compressed by the vented nitrogen');
    near(r.P - r.Pw, 995 * 9.81 * C.ZSUB, 3e3, 'the drywell sits the vents\' submergence above the wetwell');
    // the break stops: the structures condense the steam, the drywell falls below the wetwell, the vacuum breakers open
    let vb = 0; for (let i = 0; i < 1800; i++) { r = C.dwStep(dw, 0, 0, p, 1); vb = Math.max(vb, r.wvb); }
    assert.ok(vb > 0, 'the vacuum breakers return air');
    assert.ok(r.Pw - r.P < C.DPVB + 500, 'held near their setting');
  });

  test('3 in recirculation line break: drywell pressure scrams and starts HPCI (not LPCI, the vessel at pressure); HPCI refills the vessel', () => {
    let pk = 0, lmin = 99;
    const { s, fault, at } = run(s => BS.loca(s, BS.LOCA[0]), 300, 1, s => { pk = Math.max(pk, s.f.dw.P); lmin = Math.min(lmin, s.f.lin); });
    assert.equal(fault, '', 'no fault');
    const t = at('Drywell high pressure');
    assert.ok(t != null && t < 15, `drywell high pressure after ${t} s`);
    assert.ok(at('Drywell high pressure: HPCI initiation') === t, 'HPCI initiation');
    assert.equal(at('Drywell high pressure and reactor low pressure: LPCI initiation'), null, 'no LPCI initiation at pressure');
    assert.ok(s.scram, 'scrammed');
    assert.ok(lmin > BS.LV.L2, `HPCI holds the level above L2 (lowest ${lmin.toFixed(0)} in)`);
    assert.ok(at('Reactor high level (L8): HPCI trip') != null, 'and refills it to L8');
    assert.ok(psig(pk) > 5 && psig(pk) < 20, `drywell peaks at ${psig(pk).toFixed(1)} psig`);
    assert.ok(s.f.Tp > BS.TP0 + 0.5, 'the pool warms');
  });

  test('6 in break: the level falls well below L2 and the vessel depressurises through the break; LPCI refills it', () => {
    let lmin = 99, tin = 0;
    const { s, fault, at } = run(s => BS.loca(s, BS.LOCA[1]), 480, 1, (s, t) => { lmin = Math.min(lmin, s.f.lin); if (!tin && s.f.rh.wi > 100) tin = t; });
    assert.ok(fault === '' || fault === 'flooded', `no uncovery (${fault})`);
    assert.ok(lmin < BS.LV.L2 - 40 && lmin > BS.LV.L1 - 20, `level down to ${lmin.toFixed(0)} in, near L1, above the fuel`);
    assert.ok(tin > 200 && tin < 480, `LPCI injects after ${tin} s`);
    assert.ok(s.f.lin > BS.LV.L3, 'refilled');
    const td = at('Drywell high pressure'); assert.ok(td != null && td < 10, `drywell high pressure after ${td} s`);
  });

  test('double-ended recirculation suction break: the core uncovers within seconds (reflood: cs.test.mjs)', () => {
    let pk = 0;
    const r = [0.25, 1].map(dt => {
      let t1 = null; const o = run(s => BS.loca(s, BS.LOCA[2]), 60, dt, (s, t) => { pk = Math.max(pk, s.f.dw.P); if (t1 == null && s.d.level < BS.Z.TAF) t1 = t; });
      return { ...o, t1 };
    });
    for (const { fault, t1 } of r) { assert.equal(fault, ''); assert.ok(t1 != null && t1 < 10, `in ${t1} s`); }
    assert.ok(psig(pk) > 20 && psig(pk) < 56, `drywell at ${psig(pk).toFixed(0)} psig, under the design pressure`);
  });

  test('main steam line break: nearly twice rated steam flow, the high flow isolation shuts the MSIVs within 5 s', () => {
    for (const dt of [0.25, 1]) {
      let wmax = 0, lost = 0;
      const { s, fault, at } = run(s => BS.fail(s, 'msb', true), 60, dt, s => { wmax = Math.max(wmax, s.f.wst); lost += s.f.wbk * dt; });
      assert.equal(fault, '');
      near(wmax / BS.WR, 1.8, 0.2, `dt ${dt}: line flow`);
      const ti = at('Main steam line high flow'); assert.ok(ti != null && ti <= dt + 0.01, `isolation at once (${ti} s)`);
      assert.ok(Math.max(...s.ms) === 0 && s.f.wbk === 0, `dt ${dt}: MSIVs shut, no more flow`);
      assert.ok(s.scram, 'scrammed on MSIV closure');
      assert.ok(lost > 2000 && lost < 8000, `dt ${dt}: ${(lost / 1000).toFixed(1)} t of steam lost`);
      near(psig(s.f.dw.P), 0, 0.5, 'outside containment: the drywell sees nothing');
    }
  });
});
