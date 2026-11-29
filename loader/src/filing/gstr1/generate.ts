// One call for the screen: check, build, split, fingerprint; and record the preparation in the workbook.
import { ClientStore, Issue, Row, recordStep } from '../common';
import { PreCheck, preCheck } from './check';
import { fileName } from './build';
import { sha256Hex } from './fingerprint';
import { splitJson } from './split';
import { summariseJson } from './summary';

export interface GenerateResult {
  check: PreCheck;
  /** the files to download (empty when blocked) */
  files: { name: string; text: string; sha: string }[];
  summary: ReturnType<typeof summariseJson>;
}

/** check and build the JSON of one period; nothing is written to the workbook until `prepared` is called */
export async function generateGstr1(
  store: ClientStore,
  gstin: string,
  period: string,
  frequency: 'Monthly' | 'QRMP',
  today: string,
): Promise<GenerateResult> {
  const rows = await store.readRows('Sales');
  const check = preCheck(rows, { gstin, frequency, today }, period);
  const summary = summariseJson(check.build.json);
  if (check.blocked) return { check, files: [], summary };
  const parts = splitJson(check.build.json);
  const files = await Promise.all(
    parts.map(async (p, i) => {
      const text = JSON.stringify(p, null, 1);
      return { name: fileName(gstin, period, parts.length > 1 ? i + 1 : undefined), text, sha: await sha256Hex(text) };
    }),
  );
  return { check, files, summary };
}

/** the user downloaded the JSON: rows become "In JSON", the period "Prepared", the fingerprint is kept, the log gets an entry */
export async function markPrepared(store: ClientStore, period: string, res: GenerateResult, who: string, at?: string) {
  const ids = new Set(res.check.build.included);
  for (const r of await store.readRows('Sales', (x: Row) => ids.has(String(x['Row Id'])) && x['Status'] === 'Draft'))
    await store.updateRow('Sales', r['Row Id'], { Status: 'In JSON' });
  return recordStep(store, {
    period,
    kind: 'gstr1',
    step: 'prepared',
    who,
    at,
    file: res.files.map(f => f.name).join(', '),
    sha: res.files.map(f => f.sha).join(','),
  });
}
export type { Issue };
