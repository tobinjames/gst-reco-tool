// Old workpapers -> Case, and Case -> the browser-storage keys the engines and screens still read.
// Takes plain objects (the parsed _JJState payload), never a Reader: reading the workbook stays in io/.
// Lossless: toLegacyKeys(fromLegacyState(state)) gives back the keys of the state, which the tests check on every key family.
import type { SavedState } from './state';
import { CASE_FORMAT } from './format';
import { effective } from './decisions';
import type { Case, Decision, DecisionKind, SectionId } from './types';

/** one family of old keys whose value holds a map of choices: where the map is, and what each entry becomes */
interface Family {
  /** which old keys: matched against the key, with the client's gstin and fy filled in */
  match: (k: string, g: string, fy: string) => boolean;
  /** the key as it is named for a client (used when the case has decisions but the old key was never seen) */
  name: (g: string, fy: string) => string;
  /** path to the map inside the value ([] = the value itself is the map) */
  path: string[];
  kind: DecisionKind;
  section: SectionId;
}
const G = (g: string) => g || '-';
export const FAMILIES: Family[] = [
  { match: k => k === 'jjalias', name: () => 'jjalias', path: [], kind: 'supplier-alias', section: 'purchases' },
  {
    match: (k, g) => k === `jjurd:${G(g).toUpperCase()}`,
    name: g => `jjurd:${G(g).toUpperCase()}`,
    path: [],
    kind: 'urd',
    section: 'purchases',
  },
  {
    match: (k, g) => k === `jjrev:cls:${G(g)}`,
    name: g => `jjrev:cls:${G(g)}`,
    path: [],
    kind: 'revenue-class',
    section: 'sales',
  },
  {
    match: (k, g) => k === `jjrev:cust:${G(g)}`,
    name: g => `jjrev:cust:${G(g)}`,
    path: [],
    kind: 'customer-match',
    section: 'sales',
  },
  {
    match: (k, g) => k === `jjflow:acc:${G(g)}`,
    name: g => `jjflow:acc:${G(g)}`,
    path: [],
    kind: 'books-account',
    section: 'ledgers',
  },
  {
    match: (k, g, fy) => k === `jjrev:${G(g)}:${fy}`,
    name: (g, fy) => `jjrev:${G(g)}:${fy}`,
    path: ['user', 'reasons'],
    kind: 'reason',
    section: 'sales',
  },
  {
    match: (k, g, fy) => k === `jjrev:${G(g)}:${fy}`,
    name: (g, fy) => `jjrev:${G(g)}:${fy}`,
    path: ['user', 'b2c'],
    kind: 'b2c-month',
    section: 'sales',
  },
  {
    match: (k, g, fy) => k === `jjrev:${G(g)}:${fy}`,
    name: (g, fy) => `jjrev:${G(g)}:${fy}`,
    path: ['user', 'cat'],
    kind: 'sales-category',
    section: 'sales',
  },
  {
    match: (k, g, fy) => k === `jjflow:${G(g)}:${fy}`,
    name: (g, fy) => `jjflow:${G(g)}:${fy}`,
    path: ['ov'],
    kind: 'line-change',
    section: 'ledgers',
  },
  { match: (k, g) => k === `jjgl:${G(g)}`, name: g => `jjgl:${G(g)}`, path: ['vouchers'], kind: 'voucher', section: 'purchases' },
];
const clone = <T>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
type Rec = Record<string, unknown>;
const isObj = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x);

/** the map at `path` inside `v`, or undefined */
function mapAt(v: unknown, path: string[]): Record<string, unknown> | undefined {
  let cur: unknown = v;
  for (const p of path) cur = isObj(cur) ? cur[p] : undefined;
  return isObj(cur) ? cur : undefined;
}
/** a copy of `v` with the map at `path` emptied (the key stays, so a later fill puts the entries back where they were) */
function emptied(v: unknown, path: string[]): unknown {
  const out = clone(v);
  if (!path.length) return {};
  let cur: unknown = out;
  for (const p of path.slice(0, -1)) cur = isObj(cur) ? cur[p] : undefined;
  const last = path[path.length - 1];
  if (isObj(cur) && isObj(cur[last])) cur[last] = {};
  return out;
}

/** add (or update) a case from the saved state of one workpaper; the state of a later workpaper wins entry by entry */
export function fromLegacyState(
  st: Pick<SavedState, 'tab' | 'gstin' | 'fy' | 'legal' | 'savedAt' | 'keys' | 'app'>,
  into?: Case,
): Case {
  const c: Case = into
    ? {
        ...into,
        setup: {
          ...into.setup,
          matching: { ...into.setup.matching },
          ignored: { ...into.setup.ignored },
          legacy: { ...into.setup.legacy },
        },
        decisions: [...into.decisions],
        notes: [...into.notes],
        history: [...into.history],
      }
    : {
        format: CASE_FORMAT,
        app: st.app || '',
        client: { gstin: st.gstin || '', fy: st.fy, name: st.legal || '', frequency: 'monthly' },
        files: [],
        setup: { matching: {}, ignored: {}, legacy: {} },
        decisions: [],
        reviews: [],
        notes: [],
        history: [],
      };
  if (into && (into.client.gstin !== (st.gstin || '') || into.client.fy !== st.fy))
    throw new Error(`Workpaper is for ${st.gstin} ${st.fy}, the case is for ${into.client.gstin} ${into.client.fy}`);
  if (st.legal && !c.client.name) c.client = { ...c.client, name: st.legal };
  const by = 'imported from workpaper';
  const at = st.savedAt;
  let n = c.decisions.length;
  for (const [k, v] of Object.entries(st.keys)) {
    const fams = FAMILIES.filter(f => f.match(k, st.gstin, st.fy));
    if (fams.length) {
      let skeleton: unknown = v;
      for (const f of fams) {
        const m = mapAt(v, f.path);
        for (const [key, value] of Object.entries(m ?? {})) {
          const d: Decision = { id: `d${++n}`, section: f.section, kind: f.kind, key, value: clone(value), by, at };
          c.decisions.push(d);
        }
        skeleton = emptied(skeleton, f.path);
      }
      c.setup.legacy[k] = skeleton;
    } else if (k.startsWith('jjset:')) c.setup.matching[k.slice(6)] = clone(v);
    else if (k.startsWith('jjign:')) c.setup.ignored[k.slice(6)] = clone(v);
    else if (k.startsWith('jjnote:')) {
      const [, tab, step] = k.split(':');
      c.notes.push({ id: `n${c.notes.length + 1}`, scope: `${tab}:${step}`, text: String(v ?? ''), by, at });
    } else c.setup.legacy[k] = clone(v);
  }
  c.history.push({ at, by, what: 'workpaper imported', detail: `${st.tab} tab, ${Object.keys(st.keys).length} setting(s)` });
  return c;
}

/** the browser-storage keys the engines and screens read today, rebuilt from the case */
export function toLegacyKeys(c: Case): Record<string, unknown> {
  const { gstin, fy } = c.client;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c.setup.legacy)) out[k] = clone(v);
  for (const [tab, v] of Object.entries(c.setup.matching)) out[`jjset:${tab}`] = clone(v);
  for (const [tab, v] of Object.entries(c.setup.ignored)) out[`jjign:${tab}`] = clone(v);
  for (const nt of c.notes) {
    const [tab, step] = nt.scope.split(':');
    out[`jjnote:${tab}:${step}:${gstin || '-'}:${fy}`] = nt.text;
  }
  for (const d of effective(c.decisions)) {
    for (const f of FAMILIES.filter(x => x.kind === d.kind)) {
      const name = f.name(gstin, fy);
      let node = out[name];
      if (!isObj(node)) node = out[name] = {};
      let at = node as Rec;
      for (const p of f.path.slice(0, -1)) at = isObj(at[p]) ? (at[p] as Rec) : (at[p] = {} as Rec);
      if (f.path.length) {
        const last = f.path[f.path.length - 1];
        if (!isObj(at[last])) at[last] = {};
        (at[last] as Rec)[d.key] = clone(d.value);
      } else at[d.key] = clone(d.value);
    }
  }
  return out;
}
