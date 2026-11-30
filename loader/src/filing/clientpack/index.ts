// filing/clientpack: what the client sees and confirms before a return is filed (PDF to read, Excel with the workings).
// It only READS the contract tables and writes the sign-off log; the tax rules stay in the other modules. See docs/filing-tool §7.8.
import { ClientStore, Row } from '../common';
import { AnalyseOptions, SalesAnalysis, Variant, analyseSales, periodName } from './analyse';
import { salesPdf, PackInfo } from './salespdf';
import { salesWorkings } from './salesxlsx';

export { analyseSales, periodName, type SalesAnalysis, type Variant } from './analyse';
export { rs } from './salespdf';

export interface SalesPackOptions extends AnalyseOptions {
  gstin: string;
  legalName: string;
  /** Monthly or QRMP: a quarterly filer's pack covers the quarter */
  frequency?: 'Monthly' | 'QRMP';
  /** who makes the pack */
  who: string;
  /** SHA-256 of the GSTR-1 JSON the pack describes (first 8 characters go into the reference); none before the JSON is made */
  jsonSha?: string;
  today: string;
  version: string;
  fy: string;
  /** plain-words messages from the checks made on the period */
  checks?: string[];
  replyBy?: string;
  dueNote?: string;
}
export interface SalesPack {
  analysis: SalesAnalysis;
  ref: string;
  pdf: Uint8Array;
  xlsx: Uint8Array;
  pdfName: string;
  xlsxName: string;
}
const dmy = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-');

export function packRef(period: string, jsonSha?: string) {
  return `${period}-${jsonSha ? jsonSha.slice(0, 8) : 'DRAFT'}`;
}

/** make the GSTR-1 client pack of one period from the workbook; nothing is written until `recordPack` is called */
export async function buildSalesPack(store: ClientStore, period: string, o: SalesPackOptions): Promise<SalesPack> {
  const all = await store.readRows('Sales');
  const analysis = analyseSales(all, period, { ...o, quarter: o.frequency === 'QRMP' });
  const ref = packRef(period, o.jsonSha);
  const info: PackInfo = {
    legalName: o.legalName,
    gstin: o.gstin,
    preparedBy: o.who,
    preparedOn: dmy(o.today),
    ref,
    checks: o.checks,
    replyBy: o.replyBy,
    dueNote: o.dueNote,
  };
  const periodRows = all.filter((r: Row) => String(r['Return Period']) === period && r['Status'] !== 'Void');
  const xlsx = await salesWorkings(analysis, periodRows, {
    legalName: o.legalName,
    gstin: o.gstin,
    fy: o.fy,
    builtAt: dmy(o.today),
    version: o.version,
    ref,
    preparedBy: o.who,
    checks: o.checks,
  });
  const stem = `${o.gstin}_${period}`;
  return {
    analysis,
    ref,
    pdf: salesPdf(analysis, info),
    xlsx,
    pdfName: `Sales_Summary_${stem}.pdf`,
    xlsxName: `GSTR1_Workings_${stem}.xlsx`,
  };
}

/** the user made (downloaded) a pack: the sign-off log says so, with the reference */
export function recordPack(store: ClientStore, period: string, who: string, ref: string, what = 'GSTR-1 sales summary') {
  return store.appendSignOff({
    Person: who,
    Role: 'Preparer',
    Action: 'Client pack made',
    Period: period,
    Object: what,
    Fingerprint: ref,
    Remark: '',
  });
}
export type ConfirmHow = 'Mail' | 'Signed copy' | 'Phone' | 'Other';
/** the client confirmed the pack: who at the client, how, and the reference of the pack they saw */
export async function recordClientConfirmed(
  store: ClientStore,
  c: { period: string; who: string; client: string; how: ConfirmHow; ref: string; what?: string; remark?: string },
) {
  if (!c.client.trim()) throw new Error('Enter the name of the person at the client who confirmed.');
  return store.appendSignOff({
    Person: c.who,
    Role: 'Preparer',
    Action: 'Client confirmed',
    Period: c.period,
    Object: c.what ?? 'GSTR-1 sales summary',
    Fingerprint: c.ref,
    Remark: `By ${c.client.trim()} (${c.how})${c.remark ? '. ' + c.remark : ''}`,
  });
}
/** has the client confirmed a pack of this period (and was it the latest one)? */
export async function clientConfirmation(store: ClientStore, period: string, what = 'GSTR-1 sales summary') {
  const log = (await store.readRows('SignOff')).filter(r => String(r['Period']) === period && r['Object'] === what);
  const made = [...log].reverse().find(r => r['Action'] === 'Client pack made');
  const ok = [...log].reverse().find(r => r['Action'] === 'Client confirmed');
  return {
    confirmed: !!ok,
    /** the confirmation is of the pack that was made last */
    current: !!ok && (!made || String(ok['Fingerprint']) === String(made['Fingerprint'])),
    ref: ok ? String(ok['Fingerprint']) : '',
    by: ok ? String(ok['Remark']) : '',
    lastPackRef: made ? String(made['Fingerprint']) : '',
  };
}
export { periodName as periodLabel };
export type { PackInfo };
