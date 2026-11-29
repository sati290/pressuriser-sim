// BWR cold shutdown: air in the vessel dome and the reactor head vent.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { B, K, near, MPa, runPlant, RATED_C } from './helpers.mjs';
import * as BS from '../../src/bwr/sim.js';

describe('bwr: vent', () => {
  const COLD = { air: true, Tl: 40, L: 14.0, q: 0, rods: [0, 0, 0, 0], mg: 0.2, ms: 0, sv: 0, vac: false };
  const SHUT = { heat: 0, n: 0, fv: 0, ext: 0, cv: 0, bp: 0, ms1: false, ms2: false, sv: false, sj: false, srv: [], rp: true, mg: 0.2 };

  test('cold vented vessel: air fills the dome to atmospheric pressure; with the vent open it stays there', () => {
    const s = B.init(COLD);
    near(s.d.P, B.PATM, 1, 'atmospheric'); near(s.d.T - 273.15, 40, 1e-6, 'dome at the water temperature');
    near(s.d.ps, 7.38e3, 20, 'steam partial pressure p_sat(40 °C)'); assert.ok(s.d.Ma > 150, `air ${s.d.Ma} kg`);
    for (const dt of [0.25, 2]) {
      const x = B.init(COLD); runPlant(x, { ...SHUT, hv: true }, 3600, dt);
      near(x.d.P, B.PATM, 50, `still atmospheric dt=${dt}`); assert.equal(B.fault(x), '');
    }
  });

  test('the core water at 40 °C under air does not boil: no voids at power', () => {
    const s = B.init(COLD); runPlant(s, { ...SHUT, hv: true, heat: 30e6 }, 600, 1);
    assert.ok(s.f.ac < 1e-6, `core voids ${s.f.ac}`);
  });

  test('heat-up with the vent open: the steam pushes most of the air out by 99 °C; shut, the pressure rises', () => {
    for (const dt of [0.5, 2]) {
      const s = B.init(COLD); let air = s.Ma, out = 0;
      runPlant(s, { ...SHUT, hv: true, heat: 30e6, rw: 0.3 }, 5 * 3600, dt, x => { out += x.f.whva * dt; return x.d.Tl < 372.15 });
      assert.ok(s.d.Tl > 371.5, `reached 99 °C: ${s.d.Tl - 273.15}`);
      assert.ok(s.d.P > B.PATM && s.d.P < 0.13e6, `the 2-in vent holds the pressure near atmospheric: ${MPa(s.d.P)}`);
      near(air - out, s.Ma, 1e-6 * air, 'air mass: what left through the vent');
      assert.ok(s.Ma < 0.3 * air, `air mostly out: ${s.Ma} of ${air} kg dt=${dt}`);
      runPlant(s, { ...SHUT, hv: false, heat: 30e6, rw: 0.3 }, 1800, dt);
      assert.ok(s.d.P > 0.15e6, `vent shut: pressure rises ${MPa(s.d.P)} dt=${dt}`);
      assert.equal(B.fault(s), '');
    }
  });

  test('left open while boiling, the vent blows steam out of the vessel (too small to hold the pressure down)', () => {
    const s = B.init({ P: 0.1013e6, L: 14.0, q: 0, mg: 0.2, ms: 0, sv: 0, vac: false }), M0 = s.M;
    runPlant(s, { ...SHUT, hv: true, heat: 20e6 }, 1800, 1);
    assert.ok(s.f.whvs > 0.3 && s.d.P > 0.15e6 && s.f.whva === 0, `steam out ${s.f.whvs} kg/s at ${MPa(s.d.P)} MPa`);
    assert.ok(s.M < M0, 'vessel inventory lost');
  });

  test('colder water is more reactive: critical with fewer rods out at 40 °C than at 100 °C', () => {
    const c = B.init({ ...COLD, q: 1e5, rods: undefined }), h = B.init({ P: 0.1e6, L: 14.0, q: 1e5, mg: 0.2 });
    assert.ok(c.core.x[2] < h.core.x[2] - 0.04, `group 3: ${c.core.x[2] * 48} at 40 °C, ${h.core.x[2] * 48} at 100 °C`);
  });

  test('cold shutdown with protection: the mode switch in Shutdown holds a scram; Startup and a reset clear it', () => {
    const s = BS.init({ ...COLD, mode: 'shutdown' }), c = { ...RATED_C(), heat: undefined, rods: [0, 0, 0, 0], crd: true, hv: true, lset: 14.0, n: 0, fv: 0, cv: 0, bp: 0, ext: 0, ms1: false, ms2: false, sv: false, sj: false, auto: { rw: true } };
    delete c.heat; const k = K.init(c);
    for (let i = 0; i < 60; i++) BS.step(s, K.update(k, s, c, 1), 1);
    assert.ok(s.scram && s.rps.lat.mode, 'scram held in Shutdown');
    BS.setMode(s, 'startup'); BS.reset(s); assert.equal(s.scram, null, 'reset in Startup');
    for (let i = 0; i < 1800; i++) BS.step(s, K.update(k, s, c, 2), 2);
    assert.equal(BS.fault(s), ''); assert.equal(s.scram, null);
    near(s.d.P, B.PATM, 100, 'vented'); assert.ok(s.d.level > 14.0 && s.d.level < 14.4 && s.f.wrw > 3, `level held in the cleanup reject's band against the CRD flow: ${s.d.level}`);
  });
});
