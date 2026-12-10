// Matching settings kept in the case (setup.matching.<tab>) and read back for the engines.
// The stored value can be: the full Settings object of an old workpaper (jjset:<tab>), the {preset} the first shell wrote,
// or the new shape. All three resolve to real MatchOptions / Keywords; anything missing takes the default.
import { DEFAULT_KW, type Keywords } from '../engine/purchases/gstr9cat';
import { DEFAULT_MATCH, MATCH_PRESETS, type MatchOptions } from '../engine/purchases/recon';
import type { Case } from '../case/types';

export interface MatchSettings {
  match: MatchOptions;
  /** a books supplier name without GSTIN is suggested a 2B supplier at least this similar (%) */
  supNameMin: number;
  kw: Keywords;
}
export const DEFAULT_SUPNAME_MIN = 55;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const strs = (v: unknown, d: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : d);

function optionsOf(v: unknown): MatchOptions | undefined {
  if (!isObj(v) || !isObj(v.rules)) return undefined;
  const r = v.rules;
  const b = (k: keyof MatchOptions['rules']) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : DEFAULT_MATCH.rules[k]);
  return {
    rules: {
      exact: b('exact'),
      digits: b('digits'),
      tail: b('tail'),
      dateAmt: b('dateAmt'),
      otherGstin: b('otherGstin'),
      supplierTotal: b('supplierTotal'),
    },
    tol: num(v.tol, DEFAULT_MATCH.tol),
    pct: num(v.pct, DEFAULT_MATCH.pct),
    days: num(v.days, DEFAULT_MATCH.days),
    compare: v.compare === 'tax' ? 'tax' : 'both',
  };
}
/** the settings of a tab ('itc' = purchases, 'annual' = sales and the annual return) as the engines take them */
export function matchSettings(c: Case, tab: string): MatchSettings {
  const s = c.setup.matching[tab];
  const o = isObj(s) ? s : {};
  const preset = typeof o.preset === 'string' ? MATCH_PRESETS[o.preset] : undefined;
  const kw = isObj(o.kw) ? o.kw : {};
  return {
    match: optionsOf(o.match) ?? optionsOf(s) ?? preset ?? DEFAULT_MATCH,
    supNameMin: num(o.supNameMin, DEFAULT_SUPNAME_MIN),
    kw: {
      on: typeof kw.on === 'boolean' ? kw.on : DEFAULT_KW.on,
      blocked: strs(kw.blocked, DEFAULT_KW.blocked),
      ineligible: strs(kw.ineligible, DEFAULT_KW.ineligible),
    },
  };
}
/** the value to store for a tab: keeps whatever else an old workpaper had there */
export function storeSettings(c: Case, tab: string, s: MatchSettings): Record<string, unknown> {
  const old = c.setup.matching[tab];
  const rest = isObj(old) ? { ...old } : {};
  delete rest.preset;
  return { ...rest, match: s.match, supNameMin: s.supNameMin, kw: s.kw };
}
/** the preset a set of options equals, or 'Custom' */
export const presetName = (m: MatchOptions) =>
  Object.entries(MATCH_PRESETS).find(([, p]) => JSON.stringify(p) === JSON.stringify(m))?.[0] ?? 'Custom';
