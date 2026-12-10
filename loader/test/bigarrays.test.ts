// A spread into a call (Math.max(...x), push(...x)) overflows the call stack above ~120k items: this guards the helpers used instead.
import assert from 'node:assert/strict';
import { maxOf, pushAll } from '../src/lib/util';

const big = Array.from({ length: 400000 }, (_, i) => i);
assert.equal(maxOf(big, 1), 399999);
assert.equal(maxOf([], 1), 1);
const to: number[] = [1];
assert.equal(pushAll(to, big), 400001);
console.log('big arrays ok');
