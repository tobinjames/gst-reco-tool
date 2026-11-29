// Shared validators of the filing modules: GSTIN (format and check digit), state codes, period helpers.
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const GSTIN_FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z1-9A-J][0-9A-Z]$/;

/** the 15th character of a GSTIN, computed from the first 14 */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]);
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}
export const withCheckChar = (first14: string) => first14 + gstinCheckChar(first14);
/** format and check digit both right */
export const gstinOk = (g: string) => GSTIN_FORMAT.test(g) && gstinCheckChar(g.slice(0, 14)) === g[14];

/** GST state / UT codes */
export const STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
  '96': 'Foreign Country',
};
export const stateOk = (code: string) => code in STATES;

/** a return period MMYYYY from an ISO date (yyyy-mm-dd); quarterly filers (QRMP) report in the quarter's last month */
export function periodOfDate(iso: string, frequency: 'Monthly' | 'QRMP' = 'Monthly'): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  if (!m) return '';
  let mo = +m[2];
  if (frequency === 'QRMP') mo = Math.ceil(mo / 3) * 3;
  return String(mo).padStart(2, '0') + m[1];
}
/** is this date inside the return period (the month, or the quarter for QRMP)? */
export const dateInPeriod = (iso: string, period: string, frequency: 'Monthly' | 'QRMP' = 'Monthly') =>
  periodOfDate(iso, frequency) === period;
