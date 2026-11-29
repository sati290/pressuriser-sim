// Shared helpers for the BWR test files (not a test file itself).
import assert from 'node:assert/strict';
import * as common from '../../src/common.ts';
import * as BS from '../../src/bwr/sim.ts';
// The physics tests run the plant without reactor protection (init option rps false), so that a trip does not
// change what they check; tests/bwr/rps.test.mjs turns it on with rps: true.
const B = { ...BS, init: o => BS.init({ rps: false, ...o }) };
import * as K from '../../src/bwr/control.ts';
export { common, B, K };
export const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);
export const MPa = p => p / 1e6;
// fixed command, no controller; stops at a fault
export const runPlant = (s, u, seconds, dt = 1, onStep) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    B.step(s, typeof u === 'function' ? u(s) : u, dt); if (B.fault(s)) break; if (onStep && onStep(s) === false) break;
  }
  return s;
};
// plant + controller; c in panel units (see src/bwr/control.ts)
export const run = (s, k, c, seconds, dt = 1, onStep) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    B.step(s, K.update(k, s, c, dt), dt); if (B.fault(s)) break; if (onStep && onStep(s) === false) break;
  }
  return s;
};
// rated conditions: 3293 MW core, 7.0 MPa, 216 °C feedwater; steam flow from the heat balance, with the
// recirculation pump's heat (QRP) on top of the core's
export const P0 = 7e6, Q0 = 3293e6, TFW = 216 + 273.15;
export const W0 = (Q0 + B.QRP) / (common.sat(common.Tsat(P0)).hg - common.hLiq(TFW, P0));
export const FV0 = B.fwValve(W0, 1, P0);
// control valve lift that passes the rated steam flow less the air ejector's motive steam and the feed pump
// turbine's drive steam (MSIVs and stop valve open, bypass shut)
export const CV0 = B.cvPos(W0, P0, B.WSJ + B.fpSteam(W0));
export const rated = () => B.init({ P: P0, L: 14.3, gen: W0, cv: CV0, fv: FV0, n: 1, tfw: 216 });
// main steam valves: MSIVs and stop valve open; ISO: MSIVs shut
export const OPEN = { ms1: true, ms2: true, sv: true }, ISO = { ms1: false, ms2: false };
// heat lost through the vessel steel to the drywell at rated (steady): the net heat to the water makes up for it
export const QL0 = B.UAL * B.UAS / (B.UAS + B.UAL) * (common.Tsat(P0) - B.TDW);
export const RATED_U = { heat: Q0 + QL0, n: 1, fv: FV0, ext: 1, ...OPEN, cv: CV0, bp: 0, srv: [] };
export const NOFEED = { n: 0, fv: 0, ext: 0 };
export const AUTO = () => ({ n: true, fv: true, cv: true, bp: true, mk: true });
export const RATED_C = () => ({ heat: 3293, n: 100, fv: FV0 * 100, ext: 100, mk: 0, ...OPEN, cv: CV0 * 100, bp: 0, ll: 105, srv: [], pset: 7e6, lset: 14.3, dpset: 2.2e6, auto: AUTO() });
// the rods where they are, in panel units (group positions 00–48), and all in
export const rodsC = s => s.core.x.map(v => v * B.NPOS);
export const ALLIN = () => Array(B.NG).fill(0);
