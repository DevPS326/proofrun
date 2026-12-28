import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../src/solution.mjs';
test('leaves an in-range number unchanged', () => assert.equal(clamp(4, 0, 10), 4));
test('caps a number above the upper limit', () => assert.equal(clamp(15, 0, 10), 10));
