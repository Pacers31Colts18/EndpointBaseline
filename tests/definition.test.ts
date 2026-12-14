import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BaselineFile } from '../src/lib/baseline.ts';
import { compareBaselines, compareRules } from '../src/lib/compare.ts';
import { fromDefinition } from '../src/lib/definition.ts';
import { describeRule, toViewRows } from '../src/lib/view.ts';

const definition = (...recommendations: unknown[]) =>
  JSON.stringify({
    schemaVersion: 1,
    baseline: { id: 'x', name: 'X', version: '1', retrieved: '2026-12-11' },
    pack: 'x',
    policies: ['P*'],
    recommendations,
  });

const profile = (key: string | string[], rule: unknown, ref = 'A-1') => ({
  ref,
  target: { type: 'customProfile', payloadType: 'com.apple.alr', key },
  rule,
  test: { severity: 'Medium', name: 'n', valueName: 'v' },
});

test('keeps what the site compares and drops the pack-only fields', () => {
  const file = fromDefinition(
    definition({
      ref: 'SmartScreen.1',
      target: { type: 'settingsCatalog', id: 'a' },
      rule: { op: 'equals', value: 'a_1' },
      children: [{ id: 'a_c', rule: { op: 'equals', value: 'x' }, name: 'C', valueName: 'x' }],
      test: { severity: 'Medium', name: 'A', valueName: 'Enabled' },
    }),
    'x.json',
  );
  assert.deepEqual(file.baseline, { id: 'x', name: 'X', version: '1', sourceUrl: null, license: null, retrieved: '2026-12-11' });
  assert.deepEqual(file.recommendations, [
    {
      ref: 'SmartScreen.1',
      target: { type: 'settingsCatalog', id: 'a' },
      rule: { op: 'equals', value: 'a_1' },
      children: [{ id: 'a_c', rule: { op: 'equals', value: 'x' } }],
    },
  ]);
});

test('turns true/false and numbers under equals into text', () => {
  const file = fromDefinition(
    definition(profile('a', { op: 'equals', value: false }), profile('b', { op: 'equals', value: 3 }, 'A-2')),
    'x.json',
  );
  assert.deepEqual(file.recommendations.map((r) => r.rule), [
    { op: 'equals', value: 'false' },
    { op: 'equals', value: '3' },
  ]);
});

test('reads a custom profile key, a key path and a manual recommendation', () => {
  const file = fromDefinition(
    definition(
      profile(['DenyList', 'SigningID'], { op: 'includes', values: ['com.apple.FaceTime'] }),
      { ref: 'A-9', target: { type: 'manual', category: 'Accounts', name: 'Removal' }, rule: { op: 'equals', value: 'within 72 hours' } },
    ),
    'x.json',
  );
  assert.deepEqual(file.recommendations[0]?.target, { type: 'customProfile', payloadType: 'com.apple.alr', key: ['DenyList', 'SigningID'] });
  assert.deepEqual(file.recommendations[1]?.target, { type: 'manual', category: 'Accounts', name: 'Removal', ref: 'A-9' });
});

test('rules that check one setting become one rule: lists add up, identical rules collapse', () => {
  const file = fromDefinition(
    definition(
      profile('SkipSetupItems', { op: 'includes', values: ['AppleID'] }, 'A-1'),
      profile('Other', { op: 'equals', value: true }, 'A-2'),
      profile('skipsetupitems', { op: 'includes', values: ['Siri', 'AppleID'] }, 'A-3'),
      profile('Other', { op: 'equals', value: true }, 'A-4'),
    ),
    'x.json',
  );
  assert.deepEqual(file.recommendations.map((r) => [r.ref, r.rule]), [
    ['A-1, A-3', { op: 'includes', values: ['AppleID', 'Siri'] }],
    ['A-2, A-4', { op: 'equals', value: 'true' }],
  ]);
});

test('rules for one setting that cannot be combined are an error naming both', () => {
  assert.throws(
    () => fromDefinition(definition(profile('a', { op: 'equals', value: true }, 'A-1'), profile('a', { op: 'equals', value: false }, 'A-2')), 'x.json'),
    /x\.json: A-1 and A-2 both set com\.apple\.alr\/a with different rules/,
  );
});

const parent = (ref: string, children?: [string, string][], value = 'a_1') => ({
  ref,
  target: { type: 'settingsCatalog', id: 'a' },
  rule: { op: 'equals', value },
  ...(children && { children: children.map(([id, v]) => ({ id, rule: { op: 'equals', value: v } })) }),
});

test('rows with the same parent rule combine their child settings', () => {
  const file = fromDefinition(
    definition(parent('P.1'), parent('P.2', [['a_x', '1']]), parent('P.3', [['a_y', '2'], ['A_X', '1']])),
    'x.json',
  );
  assert.deepEqual(file.recommendations, [
    {
      ref: 'P.1, P.2, P.3',
      target: { type: 'settingsCatalog', id: 'a' },
      rule: { op: 'equals', value: 'a_1' },
      children: [
        { id: 'a_x', rule: { op: 'equals', value: '1' } },
        { id: 'a_y', rule: { op: 'equals', value: '2' } },
      ],
    },
  ]);
});

test('rows with children still error when the parent or a child rule conflicts', () => {
  assert.throws(
    () => fromDefinition(definition(parent('P.1', [['a_x', '1']]), parent('P.2', [['a_y', '2']], 'a_0')), 'x.json'),
    /x\.json: P\.1 and P\.2 both set a with different rules/,
  );
  assert.throws(
    () => fromDefinition(definition(parent('P.1', [['a_x', '1']]), parent('P.2', [['a_x', '2']])), 'x.json'),
    /x\.json: P\.1 and P\.2 both set a_x with different rules/,
  );
});

test('refuses what the site cannot compare, and says which entry', () => {
  assert.throws(() => fromDefinition(definition(profile('a', { op: 'notEquals', value: 'x' })), 'x.json'), /x\.json: recommendation 1 \(A-1\): the rule 'notEquals'/);
  assert.throws(
    () => fromDefinition(definition({ ref: 'T-1', target: { type: 'tenantSetting', property: 'p' }, rule: { op: 'equals', value: 'x' } }), 'x.json'),
    /the target type 'tenantSetting'/,
  );
  assert.throws(() => fromDefinition('{"schemaVersion":2}', 'x.json'), /not a schemaVersion 1 definition/);
});

test('a matches rule keeps .NET-only syntax, because the site only shows it', () => {
  const file = fromDefinition(definition(profile('a', { op: 'matches', value: '(?-i)^(?=.*[A-Z])' })), 'x.json');
  assert.deepEqual(file.recommendations[0]?.rule, { op: 'matches', value: '(?-i)^(?=.*[A-Z])' });
});

test('a matches rule is described, equal to itself, and otherwise needs review', () => {
  const matches = { op: 'matches', value: '^[1-3]$' } as const;
  assert.equal(describeRule(matches, undefined), 'Matches ^[1-3]$');
  assert.equal(compareRules(matches, matches), 'same');
  assert.equal(compareRules(matches, { op: 'equals', value: '3' }), 'needsReview');
  assert.equal(compareRules({ op: 'atMost', value: 3 }, matches), 'needsReview');
});

test('custom profile rows compare by payload type and key, and show readable names', () => {
  const baseline = (id: string, ...recommendations: BaselineFile['recommendations']): BaselineFile => ({
    schemaVersion: 1,
    baseline: { id, name: id, version: '1', sourceUrl: null, license: null, retrieved: null },
    recommendations,
  });
  const target = { type: 'customProfile', payloadType: 'com.apple.applicationaccess', key: 'allowAutoUnlock' } as const;
  const rows = compareBaselines([
    baseline('a', { ref: null, target, rule: { op: 'equals', value: 'false' } }),
    baseline('b', { ref: null, target: { ...target, key: 'AllowAutoUnlock' }, rule: { op: 'equals', value: 'true' } }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.status, 'conflict');
  assert.deepEqual(toViewRows(rows, { categories: [], settings: [] })[0], {
    status: 'conflict',
    id: 'com.apple.applicationaccess/allowAutoUnlock',
    name: 'Allow auto unlock',
    parent: null,
    category: 'Custom profile > com.apple.applicationaccess',
    values: ['false', 'true'],
  });
});

test('an exists rule is read, described, equal to itself, and otherwise needs review', () => {
  const file = fromDefinition(definition(profile('a', { op: 'exists' })), 'x.json');
  assert.deepEqual(file.recommendations[0]?.rule, { op: 'exists' });
  const exists = file.recommendations[0]!.rule!;
  assert.equal(describeRule(exists, undefined), 'Any value');
  assert.equal(compareRules(exists, exists), 'same');
  assert.equal(compareRules(exists, { op: 'equals', value: '3' }), 'needsReview');
  assert.equal(compareRules({ op: 'includes', values: ['a'] }, exists), 'needsReview');
});
