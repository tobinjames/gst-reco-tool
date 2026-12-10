// GSTR-9 summary dashboard: reads the finished, saved annual workbook (the "To be Filed" figures are Excel formulas, so they only
// exist as values after Excel has saved the file) and shows how GSTR-9 will be reported for Revenue (Tables 4-5) and ITC (Tables
// 6-8), plus every row of the Checks sheet as a warning. Nothing here blocks the JSON; it is a read-only view.
import ROWMAP from './rowmap.json';
import WPROWS from './wprows.json';
import { Reader } from '../../io/xlsx';
import { Evaluator, Unsupported } from '../../lib/miniformula';
import { esc, inr, r2 } from '../../lib/util';
import { tile } from '../../app/dash';
import {
  findingsFromIssues,
  findingsFromWorkpapers,
  SEVERITY_LABEL,
  type Dispositions,
  type Finding,
  type Severity,
  type Source,
  type WpData,
} from '../review/findings';
import { reviewerHtml, wireReviewer } from '../review/view';

const COLS = {
  portal: ['E', 'F', 'G', 'H', 'I'],
  returns: ['J', 'K', 'L', 'M', 'N'],
  books: ['O', 'P', 'Q', 'R', 'S'],
  final: ['Y', 'Z', 'AA', 'AB', 'AC'],
} as const;
type Src = keyof typeof COLS;
export const SRC_LABEL: Record<Src, string> = {
  portal: 'Portal pre-filled',
  returns: 'As per returns',
  books: 'As per books',
  final: 'To be filed',
};

export interface D9Row {
  key: string;
  table: string;
  label: string;
  /** a total / sub-total line */
  total: boolean;
  /** taxable value and total tax per source; null = the workbook has no figure for that source on this row */
  vals: Record<Src, { tx: number; tax: number } | null>;
}
export interface D9Issue {
  n: number;
  /** row of the Checks sheet */
  row: number;
  level: 'Check' | 'Review';
  area: 'Revenue' | 'ITC' | 'Other';
  text: string;
  value: number;
  todo: string;
}
export interface Dash9 {
  gstin: string;
  fy: string;
  rows: D9Row[];
  issues: D9Issue[];
  /** answers typed on the workbook's Reviewer sheet (yellow cells), by finding id */
  answers: Dispositions;
  /** the Workpapers sheet: figures of the Input Reco, Revenue reco and ledger flow workpapers (null in a workbook that has none) */
  workpapers: WpData | null;
  /** checks that live on the Reviewer sheet only (ids N-...): figures worked out in the workbook or by the Loader */
  extras: Finding[];
  ok: number;
  /** the workbook was not saved in Excel: figures were worked out by the tool from the workbook's own formulas */
  fromFormulas: boolean;
  /** figures / checks whose formula the tool could not work out (they need Excel) */
  unavailable: number;
}

const REVENUE = [
  '4A',
  '4B',
  '4C',
  '4D',
  '4E',
  '4F',
  '4G',
  '4G1',
  '4I',
  '4J',
  '4K',
  '4L',
  '4N',
  '5A',
  '5B',
  '5C',
  '5C1',
  '5D',
  '5E',
  '5F',
  '5H',
  '5I',
  '5J',
  '5K',
  '5N',
];
const ITC = [
  '6A',
  '6A1',
  '6B-ip',
  '6B-cg',
  '6B-is',
  '6C-ip',
  '6C-cg',
  '6C-is',
  '6D-ip',
  '6D-cg',
  '6D-is',
  '6E-ip',
  '6E-cg',
  '6F',
  '6G',
  '6H',
  '6I',
  '6J',
  '6O',
  '7A',
  '7A1',
  '7A2',
  '7B',
  '7C',
  '7D',
  '7E',
  '7F',
  '7G',
  '7H',
  '7I',
  '7J',
  '8A',
  '8B',
  '8C',
  '8D',
  '8E',
  '8F',
  '8G',
  '8H1',
  '8J',
];
const TOTALS = new Set(['4N', '5N', '6I', '6J', '6O', '7I', '7J', '8D']);

/** which area (Revenue / ITC / Other) a Checks line belongs to, from its wording */
export function areaOf(text: string): D9Issue['area'] {
  const t = text.toLowerCase();
  if (/9c|hsn|uqc|gstin/.test(t)) return 'Other';
  if (/^(table )?(4|5)\b|^4[a-n]|^5[a-n]|sales|outward|table 9|turnover|taxable/.test(t)) return 'Revenue';
  if (/^(table )?(6|7|8|12|13)\b|^[678][a-o]|purchase|itc|2b|3b 4/.test(t)) return 'ITC';
  return 'Other';
}

export async function readDash9(bytes: Uint8Array): Promise<Dash9> {
  const rd = await Reader.open(bytes);
  if (!rd.has('4-5 Outward') || !rd.has('Basic') || !rd.has('Checks'))
    throw new Error(
      'This is not the GSTR-9 workbook made by this tool. Drop the workbook you downloaded from the Annual return tab, saved in Excel',
    );
  const ev = new Evaluator(rd);
  await ev.load(rd.sheetNames().filter(n => !n.startsWith('_')));
  let unavailable = 0;
  const cell = async (sheet: string, ref: string): Promise<number | null> => {
    let v: any;
    try {
      v = ev.cell(sheet, ref);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      unavailable++;
      return null;
    }
    if (v === null || v === undefined || v === '' || typeof v === 'object') return null;
    return typeof v === 'number' ? v : +v || 0;
  };
  const text = async (sheet: string, ref: string) => {
    let v: any;
    try {
      v = ev.cell(sheet, ref);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      return '';
    }
    return v === null || v === undefined ? '' : String(v).trim();
  };
  const rows: D9Row[] = [];
  for (const key of [...REVENUE, ...ITC]) {
    const m = (ROWMAP as unknown as Record<string, [string, number]>)[key];
    if (!m) continue;
    const [sheet, row] = m;
    if (!rd.has(sheet)) continue;
    const vals = {} as D9Row['vals'];
    for (const s of Object.keys(COLS) as Src[]) {
      const v = await Promise.all(COLS[s].map(c => cell(sheet, c + row)));
      vals[s] = v.every(x => x === null)
        ? null
        : { tx: v[0] ?? 0, tax: r2(v.slice(1).reduce<number>((a, x) => a + (x ?? 0), 0)) };
    }
    const label = (await text(sheet, 'B' + row)) || key;
    const type = await text(sheet, 'C' + row);
    rows.push({ key, table: key.slice(0, 2), label: type ? `${label} · ${type}` : label, total: TOTALS.has(key), vals });
  }
  const issues: D9Issue[] = [];
  let ok = 0;
  const ch = await rd.sheet('Checks');
  for (let r = 6; r < 400 && ch.has('B' + r); r++) {
    const status = await text('Checks', 'D' + r);
    const label = await text('Checks', 'B' + r);
    if (!status) unavailable++;
    else if (status === 'OK') ok++;
    else if (status === 'Check' || status === 'Review')
      issues.push({
        n: issues.length + 1,
        row: r,
        level: status,
        area: areaOf(label),
        text: label,
        value: r2((await cell('Checks', 'C' + r)) ?? 0),
        todo: await text('Checks', 'E' + r),
      });
  }
  const answers: Dispositions = {};
  const extras: Finding[] = [];
  let workpapers: WpData | null = null;
  if (rd.has('Workpapers')) {
    const W = WPROWS as Record<string, number>;
    const sec = async (k: 'itc' | 'rev' | 'flow') => ({
      loaded: !!(await text('Workpapers', 'F' + W[k])) && (await text('Workpapers', 'F' + W[k])) !== 'Not loaded',
      row: W[k],
    });
    const lines: WpData['lines'] = {};
    for (const [k, row] of Object.entries(W)) {
      if (['itc', 'rev', 'flow', 'liab'].includes(k)) continue;
      const b = await cell('Workpapers', 'B' + row);
      lines[k] = { b, d: await cell('Workpapers', 'D' + row), status: await text('Workpapers', 'H' + row), row };
    }
    workpapers = { loaded: { itc: await sec('itc'), rev: await sec('rev'), flow: await sec('flow') }, lines };
  }
  if (rd.has('Reviewer'))
    for (let r = 6; r < 400; r++) {
      if (!(await text('Reviewer', 'J' + r))) continue;
      const sevText = await text('Reviewer', 'B' + r);
      const id = await text('Reviewer', 'J' + r);
      if (id.startsWith('N-')) {
        const sev = (Object.keys(SEVERITY_LABEL) as Severity[]).find(k => SEVERITY_LABEL[k] === sevText);
        if (sev)
          extras.push({
            id,
            code: id,
            form: (await text('Reviewer', 'C' + r)) === 'GSTR-9C' ? '9C' : '9',
            severity: sev,
            source: ((await text('Reviewer', 'M' + r)) || 'Annual') as Source,
            tables: [],
            title: await text('Reviewer', 'D' + r),
            amount: r2((await cell('Reviewer', 'E' + r)) ?? 0),
            action: await text('Reviewer', 'F' + r),
            target: { sheet: 'Reviewer', row: r },
            unit: (await text('Reviewer', 'L' + r)) === 'count' ? 'count' : 'rupees',
            detail: await text('Reviewer', 'K' + r),
          });
      }
      const st = await text('Reviewer', 'H' + r);
      const rem = await text('Reviewer', 'I' + r);
      if (id && ((st && st !== 'Open') || rem))
        answers[id] = { s: st === 'Explained' || st === 'Accepted' ? st : 'Open', r: rem };
    }
  issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'Check' ? -1 : 1));
  return {
    gstin: (await text('Basic', 'C6')).toUpperCase(),
    fy: await text('Basic', 'C7'),
    rows,
    issues,
    answers,
    workpapers,
    extras,
    ok,
    fromFormulas: ev.evaluated,
    unavailable,
  };
}

const SRC_ORDER: Src[] = ['portal', 'returns', 'books', 'final'];
/** a table of rows, a source column shown only where the workbook has a figure for it */
function tableHtml(rows: D9Row[], withTaxable: boolean) {
  const used = SRC_ORDER.filter(s =>
    rows.some(r => r.vals[s] && (Math.abs(r.vals[s]!.tx) + Math.abs(r.vals[s]!.tax) >= 0.01 || s === 'final')),
  );
  const f = (x: { tx: number; tax: number } | null) => (!x ? '<span class="muted">–</span>' : inr(withTaxable ? x.tx : x.tax));
  const shown = rows.filter(
    r => r.total || SRC_ORDER.some(s => r.vals[s] && Math.abs(withTaxable ? r.vals[s]!.tx : r.vals[s]!.tax) >= 0.01),
  );
  const body = shown
    .map(r => {
      const fin = r.vals.final;
      const ref = r.vals.books ?? r.vals.returns;
      const gap = fin && ref ? r2(withTaxable ? fin.tx - ref.tx : fin.tax - ref.tax) : null;
      return `<tr class="${r.total ? 'd9tot' : ''}"><td><b>${esc(r.key)}</b></td><td>${esc(r.label)}</td>${used
        .map(s => `<td class="r">${f(r.vals[s])}</td>`)
        .join(
          '',
        )}<td class="r ${gap !== null && Math.abs(gap) >= 1 ? 'warn-warn' : ''}">${gap === null ? '<span class="muted">–</span>' : inr(gap)}</td></tr>`;
    })
    .join('');
  return `<div style="overflow-x:auto"><table class="d9"><tr><th>Row</th><th>Description</th>${used.map(s => `<th class="r">${SRC_LABEL[s]}</th>`).join('')}<th class="r">To be filed − ${rows.some(r => r.vals.books) ? 'books / returns' : 'returns'}</th></tr>${body}</table></div>`;
}

/** every finding a reviewer should see: the Checks lines and what the three prior workpapers raise */
export const allFindings = (d: Dash9) => [
  ...findingsFromIssues(d.issues),
  ...(d.workpapers ? findingsFromWorkpapers(d.workpapers) : []),
];

export function dash9Html(d: Dash9, kept: Dispositions = {}) {
  // answers typed in the workbook win over the ones kept in the browser (`kept`)
  const disp: Dispositions = { ...kept, ...d.answers };
  const fix = d.issues.filter(i => i.level === 'Check'),
    rev = d.issues.filter(i => i.level === 'Review');
  const row = (k: string) => d.rows.find(r => r.key === k);
  const t = (k: string, tax: boolean) => {
    const x = row(k)?.vals.final;
    return x ? inr(tax ? x.tax : x.tx) : 'n/a';
  };
  const issueList = (l: D9Issue[]) =>
    l.length
      ? `<ul class="dash-list">${l
          .map(
            i =>
              `<li class="dash-st ${i.level === 'Check' ? 'bad' : 'warn'}"><i>${i.level === 'Check' ? '✕' : '!'}</i><span><b>${esc(i.text)}</b>${
                Math.abs(i.value) >= 0.005 ? ` · ${inr(i.value)}` : ''
              }<br/><span class="muted">${esc(i.todo)}</span></span></li>`,
          )
          .join('')}</ul>`
      : '<p class="muted">Nothing to look at here.</p>';
  const calc = `${
    d.fromFormulas
      ? '<p class="muted">This workbook has not been through Excel yet, so the figures are worked out by the tool from the workbook\'s own formulas. They are the starting position, before your adjustments and Basis changes in Excel.</p>'
      : ''
  }${d.unavailable ? `<p class="warn-warn">${d.unavailable} figures or checks could not be worked out here and are left out. Open the workbook in Excel for those.</p>` : ''}`;
  const tab = (id: string, name: string, n = 0) =>
    `<button type="button" class="d9tab" data-d9="${id}">${name}${n ? ` <span class="d9n">${n}</span>` : ''}</button>`;
  const byArea = (a: D9Issue['area']) => d.issues.filter(i => i.area === a);
  return `<div class="d9wrap" data-gstin="${esc(d.gstin)}" data-fy="${esc(d.fy)}"><h3 class="eyebrow" style="margin:6px 0 0">GSTR-9 summary · ${esc(d.gstin)} · FY ${esc(d.fy)}</h3>${calc}
    <div class="d9tabs">${tab('ov', 'Overview')}${tab('rev', 'Revenue (Tables 4, 5)', byArea('Revenue').length)}${tab('itc', 'ITC (Tables 6, 7, 8)', byArea('ITC').length)}${tab('iss', 'Reviewer summary', allFindings(d).filter(f => f.severity !== 'info').length)}</div>
    <div class="d9view" data-d9v="ov"><div class="kpis">
      ${tile('Fix', String(fix.length), 'checks that fail', fix.length ? 'bad' : 'ok')}${tile('To explain', String(rev.length), 'review lines', rev.length ? 'warn' : 'ok')}${tile('Passed', String(d.ok), 'checks', 'ok')}
      ${tile('Taxable, tax payable (4N)', t('4N', false), `tax ${t('4N', true)}`, 'tot')}${tile('ITC availed (6A) / net available (7J)', t('6A', true), `net ${t('7J', true)}`, 'tot')}${tile('6J: classified ITC vs 3B', t('6J', true), 'should be nil', Math.abs(row('6J')?.vals.final?.tax ?? 0) >= 1 ? 'bad' : 'ok')}
      </div><p class="muted">Every line is a warning: nothing here stops the JSON.</p>${issueList(d.issues.slice(0, 5))}${d.issues.length > 5 ? '<p class="muted">More in the Reviewer summary.</p>' : ''}</div>
    <div class="d9view" data-d9v="rev" hidden>${tableHtml(
      d.rows.filter(r => /^[45]/.test(r.key)),
      true,
    )}<h4>Revenue issues</h4>${issueList(byArea('Revenue'))}</div>
    <div class="d9view" data-d9v="itc" hidden>${tableHtml(
      d.rows.filter(r => /^[678]/.test(r.key)),
      false,
    )}<h4>ITC issues</h4>${issueList(byArea('ITC'))}</div>
    <div class="d9view" data-d9v="iss" hidden>${reviewerHtml(allFindings(d), disp, d.ok)}</div></div>`;
}

/** switch between the views of a rendered dashboard */
export interface ReviewStore {
  load(gstin: string, fy: string): Dispositions;
  save(gstin: string, fy: string, d: Dispositions): void;
}
export function wireDash9(root: HTMLElement, store?: ReviewStore) {
  const show = (id: string) => {
    root.querySelectorAll<HTMLElement>('.d9view').forEach(v => (v.hidden = v.dataset.d9v !== id));
    root.querySelectorAll<HTMLElement>('.d9tab').forEach(b => b.classList.toggle('on', b.dataset.d9 === id));
  };
  root.querySelectorAll<HTMLElement>('.d9tab').forEach(b => (b.onclick = () => show(b.dataset.d9!)));
  const w = root.querySelector<HTMLElement>('.d9wrap');
  if (w) {
    const g = w.dataset.gstin ?? '',
      f = w.dataset.fy ?? '';
    const mine = store?.load(g, f) ?? {};
    wireReviewer(root, mine, d => store?.save(g, f, d));
  }
  show('ov');
}
