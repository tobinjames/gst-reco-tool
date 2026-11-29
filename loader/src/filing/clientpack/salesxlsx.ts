// The detailed workings of the GSTR-1 for the client: the sales rows the JSON is built from, and every figure of the summary as a
// plain SUMIFS over them, so the client (or anyone without the tool) can follow each number. Same look as the other workpapers.
import { C, SheetSpec, serial, writeBook } from '../../xlsxbook';
import { FrontMeta, SheetInfo, how, indexSheet, instructionsSheet, heading, sheetLink } from '../../wpfront';
import { Row, r2 } from '../common';
import { GROUPS, SalesAnalysis, groupOf, periodName, signOf } from './analyse';

export interface WorkingsInfo {
  legalName: string;
  gstin: string;
  fy: string;
  builtAt: string;
  version: string;
  ref: string;
  preparedBy: string;
  checks?: string[];
}
const num = (v: any) => (typeof v === 'number' ? v : parseFloat(String(v ?? '')) || 0);
const SRC = 'Sales rows';
const FIRST = 6;
const hdr = (cols: string[]): C[] => cols.map(v => ({ v, s: 'hdr' }));
const sec = (t: string, n: number): C[] => [{ v: t, s: 'sec' }, ...Array(n - 1).fill({ v: '', s: 'sec' })];

export async function salesWorkings(a: SalesAnalysis, periodRows: Row[], info: WorkingsInfo): Promise<Uint8Array> {
  const meta: FrontMeta = {
    title: `GSTR-1 workings: ${periodName(a.period)}`,
    legalName: info.legalName,
    gstin: info.gstin,
    fy: info.fy,
    period: periodName(a.period),
    builtAt: info.builtAt,
    version: info.version,
    extra: [
      ['Pack reference', info.ref],
      ['Prepared by', info.preparedBy],
    ],
  };
  const rows = periodRows
    .filter(r => r['Status'] !== 'Void')
    .slice()
    .sort(
      (x, y) =>
        String(x['Doc Date']).localeCompare(String(y['Doc Date'])) || String(x['Doc No']).localeCompare(String(y['Doc No'])),
    );
  const last = FIRST + rows.length - 1;
  const rng = (c: string) => `'${SRC}'!$${c}$${FIRST}:$${c}$${Math.max(last, FIRST)}`;

  // ---- Sales rows (source data)
  const src: C[][] = [
    ...heading(`Sales rows of ${periodName(a.period)}`, meta),
    [
      {
        v: 'One row per invoice and rate, exactly as held in the client workbook. Columns R to X are worked out: credit notes count negative, advances move tax only.',
        s: 'note',
      },
    ],
    hdr([
      'Row Id',
      'Section',
      'Group',
      'Doc type',
      'Doc no',
      'Doc date',
      'Customer',
      'Customer GSTIN',
      'Place of supply',
      'HSN/SAC',
      'Rate %',
      'Taxable',
      'IGST',
      'CGST',
      'SGST/UTGST',
      'Cess',
      'Invoice value',
      'Sign',
      'Taxable (signed)',
      'IGST (signed)',
      'CGST (signed)',
      'SGST (signed)',
      'Cess (signed)',
      'Tax (signed)',
    ]),
  ];
  rows.forEach((r, i) => {
    const n = FIRST + i,
      s = signOf(r),
      sale = r['Doc Type'] !== 'Advance' && r['Doc Type'] !== 'Advance adjustment';
    const signed = (c: string, v: number): C => ({ f: `${c}${n}*$R${n}`, v: r2(v * s), s: 'num' });
    src.push([
      String(r['Row Id']),
      String(r['Section Code']),
      groupOf(r),
      String(r['Doc Type']),
      String(r['Doc No']),
      r['Doc Date'] ? { v: serial(String(r['Doc Date']).slice(0, 10).split('-').reverse().join('-')), s: 'date' } : '',
      String(r['Party Name'] || ''),
      String(r['Party GSTIN'] || ''),
      String(r['POS'] || ''),
      String(r['HSN/SAC'] || ''),
      num(r['Rate %']),
      { v: num(r['Taxable Value']), s: 'num' },
      { v: num(r['IGST']), s: 'num' },
      { v: num(r['CGST']), s: 'num' },
      { v: num(r['SGST/UTGST']), s: 'num' },
      { v: num(r['Cess']), s: 'num' },
      { v: num(r['Invoice Value']), s: 'num' },
      { f: `IF(OR(D${n}="Credit note",D${n}="Advance adjustment"),-1,1)`, v: s },
      {
        f: `IF(OR(D${n}="Advance",D${n}="Advance adjustment"),0,L${n}*R${n})`,
        v: sale ? r2(num(r['Taxable Value']) * s) : 0,
        s: 'num',
      },
      signed('M', num(r['IGST'])),
      signed('N', num(r['CGST'])),
      signed('O', num(r['SGST/UTGST'])),
      signed('P', num(r['Cess'])),
      { f: `SUM(T${n}:W${n})`, v: r2((num(r['IGST']) + num(r['CGST']) + num(r['SGST/UTGST']) + num(r['Cess'])) * s), s: 'num' },
    ]);
  });
  const srcSheet: SheetSpec = {
    name: SRC,
    rows: src,
    widths: [10, 10, 16, 12, 14, 11, 28, 18, 8, 10, 7, 13, 12, 12, 12, 9, 14, 6, 14, 12, 12, 12, 10, 12],
    freeze: { row: FIRST - 1, col: 5 },
    filter: { row: FIRST - 1, cols: 24 },
    tab: '9AA3D4',
  };

  // ---- Summary
  const S: C[][] = [
    ...heading(`Summary of ${periodName(a.period)}`, meta),
    [],
    hdr(['', 'Taxable value', 'GST', 'How it is worked out']),
    [
      { v: 'Total sales', s: 'bold' },
      { f: `SUM(${rng('S')})`, v: a.total.taxable, s: 'numTot' },
      { f: `SUM(${rng('X')})`, v: a.total.tax, s: 'numTot' },
      how('Sum of the signed columns S and X of the sheet Sales rows (invoices and debit notes add, credit notes subtract).'),
    ],
    [],
    hdr(['GST by type', 'Amount', '', '']),
    ...(
      [
        ['Central GST (CGST)', 'U', a.total.cgst],
        ['State GST (SGST/UTGST)', 'V', a.total.sgst],
        ['Integrated GST (IGST)', 'T', a.total.igst],
        ['Cess', 'W', a.total.cess],
      ] as [string, string, number][]
    ).map(([l, c, v]): C[] => [l, { f: `SUM(${rng(c)})`, v, s: 'num' }, '', how(`Sum of column ${c} (signed).`)]),
    [
      { v: 'Total GST', s: 'bold' },
      { f: 'SUM(B9:B12)', v: a.total.tax, s: 'numTot' },
      '',
      how('Of the four lines above. Must equal the GST total above.'),
    ],
    [],
    hdr(['By type of sale', 'Documents', 'Taxable value', 'GST']),
    ...a.byGroup.map((g): C[] => [
      g.group,
      {
        f: `SUMPRODUCT((${rng('C')}="${g.group}")/COUNTIFS(${rng('D')},${rng('D')},${rng('E')},${rng('E')},${rng('H')},${rng('H')}))`,
        v: g.docs,
      },
      { f: `SUMIFS(${rng('S')},${rng('C')},"${g.group}")`, v: g.money.taxable, s: 'num' },
      { f: `SUMIFS(${rng('X')},${rng('C')},"${g.group}")`, v: g.money.tax, s: 'num' },
    ]),
    [],
    [
      { v: 'Documents', s: 'bold' },
      a.documents,
      '',
      how('Distinct documents: the same document number, type and customer counts once however many rate lines it has.'),
    ],
    [],
    [sheetLink('Party-wise'), '', '', how('customers ranked by sales')],
    [sheetLink('Rates and states'), '', '', how('sales by GST rate and by state of supply')],
    [sheetLink('HSN summary'), '', '', how('as filed in the HSN table')],
    [sheetLink('Trend'), '', '', how('this period against earlier ones')],
    [sheetLink('To confirm'), '', '', how('points the client is asked to look at')],
  ];

  // ---- Party-wise
  const parties = new Map<string, { name: string; gstin: string }>();
  for (const r of rows)
    if (groupOf(r) === 'B2B') {
      const k = String(r['Party GSTIN'] || r['Party Name']);
      if (!parties.has(k)) parties.set(k, { name: String(r['Party Name'] || k), gstin: String(r['Party GSTIN'] || '') });
    }
  const money2 = new Map<string, { taxable: number; tax: number }>();
  for (const r of rows)
    if (groupOf(r) === 'B2B') {
      const k = String(r['Party GSTIN'] || r['Party Name']);
      const m = money2.get(k) ?? { taxable: 0, tax: 0 };
      const s = signOf(r),
        sale = r['Doc Type'] !== 'Advance' && r['Doc Type'] !== 'Advance adjustment';
      m.taxable += sale ? s * num(r['Taxable Value']) : 0;
      m.tax += s * (num(r['IGST']) + num(r['CGST']) + num(r['SGST/UTGST']) + num(r['Cess']));
      money2.set(k, m);
    }
  const order = [...parties.entries()].sort((x, y) => (money2.get(y[0])?.taxable ?? 0) - (money2.get(x[0])?.taxable ?? 0));
  const b2bTotal = a.byGroup.find(g => g.group === 'B2B')?.money.taxable ?? 0;
  const P: C[][] = [
    ...heading('Customers with a GSTIN, largest first', meta),
    [],
    hdr(['Rank', 'Customer', 'GSTIN', 'Taxable value', 'GST', 'Share of B2B sales']),
  ];
  order.forEach(([k, p], i) => {
    const n = 5 + i,
      m = money2.get(k)!;
    const crit = p.gstin ? `${rng('H')},C${n}` : `${rng('G')},B${n}`;
    P.push([
      i + 1,
      p.name,
      p.gstin,
      { f: `SUMIFS(${rng('S')},${crit})`, v: r2(m.taxable), s: 'num' },
      { f: `SUMIFS(${rng('X')},${crit})`, v: r2(m.tax), s: 'num' },
      { f: `IF(D${5 + order.length}=0,0,D${n}/D${5 + order.length})`, v: b2bTotal ? m.taxable / b2bTotal : 0, s: 'num' },
    ]);
  });
  P.push([
    '',
    { v: 'Total', s: 'bold' },
    '',
    { f: `SUM(D5:D${4 + order.length})`, v: r2(order.reduce((s, [k]) => s + (money2.get(k)?.taxable ?? 0), 0)), s: 'numTot' },
    { f: `SUM(E5:E${4 + order.length})`, v: r2(order.reduce((s, [k]) => s + (money2.get(k)?.tax ?? 0), 0)), s: 'numTot' },
  ]);
  // the total row must sit at row 5+n: it does, as order rows start at 5

  // ---- Rates and states
  const R: C[][] = [
    ...heading('Sales by GST rate and by state of supply', meta),
    [],
    hdr(['GST rate %', 'Taxable value', 'GST', 'Share']),
  ];
  const rt0 = R.length + 1;
  a.byRate.forEach((r, i) => {
    const n = rt0 + i;
    R.push([
      r.rate,
      { f: `SUMIFS(${rng('S')},${rng('K')},A${n})`, v: r.taxable, s: 'num' },
      { f: `SUMIFS(${rng('X')},${rng('K')},A${n})`, v: r.tax, s: 'num' },
      {
        f: `IF(SUM(B${rt0}:B${rt0 + a.byRate.length - 1})=0,0,B${n}/SUM(B${rt0}:B${rt0 + a.byRate.length - 1}))`,
        v: r.share,
        s: 'num',
      },
    ]);
  });
  R.push([], hdr(['State of supply', 'Taxable value', 'GST', 'Share']));
  const st0 = R.length + 1;
  a.byState.forEach((s, i) => {
    const n = st0 + i;
    R.push([
      `${s.code} ${s.state}`,
      { f: `SUMIFS(${rng('S')},${rng('I')},"${s.code}")`, v: s.taxable, s: 'num' },
      { f: `SUMIFS(${rng('X')},${rng('I')},"${s.code}")`, v: s.tax, s: 'num' },
      {
        f: `IF(SUM(B${st0}:B${st0 + a.byState.length - 1})=0,0,B${n}/SUM(B${st0}:B${st0 + a.byState.length - 1}))`,
        v: s.share,
        s: 'num',
      },
    ]);
  });

  // ---- HSN summary
  const hs = new Map<string, { hsn: string; rate: number; uqc: string; qty: number }>();
  for (const r of rows) {
    if (r['Doc Type'] === 'Advance' || r['Doc Type'] === 'Advance adjustment') continue;
    const k = `${r['HSN/SAC']}|${num(r['Rate %'])}`;
    if (!hs.has(k)) hs.set(k, { hsn: String(r['HSN/SAC'] || ''), rate: num(r['Rate %']), uqc: String(r['UQC'] || ''), qty: 0 });
    hs.get(k)!.qty += signOf(r) * num(r['Qty']);
  }
  const H: C[][] = [
    ...heading('HSN / SAC summary', meta),
    [],
    hdr(['HSN/SAC', 'Rate %', 'Taxable value', 'IGST', 'CGST', 'SGST/UTGST', 'Cess']),
  ];
  [...hs.values()]
    .sort((x, y) => x.hsn.localeCompare(y.hsn) || x.rate - y.rate)
    .forEach((h, i) => {
      const n = 5 + i,
        crit = `${rng('J')},A${n},${rng('K')},B${n}`;
      const val = (col: string, f: (r: Row) => number) =>
        r2(rows.filter(r => String(r['HSN/SAC'] || '') === h.hsn && num(r['Rate %']) === h.rate).reduce((s, r) => s + f(r), 0));
      H.push([
        h.hsn,
        h.rate,
        {
          f: `SUMIFS(${rng('S')},${crit})`,
          v: val('S', r =>
            r['Doc Type'] === 'Advance' || r['Doc Type'] === 'Advance adjustment' ? 0 : signOf(r) * num(r['Taxable Value']),
          ),
          s: 'num',
        },
        { f: `SUMIFS(${rng('T')},${crit})`, v: val('T', r => signOf(r) * num(r['IGST'])), s: 'num' },
        { f: `SUMIFS(${rng('U')},${crit})`, v: val('U', r => signOf(r) * num(r['CGST'])), s: 'num' },
        { f: `SUMIFS(${rng('V')},${crit})`, v: val('V', r => signOf(r) * num(r['SGST/UTGST'])), s: 'num' },
        { f: `SUMIFS(${rng('W')},${crit})`, v: val('W', r => signOf(r) * num(r['Cess'])), s: 'num' },
      ]);
    });

  // ---- Trend
  const Tr: C[][] = [
    ...heading('This period against the earlier ones', meta),
    [{ v: 'Figures of the earlier periods come from the same client workbook (Sales table, rows not void).', s: 'note' }],
    hdr(['Period', 'Taxable value', 'GST', 'Documents']),
    ...a.trend.map((t): C[] => [
      { v: periodName(t.period), s: t.here ? 'bold' : undefined },
      { v: t.taxable, s: 'num' },
      { v: t.tax, s: 'num' },
      t.docs,
    ]),
    [],
    ...a.changes.map((c): C[] => [{ v: c, s: 'wrap' }]),
  ];

  // ---- To confirm
  const Cf: C[][] = [
    ...heading('Points for the client to confirm, and checks made', meta),
    [],
    sec('Please look at these', 2),
    ...(a.confirm.length ? a.confirm : ['Nothing unusual found.']).map((c): C[] => [{ v: c, s: 'wrap' }]),
    [],
    sec('Checks made before filing', 2),
    ...((info.checks ?? []).length ? info.checks! : ['No problems found.']).map((c): C[] => [{ v: c, s: 'wrap' }]),
  ];

  const sheets: SheetInfo[] = [
    {
      name: 'Summary',
      role: 'Summary',
      about: 'Sales and GST of the period, by type and by kind of sale. Every figure is a SUMIFS over Sales rows.',
    },
    { name: 'Party-wise', role: 'Working', about: 'Customers with a GSTIN, largest first, with their share.' },
    { name: 'Rates and states', role: 'Working', about: 'Sales by GST rate and by state of supply.' },
    { name: 'HSN summary', role: 'Working', about: 'Sales by HSN/SAC and rate, as reported in the HSN table of GSTR-1.' },
    { name: 'Trend', role: 'Working', about: 'The period against the earlier months.' },
    { name: 'To confirm', role: 'Reference', about: 'Points the client is asked to confirm and the checks made before filing.' },
    { name: SRC, role: 'Source data', about: 'The sales rows the GSTR-1 JSON is built from.' },
  ];
  const instructions = instructionsSheet(meta, [
    {
      heading: 'What this is',
      lines: [
        [
          'Purpose',
          `The workings behind the sales summary sent to the client before GSTR-1 for ${periodName(a.period)} is filed.`,
        ],
        ['Source', 'The sheet Sales rows. Everything else is a formula over it.'],
        ['Reference', `Pack reference ${info.ref} ties this file to the summary PDF and to the GSTR-1 JSON it describes.`],
      ],
    },
    {
      heading: 'How to read it',
      lines: [
        [
          'Signs',
          'Credit notes and advance adjustments are negative. Advances move tax only (their value is not counted as sales).',
        ],
        [
          'Groups',
          'B2B: customers with a GSTIN (including SEZ and deemed exports). B2C: customers without. Exports, nil/exempt/non-GST, e-commerce and advances are shown on their own.',
        ],
        ['Changing a figure', 'Change the sales in the client workbook, not here. Make the pack again to get a new reference.'],
      ],
    },
  ]);
  return writeBook([
    indexSheet(meta, sheets),
    instructions,
    { name: 'Summary', rows: S, widths: [34, 16, 16, 70], tab: '2C388E' },
    { name: 'Party-wise', rows: P, widths: [7, 34, 20, 16, 14, 14] },
    { name: 'Rates and states', rows: R, widths: [30, 16, 14, 10] },
    { name: 'HSN summary', rows: H, widths: [14, 9, 16, 13, 13, 13, 11] },
    { name: 'Trend', rows: Tr, widths: [26, 16, 14, 12] },
    { name: 'To confirm', rows: Cf, widths: [120] },
    srcSheet,
  ]);
}
