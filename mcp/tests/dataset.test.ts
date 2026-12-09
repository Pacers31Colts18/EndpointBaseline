import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupRows, paginate, pairRows, resolveBaseline, type Dataset } from '../src/dataset.ts';
import type { ViewRow } from '../../src/lib/view.ts';
import { fixture } from './fixture.ts';

const numbers = Array.from({ length: 120 }, (_, i) => i);

test('paginate gives 50 rows and a next cursor by default', () => {
  const page = paginate(numbers, {});
  assert.equal(page.items.length, 50);
  assert.equal(page.total, 120);
  assert.equal(page.nextCursor, '50');
});

test('paginate ends with a null cursor on the last page', () => {
  const page = paginate(numbers, { cursor: '100' });
  assert.equal(page.items.length, 20);
  assert.equal(page.nextCursor, null);
});

test('paginate clamps the limit to 1 and 200', () => {
  assert.equal(paginate(numbers, { limit: 0 }).items.length, 1);
  assert.equal(paginate(numbers, { limit: 100000 }).items.length, 120);
});

test('paginate rejects a cursor that is not a position in the list', () => {
  for (const cursor of ['abc', '-5', '999']) {
    assert.throws(() => paginate(numbers, { cursor }), /Invalid cursor/);
  }
});

test('resolveBaseline finds a baseline by id', () => {
  assert.equal(resolveBaseline(fixture, 'fx-2').id, 'fx-2');
});

test('resolveBaseline finds a baseline by label and product, ignoring case', () => {
  assert.equal(resolveBaseline(fixture, 'fix two Windows 11').id, 'fx-2');
});

test('resolveBaseline names every candidate when a label matches more than one baseline', () => {
  assert.throws(() => resolveBaseline(fixture, 'Fix One'), /fx-1.*fx-3|fx-3.*fx-1/);
});

test('resolveBaseline points an unknown reference at list_baselines', () => {
  assert.throws(() => resolveBaseline(fixture, 'nope'), /list_baselines/);
});

test('groupRows compares the baselines of one product in order', () => {
  const group = groupRows(fixture, 'windows', 'Windows 11');
  assert.deepEqual(group.entries.map((e) => e.id), ['fx-1', 'fx-2']);
  const row = group.rows.find((r) => r.id === 's_b')!;
  assert.deepEqual(row.values, ['Block', 'Allow']);
  assert.equal(row.status, 'conflict');
});

test('groupRows returns the same object when asked twice', () => {
  assert.equal(groupRows(fixture, 'windows', 'Windows 11'), groupRows(fixture, 'windows', 'Windows 11'));
});

test('groupRows uses rows that were worked out ahead of time when the dataset has them', () => {
  const sentinel = { status: 'same', name: 'Ready made', parent: null, id: 'x', category: 'C', values: ['v', 'v'] } as ViewRow;
  const ahead: Dataset = { ...fixture, groups: [{ os: 'windows', product: 'Windows 11', rows: [sentinel] }] };
  const group = groupRows(ahead, 'windows', 'Windows 11');
  assert.equal(group.rows[0], sentinel);
  assert.deepEqual(group.entries.map((e) => e.id), ['fx-1', 'fx-2']);
});

test('pairRows returns the same rows when asked for the same two baselines twice', () => {
  const [a, b] = [fixture.baselines[0]!, fixture.baselines[1]!];
  assert.equal(pairRows(fixture, a, b), pairRows(fixture, a, b));
  assert.equal(pairRows(fixture, a, b).length, 4);
});
