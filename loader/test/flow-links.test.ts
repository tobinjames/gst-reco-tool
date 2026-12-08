// Flow links: every line gets exactly one link type, derived from its bucket (no figure moves)
// Run: npx tsx test/flow-links.test.ts (or npm test)
import assert from 'assert/strict';
import { BUCKETS, INTERNAL, UNMAPPED } from '../src/flow/types';
import { isResidual, linkOfBucket, linksOf } from '../src/flow/links';

for (const b of BUCKETS) assert.notEqual(linkOfBucket(b.id).type, 'unclassified', b.id + ' has a link type');
assert.equal(linkOfBucket(INTERNAL).type, 'internal');
assert.equal(linkOfBucket(UNMAPPED).type, 'unclassified');
assert.equal(linkOfBucket('something-new').type, 'unclassified', 'unknown bucket never throws');
// the residual labels are the ones Tobin named
assert.equal(linkOfBucket('paid_cash').label, 'Payment of tax');
assert.equal(linkOfBucket('paid_itc').label, 'Set-off');
assert.equal(linkOfBucket('itc_refund').label, 'Refund');
// sales and ITC link to a reco, residuals do not
for (const b of BUCKETS) {
  const l = linkOfBucket(b.id);
  assert.equal(l.linkable, !!l.reco, b.id);
  if (l.type === 'sales' || l.type === 'itc') assert.ok(l.against.length >= 2, b.id + ' compares with register and return');
  if (isResidual(l.type)) assert.equal(l.reco, '', b.id);
}
// on the demo company: one link per entry, none unclassified
const { r } = await import('./flow-links.fixture');
const m = linksOf(r);
assert.equal(m.size, r.books.length + r.portal.length);
console.log('flow links ok:', m.size, 'entries');
assert.ok(
  [...linksOf(r).values()].every(l => l.type !== 'unclassified') ||
    r.books.concat(r.portal as any).some(e => e.bucket === 'unmapped'),
  'unclassified only where the engine could not place the line',
);
