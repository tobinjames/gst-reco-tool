// Portal Table 8A download (itcDtls per document) vs the ITC this tool counts in 8A.
// Run: npx tsx test/check8a.test.ts (or npm test for all)
import assert from 'assert/strict';
import { compare8A, isPortal8A, processPortal8A } from '../src/engine/parse/check8a';
import { process2b } from '../src/engine/parse/gstr2b';

const twoB = {
  data: {
    rtnprd: '052025',
    gstin: '27AAACD0000A1Z9',
    docdata: {
      b2b: [
        {
          ctin: '27AABCS1234F1Z5',
          trdnm: 'S',
          inv: [
            { inum: 'A-1', dt: '10-05-2025', txval: 100, cgst: 9, sgst: 9, igst: 0, cess: 0, itcavl: 'Y', rev: 'N' },
            { inum: 'A-2', dt: '11-05-2025', txval: 100, cgst: 0, sgst: 0, igst: 18, cess: 0, itcavl: 'Y', rev: 'N' },
            { inum: 'A-3', dt: '12-05-2025', txval: 100, cgst: 9, sgst: 9, igst: 0, cess: 0, itcavl: 'Y', rev: 'N' },
          ],
        },
      ],
      cdnr: [
        {
          ctin: '27AABCS1234F1Z5',
          nt: [
            {
              ntnum: 'C-1',
              dt: '15-05-2025',
              typ: 'C',
              txval: 10,
              cgst: 0.9,
              sgst: 0.9,
              igst: 0,
              cess: 0,
              itcavl: 'Y',
              rev: 'N',
            },
          ],
        },
      ],
    },
  },
};
const z = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
const portal = {
  gstin: '27AAACD0000A1Z9',
  fy: '2025-26',
  b2b: [
    {
      stin: '27AABCS1234F1Z5',
      documents: [
        { inum: 'A-1', idt: '10-05-2025', iamt: 0, camt: 9, samt: 9, csamt: 0, itcDtls: { igst: 0, cgst: 9, sgst: 9, cess: 0 } }, // matches
        { inum: 'A-2', idt: '11-05-2025', iamt: 18, camt: 0, samt: 0, csamt: 0, itcDtls: z }, // portal counts nothing (e.g. IMS reject)
        { inum: 'A-9', idt: '11-05-2025', iamt: 5, camt: 0, samt: 0, csamt: 0, itcDtls: { igst: 5, cgst: 0, sgst: 0, cess: 0 } }, // not in 2B
      ],
    },
  ],
  cdn: [
    {
      stin: '27AABCS1234F1Z5',
      documents: [
        {
          nt_num: 'C-1',
          nt_dt: '15-05-2025',
          ntty: 'C',
          inum: 'A-1',
          idt: '10-05-2025',
          itcDtls: { igst: 0, cgst: 0.9, sgst: 0.9, cess: 0 },
        },
      ],
    },
  ],
};
assert.ok(isPortal8A(portal));
assert.ok(!isPortal8A({ gstin: 'x', table4: {}, b2b: [] }));
const p = processPortal8A(portal);
assert.equal(p.docs.length, 4);
const raw = process2b([{ name: 'm', json: twoB }], '2025-26', '2024-25', '2026-27', []).rows.map(r => [
  r.key,
  ...r.amt,
  ...r.info,
]);
const c = compare8A(p.docs, raw);
const st = Object.fromEntries(c.rows.map(r => [r[4], r[15]]));
assert.deepEqual(st, {
  'A-1': 'Matches',
  'A-2': 'Differs',
  'A-3': 'Only in tool 8A',
  'A-9': 'Only in portal 8A',
  'C-1': 'Matches',
});
assert.equal(c.counts['Matches'], 2);
assert.equal(c.rows[0][15] === 'Matches', false, 'differences are listed first');
console.log('check8a ok');
