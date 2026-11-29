// Sales-row checks shared by the sales module (when rows are entered) and the gstr1 module (before the JSON is made).
// Checks before anything is saved or turned into JSON. Each issue says in plain words what is wrong and how to fix it.
// 'block' stops the JSON, 'warn' is for the user to look at.
import { Row, SECTION_CODES } from './contract';
import { dateInPeriod, gstinOk, stateOk } from './validators';
import { TAX_COLS, num, r2 } from './numbers';
import { ALLOWED_RATES, B2CL_LIMIT, DOC_NO_MAX, DOC_NO_RE, VALUE_TOLERANCE } from '../config';

export interface Issue {
  level: 'block' | 'warn';
  code: string;
  /** index in the checked batch, or the Row Id */
  row: number | string;
  /** what is wrong, in plain words */
  msg: string;
  /** how to fix it */
  fix: string;
}
export interface ValidateContext {
  /** the client's own GSTIN */
  gstin: string;
  frequency: 'Monthly' | 'QRMP';
  /** today's date (yyyy-mm-dd), for the "not in the future" check */
  today: string;
  /** rows already saved (other periods and this one) used for the duplicate-number and reference checks */
  existing?: Row[];
}

const needsGstin = new Set(['b2b', 'cdnr', 'sez_wp', 'sez_wop', 'deemed']);

export function validateSales(rows: Row[], ctx: ValidateContext): Issue[] {
  const out: Issue[] = [];
  const add = (level: Issue['level'], code: string, row: number | string, msg: string, fix: string) =>
    out.push({ level, code, row, msg, fix });
  const live = (ctx.existing ?? []).filter(r => r['Status'] !== 'Void');
  const seen = new Map<string, number>();
  const refsNo = new Set([...live, ...rows].filter(r => r['Doc Type'] === 'Invoice').map(r => String(r['Doc No'])));
  rows.forEach((r, i) => {
    const no = String(r['Doc No'] ?? '').trim();
    const sec = String(r['Section Code'] ?? '');
    const g = String(r['Party GSTIN'] ?? '').toUpperCase();
    const label = `${no || 'row ' + (i + 1)}`;
    if (!no) add('block', 'doc-no-missing', i, 'Document number is empty.', 'Enter the invoice or note number.');
    else {
      if (no.length > DOC_NO_MAX)
        add(
          'block',
          'doc-no-long',
          i,
          `${label}: number is longer than ${DOC_NO_MAX} characters.`,
          'The portal accepts at most 16 characters: shorten the number in the register.',
        );
      if (!DOC_NO_RE.test(no))
        add(
          'block',
          'doc-no-chars',
          i,
          `${label}: number has characters the portal does not accept.`,
          'Use only letters, digits, "/" and "-".',
        );
    }
    // the same document in the batch or already saved (same type and number, same rate line) is a duplicate
    const key = `${r['Doc Type']}|${no}|${r['Rate %']}|${sec}`;
    const dupSaved = live.some(
      x =>
        `${x['Doc Type']}|${x['Doc No']}|${x['Rate %']}|${x['Section Code']}` === key &&
        x['Row Id'] !== r['Row Id'] &&
        x['Return Period'] !== r['Return Period'],
    );
    if (seen.has(key))
      add(
        'block',
        'duplicate',
        i,
        `${label} appears twice (rows ${seen.get(key)! + 1} and ${i + 1}).`,
        'Remove the repeated line, or merge the lines of the invoice.',
      );
    else seen.set(key, i);
    if (dupSaved)
      add(
        'block',
        'duplicate-saved',
        i,
        `${label} is already saved in another period.`,
        'An invoice is reported once. Remove this row or amend the earlier one.',
      );
    if (!(SECTION_CODES as readonly string[]).includes(sec))
      add('block', 'section-unknown', i, `${label}: section code "${sec}" is not known.`, 'Pick one of the section codes.');
    if (g && !gstinOk(g))
      add(
        'block',
        'gstin-bad',
        i,
        `${label}: customer GSTIN ${g} is not valid (format or check digit).`,
        "Correct the GSTIN from the customer's invoice or the portal's taxpayer search.",
      );
    if (needsGstin.has(sec) && !g)
      add(
        'block',
        'gstin-missing',
        i,
        `${label}: section ${sec} needs the customer GSTIN.`,
        'Enter the GSTIN, or change the section to b2cs / b2cl / cdnur if the customer is unregistered.',
      );
    if (g && g === ctx.gstin.toUpperCase())
      add(
        'block',
        'gstin-self',
        i,
        `${label}: customer GSTIN is the client's own.`,
        'A supply to oneself is not reported in GSTR-1: remove or correct it.',
      );
    if (g && sec && ['b2cs', 'b2cl', 'cdnur'].includes(sec))
      add(
        'warn',
        'gstin-in-b2c',
        i,
        `${label}: customer has a GSTIN but the section is ${sec}.`,
        'Change the section to b2b (or cdnr for a note) unless the customer asked to be treated as unregistered.',
      );
    // date
    const d = String(r['Doc Date'] ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d))
      add('block', 'date-bad', i, `${label}: date "${d}" is not a date.`, 'Enter the date as dd-mm-yyyy.');
    else {
      if (d > ctx.today) add('block', 'date-future', i, `${label}: date is in the future.`, 'Correct the date.');
      if (
        r['Return Period'] &&
        !dateInPeriod(d, String(r['Return Period']), ctx.frequency) &&
        !String(r['Original Doc No'] ?? '')
      )
        add(
          'warn',
          'period-differs',
          i,
          `${label}: dated ${d} but reported in ${r['Return Period']}.`,
          'Fine for a late-reported invoice; otherwise move the row to its own period.',
        );
    }
    if (!/^\d{6}$/.test(String(r['Return Period'] ?? '')))
      add('block', 'period-bad', i, `${label}: return period is not MMYYYY.`, 'Enter the return period like 102026.');
    // place of supply and tax heads
    const pos = String(r['POS'] ?? '');
    if (!stateOk(pos))
      add(
        'block',
        'pos-bad',
        i,
        `${label}: place of supply "${pos}" is not a valid state code.`,
        'Use the two-digit state code, e.g. 32 for Kerala.',
      );
    else {
      const inter = pos !== ctx.gstin.slice(0, 2);
      const igst = num(r['IGST']),
        cs = num(r['CGST']),
        ss = num(r['SGST/UTGST']);
      if (['exp_wp', 'exp_wop', 'sez_wp', 'sez_wop'].includes(sec) || inter) {
        if (cs || ss)
          add(
            'block',
            'heads-inter',
            i,
            `${label}: inter-state supply carries CGST/SGST.`,
            'Inter-state, export and SEZ supplies take IGST only: correct the tax heads or the place of supply.',
          );
      } else if (igst)
        add(
          'block',
          'heads-intra',
          i,
          `${label}: intra-state supply carries IGST.`,
          'Intra-state supplies take CGST and SGST: correct the tax heads or the place of supply.',
        );
      if (!inter && Math.abs(cs - ss) > 0.011)
        add('warn', 'cgst-sgst', i, `${label}: CGST and SGST differ (${cs} and ${ss}).`, 'They should be equal.');
    }
    // rate and values
    const rate = num(r['Rate %']);
    if (!ALLOWED_RATES.includes(rate))
      add(
        'warn',
        'rate-odd',
        i,
        `${label}: rate ${rate}% is not a GST rate in the list.`,
        'Check the rate. If this is a blended or wrong rate, split the invoice into lines by rate.',
      );
    const tx = num(r['Taxable Value']);
    const taxSum = TAX_COLS.slice(0, 3).reduce((a, c) => a + num(r[c]), 0);
    if (
      tx > 0 &&
      ALLOWED_RATES.includes(rate) &&
      Math.abs(r2((tx * rate) / 100) - r2(taxSum)) > VALUE_TOLERANCE &&
      !['exp_wop', 'sez_wop', 'nil', 'exempt', 'nongst'].includes(sec)
    )
      add(
        'warn',
        'value-mismatch',
        i,
        `${label}: tax ${r2(taxSum)} does not match ${rate}% of ${tx} (${r2((tx * rate) / 100)}).`,
        'Check the rate and the tax amounts.',
      );
    const neg = [tx, ...TAX_COLS.map(c => num(r[c]))].some(v => v < 0);
    if (neg)
      add(
        'block',
        'negative',
        i,
        `${label}: has a negative value.`,
        'Enter credit notes as positive amounts with the type "Credit note".',
      );
    // B2CL threshold
    if (sec === 'b2cs' && String(r['Supply Type']) === 'Inter' && num(r['Invoice Value']) > B2CL_LIMIT)
      add(
        'block',
        'b2cl-limit',
        i,
        `${label}: inter-state sale to an unregistered customer above ${B2CL_LIMIT} must be reported as b2cl.`,
        'Change the section to b2cl.',
      );
    if (sec === 'b2cl' && num(r['Invoice Value']) <= B2CL_LIMIT)
      add(
        'warn',
        'b2cl-small',
        i,
        `${label}: b2cl but the invoice value is not above ${B2CL_LIMIT}.`,
        'Such a sale goes to b2cs; change the section if it is inter-state and small.',
      );
    // notes and amendments refer to an invoice
    if ((sec === 'cdnr' || sec === 'cdnur') && !String(r['Original Doc No'] ?? ''))
      add(
        'warn',
        'note-no-ref',
        i,
        `${label}: credit/debit note without the original invoice number.`,
        'Fill Original Doc No (and date) so the note refers to its invoice.',
      );
    const o = String(r['Original Doc No'] ?? '');
    if (o && (sec === 'cdnr' || sec === 'cdnur') && !refsNo.has(o))
      add(
        'warn',
        'note-ref-missing',
        i,
        `${label}: original invoice ${o} is not in the workbook.`,
        'It may belong to an earlier year; check the number.',
      );
    if (
      ['exp_wp', 'exp_wop'].includes(sec) &&
      !String(r['Shipping Bill No'] ?? '') &&
      String(r['Export Type'] ?? '') !== 'Service'
    )
      add(
        'warn',
        'export-sb',
        i,
        `${label}: export without shipping bill details.`,
        'Fill Port Code, Shipping Bill No and date for goods exports.',
      );
    if (!String(r['HSN/SAC'] ?? '') && !['at', 'txpd', 'nongst'].includes(sec))
      add('warn', 'hsn-missing', i, `${label}: no HSN/SAC code.`, 'Table 12 needs the HSN/SAC summary: fill the code.');
  });
  return out;
}
export const blocking = (issues: Issue[]) => issues.filter(i => i.level === 'block');
