import { describe, it, expect } from 'vitest';
import { classify } from '../src/build';

// pdf.js can take over (detach) the buffer it is given. Two different PDFs must still get different hashes.
const detaching = async (b: Uint8Array, name: string) => {
  structuredClone(b.buffer, { transfer: [b.buffer] });
  return { gstin: '32AAACJ1234K1Z5', period: name.includes('May') ? '052025' : '042025', problems: [] } as any;
};

describe('classify PDFs', () => {
  it('keeps distinct hashes and raw bytes even if the parser detaches its buffer', async () => {
    const a = await classify('Apr.pdf', new Uint8Array([1, 2, 3]), detaching);
    const b = await classify('May.pdf', new Uint8Array([4, 5, 6]), detaching);
    expect(a[0].hash).not.toBe(b[0].hash);
    expect(a[0].raw?.length).toBe(3);
    expect(b[0].raw?.length).toBe(3);
  });
});
