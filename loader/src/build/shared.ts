// Helper shared by the workbook builders in this folder. (Moved out of build.ts.)
import { RawRow } from '../util';

export const row = (r: RawRow) => [r.key || null, ...r.amt, ...r.info];
