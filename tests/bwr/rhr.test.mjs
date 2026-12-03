// RHR (src/bwr/rhr.ts and its wiring in sim.ts, rps.ts, control.ts): the pump, lines and heat exchanger on their
// own, the protection, then the plant in shutdown cooling, pool cooling and LPCI.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as RH from '../../src/bwr/rhr.ts';
import * as R from '../../src/bwr/rps.ts';
import * as BS from '../../src/bwr/sim.ts';
import { B, K, near, runPlant, NOFEED, RATED_C, P0, W0, FV0, CV0 } from './helpers.mjs';

describe('bwr: rhr', () => {
  const ps = RH.PSP;
  const lineUp = (s, on, off = []) => { for (const k of on) B.rhrSwitch(s, k, true); for (const k of off) B.rhrSwitch(s, k, false); };

  test('pump and lines: 8600 gpm (Peach Bottom) to the vessel at 20 psi over the drywell, nothing past shutoff, min-flow about 60 kg/s', () => {
    near(RH.rhFlows(1, 0.25e6, ps, 1, 0, 0).wi, RH.WRH, 1, 'rated injection');
    near(RH.rhFlows(1, 7e6, ps, 0, 1, 0).wr, RH.WRH, 1, 'rated return to the pool');
    assert.equal(RH.rhFlows(1, ps + RH.RH0 + 0.05e6, ps, 1, 0, 0).wi, 0, 'no injection above shutoff');
    near(RH.rhFlows(1, 7e6, ps, 1, 0, 1).wm, 60, 2, 'min-flow at shutoff');
    near(RH.WRH / 0.0630902 / 0.995, 8600, 50, 'gpm');
  });

  test('heat exchanger: effectiveness below 1, nothing without service water', () => {
    const Q = RH.hxQ(RH.WRH, 330, RH.WSW, 303);
    assert.ok(Q > 0.3 * 2.09e6 * 27 && Q < 2.09e6 * 27, `Q ${(Q / 1e6).toFixed(1)} MW`);
    assert.equal(RH.hxQ(RH.WRH, 330, 0, 303), 0);
    assert.equal(RH.hxQ(RH.WRH, 300, RH.WSW, 303), 0, 'no heat from colder water');
  });

  test('protection: L1 starts LPCI, the injection valve opens only below its permissive; L3 isolates shutdown cooling', () => {
    const OK = { P: 7e6, lin: 35, aprm: 0, ms: 1, sv: 1, fsp: 0, spd: 0, plu: false, Pl: 6.7e6, Pc: 7e3, wst: 0 };
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, lin: -165 }, 1).lpi, true, 'L1 initiation');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, lin: -100 }, 1).lpi, false, 'not at L2');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, Pdw: 0.13e6 }, 1).lpi, false, 'high drywell pressure alone does not start it (Peach Bottom)');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, Pdw: 0.13e6, P: 2e6 }, 1).lpi, true, 'with the vessel below 450 psig it does');
    assert.equal(R.rpsCheck(R.rpsInit('run'), { ...OK, lin: -5 }, 1).rso, true, 'L3 isolates shutdown cooling');
    assert.equal(R.rpsCheck(R.rpsInit('run'), OK, 1).rso, false, 'not latched at power');
    const rh = RH.rhInit(); rh.sw.sdc = true; rh.sw.ret = true;
    RH.rhProtect(rh, { lpi: true, perm: false, sdi: false });
    assert.ok(rh.sw.pmp && rh.sw.pool && !rh.sw.sdc && !rh.sw.ret && !rh.sw.inj, 'pump started, lined up to the pool, injection still shut');
    RH.rhProtect(rh, { lpi: true, perm: true, sdi: false }); assert.ok(rh.sw.inj, 'injection opens below the permissive');
    rh.sw.inj = false; RH.rhProtect(rh, { lpi: true, perm: true, sdi: false }); assert.ok(!rh.sw.inj, 'the operator can shut it again');
    rh.sw.inj = true; RH.rhProtect(rh, { lpi: false, perm: false, sdi: false }); assert.ok(!rh.sw.inj, 'held shut above the permissive');
    rh.sw.sdc = true; RH.rhProtect(rh, { lpi: false, perm: true, sdi: true }); assert.ok(!rh.sw.sdc, 'shutdown cooling suction held shut');
    // the plant at rated pressure: neither the injection valve nor the shutdown cooling suction opens
    const s = BS.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 }), c = RATED_C(), k = K.init(c, s);
    lineUp(s, ['pmp', 'inj', 'sdc']);
    for (let i = 0; i < 30; i++) BS.step(s, K.update(k, s, c, 1), 1);
    assert.ok(!s.f.rh.sw.inj && !s.f.rh.sw.sdc && s.f.rh.x.inj === 0 && s.f.rh.x.sdc === 0, 'both held shut at 7 MPa');
    assert.ok(s.f.rh.n > 0.99 && s.f.rh.src === 'pool' && s.f.rh.wm > 40, `pump on min-flow (${s.f.rh.wm.toFixed(0)} kg/s)`);
  });

  test('shutdown cooling: the vessel cools through the heat exchanger, its water comes back', () => {
    const s = B.init({ P: 0.6e6, L: 14.3, mg: 0.2 }), T0 = s.d.T, Mp = s.pool.M;
    lineUp(s, ['pmp', 'swp', 'sdc', 'inj'], ['pool']);
    let out = 0, Q = 0;const M0 = s.M;
    runPlant(s, { heat: 10e6, ...NOFEED, cv: 0, srv: [], rsw: 1 }, 1800, 1, x => { out += x.f.wst; Q = Math.max(Q, x.f.rh.Q); return true; });
    assert.equal(B.fault(s), '');
    assert.equal(s.f.rh.src, 'sdc');
    near(s.f.rh.wi, s.f.rh.wsd, 1e-6, 'what it draws it returns');
    near(s.M - M0, -out, 1e-6 * M0, 'vessel mass: only the steam to the line leaves');
    near(s.pool.M, Mp, 1e-6, 'the pool is out of it');
    assert.ok(Q > 60e6, `heat exchanger ${(Q / 1e6).toFixed(0)} MW at the start`);
    assert.ok(s.d.T < T0 - 40, `cooled ${(T0 - s.d.T).toFixed(0)} K in 30 minutes`);
    // less service water, less cooling
    const a = B.init({ P: 0.6e6, L: 14.3, mg: 0.2 }), b = B.init({ P: 0.6e6, L: 14.3, mg: 0.2 });
    for (const x of [a, b]) lineUp(x, ['pmp', 'swp', 'sdc', 'inj'], ['pool']);
    runPlant(a, { heat: 10e6, ...NOFEED, cv: 0, srv: [], rsw: 1 }, 120, 1); runPlant(b, { heat: 10e6, ...NOFEED, cv: 0, srv: [], rsw: 0.2 }, 120, 1);
    assert.ok(b.f.rh.Q < 0.6 * a.f.rh.Q, 'throttled service water');
  });

  test('LPCI: from the pool into the vessel at low pressure, started by L1', () => {
    const s = BS.init({ P: 0.5e6, L: BS.fromIn(BS.LV.L1 - 10), mg: 0.2 }), M0 = s.M, Mp = s.pool.M;
    let wmax = 0, out = 0, tL3 = 0;
    for (let i = 0; i < 300 && !tL3; i++) {
      BS.step(s, { heat: 20e6, ...NOFEED, cv: 0, srv: [] }, 1); assert.equal(BS.fault(s), '');
      wmax = Math.max(wmax, s.f.rh.wi); out += s.f.wst + s.f.whvs; if (BS.toIn(s.d.level) > BS.LV.L3) tL3 = i + 1;
    }
    assert.ok(s.rps.log.some(e => /LPCI initiation/.test(e.text)), 'logged');
    assert.ok(wmax > 550, `injection ${wmax.toFixed(0)} kg/s`);
    assert.ok(tL3 > 60 && tL3 < 240, `back to L3 after ${tL3} s`);
    near(s.M - M0 + out, Mp - s.pool.M, 1e-6 * M0, 'the vessel gains what the pool loses');
  });

  test('pool cooling and its controller: min-flow shut with the return open, open with everything shut', () => {
    const s = B.init({ P: 7e6, L: 14.3, mg: 0.2, tpool: 45 }), c = { ...RATED_C(), rsw: 100 }, k = K.init(c, s);
    lineUp(s, ['pmp', 'swp', 'ret']);
    for (let i = 0; i < 120; i++) BS.step(s, { ...K.update(k, s, c, 1), heat: 0, ...NOFEED, cv: 0, srv: [] }, 1);
    assert.ok(s.f.rh.wr > 500 && s.f.rh.xm < 0.01, `return ${s.f.rh.wr.toFixed(0)} kg/s, min-flow shut`);
    assert.ok(s.f.rh.Q > 10e6, `pool cooling ${(s.f.rh.Q / 1e6).toFixed(1)} MW`);
    lineUp(s, [], ['ret']);
    for (let i = 0; i < 60; i++) BS.step(s, { ...K.update(k, s, c, 1), heat: 0, ...NOFEED, cv: 0, srv: [] }, 1);
    assert.ok(s.f.rh.xm > 0.99 && s.f.rh.wm > 40, 'min-flow open');
  });
});
