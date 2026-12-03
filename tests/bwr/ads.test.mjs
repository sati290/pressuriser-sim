// Automatic depressurisation system (src/bwr/ads.ts; its wiring in sim.ts): the logic on its own, then a small
// break with HPCI lost at rated power, with ADS and with it inhibited.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../../src/bwr/ads.ts';
import * as BS from '../../src/bwr/sim.ts';
import { K, P0, W0, FV0, CV0, RATED_C } from './helpers.mjs';

describe('bwr: ads', () => {
  const psig = P => (P - 101325) / 6894.757;
  const L1 = BS.LV.L1, L3 = BS.LV.L3, up = BS.ADS_PCS + 1e5;
  // n steps of 1 s with the signals g; returns the last readings and the log
  const run = (a, g, n) => { const log = []; let r; for (let i = 0; i < n; i++) r = A.adsStep(a, { L1, L3, pcs: 0, plp: 0, dwh: false, ...g }, 1, t => log.push(t)); return { r, log }; };

  test('logic: L1 and high drywell pressure start the 120 s timer; it opens the valves with a low-pressure pump up', () => {
    const a = A.adsInit();
    let { r } = run(a, { lin: L1 - 1 }, 60);
    assert.equal(r.ti, null, 'L1 alone: no timer before the bypass');
    ({ r } = run(a, { lin: L1 - 1, dwh: true }, 60));
    assert.ok(r.ti > 59 && r.ti <= 61, `timing, ${r.ti} s left`);
    ({ r } = run(a, { lin: L1 - 1 }, 61));
    assert.ok(r.on && !r.open, 'timed out (the drywell signal sealed in); no pump: shut');
    const lp = BS.ADS_PLP + 1e5;
    ({ r } = run(a, { lin: L1 - 1, plp: lp }, 1));
    assert.ok(r.open, 'LPCI discharge pressure up: open');
    ({ r } = run(a, { lin: L3 + 50, plp: lp }, 1));
    assert.ok(r.open, 'sealed in: the level recovering does not close them');
    ({ r } = run(a, { lin: L3 + 50 }, 1));
    assert.ok(!r.open, 'all the low-pressure pumps stopped: shut');
  });

  test('logic: the confirmatory L3, the drywell bypass after 13 min of L1, reset and inhibit', () => {
    const a = A.adsInit();
    assert.equal(run(a, { lin: L1 - 1, L3: L1 - 2, dwh: true, pcs: up }, 200).r.on, false, 'L1 without the confirmatory L3 (its instrument reading high) does nothing');
    const b = A.adsInit();
    let { r, log } = run(b, { lin: L1 - 1, pcs: up }, A.ADS_TB + 1);
    assert.ok(r.by && log.includes('ADS drywell pressure bypass timed out'), 'bypass after 13 min');
    ({ r } = run(b, { lin: L1 - 1, pcs: up }, A.ADS_TI));
    assert.ok(r.open, 'then the 120 s timer opens them');
    A.adsReset(b);
    ({ r } = run(b, { lin: L1 - 1, pcs: up }, 60));
    assert.ok(!r.open && r.ti == null && r.tb > A.ADS_TB - 61, 'reset with L1 still in and no drywell signal: shut, the bypass timer starts over');
    A.adsInhibit(b, true);
    ({ r } = run(b, { lin: L1 - 1, pcs: up, dwh: true }, 300));
    assert.ok(!r.open && r.ti == null, 'inhibited: no timer, shut');
  });

  // rated, settled, then a 3 in recirculation line break with HPCI's steam isolated (closed by the operator)
  const brk = (inhibit, seconds, on) => {
    const s = BS.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 }), c = RATED_C(), k = K.init(c, s);
    for (let t = 0; t < 10; t++) BS.step(s, K.update(k, s, c, 1), 1);
    BS.hpciSwitch(s, 'i1', false); BS.hpciSwitch(s, 'i2', false);
    if (inhibit) BS.adsInhibit(s, true);
    BS.loca(s, BS.LOCA[0]); const t0 = s.t; let fault = '';
    for (let t = 0; t < seconds; t++) { BS.step(s, K.update(k, s, c, 1), 1); fault = BS.fault(s); if (fault) break; on(s, s.t - t0); }
    return { s, fault, at: x => { const e = s.rps.log.find(e => e.text === x); return e ? e.t - t0 : null; } };
  };

  test('3 in break, HPCI lost: L1 after about 18 min, ADS blows down 2 min later, LPCI and core spray refill the vessel', () => {
    let lmin = 99, tin = null, nads = 0;
    const { s, fault, at } = brk(false, 1500, (s, t) => {
      lmin = Math.min(lmin, s.f.lin); if (tin == null && s.f.rh.wi > 100) tin = t; if (s.f.ads.open) nads = Math.max(nads, s.f.nsrv);
    });
    const t1 = at('ADS initiation timer started'), t2 = at('ADS initiation timed out');
    assert.ok(t1 > 800 && t1 < 1300, `timer started at L1 after ${t1} s`);
    assert.ok(Math.abs(t2 - t1 - A.ADS_TI) <= 2, 'and timed out 120 s later');
    assert.equal(nads, 5, 'five SRVs open');
    assert.ok(tin > t2 && tin < t2 + 300, `LPCI injects ${tin - t2} s after the blowdown`);
    assert.ok(lmin > BS.LV.L1 - 120, `lowest level ${lmin.toFixed(0)} in`);
    assert.ok(fault === '' || fault === 'flooded', `no core damage (${fault})`);
    assert.ok(s.f.lin > BS.LV.L3, 'refilled');
    assert.ok(s.f.hu.pct < 1000, 'cladding back down');
  });

  test('3 in break, HPCI lost, ADS inhibited: the vessel stays at pressure and the core heats up', () => {
    let wi = 0;
    const { s, at } = brk(true, 1800, s => { wi = Math.max(wi, s.f.rh.wi + s.f.cs.wi); });
    assert.equal(at('ADS initiation timer started'), null, 'no timer');
    assert.equal(s.f.nsrv > 0 && s.f.ads.open, false, 'no ADS valves');
    assert.ok(psig(s.d.P) > 450, `still at ${psig(s.d.P).toFixed(0)} psig`);
    assert.equal(wi, 0, 'no low-pressure injection');
    assert.ok(s.f.lin < BS.LV.L1, 'below L1');
  });
});
