import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BaselineFile, Recommendation, Rule } from '../src/lib/baseline.ts';
import { compareBaselines, compareRules, type Verdict } from '../src/lib/compare.ts';

const eq = (value: string): Rule => ({ op: 'equals', value });
const only = (...values: string[]): Rule => ({ op: 'onlyFrom', values });
const has = (...values: string[]): Rule => ({ op: 'includes', values });
const min = (value: number): Rule => ({ op: 'atLeast', value });
const max = (value: number): Rule => ({ op: 'atMost', value });

const exact = (...values: string[]): Rule => ({ op: 'exactly', values });

const cases: [Rule, Rule, Verdict][] = [
  [exact('x', 'y'), exact('Y', 'X'), 'same'],
  [exact('x'), eq('x'), 'same'],
  [exact('x', 'y'), exact('x'), 'conflict'],
  [exact('x', 'y'), eq('x'), 'conflict'],
  [exact('x', 'y'), only('x', 'y', 'z'), 'compatible'],
  [exact('x', 'y'), has('x'), 'compatible'],
  [exact('x', 'y'), has('z'), 'conflict'],
  [eq('A'), eq('a'), 'same'],
  [eq('a'), eq('b'), 'conflict'],
  [only('x', 'y'), only('Y', 'X'), 'same'],
  [only('x'), eq('x'), 'same'],
  [eq('x'), only('x', 'y'), 'compatible'],
  [eq('z'), only('x', 'y'), 'conflict'],
  [eq('x'), has('x'), 'compatible'],
  [eq('x'), has('x', 'y'), 'conflict'],
  [has('x'), has('y'), 'compatible'],
  [only('x', 'y'), only('y', 'z'), 'compatible'],
  [only('x', 'y'), only('a', 'b'), 'conflict'],
  [has('x'), only('x', 'y'), 'compatible'],
  [has('z'), only('x', 'y'), 'conflict'],
  [min(8), min(14), 'compatible'],
  [min(8), max(14), 'compatible'],
  [min(15), max(14), 'conflict'],
  [eq('14'), min(14), 'compatible'],
  [eq('8'), min(14), 'conflict'],
  [eq('abc'), min(14), 'needsReview'],
  [min(1), has('x'), 'needsReview'],
  [only('*S-1-5-32-544', '*S-1-5-19'), only('Administrators', 'NT AUTHORITY\\Local Service'), 'same'],
  [exact('*S-1-5-32-546'), exact('Guests', 'ADD YOUR DOMAIN ADMINS'), 'needsReview'],
  [exact('*S-1-5-32-544', '*S-1-5-99'), exact('Administrators'), 'conflict'],
];

test('judges rule pairs the same in both directions', () => {
  for (const [a, b, expected] of cases) {
    assert.equal(compareRules(a, b), expected, `${JSON.stringify(a)} / ${JSON.stringify(b)}`);
    assert.equal(compareRules(b, a), expected, `${JSON.stringify(b)} / ${JSON.stringify(a)}`);
  }
});

test('takes the worse half of a name/value rule', () => {
  const entries = (keys: Rule | null, values: Rule | null) => ({ op: 'entries' as const, keys, values });
  assert.equal(compareRules(entries(has('a'), only('1')), entries(has('A'), eq('1'))), 'same');
  assert.equal(compareRules(entries(has('a'), eq('1')), entries(only('a'), eq('1'))), 'compatible');
  assert.equal(compareRules(entries(has('a'), eq('1')), entries(has('a'), eq('2'))), 'conflict');
  assert.equal(compareRules(entries(null, eq('1')), entries(has('a'), eq('1'))), 'compatible');
  assert.equal(compareRules(entries(null, eq('1')), eq('1')), 'needsReview');
});

const file = (...recommendations: Recommendation[]): BaselineFile => ({
  schemaVersion: 1,
  baseline: { id: 't', name: 't', version: '1', sourceUrl: null, license: null, retrieved: null },
  recommendations,
});
const setting = (id: string, value = '1', children?: Recommendation['children']): Recommendation => ({
  ref: null,
  target: { type: 'settingsCatalog', id },
  rule: eq(value),
  ...(children ? { children } : {}),
});

test('lines up settings and children across any number of baselines', () => {
  const rows = compareBaselines([
    file(setting('a', '1', [{ id: 'a_c', rule: eq('2') }])),
    file(setting('A'), setting('b')),
    file(setting('b', '0')),
  ]);
  assert.deepEqual(
    rows.map((row) => [row.childId ?? row.target.type, row.status, row.rules.map((r) => r !== null)]),
    [
      ['settingsCatalog', 'same', [true, true, false]],
      ['a_c', 'single', [true, false, false]],
      ['settingsCatalog', 'conflict', [false, true, true]],
    ],
  );
  assert.throws(() => compareBaselines([file(setting('a'), setting('a'))]), /twice/);
});

test('reports a conflict when any two disagree', () => {
  const [row] = compareBaselines([file(setting('a')), file(setting('a')), file(setting('a', '0'))]);
  assert.equal(row?.status, 'conflict');
});

test('manual settings compare on category and name, ignoring case', () => {
  const manual = (category: string, name: string, value: string) => ({
    ref: null, target: { type: 'manual' as const, category, name, ref: null }, rule: { op: 'equals' as const, value },
  });
  const file = (id: string, ...recommendations: ReturnType<typeof manual>[]) => ({
    schemaVersion: 1 as const,
    baseline: { id, name: id, version: '1', sourceUrl: null, license: null, retrieved: null },
    recommendations,
  });
  const rows = compareBaselines([
    file('a', manual('System Services', 'BTAGService', 'Disabled')),
    file('b', manual('system services', 'btagservice', 'Disabled'), manual('System Services', 'Other', 'Manual')),
  ]);
  assert.deepEqual(rows.map((r) => r.status), ['same', 'single']);
});
