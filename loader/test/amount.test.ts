// Amount rules of the design system: Indian grouping, brackets for negatives, en dash for zero, blank for missing, short form.
import assert from 'node:assert/strict';
import { formatAmount, shortAmount } from '../src/lib/amount';

assert.equal(formatAmount(14260000), '1,42,60,000');
assert.equal(formatAmount(-135400), '(1,35,400)');
assert.equal(formatAmount(0), '–');
assert.equal(formatAmount(0.2), '–');
assert.equal(formatAmount(null), '');
assert.equal(formatAmount(undefined), '');
assert.equal(formatAmount(976300.5, 2), '9,76,300.50');
assert.equal(formatAmount(-5, 2), '(5.00)');
assert.equal(shortAmount(184200000), '₹18.42 Cr');
assert.equal(shortAmount(3150000), '₹31.5 L');
assert.equal(shortAmount(42000), '₹42,000');
assert.equal(shortAmount(-3150000), '-₹31.5 L');
console.log('amount: Indian grouping, brackets, dash, short form OK');
