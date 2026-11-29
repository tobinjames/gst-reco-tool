// Before the JSON is made: the shared sales-row checks on the period's rows (they may have been edited in Excel since they
// were entered), the checks that belong to the JSON itself, and what the builder cannot do yet. 'block' stops the download.
import { Issue, Row, ValidateContext, validateSales } from '../common';
import { MAX_INVOICES_PER_FILE } from '../config';
import { BuildIssue, buildGstr1 } from './build';

export interface PreCheck {
  issues: (Issue | (BuildIssue & { row?: number | string }))[];
  blocked: boolean;
  /** how many files the JSON will be split into */
  documents: number;
  /** the JSON and what the builder found */
  build: ReturnType<typeof buildGstr1>;
}

export function preCheck(allRows: Row[], ctx: ValidateContext, period: string): PreCheck {
  const rows = allRows.filter(r => String(r['Return Period']) === period && r['Status'] !== 'Void');
  const existing = allRows.filter(r => String(r['Return Period']) !== period);
  const rowIssues = validateSales(rows, { ...ctx, existing });
  const build = buildGstr1(allRows, { gstin: ctx.gstin, period });
  const issues = [...rowIssues, ...build.issues];
  const documents = new Set(rows.map(r => `${r['Doc Type']}|${r['Party GSTIN']}|${r['Doc No']}`)).size;
  if (documents > MAX_INVOICES_PER_FILE)
    issues.push({
      level: 'warn',
      code: 'split',
      msg: `${documents} documents: the JSON is split into several files.`,
      fix: 'Upload the files one after the other.',
    });
  if (!rows.length)
    issues.push({
      level: 'block',
      code: 'empty',
      msg: `There are no sales rows for period ${period}.`,
      fix: 'Load the sales register or enter the invoices first. For a month without sales, file a nil return on the portal.',
    });
  return { issues, blocked: issues.some(i => i.level === 'block'), documents, build };
}
