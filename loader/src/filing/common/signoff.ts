// Prepared / reviewed / filed steps of a return: the Periods row, the sign-off log and the period lock move together.
// A filed return is locked for good. The reviewer must not be the preparer unless that is allowed and said in the log.
import { Cell, Row } from './contract';
import { ClientStore, ReturnKind } from './store';

export type Step = 'prepared' | 'reviewed' | 'filed';
export interface StepInput {
  period: string;
  kind: ReturnKind;
  step: Step;
  who: string;
  at?: string;
  /** prepared: the JSON file name and its SHA-256 */
  file?: string;
  sha?: string;
  /** filed: acknowledgement number and date */
  arn?: string;
  filingDate?: string;
  remark?: string;
  /** a reviewer who is also the preparer (small firms): allowed only when set, and the log says so */
  allowSamePerson?: boolean;
}

const NAME: Record<ReturnKind, string> = { gstr1: 'GSTR-1', gstr3b: 'GSTR-3B' };
const STATUS_COL: Record<ReturnKind, string> = { gstr1: 'GSTR-1 Status', gstr3b: 'GSTR-3B Status' };
const ORDER = ['Not started', 'Prepared', 'Reviewed', 'Filed'];

export class SignOffError extends Error {}

export async function recordStep(store: ClientStore, s: StepInput): Promise<Row> {
  const at = s.at ?? new Date().toISOString();
  const periods = await store.readRows('Periods', r => r['Return Period'] === s.period);
  const cur = periods[0];
  const status = String(cur?.[STATUS_COL[s.kind]] ?? 'Not started');
  if (status === 'Filed') throw new SignOffError(`${NAME[s.kind]} for ${s.period} is filed and locked.`);
  const want = s.step === 'prepared' ? 'Prepared' : s.step === 'reviewed' ? 'Reviewed' : 'Filed';
  if (s.step === 'reviewed' && ORDER.indexOf(status) < 1)
    throw new SignOffError(`${NAME[s.kind]} for ${s.period} has not been prepared yet, so it cannot be reviewed.`);
  if (s.step === 'filed' && status !== 'Reviewed')
    throw new SignOffError(`${NAME[s.kind]} for ${s.period} must be reviewed before it is marked filed.`);
  let remark = s.remark ?? '';
  if (s.step === 'reviewed' && cur && String(cur['Prepared By'] ?? '') === s.who) {
    if (!s.allowSamePerson)
      throw new SignOffError(`${s.who} prepared this return and cannot also review it. Ask another person to review it.`);
    remark = ('Reviewed by the preparer. ' + remark).trim();
  }
  const changes: Row = { [STATUS_COL[s.kind]]: want };
  if (s.step === 'prepared')
    Object.assign(changes, {
      'Prepared By': s.who,
      'Prepared At': at,
      ...(s.file ? { 'JSON File': s.file } : {}),
      ...(s.sha ? { 'JSON SHA-256': s.sha } : {}),
    });
  if (s.step === 'reviewed') Object.assign(changes, { 'Reviewed By': s.who, 'Reviewed At': at });
  if (s.step === 'filed') Object.assign(changes, { ARN: s.arn ?? '', 'Filing Date': s.filingDate ?? at.slice(0, 10) });
  let row: Row;
  if (cur) row = await store.updateRow('Periods', s.period as Cell, changes);
  else
    row = (
      await store.appendRows('Periods', [
        { 'Return Period': s.period, 'GSTR-1 Status': 'Not started', 'GSTR-3B Status': 'Not started', ...changes },
      ])
    )[0];
  await store.appendSignOff({
    Person: s.who,
    Role: s.step === 'reviewed' ? 'Reviewer' : 'Preparer',
    Action: s.step === 'prepared' ? 'Marked prepared' : s.step === 'reviewed' ? 'Marked reviewed' : 'Marked filed',
    Period: s.period,
    Object: NAME[s.kind],
    Fingerprint: s.sha ?? s.arn ?? '',
    Remark: remark,
  });
  // filing locks the period for good (the store also marks the rows Filed)
  if (s.step === 'filed') await store.lockPeriod(s.period, s.kind);
  return row;
}
