// ExcelStore: ClientStore kept in a client workbook (Filing_<GSTIN>.xlsx). The rules (ids, locks, void, sign-off) are
// MemoryStore's; this class only reads the workbook into it and writes it back. Every contract table is a sheet with
// the column names in row 1; Index and Instructions come first; the SignOff sheet is password protected.
import { Reader, rc } from '../../xlsx';
import { writeBook, type C, type SheetSpec } from '../../xlsxbook';
import { indexSheet, instructionsSheet, type Section, type SheetInfo } from '../../wpfront';
import { Row, SCHEMA_VERSION, TABLES, TABLE_NAMES, TableName } from './contract';
import { MemoryStore } from './store';

/** the sign-off sheet is protected with this password: it stops accidental edits, it is not security (it ships in the tool) */
export const SIGNOFF_PASSWORD = 'JJ-GST-SIGNOFF';
export const TOOL_VERSION = 'filing 0.1';

export class SchemaError extends Error {}

/** what a migration sees: the rows of every sheet as read, and the column names found in row 1 of each */
export interface RawBook {
  tables: Partial<Record<TableName, Row[]>>;
  heads: Partial<Record<TableName, Set<string>>>;
}
/**
 * Workbooks made under an earlier schema are upgraded when opened. SCHEMA_MIGRATIONS['1.0'] turns a 1.0 book into the next
 * schema (add the new sheets/columns to `heads`, fill in defaults in `tables`, set Client "Schema Version"). Add a step here
 * with every schema bump, and keep a saved workbook of the old schema in test/filing-workbooks/ (see its README).
 * Old workbooks must keep opening: that is a standing rule of the project.
 */
export const SCHEMA_MIGRATIONS: Record<string, { to: string; run: (b: RawBook) => void }> = {};
const vnum = (v: string) => v.split('.').map(Number);
const newer = (a: string, b: string) => {
  const [x, y] = [vnum(a), vnum(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

export interface OpenResult {
  store: ExcelStore;
  /** things worth telling the user: columns the contract does not know (left out), sheets missing */
  warnings: string[];
}

export interface NewClient {
  gstin: string;
  legalName: string;
  stateCode?: string;
  frequency?: 'Monthly' | 'QRMP';
  fyStart?: string;
}

export class ExcelStore extends MemoryStore {
  /** a new, empty client workbook for one GSTIN */
  static create(client: NewClient, now?: () => string): ExcelStore {
    const s = new ExcelStore(now);
    const fields: [string, string][] = [
      ['GSTIN', client.gstin],
      ['Legal Name', client.legalName],
      ['State Code', client.stateCode ?? client.gstin.slice(0, 2)],
      ['Filing Frequency', client.frequency ?? 'Monthly'],
      ['FY Start', client.fyStart ?? ''],
      ['Schema Version', SCHEMA_VERSION],
      ['Tool Version', TOOL_VERSION],
    ];
    s.loadState({ Client: fields.map(([Field, Value]) => ({ Field, Value })) });
    return s;
  }

  /** the value of a Client setting ('' when not set) */
  client(field: string): string {
    return String(this.rows('Client').find(r => r.Field === field)?.Value ?? '');
  }

  static async open(bytes: Uint8Array, now?: () => string): Promise<OpenResult> {
    const rd = await Reader.open(bytes);
    const warnings: string[] = [];
    const book: RawBook = { tables: {}, heads: {} };
    for (const name of TABLE_NAMES) {
      const d = TABLES[name];
      if (!rd.has(d.sheet)) {
        if (name === 'Client') throw new SchemaError('This is not a filing workbook: the Client sheet is missing.');
        continue;
      }
      const cells = await rd.sheet(d.sheet);
      const head = new Map<number, string>(); // column number -> column name
      const raw = new Map<number, Map<number, string | number>>(); // row -> column -> value
      for (const [ref, c] of cells) {
        if (c.v === null || c.v === undefined || c.v === '') continue;
        const [r, k] = rc(ref);
        const v = typeof c.v === 'number' ? c.v : String(c.v);
        if (r === 1) head.set(k, String(v));
        else {
          const row = raw.get(r) ?? new Map();
          raw.set(r, row);
          row.set(k, v);
        }
      }
      book.heads[name] = new Set(head.values());
      book.tables[name] = [...raw.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, cols]) => {
          const out: Row = {};
          for (const [k, v] of cols) {
            const col = head.get(k);
            if (col) out[col] = v;
          }
          return out;
        })
        .filter(r => Object.keys(r).length);
    }
    // schema version: older books are upgraded step by step, a newer one is refused plainly
    let sv = String(book.tables.Client?.find(r => r.Field === 'Schema Version')?.Value ?? '');
    if (!sv) throw new SchemaError('This is not a filing workbook: the Client sheet has no schema version.');
    if (newer(sv, SCHEMA_VERSION))
      throw new SchemaError(
        `This workbook was made by a newer version of the tool (schema ${sv}). Open the latest version of the tool to use it.`,
      );
    while (sv !== SCHEMA_VERSION) {
      const m = SCHEMA_MIGRATIONS[sv];
      if (!m) throw new SchemaError(`This workbook is schema ${sv}, which this tool cannot upgrade to ${SCHEMA_VERSION}.`);
      m.run(book);
      const f = book.tables.Client?.find(r => r.Field === 'Schema Version');
      if (f) f.Value = m.to;
      warnings.push(`The workbook was upgraded from schema ${sv} to ${m.to}.`);
      sv = m.to;
    }
    const tables: Partial<Record<TableName, Row[]>> = {};
    for (const name of TABLE_NAMES) {
      const d = TABLES[name];
      const rows = book.tables[name];
      if (!rows) {
        warnings.push(`Sheet ${d.sheet} is missing; it is treated as empty.`);
        continue;
      }
      const known = new Set(d.columns),
        have = book.heads[name]!;
      const missing = d.columns.filter(c => !have.has(c));
      if (missing.length)
        throw new SchemaError(
          `Sheet ${d.sheet} has no column ${missing.map(m => `"${m}"`).join(', ')}: the workbook does not follow schema ${SCHEMA_VERSION}.`,
        );
      const extra = [...have].filter(h => !known.has(h));
      if (extra.length)
        warnings.push(
          `Sheet ${d.sheet}: column ${extra.map(e => `"${e}"`).join(', ')} is not part of the contract and is ignored.`,
        );
      tables[name] = rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => known.has(k))));
    }
    const store = new ExcelStore(now);
    store.loadState(tables);
    return { store, warnings };
  }

  /** the workbook as bytes */
  async save(): Promise<Uint8Array> {
    const info: SheetInfo[] = TABLE_NAMES.map(n => ({
      name: TABLES[n].sheet,
      role: n === 'Sales' || n === 'Purchases' || n === 'GSTR2B' ? 'Source data' : n === 'Lists' ? 'Reference' : 'Working',
      about: TABLES[n].about,
    }));
    const meta = {
      title: 'Filing workbook: GSTR-1 and GSTR-3B preparation',
      legalName: this.client('Legal Name'),
      gstin: this.client('GSTIN'),
      fy: this.client('FY Start') || '-',
      builtAt: this.now(),
      version: TOOL_VERSION,
      extra: [['Schema', SCHEMA_VERSION]] as [string, string][],
    };
    const sheets: SheetSpec[] = [indexSheet(meta, info), instructionsSheet(meta, INSTRUCTIONS_TEXT)];
    for (const n of TABLE_NAMES) {
      const d = TABLES[n];
      const rows: C[][] = [d.columns.map(c => ({ v: c, s: 'hdr' as const }))];
      for (const r of this.rows(n)) rows.push(d.columns.map(c => (r[c] === undefined ? '' : r[c])));
      sheets.push({
        name: d.sheet,
        rows,
        widths: d.columns.map(c => Math.max(12, Math.min(40, c.length + 4))),
        freeze: { row: 1 },
        filter: { row: 1, cols: d.columns.length },
        ...(n === 'SignOff' ? { protect: { password: SIGNOFF_PASSWORD } } : {}),
      });
    }
    return writeBook(sheets);
  }
}

const INSTRUCTIONS_TEXT: Section[] = [
  {
    heading: 'What this workbook is',
    lines: [
      ['One client', 'One workbook for one GSTIN. Every filing adds rows; nothing is deleted. Rows are voided, not removed.'],
      [
        'Sheets',
        'Each sheet is one table of the filing workbook contract. Row 1 holds the column names: do not rename or move them.',
      ],
    ],
  },
  {
    heading: 'Filed periods',
    lines: [
      [
        'Locked',
        'Once a return is filed its rows are locked for good. Correct a filed return with an amendment row in a later period.',
      ],
    ],
  },
  {
    heading: 'Sign-off log',
    lines: [
      [
        'Protection',
        'The SignOff sheet is protected with a sheet password. It prevents accidental changes. It is not tamper-proof.',
      ],
    ],
  },
];
