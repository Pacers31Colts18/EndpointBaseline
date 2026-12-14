import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnValues, passesColumns } from '../src/lib/filter.ts';

const rows = [
  { values: ['Enabled', null] },
  { values: [null, 'Enabled'] },
  { values: ['Disabled', 'Enabled'] },
  { values: ['10', '9'] },
];
const kept = (...picked: Parameters<typeof passesColumns>[1]) =>
  rows.flatMap((row, i) => (passesColumns(row.values, picked) ? [i] : []));

test('keeps everything when no column is filtered', () => {
  assert.deepEqual(kept(undefined, undefined), [0, 1, 2, 3]);
  assert.deepEqual(kept(new Set(), new Set()), [0, 1, 2, 3]);
});

test('matches any ticked value within a column and every filtered column', () => {
  assert.deepEqual(kept(new Set([null, 'Disabled'])), [1, 2]);
  assert.deepEqual(kept(new Set([null]), new Set(['Enabled'])), [1]);
  assert.deepEqual(kept(new Set(['Enabled']), new Set(['Enabled'])), []);
});

test('lists a column\'s values with counts, Not set first and numbers in order', () => {
  assert.deepEqual(columnValues(rows, 0, []), [
    { value: null, count: 1 },
    { value: '10', count: 1 },
    { value: 'Disabled', count: 1 },
    { value: 'Enabled', count: 1 },
  ]);
  assert.deepEqual(columnValues([{ values: ['10'] }, { values: ['9'] }, { values: ['9'] }], 0, []), [
    { value: '9', count: 2 },
    { value: '10', count: 1 },
  ]);
});

test('keeps a ticked value that no row has any more, so it can be unticked', () => {
  assert.deepEqual(columnValues([{ values: ['Enabled'] }], 0, [new Set([null])]), [
    { value: null, count: 0 },
    { value: 'Enabled', count: 1 },
  ]);
});

test('offers only what the other columns\' filters leave, not narrowed by its own', () => {
  const picked = [new Set(['Enabled']), new Set(['Enabled'])];
  // Column 1 offers what rows with column 0 Enabled hold, and keeps its own tick at 0.
  assert.deepEqual(columnValues(rows, 1, picked), [
    { value: null, count: 1 },
    { value: 'Enabled', count: 0 },
  ]);
  assert.deepEqual(columnValues(rows, 1, [undefined, new Set([null])]).map((o) => o.value), [null, '9', 'Enabled']);
});
