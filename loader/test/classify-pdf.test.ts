// Several GSTR-3B PDFs: pdf.js can take over (detach) the buffer it is given. Different PDFs must still get different hashes.
// Run: npx tsx test/classify-pdf.test.ts (or npm test for all)
import assert from 'assert/strict';
import { classify } from '../src/engine/annual/build';

const detaching = async (b: Uint8Array, name: string) => {
  structuredClone(b.buffer, { transfer: [b.buffer] });
  return { gstin: '32AAACJ1234K1Z5', period: name.includes('May') ? '052025' : '042025', problems: [] } as any;
};

const a = await classify('Apr.pdf', new Uint8Array([1, 2, 3]), detaching);
const b = await classify('May.pdf', new Uint8Array([4, 5, 6]), detaching);
assert.notEqual(a[0].hash, b[0].hash, 'distinct PDFs have distinct hashes');
assert.equal(a[0].raw?.length, 3, 'raw bytes kept');
assert.equal(b[0].raw?.length, 3, 'raw bytes kept');
console.log('classify-pdf ok');
