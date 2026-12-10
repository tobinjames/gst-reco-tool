// Where the reviewer's answers to the Reviewer summary are kept: this browser, per GSTIN and financial year.
// (The workbook's Reviewer sheet can carry the same answers; they are read back when the workbook is dropped in.)
import type { ReviewStore } from '../engine/annual/dash9';
import type { Dispositions } from '../engine/review/findings';

const key = (gstin: string, fy: string) => `jjrev:${gstin}:${fy}`;
export const reviewStore: ReviewStore = {
  load(gstin, fy) {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(key(gstin, fy)) || '{}');
      return v && typeof v === 'object' ? (v as Dispositions) : {};
    } catch {
      return {};
    }
  },
  save(gstin, fy, d) {
    try {
      localStorage.setItem(key(gstin, fy), JSON.stringify(d));
    } catch {
      /* private mode: the answers last until the page is closed */
    }
  },
};
/** the kept answers with those typed in the workbook on top; the merged set is kept from here on */
export function mergedAnswers(gstin: string, fy: string, fromWorkbook: Dispositions): Dispositions {
  const all = { ...reviewStore.load(gstin, fy), ...fromWorkbook };
  if (Object.keys(fromWorkbook).length) reviewStore.save(gstin, fy, all);
  return all;
}
