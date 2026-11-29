// BWR pump heat: shaft power into the pumped water; the feed pump turbine's drive steam.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { common, B, near, runPlant, rated, RATED_U, W0, P0, NOFEED } from './helpers.mjs';

describe('bwr: pumps', () => {
  test('pump curves: rated shaft power, about half at shutoff, affinity with speed; the hydraulic power over EMAX at most', () => {
    near(B.RCP.P / B.QRP, 1, 0.01, 'rated recirculation pump heat in the rated heat balance (src/bwr/steam.ts QRP)');
    near(B.shaft(B.FPP, 1, B.FPP.W, B.FPP.dp), B.FPP.P, 1e-6, 'feed pump at rated');
    near(B.FPP.P / 1e6, 16.3, 0.5, 'feed pump about 16 MW');
    near(B.shaft(B.FPP, 1, 0, B.FPP.dp) / B.FPP.P, B.PC0, 1e-9, 'shutoff');
    near(B.shaft(B.FPP, 0.5, 0.5 * B.FPP.W, 0.25 * B.FPP.dp) / B.FPP.P, 0.125, 1e-9, 'half speed on the affinity curve: an eighth');
    assert.equal(B.shaft(B.FPP, 0, 100, 1e6), 0, 'stopped: no shaft power');
    const w = 2 * B.FPP.W, dp = B.FPP.dp, h = w * dp / (B.FPP.rho * B.EMAX);
    assert.ok(B.shaft(B.FPP, 1, w, dp) >= h - 1e-6, 'never better than EMAX');
    // the temperature rise: shaft work per kg less the enthalpy compression alone adds at constant temperature
    const T = 400, r = common.liqRho(T, 2.4e6), b = B.beta(T, 2.4e6), dT = B.rise(B.FPP.P, B.FPP.W, dp, T, 2.4e6);
    near(dT * common.cpL(T), B.FPP.P / B.FPP.W - (1 - b * T) * dp / r, 1e-6, 'energy per kg');
    assert.equal(B.rise(B.FPP.P, 0, dp, T, 2.4e6), 0, 'no flow, no rise');
    assert.equal(B.rise(B.FPP.P, 1, dp, T, 2.4e6, 1), B.DTMAX, 'capped');
  });

  test('rated: the pumps warm the condensate and the feed; the drive turbine takes its power out of header steam', () => {
    for (const dt of [0.25, 2]) {
      const s = runPlant(rated(), RATED_U, 300, dt), f = s.f;
      near(f.dTfp, 1.0, 0.1, `feed pump: about 1 K across it dt=${dt}`);
      near(f.Thi - f.Tm, f.dTfp, 1e-9, `HP heater inlet = feed pump suction + its rise dt=${dt}`);
      assert.ok(f.dTcp > 0.1 && f.dTcp < 0.4, `condensate pump ${f.dTcp} K dt=${dt}`);
      near(f.Tfw - 273.15, 216, 0.05, `feed temperature dt=${dt}`);
      near(f.Qrp / 1e6, 10.7, 0.1, `recirculation pump heat into the vessel dt=${dt}`);
      // the drive steam: shaft power over the enthalpy drop, about 1.2 % of the rated steam
      near(f.wfd, B.WFD, 0.5, `drive steam dt=${dt}`);
      near(f.wfd / W0, 0.012, 0.001, `share of the steam dt=${dt}`);
      near(f.wfd * (f.hg - f.hfd), f.Pfp, 0.002 * f.Pfp, `drive steam enthalpy drop = pump shaft power dt=${dt}`);
      assert.ok(f.hg - f.hfd > 650e3 && f.hg - f.hfd < 800e3, `drop ${(f.hg - f.hfd) / 1e3} kJ/kg dt=${dt}`);
      assert.equal(f.fsl, false, `enough steam dt=${dt}`);
    }
  });

  test('drive steam: none with the MSIVs shut (the pump stops), little at low header pressure (the pump slows)', () => {
    const s = rated(); runPlant(s, { ...RATED_U, ms1: false, ms2: false }, 20, 0.5);
    near(s.n, 0, 1e-9, 'isolated: the feed pump stops'); near(s.f.wfd, 0, 1e-9, 'no drive steam');
    // vessel at 0.5 MPa, feed pump asked for full speed against a shut feed valve with the min-flow valve
    // open: the turbine gets at most 3 × rated drive flow × 0.5/6.7 at a smaller drop
    const p = B.init({ P: 0.5e6, L: 14.3, n: 1, xr: 1, mg: 0.2 });
    runPlant(p, { heat: 0, n: 1, fv: 0, rv: 1, ext: 0, cv: 0, bp: 0, srv: [] }, 60, 0.5);
    assert.ok(p.n > 0.3 && p.n < 0.9, `speed held down by the steam it can get: ${p.n}`);
    assert.ok(p.f.fsl, 'short of drive steam');
    near(p.f.wfd, B.fptCap(p.f.Pl, p.f.Pc, B.WFD), 0.02 * p.f.wfd, 'governor valve wide open');
  });

  test('a running feed pump with nowhere to send its water heats it (the minimum-flow line takes the heat away)', () => {
    const s = rated();
    runPlant(s, { ...RATED_U, fv: 0, rv: 1 }, 30, 0.5);
    const T1 = s.f.dTfp;
    assert.ok(T1 > 3 && T1 < 15, `min-flow only: ${T1} K across the pump`);
    assert.ok(s.f.wr > 300, `min-flow ${s.f.wr} kg/s`);
  });
});
