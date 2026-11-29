// Renders the contract as markdown (docs/filing-tool/workbook-contract.md); a test keeps the file in step with contract.ts.
import { DOC_TYPES, PERIOD_STATUS, ROLES, ROW_STATUS, SCHEMA_VERSION, SECTION_CODES, TABLES, TABLE_NAMES } from './contract';

export function contractMarkdown(): string {
  const L: string[] = [];
  L.push(`# Filing workbook contract, schema ${SCHEMA_VERSION}`, '');
  L.push(
    'Generated from `loader/src/filing/common/contract.ts` by `npx tsx scripts/filing-contract-doc.ts`; do not edit by hand.',
  );
  L.push(
    'This is the **only** coupling between the filing modules, the annual-return bridge and any future database. Change a name only with a schema bump and a migration.',
  );
  L.push(
    '',
    'File: `Filing_<GSTIN>.xlsx`, one workbook per GSTIN. Every table is a sheet with these headings in row 1; modules reach the data through `ClientStore`, never by reading sheets directly.',
    '',
  );
  L.push(
    'Rules in the store (`common/store.ts`): row ids are stable and never reused; rows are never deleted (void sets Status = Void); rows of a filed period are locked for good (no unlock; corrections are amendment rows in a later period); the sign-off log is append-only. Dates are ISO text (YYYY-MM-DD, UTC date-times); periods are MMYYYY; amounts are plain numbers.',
    '',
  );
  for (const t of TABLE_NAMES) {
    const d = TABLES[t];
    L.push(`## ${d.sheet}`, '', d.about, '');
    const bits: string[] = [];
    if (d.idColumn) bits.push(`id column: \`${d.idColumn}\`${d.idPrefix ? ` (generated as ${d.idPrefix}000001...)` : ''}`);
    if (d.periodColumn)
      bits.push(`period column: \`${d.periodColumn}\`, locked when ${d.lockedBy === 'gstr1' ? 'GSTR-1' : 'GSTR-3B'} is filed`);
    if (d.statusColumn) bits.push(`status column: \`${d.statusColumn}\``);
    if (bits.length) L.push(bits.join('; '), '');
    L.push('Columns: ' + d.columns.map(c => `\`${c}\``).join(', '), '');
  }
  L.push('## Lists', '');
  L.push('Section codes: ' + SECTION_CODES.map(c => `\`${c}\``).join(', '), '');
  L.push(
    'Doc types: ' + DOC_TYPES.join(', '),
    '',
    'Row status: ' + ROW_STATUS.join(', '),
    '',
    'Period status: ' + PERIOD_STATUS.join(', '),
    '',
    'Roles: ' + ROLES.join(', '),
    '',
  );
  return L.join('\n');
}
