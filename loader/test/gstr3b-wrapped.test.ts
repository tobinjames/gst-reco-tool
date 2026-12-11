// A long amount in a narrow 6.1 cell wraps onto a second, right-aligned line ("1237428." over "00").
// It must be read as one number, or the whole "(A) Other than reverse charge" row is dropped.
import assert from 'node:assert/strict';
import { linesFromItems } from '../src/engine/parse/gstr3b';

const it = (str: string, x: number, y: number, width: number) => ({ str, transform: [1, 0, 0, 1, x, y], width });
const lines = linesFromItems([
  {
    items: [
      it('Integrated', 10, 500, 40),
      it('1237428.', 78, 500, 38),
      it('00', 106, 489, 10),
      it('0.00', 150, 500, 18),
      it('818652.0', 183, 500, 38),
      it('0', 216, 489, 5),
      it('-', 260, 500, 3),
    ],
  },
]);
const row = lines.find(l => l.tokens[0] === 'Integrated');
assert.deepEqual(row?.tokens, ['Integrated', '1237428.00', '0.00', '818652.00', '-']);
