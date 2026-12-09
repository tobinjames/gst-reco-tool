// GSTR-9 category of an ITC item (Tobin, Dec 2026): independent of the 2B match status. Two parts, both set per row or in bulk:
//  - Nature: which Table 6 row the credit belongs to (supply type x ITC type), e.g. "6B-ip Regular supplier - Inputs".
//  - Treatment: what happened to the credit (availed, reversed under a rule, not availed, ineligible, blocked u/s 17(5) ...).
// The labels are the values written in Recon_Purchases and the vocabulary of the annual workbook (Books_Purchase Supply Type /
// ITC Type / ITC Status, Map sheet), so the annual return reads the same classification.
import CAT from './gstr9cat.json';
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z1-9A-J][0-9A-Z]$/;

export interface Nature {
  /** GSTR-9 key (Table 6 row), as in the annual workbook's Map sheet */
  code: string;
  label: string;
  /** Books_Purchase "Supply Type" and "ITC Type" the nature stands for */
  supply: string;
  itc: string;
  /** GSTR-3B Table 4A line the credit is reported in */
  line3b: '4A1' | '4A2' | '4A3' | '4A4' | '4A5';
}
// the lists live in gstr9cat.json so that the workbook template (workbook/build_itc_template.py, Lists sheet) uses the same ones
export const NATURES: Nature[] = CAT.natures.map(n => ({ ...n, label: `${n.code} ${n.text}` })) as Nature[];
export const natureByLabel = (l: string) => NATURES.find(n => n.label === l);
export const natureByCode = (c: string) => NATURES.find(n => n.code === c);
/** the nature a stored label stands for (label, or just its code) */
export const natureOf = (s: string) => natureByLabel(s) ?? natureByCode(String(s).trim().split(/\s+/)[0]);

export interface Treatment {
  label: string;
  /** Books_Purchase "ITC Status" it is written as (the annual workbook's own list) */
  status: string;
  /** Table 7 / 12 key when the credit was reversed */
  t7?: string;
  /** Table 6/8/13 key that replaces the nature's (none = the nature's key; '13*' = next-FY claim, see nextFyKey) */
  key?: string;
  /** is the credit taken in the FY's GSTR-3B 4A (counts in net credit) */
  taken: boolean;
  /** reversed in 3B 4B ('1' = 4B(1) rules 38, 42, 43 and 17(5); '2' = 4B(2) others) */
  rev?: '1' | '2';
  /** credit that may not be claimed (ineligible / blocked): left out of the claimable ITC of the 2B match */
  excl?: 'INELIG' | 'BLOCKED';
  /** effect on the net credit: +1 taken, 0 nothing (or taken and reversed), -1 reversal of previous-year ITC */
  net: number;
  /** how the item is listed in the picker */
  group: 'Taken' | 'Reversed' | 'Not taken';
}
export const TREATMENTS: Treatment[] = CAT.treatments as Treatment[];
export const treatByLabel = (l: string) => TREATMENTS.find(t => t.label === l);
export const TREAT = {
  AVAILED: 'Availed',
  EARLIER: 'Earlier-FY document, claimed this year',
  INELIG: 'Ineligible - availed, to be reversed',
  BLOCKED: 'Blocked u/s 17(5) - availed, to be reversed',
  INELIG_NA: 'Ineligible - not availed',
  BLOCKED_NA: 'Blocked u/s 17(5) - not availed',
  NEXTFY: 'Claimed in next FY',
  NOITC: 'No ITC taken (unregistered, no RCM)',
  TOCLASS: 'To classify',
} as const;

/** Correct position (Tobin, 9 Dec 2026): what the credit should have been in law, which can differ from what was taken (Treatment) and
 *  from GSTR-9 (which always follows what was actually taken and reversed). Used by the ITC summary only. */
export interface Position {
  label: string;
  /** credit is not allowable (exposure when it was taken and not reversed) */
  excl: boolean;
  /** GSTR-3B 4B line the reversal belongs to */
  line?: '1' | '2';
  note: string;
}
export const POSITIONS: Position[] = CAT.positions as Position[];
export const posByLabel = (l: string) => POSITIONS.find(p => p.label === l);
export const POS = {
  OK: 'Eligible',
  BLOCKED: 'Blocked u/s 17(5)',
  INELIG: 'Ineligible - other',
  NOT2B: 'Not in GSTR-2B (rule 36(4))',
} as const;

/** where a row's category came from */
export type CatSource = 'You' | 'Register' | 'Keyword' | 'Default' | 'Assumed';
export interface Category {
  nature: string;
  treatment: string;
  /** source of the nature / of the treatment */
  nsrc: CatSource;
  tsrc: CatSource;
  /** correct position ('' = credit not taken, so nothing to say) and where it came from */
  pos: string;
  psrc: CatSource;
  /** why (keyword hit, 2B section, ...) */
  why?: string;
}
/** the user's choice for one item (id of the books / 2B document); a part left out takes the default */
export interface CatChoice {
  nature?: string;
  treatment?: string;
  position?: string;
}
export type CatChoices = Map<string, CatChoice>;

/** vendor-name keywords that suggest credit blocked u/s 17(5) or not eligible (Tobin, 6 Dec 2026: tag from the vendor name).
 *  A starting list: every hit is shown as "Keyword: <word>" and can be changed per row or switched off in Matching settings. */
export const DEFAULT_KEYWORDS = {
  blocked: [
    'hotel',
    'resort',
    'lodge',
    'restaurant',
    'catering',
    'caterer',
    'canteen',
    'cafe',
    'foods',
    'bakery',
    'club',
    'gym',
    'fitness',
    'spa',
    'salon',
    'beauty',
    'motors',
    'motor cars',
    'automobile',
    'cab',
    'taxi',
    'cabs',
    'travels',
    'insurance',
    'life ins',
    'health care insurance',
    // section 17(5)(c) / (d): works contract and goods / services for construction of immovable property; "plant and machinery"
    // amended retrospectively from 1.7.2017 (Finance Act 2025, in force 1.10.2025; ICAI TG on GSTR-9, Nov 2026, p.7)
    'construction',
    'builder',
    'civil works',
    'civil contractor',
    'interiors',
  ],
  ineligible: ['gift', 'donation', 'charitable'],
};
export interface Keywords {
  on: boolean;
  blocked: string[];
  ineligible: string[];
}
export const DEFAULT_KW: Keywords = { on: true, blocked: DEFAULT_KEYWORDS.blocked, ineligible: DEFAULT_KEYWORDS.ineligible };
/** first keyword found in the vendor name (whole word or word start, case-blind) */
export function keywordHit(name: string, list: string[]) {
  const n =
    ' ' +
    String(name)
      .toLowerCase()
      .replace(/[^a-z0-9&]+/g, ' ') +
    ' ';
  return list.find(
    k =>
      k.trim() &&
      n.includes(
        ' ' +
          k
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9&]+/g, ' ') +
          (/s$|ing$/.test(k) ? ' ' : ''),
      ),
  );
}

/** facts about an item the defaults are worked out from */
export interface CatFacts {
  gstin: string;
  name: string;
  /** books "Supply Type" / "ITC Type" / "ITC Status" columns as in the register (blank when not mapped) */
  type: string;
  itcType: string;
  status: string;
  claimFy: string;
  /** books invoice date dd-mm-yyyy */
  date: string;
  hsn?: string;
  /** 2B section (B2B, IMPG, ISD, ...) and ITC availability Y/N of the 2B side */
  section?: string;
  avl?: string;
  rcmMarked?: boolean;
  /** supplier tagged as unregistered: 'URD' = RCM applies (credit via 3B 4A(3) after cash payment), 'URDN' = no RCM, no ITC */
  urd?: 'URD' | 'URDN' | '';
  /** marked by the user as ineligible / blocked (the older marks) */
  elig?: 'INELIG' | 'BLOCKED' | '';
  hasBooks: boolean;
  /** books invoice with no 2B document (and a regular supplier: the invoice is compared with 2B) */
  no2b?: boolean;
}
const ITC_OF: Record<string, string> = { inputs: 'Inputs', 'capital goods': 'Capital Goods', 'input services': 'Input Services' };
const natCode = (supply: string, itc: string) => {
  const s = supply.toUpperCase();
  const k = itc === 'Capital Goods' ? 'cg' : itc === 'Input Services' ? 'is' : 'ip';
  if (s === 'IMPS') return '6F';
  if (s === 'ISD') return '6G';
  if (s === 'IMPG' || s === 'IMPG-SEZ') return '6E-' + (k === 'cg' ? 'cg' : 'ip');
  if (s === 'RCM-UNREG') return '6C-' + k;
  if (s === 'RCM-REG') return '6D-' + k;
  return '6B-' + k;
};
const dmy = (s: string) => (/^\d{2}-\d{2}-\d{4}$/.test(s) ? new Date(+s.slice(6), +s.slice(3, 5) - 1, +s.slice(0, 2)) : null);

/** the default category of an item: register columns first, then what the GSTIN / 2B section / HSN / vendor name say */
export function defaultCategory(f: CatFacts, fy: string, ny: string, kw: Keywords = DEFAULT_KW): Category {
  const reg = GSTIN_RE.test(f.gstin);
  // nature
  let supply = f.type.toUpperCase(),
    nsrc: CatSource = 'Register',
    why = '';
  if (!supply || supply === 'B2B' || supply === 'SEZ-SERVICES') {
    const sec = (f.section || '').toUpperCase();
    nsrc = 'Default';
    if (f.rcmMarked) supply = reg ? 'RCM-REG' : 'RCM-UNREG';
    else if (sec === 'IMPG' || sec === 'IMPGSEZ') supply = 'IMPG';
    else if (sec === 'ISD' || sec === 'ISDA') supply = 'ISD';
    else if (!supply && f.hasBooks && !reg) supply = 'RCM-UNREG';
    else if (!supply) supply = 'B2B';
    else nsrc = 'Register';
    if (sec === 'IMPG' || sec === 'IMPGSEZ' || sec === 'ISD' || f.rcmMarked || supply === 'RCM-UNREG')
      why = sec ? `2B section ${sec}` : '';
  }
  let itc = ITC_OF[f.itcType.trim().toLowerCase()] || '';
  if (!itc) {
    const hsn = String(f.hsn ?? '').trim();
    itc = /^99/.test(hsn) ? 'Input Services' : 'Inputs';
    if (nsrc === 'Register') nsrc = 'Assumed';
    else nsrc = supply === 'IMPS' || supply === 'ISD' ? nsrc : 'Assumed';
    if (/^99/.test(hsn)) why = 'SAC ' + hsn;
  }
  const nature = (natureByCode(natCode(supply, itc)) ?? NATURES[0]).label;
  // treatment
  let treatment: string = TREAT.AVAILED,
    tsrc: CatSource = 'Default',
    twhy = '';
  const st = f.status.trim();
  const fromReg = TREATMENTS.find(t => t.status && t.status.toLowerCase() === st.toLowerCase() && !t.excl);
  if (f.elig) {
    // the older "Ineligible (you)" / "Blocked 17(5) (you)" marks: credit the books carry as availed that may not be claimed
    treatment = f.elig === 'BLOCKED' ? TREAT.BLOCKED : TREAT.INELIG;
    tsrc = 'You';
  } else if (st.toLowerCase() === 'ineligible') {
    treatment = TREAT.INELIG_NA;
    tsrc = 'Register';
  } else if (fromReg && st && st !== 'Availed') {
    treatment = fromReg.label;
    tsrc = 'Register';
  } else if (!f.hasBooks) {
    treatment = f.avl === 'N' ? TREAT.INELIG_NA : TREAT.TOCLASS;
    if (f.avl === 'N') twhy = '2B: ITC not available';
  } else {
    const nfy = f.claimFy.trim();
    const d = dmy(f.date);
    if (nfy && (nfy === ny || nfy === `${ny}`)) treatment = TREAT.NEXTFY;
    else if (d && d < new Date(+fy.slice(0, 4), 3, 1)) treatment = TREAT.EARLIER;
    if (treatment === TREAT.AVAILED && f.urd === 'URDN')
      [treatment, tsrc, twhy] = [
        TREAT.NOITC,
        'Default',
        'Unregistered supplier, no RCM: no ITC, nothing reported in Table 6 / 8',
      ];
    if (treatment === TREAT.AVAILED && kw.on) {
      const b = keywordHit(f.name, kw.blocked);
      const i = b ? undefined : keywordHit(f.name, kw.ineligible);
      if (b) [treatment, tsrc, twhy] = [TREAT.BLOCKED, 'Keyword', `Keyword: ${b}`];
      else if (i) [treatment, tsrc, twhy] = [TREAT.INELIG, 'Keyword', `Keyword: ${i}`];
    }
  }
  // correct position: what the credit should be, suggested from the treatment and the 2B match (credit not taken: none)
  let pos = '',
    pwhy = '';
  const tr = treatByLabel(treatment);
  if (tr?.taken && !tr.rev && tr.net === 1 && !tr.excl) {
    pos = POS.OK;
    if (f.no2b && f.hasBooks && !/^(RCM|ISD|IMP)/.test(supply)) [pos, pwhy] = [POS.NOT2B, 'Position: invoice not in 2B'];
  } else if (tr?.taken && !tr.rev) {
    pos = tr.excl === 'BLOCKED' ? POS.BLOCKED : POS.INELIG;
  }
  return { nature, treatment, nsrc, tsrc, pos, psrc: 'Default', why: [why, twhy, pwhy].filter(Boolean).join('; ') };
}

/** the category of an item: the user's choice over the default */
export function categoryOf(id: string, choices: CatChoices, f: CatFacts, fy: string, ny: string, kw?: Keywords): Category {
  const d = defaultCategory(f, fy, ny, kw);
  const c = choices.get(id);
  if (!c) return d;
  return {
    nature: c.nature && natureByLabel(c.nature) ? c.nature : d.nature,
    treatment: c.treatment && treatByLabel(c.treatment) ? c.treatment : d.treatment,
    nsrc: c.nature && natureByLabel(c.nature) ? 'You' : d.nsrc,
    tsrc: c.treatment && treatByLabel(c.treatment) ? 'You' : d.tsrc,
    pos: c.position && posByLabel(c.position) ? c.position : d.pos,
    psrc: c.position && posByLabel(c.position) ? 'You' : d.psrc,
    why: d.why,
  };
}

/** key of a first-time claim in the next FY's GSTR-3B (April-October) of credit of this FY, by nature (ICAI TG on GSTR-9,
 *  Nov 2026, pp.12, 84-87): B2B / SEZ services -> 8C, imports of goods -> 8H1 (both also in Table 13), others (RCM, ISD,
 *  import of services) -> Table 13 only. Same rule as the annual workbook's Books_Purchase key column. */
export const nextFyKey = (natureCode: string) => (/^6B-/.test(natureCode) ? '8C' : /^6E-/.test(natureCode) ? '8H1' : '13');

/** GSTR-9 key (Table 6 / 8C / 8E / 8F / 8H1 / 13) and Table 7 key of a category, as in the annual workbook */
export function keysOf(c: Pick<Category, 'nature' | 'treatment'>) {
  const n = natureOf(c.nature),
    t = treatByLabel(c.treatment);
  const key = t?.key === '13*' ? nextFyKey(n?.code ?? '') : t?.key !== undefined ? t.key : (n?.code ?? '?');
  return { key, t7: t?.t7 ?? '' };
}

/** the Books_Purchase Supply Type / ITC Type / ITC Status (and claimed FY) a category is written as, for the annual workbook */
export function booksColumns(c: Pick<Category, 'nature' | 'treatment'>, ny: string) {
  const n = natureOf(c.nature),
    t = treatByLabel(c.treatment);
  return {
    supply: n?.supply ?? '',
    itcType: n?.itc ?? '',
    status: t?.status ?? '',
    claimFy: t?.label === TREAT.NEXTFY ? ny : '',
    // 6A1 (earlier-FY document) follows from the document date in the annual workbook, so nothing else is written
  };
}
