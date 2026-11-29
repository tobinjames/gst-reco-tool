// ClientStore: the only way filing modules read and write client data. v1 is a workbook (ExcelStore, next); a database
// adapter can follow without touching any module. All calls are async for that reason. MemoryStore is the reference
// behaviour (and the test double): stable ids, no deletion, locked periods, append-only sign-off log.
import { Cell, PERIOD_STATUS, Row, SCHEMA_VERSION, TABLES, TABLE_NAMES, TableDef, TableName } from './contract';

export type Filter = (row: Row) => boolean;
export type ReturnKind = 'gstr1' | 'gstr3b';
export type Snapshot = { schema: string; tables: Record<string, Row[]> };

export class LockedPeriodError extends Error {
  constructor(table: string, period: string) {
    super(`${table} rows of period ${period} are locked: the return is filed. Correct it with an amendment in a later period.`);
  }
}

export interface ClientStore {
  readonly schemaVersion: string;
  readRows(table: TableName, filter?: Filter): Promise<Row[]>;
  /** adds rows; ids are generated for tables with an id prefix when the row has none; refuses rows of a locked period */
  appendRows(table: TableName, rows: Row[]): Promise<Row[]>;
  /** changes fields of one row; refused for a locked period; the id column cannot change */
  updateRow(table: TableName, id: Cell, changes: Row): Promise<Row>;
  /** rows are never deleted: sets the status column to 'Void'; refused for a locked period */
  voidRow(table: TableName, id: Cell): Promise<Row>;
  /** a filed period is locked for good (no unlock) */
  lockPeriod(period: string, kind: ReturnKind): Promise<void>;
  isLocked(period: string, kind: ReturnKind): Promise<boolean>;
  listPeriods(): Promise<string[]>;
  /** adds one entry to the sign-off log (Seq and Date-Time are set by the store) */
  appendSignOff(entry: Omit<Row, 'Seq' | 'Date-Time'>): Promise<Row>;
  exportSnapshot(): Promise<Snapshot>;
}

const def = (t: TableName): TableDef => TABLES[t];

export class MemoryStore implements ClientStore {
  readonly schemaVersion = SCHEMA_VERSION;
  protected t: Record<string, Row[]> = {};
  protected locks = new Set<string>(); // `${kind}:${period}`
  protected seq: Record<string, number> = {};
  constructor(protected now: () => string = () => new Date().toISOString()) {}

  /** replace the content (used by adapters that read a saved copy): locks come from the Periods table, counters from the ids */
  protected loadState(tables: Partial<Record<TableName, Row[]>>) {
    this.t = {};
    this.locks = new Set();
    this.seq = {};
    for (const name of TABLE_NAMES) {
      const d = def(name);
      const rows = (tables[name] ?? []).map(r => ({ ...r }));
      this.t[name] = rows;
      if (name === 'SignOff') this.seq.SignOff = rows.reduce((m, r) => Math.max(m, Number(r.Seq) || 0), 0);
      else if (d.idColumn && d.idPrefix)
        this.seq[name] = rows.reduce((m, r) => {
          const n = Number(String(r[d.idColumn!] ?? '').slice(d.idPrefix!.length));
          return n > m ? n : m;
        }, 0);
    }
    for (const r of this.t.Periods) {
      if (r['GSTR-1 Status'] === 'Filed') this.locks.add(`gstr1:${r['Return Period']}`);
      if (r['GSTR-3B Status'] === 'Filed') this.locks.add(`gstr3b:${r['Return Period']}`);
    }
  }

  protected rows(t: TableName): Row[] {
    return (this.t[t] ??= []);
  }
  private checkLock(t: TableName, row: Row) {
    const d = def(t);
    if (!d.periodColumn || !d.lockedBy) return;
    const p = String(row[d.periodColumn] ?? '');
    if (p && this.locks.has(`${d.lockedBy}:${p}`)) throw new LockedPeriodError(t, p);
  }
  private find(t: TableName, id: Cell): Row {
    const d = def(t);
    if (!d.idColumn) throw new Error(`${t} has no id column`);
    const r = this.rows(t).find(x => String(x[d.idColumn!]) === String(id));
    if (!r) throw new Error(`${t}: no row ${id}`);
    return r;
  }
  private check(t: TableName, row: Row) {
    const cols = new Set(def(t).columns);
    for (const k of Object.keys(row)) if (!cols.has(k)) throw new Error(`${t}: unknown column "${k}"`);
  }

  async readRows(t: TableName, filter?: Filter) {
    return this.rows(t)
      .filter(r => !filter || filter(r))
      .map(r => ({ ...r }));
  }

  async appendRows(t: TableName, rows: Row[]) {
    const d = def(t);
    if (t === 'SignOff') throw new Error('use appendSignOff for the sign-off log');
    const out: Row[] = [];
    for (const input of rows) {
      this.check(t, input);
      this.checkLock(t, input);
      const r: Row = { ...input };
      if (d.idColumn && d.idPrefix && !r[d.idColumn]) {
        const n = (this.seq[t] = (this.seq[t] ?? 0) + 1);
        r[d.idColumn] = d.idPrefix + String(n).padStart(d.idPrefix === 'M' ? 4 : 6, '0');
      } else if (d.idColumn && !r[d.idColumn] && !d.idPrefix) {
        throw new Error(`${t}: row needs ${d.idColumn}`);
      }
      if (d.idColumn && this.rows(t).some(x => String(x[d.idColumn!]) === String(r[d.idColumn!])))
        throw new Error(`${t}: ${d.idColumn} ${r[d.idColumn]} already exists (ids are never reused)`);
      if (d.statusColumn && !r[d.statusColumn]) r[d.statusColumn] = 'Draft';
      this.rows(t).push(r);
      out.push({ ...r });
    }
    return out;
  }

  async updateRow(t: TableName, id: Cell, changes: Row) {
    const d = def(t);
    this.check(t, changes);
    if (t === 'SignOff') throw new Error('the sign-off log is append-only');
    const r = this.find(t, id);
    if (d.idColumn && d.idColumn in changes && String(changes[d.idColumn]) !== String(id))
      throw new Error('the id of a row cannot change');
    this.checkLock(t, r);
    this.checkLock(t, { ...r, ...changes }); // also refuse moving a row into a locked period
    Object.assign(r, changes);
    return { ...r };
  }

  async voidRow(t: TableName, id: Cell) {
    const d = def(t);
    if (!d.statusColumn) throw new Error(`${t} rows cannot be voided`);
    const r = this.find(t, id);
    this.checkLock(t, r);
    r[d.statusColumn] = 'Void';
    return { ...r };
  }

  async lockPeriod(period: string, kind: ReturnKind) {
    this.locks.add(`${kind}:${period}`);
    const p = this.rows('Periods').find(x => x['Return Period'] === period);
    const col = kind === 'gstr1' ? 'GSTR-1 Status' : 'GSTR-3B Status';
    const filed = PERIOD_STATUS[3];
    if (p) p[col] = filed;
    else
      this.rows('Periods').push({
        'Return Period': period,
        'GSTR-1 Status': kind === 'gstr1' ? filed : 'Not started',
        'GSTR-3B Status': kind === 'gstr3b' ? filed : 'Not started',
      });
    if (kind === 'gstr1')
      for (const r of this.rows('Sales'))
        if (r['Return Period'] === period && r['Status'] !== 'Void') (r['Status'] = 'Filed'), (r['Locked'] = 'Y');
  }

  async isLocked(period: string, kind: ReturnKind) {
    return this.locks.has(`${kind}:${period}`);
  }

  async listPeriods() {
    const s = new Set<string>();
    for (const t of ['Periods', 'Sales', 'GSTR3B'] as TableName[])
      for (const r of this.rows(t)) if (r['Return Period']) s.add(String(r['Return Period']));
    return [...s].sort((a, b) => a.slice(2).localeCompare(b.slice(2)) || a.localeCompare(b));
  }

  async appendSignOff(entry: Omit<Row, 'Seq' | 'Date-Time'>) {
    this.check('SignOff', entry);
    const n = (this.seq.SignOff = (this.seq.SignOff ?? 0) + 1);
    const r: Row = { Seq: n, 'Date-Time': this.now(), ...entry };
    this.rows('SignOff').push(r);
    return { ...r };
  }

  async exportSnapshot(): Promise<Snapshot> {
    const tables: Record<string, Row[]> = {};
    for (const [k, v] of Object.entries(this.t)) tables[k] = v.map(r => ({ ...r }));
    return { schema: SCHEMA_VERSION, tables };
  }
}
