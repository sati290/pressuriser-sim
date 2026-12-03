// BWR vessel regression tests. Run: node --test tests/bwr/plant.test.mjs  (or npm test)
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { common, B, K, near, MPa, runPlant, run, P0, Q0, QL0, TFW, W0, FV0, CV0, OPEN, ISO, rated, RATED_U, NOFEED, AUTO, RATED_C } from './helpers.mjs';

describe('bwr: plant', () => {
  test('init round-trips pressure and level, with the voids inside the level', () => {
    const s = rated();
    near(MPa(s.d.P), 7.0, 1e-4, 'P');
    near(s.d.level, 14.3, 1e-3, 'level');
    assert.ok(s.d.collapsed < s.d.level - 0.8, `collapsed level ${s.d.collapsed} well below the two-phase level`);
    near(s.d.sub, 0, 1e-4, 'saturated');
  });

  test('rated heat balance is a steady state at dt 0.25 and 2 s: pump, valve, heater and hotwell included', () => {
    near(B.WR, W0, 1e-6, 'plant rated steam flow');
    near(FV0, 0.745, 0.005, 'feed valve about 75 % open at rated');
    for (const dt of [0.25, 2]) {
      const s = runPlant(rated(), RATED_U, 1200, dt);
      near(MPa(s.d.P), 7.0, 0.002, `P dt=${dt}`);
      // (the drains run 0.3 kg/s off their design, so the feed valve passes 0.2 kg/s more than the steam)
      near(s.d.level, 14.3, 0.015, `level dt=${dt}`);
      near(s.f.wst, W0, 1, `steam flow dt=${dt}`);
      near(s.f.fw, W0, 1, `feed flow dt=${dt}`);
      near(s.f.Tfw - 273.15, 216, 0.05, `feed temperature dt=${dt}`);
      near(s.f.hw, 0.5, 0.002, `hotwell holds: the condensate return matches the feed dt=${dt}`);
    }
    // heat balance helper agrees
    const hb = B.heatBalance(Q0, P0, 1, B.rpHeatAt(1));
    near(hb.W, W0, 0.01, 'heatBalance W'); near(hb.Tfw, TFW, 0.01, 'heatBalance Tfw');
  });

  test('feed pump and valve: flow from the pump curve against vessel pressure', () => {
    near(B.fwFlow(1, FV0, P0), W0, 1e-6, 'fwValve inverts fwFlow');
    // wide open the condensate pump runs short of NPSH (2 m at rated, ∝ flow²; 3 m available half full);
    // fwFlow assumes the rated drains pumped forward, so the condensate pump carries 580 kg/s less
    near(B.fwFlow(1, 1, P0), 2364, 10, 'wide open at 7 MPa');
    assert.ok(B.fwFlow(1, FV0, 5e6) > 1.2 * W0, 'more flow at lower vessel pressure');
    near(B.shutoff(1), B.H0 + B.PC + 0.0294e6, 1e3, 'both pumps shut off at 10 MPa over the hotwell (3 m of water)');
    // fwFlow has the drain pump running, and its 3.5 MPa head beats the condensate pump's at the feed pump suction
    assert.ok(B.shutoff(1, B.PC, B.HWM / 2, B.DPD) > B.shutoff(1) + 1e6, 'the drain pump raises the shutoff');
    assert.equal(B.fwFlow(1, 1, B.shutoff(1, B.PC, B.HWM / 2, B.DPD) + 1), 0, 'nothing above the shutoff head');
    // the condensate pump's 2.6 MPa does not scale with the feed pump speed: 0.6² × 7.4 + 2.6 MPa = 5.3 MPa
    assert.equal(B.fwFlow(0.6, 1, P0), 0, '60 % speed: shutoff 5.3 MPa is below 7 MPa');
    assert.equal(B.fwFlow(1, 0, P0), 0, 'valve shut');
    assert.equal(B.fwValve(100, 0.6, P0), null, 'no opening helps');
    // low hotwell: with the drains pumped forward the condensate pump carries only about 1210 kg/s at rated
    // and has NPSH to spare; below 2 % its suction uncovers and the flow falls (bwr-feed.test.mjs has more)
    near(B.fwFlow(1, FV0, P0, 0.05 * B.HWM), W0, 10, '5 % hotwell');
    const f1 = B.fwFlow(1, FV0, P0, 0.01 * B.HWM);
    assert.ok(f1 < 0.85 * W0 && f1 > 0.6 * W0, `1 % hotwell, suction uncovering: ${f1}`);
    // the valve strokes at FRATE
    const s = rated(); B.step(s, { ...RATED_U, fv: 1 }, 1);
    near(s.fv, FV0 + B.FRATE, 1e-9, 'valve travel limit');
  });

  test('feedwater heater: the extraction valve sets the shell pressure, the shell the outlet temperature', () => {
    const r = B.heater(B.WTR, 1, B.WR);
    near(r.T - 273.15, 216, 1e-6, 'rated outlet');
    near(r.ps, r.pe * 0.95, 1e3, '5 % drop across the open valve at rated');
    near(r.ws, B.WR * (common.hLiq(TFW, 7e6) - common.hLiq(B.THPI, 7e6)) / (r.hx - common.sat(r.T + B.TTD).hf), 1e-3, 'shell condenses what heats the feed (wet extraction steam)');
    assert.ok(r.hx < common.sat(r.T + B.TTD).hg, 'extraction steam is wet, on the expansion line');
    near(B.heaterT(0, 1), B.THW, 1e-9, 'no steam flow, no extraction: hotwell temperature');
    // extraction valve shut: the hotwell temperature plus the condensate and feed pumps' heat
    { const r = B.heaterT(B.WR, 0) - B.THW; assert.ok(r > 0.7 && r < 1.3, `extraction valve shut: pump heat only, ${r} K`); }
    near(B.THW - 273.15, 37.8, 0.3, 'design hotwell temperature: condenser at rated (drains pumped forward, the feed pump turbine exhausting into it)');
    near(B.TLPD - 273.15, 126.5, 0.3, 'LP heater design outlet');
    // throttling: the outlet falls monotonically as the valve closes; less feed flow, hotter outlet
    let last = 1e9;
    for (const e of [1, 0.6, 0.3, 0.1, 0.02]) { const T = B.heaterT(B.WR, e); assert.ok(T < last, `outlet falls as the valve closes: ${e} → ${T}`); last = T; }
    assert.ok(B.heaterT(B.WR, 0.3, B.WR / 2) > B.heaterT(B.WR, 0.3, B.WR), 'half the feed, hotter');
    const half = B.heaterT(B.WR / 2, 1) - 273.15;
    assert.ok(half > 170 && half < 200, `half steam flow, lower extraction pressure: ${half}`);
    // the "lose feedwater heating" event: valve to 20 % at rated, about 55 K colder over a few minutes
    const s = rated();
    runPlant(s, { ...RATED_U, ext: 0.2 }, 60, 0.5);
    const T60 = s.f.Tfw - 273.15;
    runPlant(s, { ...RATED_U, ext: 0.2 }, 300, 0.5);
    assert.ok(T60 < 216 - 25 && T60 > 216 - 50, `after 1 min: ${T60}`);
    // (the drain valves stay at their design opening here, with no level control: the LP drain tank runs
    // low and the HP shell floods part of its tubes, so the feed cools further than with one stage)
    assert.ok(s.f.Tfw - 273.15 < 216 - 60 && s.f.Tfw - 273.15 > 216 - 95, `after 6 min: ${s.f.Tfw - 273.15}`);
  });

  test('feed pump speed in A holds the discharge-to-dome differential pressure, at rated and through a depressurisation', () => {
    for (const dt of [0.25, 2]) {
      const c = RATED_C(), s = rated(), k = K.init(c);
      run(s, k, c, 300, dt);
      near((s.f.Pd - s.d.P) / 1e6, 2.2, 0.005, `rated dt=${dt}`);
      // a controlled cooldown: lower the setpoint 0.1 MPa a minute (faster depressurisation swells the level
      // with bulk-flashing voids)
      c.heat = 200; run(s, k, c, 300, dt);
      for (let p = 6.9; p >= 0.999; p -= 0.1) { c.pset = p * 1e6; run(s, k, c, 60, dt); }
      // at 1 MPa the level loop and the core voids swing together (the feed's subcooling): the feed flow cycles
      // between nothing and a few hundred kg/s, so the pump's ΔP is held on average
      let dps = 0, nd = 0;
      run(s, k, c, 1200, dt);
      run(s, k, c, 600, dt, x => { dps += (x.f.Pd - x.d.P) / 1e6; nd++; return true; });
      // the control valve shuts when the heat drops to 200 MW, the generator trips on reverse power, and from
      // then the bypass holds the pressure with the turbine idling at speed
      assert.equal(s.f.brk, false, `generator tripped dt=${dt}`);
      near(MPa(s.d.P), 1.0, 0.04, `depressurised dt=${dt}`);
      near(dps / nd, 2.2, 0.1, `ΔP held on average dt=${dt}`);
      assert.ok(s.n < 0.6, `the pump slowed with the vessel pressure: ${s.n} dt=${dt}`);
      near(s.d.level, 14.3, 0.4, `level held dt=${dt}`); // was ±0.15: at 1 MPa the core voids swing with the feed's subcooling (steps 9–10)
    }
    // the speed moves at most NRATE per second
    const s = rated(); B.step(s, { ...RATED_U, n: 0 }, 1);
    near(s.n, 1 - B.NRATE, 1e-12, 'speed ramp');
  });

  test('mass and energy are conserved: closed vessel, then with feed and steam', () => {
    // the vessel steel exchanges heat with the water and loses some to the drywell: count both
    // (the recirculation pump at its 20 % minimum speed: its heat goes into the water too)
    const s = B.init({ P: 7e6, L: 14.3, tfw: 177, mg: 0.2 }), M0 = s.M, U0 = s.U + B.CST * s.Ts;let lost = 0, qp = 0;
    runPlant(s, { heat: 10e6, ...NOFEED, cv: 0, sj: false, srv: [] }, 600, 1, x => { lost += x.f.Ql; qp += x.f.Qrp; return true; });
    assert.equal(s.f.nsrv, 0, 'no SRV lifted');
    near(s.M, M0, 1e-6 * M0, 'mass');
    near(s.U + B.CST * s.Ts - U0, 10e6 * 600 + qp - lost, 1e-6 * U0, 'energy (water + steel + pump heat − losses)');
    // with flows: integrate what went in and out at the start-of-step enthalpies the plant records
    // vessel plus hotwell change only by makeup in and relief out (the steam returns as condensate)
    let m = s.M, u = s.U, tot = s.M + s.Mh + s.cd.Ms + s.Mhs + s.Mls;
    runPlant(s, { heat: 100e6, n: 1, fv: 0.1, ext: 0.5, mu: 0.2, cv: 0.02, srv: [true] }, 300, 1, x => {
      const f = x.f; m += f.fw - f.wst - f.wsrv; u += f.Q + f.Qrp + f.Qs + f.fw * f.hfw - (f.wst + f.wsrv) * f.hg; tot += f.mk - f.wsrv; return true;
    });
    assert.ok(s.f.fw > 10, `feed flowing: ${s.f.fw}`);
    near(s.M, m, 1e-3, 'mass with flows');
    near(s.U, u, 1e-9 * Math.abs(u), 'energy with flows');
    near(s.M + s.Mh + s.cd.Ms + s.Mhs + s.Mls, tot, 1e-3, 'vessel + hotwell + condenser steam + heater shell mass');
  });

  test('closing the MSIVs at rated heat: voids collapse (shrink), pressure rises, SRVs lift', () => {
    // the core voids collapse as the pressure rises (the downcomer water entering the core is further
    // below the new saturation temperature). Before steps 9–10 all the voids came from the vessel's net
    // steaming and the level fell > 0.4 m; now the core boiling continues at lower void, the swell shrinks
    // about 0.1 m while the feed still comes in (0.075 m with the axial shape: the flux moves up where the voids
    // collapse, so more of the heat boils in the upper core)
    const s = rated(), V0 = s.d.Vb, S0 = s.d.level - s.d.collapsed;let Smin = S0, Vmin = V0, Pmax = 0, srv = 0;
    runPlant(s, { ...RATED_U, ...ISO }, 6, 0.25, x => { Smin = Math.min(Smin, x.d.level - x.d.collapsed); Vmin = Math.min(Vmin, x.d.Vb); return true; });
    assert.ok(Smin < S0 - 0.06, `swell shrinks: min ${Smin} from ${S0}`);
    // (1.5 m³ rather than 2: the feed pump coasts down as its turbine loses steam, so less cold feed comes in)
    assert.ok(Vmin < V0 - 1.5, `void volume falls: min ${Vmin} from ${V0} m³`);
    assert.ok(s.d.P > 7.4e6, `pressure rises: ${MPa(s.d.P)}`);
    // same at 300 MW: the springs lift the lowest bank, which holds pressure just above its set point (for
    // 300 s: with the feed pump's turbine out of steam the level boils down after that)
    const s2 = rated(), k = K.init(), c = { ...RATED_C(), heat: 300, auto: { fv: true, cv: true, bp: true, mk: true }, ...ISO };
    run(s2, k, c, 300, 0.5, x => { Pmax = Math.max(Pmax, x.d.P); srv = Math.max(srv, x.f.nsrv); return true; });
    assert.ok(srv >= 4, `SRVs opened: ${srv}`);
    assert.ok(Pmax < B.SRV[B.NV - 1].p + 0.1e6, `springs hold it near the set pressures: ${MPa(Pmax)}`);
    assert.equal(B.fault(s2), '');
  });

  test('MSIV closure at rated heat, no scram: pressure climbs past the feed pump shutoff head, feed stops, core uncovers, the fuel overheats', () => {
    for (const dt of [0.25, 2]) {
      const s = rated(), k = K.init(), c = { ...RATED_C(), auto: { fv: true, cv: true, bp: true, mk: true } };
      run(s, k, c, 10, dt); Object.assign(c, ISO);
      let fvMax = 0, tStop = 0;
      run(s, k, c, 600, dt, x => { fvMax = Math.max(fvMax, x.fv); if (!tStop && x.d.P > B.H0 + B.PC) tStop = x.t; return true; });
      assert.ok(tStop > 0, `pressure passed the shutoff head dt=${dt}`);
      assert.ok(fvMax > 0.99, `the feed valve opened fully, in vain: ${fvMax} dt=${dt}`);
      assert.equal(s.f.fw, 0, `no feed flow dt=${dt}`);
      assert.equal(B.fault(s), 'clad', `dt=${dt}: the uncovered fuel heats to 1204 °C`);
      assert.ok(s.d.level < B.Z.TAF, `dt=${dt}: core uncovered`);
    }
  });

  test('scram: heat follows the decay curve, ignores the slider, reset hands it back', () => {
    near(B.decayFrac(0), 1, 1e-9, 'full power at the scram');
    near(B.decayFrac(60), 0.033, 0.004, '1 min');
    near(B.decayFrac(3600), 0.013, 0.002, '1 h');
    const s = runPlant(rated(), RATED_U, 1, 0.5); B.scram(s); // heat at the scram is the last applied
    runPlant(s, { ...RATED_U, heat: 1e9 }, 60, 0.5);
    near(s.f.Q, s.scram.P0 * B.decayFrac(s.t - 0.5 - s.scram.t), 1e3, 'heat at 1 min is decay heat (taken at the start of the step), not the command');
    B.scram(s); near(s.scram.P0, Q0 + QL0, 1, 'a second scram keeps the first');
    B.reset(s); runPlant(s, { ...RATED_U, heat: 50e6 }, 1, 0.5);
    near(s.f.Q, 50e6, 1, 'after reset the command applies');
  });

  test('MSIV closure with scram: the feed pump loses its drive steam; depressurised by hand, the condensate pump feeds', () => {
    // The feed pump turbine takes its steam from the header behind the MSIVs: isolated, it coasts down and
    // feed stops (a BWR/4 has RCIC and HPCI for this; the model has neither). Opening the SRVs by hand
    // brings the vessel below the condensate pump's 2.6 MPa shutoff, and it feeds through the idle feed pump.
    const s = rated(), k = K.init(), c = { ...RATED_C(), auto: { fv: true, cv: true, bp: true, mk: true } };
    run(s, k, c, 10, 0.5); Object.assign(c, ISO); B.scram(s);
    run(s, k, c, 15, 0.5);
    near(s.n, 0, 1e-9, 'feed pump stopped: no drive steam'); assert.ok(s.f.fsl, 'short of drive steam');
    near(s.f.fw, 0, 1, 'no feed against vessel pressure');
    let Pmax = 0, Lmin = 99, fwMax = 0, shut = false;
    run(s, k, c, 15, 0.5, x => { Pmax = Math.max(Pmax, x.d.P); Lmin = Math.min(Lmin, x.d.level); return true; });
    assert.ok(Pmax > 7.2e6, `pressure rises: ${MPa(Pmax)} MPa`);
    c.srv = Array(B.NV).fill(true);
    run(s, k, c, 300, 0.5, x => {
      Lmin = Math.min(Lmin, x.d.level); fwMax = Math.max(fwMax, x.f.fw);
      if (!shut && x.d.P < 1e6) { shut = true; c.srv = []; }
      return true;
    });
    assert.equal(B.fault(s), '');
    assert.ok(shut, 'depressurised below 1 MPa');
    assert.ok(Lmin > B.Z.TAF, `level min ${Lmin} above the fuel`);
    assert.ok(fwMax > 1000, `the condensate pump feeds once below its shutoff: ${fwMax} kg/s`);
    assert.ok(s.d.level > 13, `level recovered: ${s.d.level}`);
  });

  test('hotwell: drains without makeup when steam is lost to the pool; pump loses suction when it is empty; overfills', () => {
    // 400 MW with one SRV open by hand and makeup in M at zero: the relief steam never returns (an isolation
    // would also stop the feed pump: its turbine takes header steam)
    const hb = B.heatBalance(400e6, P0, 1, B.rpHeatAt(1)), s = B.init({ P: P0, L: 14.3, gen: hb.W, cv: B.cvPos(hb.W, P0, B.WSJ + B.fpSteam(hb.W)), fv: B.fwValve(hb.W, 1, P0), n: 1, tfw: hb.Tfw - 273.15 });
    const k = K.init(), c = { ...RATED_C(), heat: 400, cv: s.cv * 100, mk: 0, srv: [true], auto: { fv: true, cv: true, bp: true, mk: false } };
    run(s, k, c, 1800, 1);
    assert.equal(B.fault(s), '');
    assert.ok(s.f.hw < 0.45, `hotwell drains: ${s.f.hw}`);
    assert.ok(s.f.ret < s.f.fw - 50, `the condensate return falls short of the feed: ${s.f.ret} < ${s.f.fw}`);
    // nearly empty hotwell: the pump delivers less than its curve
    const e = B.init({ P: P0, L: 14.3, hw: 0.02, n: 1 });
    B.step(e, { heat: 0, n: 1, fv: 0, ext: 0, cv: 0, hdp: false, srv: [] }, 0.5); e.fv = 1;
    B.step(e, { heat: 0, n: 1, fv: 1, ext: 0, cv: 0, hdp: false, srv: [] }, 0.5);
    assert.ok(e.f.fw < 0.75 * B.fwFlow(1, 1, P0) && e.f.fw > 0, `suction-limited feed (condensate pump NPSH): ${e.f.fw}`);
    // open steam valve with no feed: the condensate fills the hotwell until the condenser would flood
    const o = B.init({ P: P0, L: 13.0, hw: 0.95 }); // low: the depressurisation swells it
    runPlant(o, { heat: 0, ...NOFEED, cv: 1, bp: 1, srv: [] }, 300, 0.5);
    assert.equal(B.fault(o), 'hotwell');
  });

  test('opening the steam valve depressurises: the water flashes and the level swells above the collapsed level', () => {
    const s = B.init({ P: 7e6, L: 14.0 }), L0 = s.d.level;
    runPlant(s, { heat: 20e6, ...NOFEED, cv: 0.22, srv: [] }, 2, 0.25);
    assert.ok(s.d.level > L0 + 0.1, `level swells at first: ${s.d.level} from ${L0}`);
    runPlant(s, { heat: 20e6, ...NOFEED, cv: 0.22, srv: [] }, 18, 0.25);
    assert.ok(s.d.P < 6.8e6, `pressure falls: ${MPa(s.d.P)}`);
    assert.ok(s.d.level - s.d.collapsed > 0.2, `swell over collapsed level: ${s.d.level - s.d.collapsed} m`);
    assert.ok(s.d.Vb > 5, `voids from flashing: ${s.d.Vb} m³`);
  });

  test('cold feedwater condenses steam: pressure falls, voids vanish, water subcooled only slightly', () => {
    // (the recirculation pump at its 20 % minimum speed: at full speed its 10.7 MW would boil the water)
    const s = B.init({ P: 7e6, L: 14.3, fv: B.fwValve(100, 1, 7e6), mg: 0.2 });
    runPlant(s, { heat: 0, n: 1, fv: B.fwValve(100, 1, 7e6), ext: 0, mk: 0, cv: 0, srv: [] }, 60, 0.5);
    assert.ok(s.f.fw > 100, `about 100 kg/s of 46 °C feed (more as the pressure falls): ${s.f.fw}`);
    assert.ok(s.d.P < 6.75e6, `pressure falls: ${MPa(s.d.P)}`);
    assert.ok(s.d.sub > 0 && s.d.sub < 1, `subcooling ${s.d.sub} K`);
    // the feed pump turbine still draws about 10 kg/s from the dome: a little flashing as the pressure falls
    assert.ok(s.d.Vb < 0.5, `almost no voids: ${s.d.Vb} m³`);
  });

  test('SRV springs: each valve opens above its own set pressure and recloses its blowdown lower', () => {
    // realistic figures: 1090/1100/1110 psig, 800k/808k/815k lb/h
    near(B.SRV[0].p, (1090 + 14.696) * 6894.757, 1, 'lowest set pressure');
    near(B.SRV[10].w, 815e3 * 1.25998e-4, 0.01, 'highest-bank capacity');
    // the valves act on the start-of-step pressure: record it before each step
    const s = B.init({ P: 7.5e6, L: 14.3 });let first = 0, n = 0, Pb = s.d.P;
    runPlant(s, { heat: 400e6, ...NOFEED, cv: 0, srv: [] }, 200, 0.25, x => {
      if (!first && x.f.nsrv) first = Pb;
      Pb = x.d.P; n = Math.max(n, x.f.nsrv); return true; });
    assert.ok(first > B.SRV[0].p && first < B.SRV[0].p + 0.02e6, `first lift just above the lowest set pressure: ${MPa(first)}`);
    assert.equal(n, 4, 'the lowest bank (four valves) carries 400 MW');
    // flow of one open valve at its set pressure is its rated capacity
    near(B.wSRV(0, B.SRV[0].p), B.SRV[0].w, 1e-9, 'rated capacity at set pressure');
    // reclose: from just above the lowest set pressure with no heat, the bank lifts, blows down and reseats
    // BD below its set pressure (valves act on the start-of-step pressure, recorded before each step)
    const r = B.init({ P: B.SRV[0].p + 0.005e6, L: 14.3 });let Pshut = 0, was = false;Pb = r.d.P;
    runPlant(r, { heat: 0, ...NOFEED, cv: 0, srv: [] }, 120, 0.25, x => {
      const o = x.f.nsrv > 0; if (!Pshut && was && !o) Pshut = Pb; was = o; Pb = x.d.P; return true; });
    assert.ok(Math.abs(Pshut - (B.SRV[0].p - B.BD)) < 0.01e6, `reseat at set − blowdown: ${MPa(Pshut)}`);
    assert.equal(r.f.nsrv, 0, 'stays shut');
  });

  test('SRV opened by hand stays open below its set pressure, and only that valve', () => {
    const s = B.init({ P: 7e6, L: 14.3 }), srv = []; srv[6] = true;
    runPlant(s, { heat: 20e6, ...NOFEED, cv: 0, srv }, 60, 0.5);
    assert.deepEqual(s.f.open.map((o, i) => o ? i : -1).filter(i => i >= 0), [6]);
    near(s.f.wsrv, B.wSRV(6, s.d.P), 0.5, 'flow of valve 7 (at the start-of-step pressure)');
    assert.ok(s.d.P < 6.9e6, `depressurising: ${MPa(s.d.P)}`);
  });

  test('pressure regulator and three-element feedwater recover from a load step (dt 0.25 and 2 s)', () => {
    for (const dt of [0.25, 2]) {
      const c = RATED_C(), s = rated(), k = K.init(c);
      run(s, k, c, 60, dt);
      c.heat = 2000; run(s, k, c, 1200, dt);
      near(MPa(s.d.P), 7.0, 0.005, `P back to setpoint dt=${dt}`);
      near(s.d.level, 14.3, 0.05, `level back to setpoint dt=${dt}`);
      near(s.f.fw, s.f.wst, 5, `feed matches steam dt=${dt}`);
      near(s.f.hw, 0.5, 0.01, `hotwell at its setpoint dt=${dt}`);
      assert.ok(s.f.Tfw - 273.15 < 200, `less steam, less extraction, colder feed: ${s.f.Tfw - 273.15} dt=${dt}`);
      c.pset = 6.5e6; run(s, k, c, 900, dt);
      near(MPa(s.d.P), 6.5, 0.005, `new setpoint dt=${dt}`);
    }
  });

  test('in M the demand is the operator value plus the proportional correction; switching to A starts there', () => {
    const s = rated(), k = K.init(), c = { ...RATED_C(), auto: { fv: false, cv: false, bp: false, mk: false } };
    run(s, k, c, 30, 0.5);
    // balanced: the notch sits on the slider
    near(k.dem.cv, c.cv / 100, 0.01, 'control valve demand at balance');
    near(k.dem.bp, 0, 1e-9, 'bypass demand at balance: shut');
    near(k.dem.fv, c.fv / 100, 0.002, 'feed valve demand at balance');
    near(k.dem.mk, 0, 2, 'makeup demand at balance');
    // pressure 0.02 MPa over the setpoint and level 0.2 m low: the demand moves off the slider the right way
    c.pset = 6.98e6; c.lset = 14.5; K.demands(k, s, c, 0.5);
    near(k.dem.D, K.cvFlow(c.cv / 100) + K.KP * (s.d.P - c.pset), 1e-9, 'flow demand rises by KP·e');
    near(k.dem.cv, K.cvLift(Math.min(k.dem.D, c.ll / 100)), 1e-12, 'control valve demand: the lift that passes it, up to the load limit');
    near(k.dem.fw, s.f.fw + K.KL * (c.lset - s.d.level), 1e-6, 'flow demand: present flow + KL·e');
    near(k.dem.fv, c.fv / 100 + K.KXS * (Math.sqrt(k.dem.fw) - Math.sqrt(s.f.fw)), 1e-9, 'feed valve demand opens by KXS·error in √flow');
    c.auto = AUTO(); const u = K.update(k, s, c, 0.5);
    near(u.cv, k.dem.cv, 1e-12, 'A starts from the indicated valve demand');
    near(u.fv, k.dem.fv, 1e-9, 'A starts from the indicated feed valve demand');
    // valve shut by hand with pressure below the setpoint: demand stays shut (was a clamp artefact before)
    const s2 = B.init({ P: 6.5e6, L: 14.3 }), k2 = K.init(), c2 = { ...RATED_C(), heat: 20, cv: 0, n: 0, fv: 0, auto: { fv: false, cv: false, bp: false, mk: false } };
    run(s2, k2, c2, 10, 0.5);
    assert.equal(k2.dem.cv, 0, 'valve demand shut');
    // above the setpoint with the valve shut by hand: the demand opens in proportion, not to an arbitrary limit
    c2.pset = 6.45e6; K.demands(k2, s2, c2, 0.5);
    near(k2.dem.cv, K.cvLift(K.KP * (s2.d.P - c2.pset)), 1e-9, 'valve demand from shut');
  });

  test('startup heat-up with the valve shut: pressure and level rise at the expected rate', () => {
    const s = B.init({ P: 0.1e6, L: 11.5 }), T0 = s.d.T, L0 = s.d.level;
    runPlant(s, { heat: 30e6, ...NOFEED, cv: 0, srv: [] }, 3600, 2);
    const rate = (s.d.T - T0);
    assert.ok(rate > 45 && rate < 75, `heat-up ${rate} K/h at 30 MW (water and vessel steel)`);
    // (no core voids at 30 MW under the water's head: the rise is the water's expansion alone)
    assert.ok(s.d.level > L0 + 0.4, `thermal expansion raises the level: ${s.d.level}`);
    assert.ok(s.core.ac < 0.005, `no core voids at heat-up power: ${s.core.ac}`);
    assert.ok(s.d.P > 0.45e6, `pressurised: ${MPa(s.d.P)}`);
  });

  test('faults: fuel overheated once the core uncovers without feedwater, steam lines flooded with too much', () => {
    const s = rated();
    runPlant(s, { ...RATED_U, fv: 0 }, 2000, 1);
    assert.equal(B.fault(s), 'clad');
    assert.ok(s.d.level < B.Z.TAF, 'core uncovered');
    const s2 = B.init({ P: 7e6, L: 14.3 });
    runPlant(s2, { heat: 20e6, n: 1, fv: 0.5, ext: 0, mk: 0, bp: 0.04, srv: [] }, 2000, 1);
    assert.equal(B.fault(s2), 'flooded');
  });
});
