// A file whose name was already taken is renamed "name.json (GSTR-1 06/2025)" and saved under that name in the workpaper.
// Restoring the workpaper must still read it by its real extension (it used to come back as "unsupported file type",
// so only the files that kept their plain name were used). Also: a GSTR-1 offline-tool zip (R1 "others") is read.
// Run: npx tsx test/renamed-files.test.ts (or npm test for all)
import assert from 'assert/strict';
import JSZip from 'jszip';
import { classify, realName } from '../src/engine/annual/build';

const g1 = {
  gstin: '27AAAAA0000A1Z5',
  fp: '062025',
  filing_typ: 'M',
  b2b: [
    {
      ctin: '27BBBBB0000B1Z5',
      inv: [
        {
          inum: 'INV1',
          idt: '05-06-2025',
          val: 118,
          pos: '27',
          inv_typ: 'R',
          itms: [{ num: 1, itm_det: { rt: 18, txval: 100, camt: 9, samt: 9 } }],
        },
      ],
    },
  ],
  hsn: { data: [] },
  doc_issue: { doc_det: [] },
};
const bytes = new TextEncoder().encode(JSON.stringify(g1));
const nopdf = async () => {
  throw new Error('no pdf');
};

assert.equal(realName('a.json (GSTR-1 06/2025)'), 'a.json');
assert.equal(realName('a.json'), 'a.json');
assert.equal(realName('Sales (2).xlsx'), 'Sales (2).xlsx');
assert.equal(realName('x.pdf (GSTR-3B 04/2025)'), 'x.pdf');

for (const name of ['returns_R1_offline_others_0.json', 'returns_R1_offline_others_0.json (GSTR-1 06/2025)']) {
  const r = await classify(name, bytes, nopdf);
  assert.equal(r.length, 1, name);
  assert.equal(r[0].kind, 'GSTR-1', name);
  assert.equal(r[0].period, '062025', name);
}

const z = new JSZip();
z.file('returns_R1_offline_others_0.json', bytes);
const rz = await classify('returns_R1_offline_others_0.zip', await z.generateAsync({ type: 'uint8array' }), nopdf);
assert.equal(rz.length, 1);
assert.equal(rz[0].kind, 'GSTR-1');
console.log('ok');
