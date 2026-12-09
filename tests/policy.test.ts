import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, latestModified, readPolicies } from '../src/lib/policy.ts';

const choice = (id: string, value: string, children: unknown[] = []) => ({
  settingDefinitionId: id,
  choiceSettingValue: { value, children },
});
const file = (...instances: unknown[]) => ({
  name: 'p.json',
  text: `﻿${JSON.stringify({ settings: instances.map((settingInstance) => ({ settingInstance })) })}`,
});
const pair = (key: string, value: string) => ({
  children: [
    { settingDefinitionId: 'p_key', simpleSettingValue: { value: key } },
    { settingDefinitionId: 'p_value', simpleSettingValue: { value } },
  ],
});

test('reads choices with children, lists and numbers', () => {
  const { recommendations, count } = readPolicies([
    file(
      choice('a', 'a_1', [{ settingDefinitionId: 'a_n', simpleSettingValue: { value: 14 } }]),
      { settingDefinitionId: 'l', simpleSettingCollectionValue: [{ value: 'x' }, { value: 'y' }] },
    ),
  ]);
  assert.equal(count, 3);
  assert.deepEqual(recommendations[0]?.children, [{ id: 'a_n', rule: { op: 'equals', value: '14' } }]);
  assert.deepEqual(recommendations[1]?.rule, { op: 'exactly', values: ['x', 'y'] });
});

test('treats a single group as a container and rejoins name/value pairs', () => {
  const { recommendations } = readPolicies([
    file(
      { settingDefinitionId: 'asr', groupSettingCollectionValue: [{ children: [choice('asr_rule', 'asr_rule_block')] }] },
      choice('u', 'u_1', [{ settingDefinitionId: 'p', groupSettingCollectionValue: [pair('s', 'M=1, I=1')] }]),
    ),
  ]);
  assert.deepEqual(recommendations[0]?.target, { type: 'settingsCatalog', id: 'asr_rule' });
  assert.deepEqual(recommendations[1]?.children?.[0]?.rule, {
    op: 'entries',
    keys: { op: 'exactly', values: ['s'] },
    values: { op: 'equals', value: 'M=1,I=1' },
  });
});

test('marks settings the files disagree on, and never keeps a secret', () => {
  const secret = {
    settingDefinitionId: 's',
    simpleSettingValue: { '@odata.type': '#microsoft.graph.deviceManagementConfigurationSecretSettingValue', value: 'hunter2' },
  };
  const { recommendations } = readPolicies([file(choice('a', 'a_1'), secret), file(choice('a', 'a_0'))]);
  assert.equal(recommendations[0]?.mixed, true);
  assert.ok(!JSON.stringify(recommendations).includes('hunter2'));
});

test('rejects files that are not policy exports', () => {
  assert.throws(() => readPolicies([{ name: 'x.json', text: '{}' }]), /not a settings catalog/);
  assert.throws(() => readPolicies([{ name: 'x.json', text: 'nope' }]), /not valid JSON/);
  assert.throws(() => readPolicies([{ name: 'x.json', text: '{"settings":[{"value":1}]}' }]), /not a settings catalog/);
});

test('decodes UTF-16 and UTF-8 by byte order mark', () => {
  for (const encoding of ['utf16le', 'utf8'] as const) {
    const bytes = new Uint8Array(Buffer.from('﻿{"a":1}', encoding));
    assert.equal(decode(bytes.buffer), '{"a":1}');
  }
});

const dated = (value: unknown, name = 'p.json') => ({ name, text: JSON.stringify({ lastModifiedDateTime: value, settings: [] }) });

test('latestModified reads an ISO date', () => {
  assert.equal(latestModified([dated('2026-06-15T10:30:00Z')]), '2026-06-15');
});

test('latestModified reads the older /Date(milliseconds)/ form', () => {
  assert.equal(latestModified([dated('/Date(1694131200000)/')]), '2023-09-08');
});

test('latestModified takes the newest date across files', () => {
  assert.equal(latestModified([dated('2026-06-15T00:00:00Z'), dated('2026-10-06T00:00:00Z', 'b.json')]), '2026-10-06');
});

test('latestModified reads policies inside an array and inside a value wrapper', () => {
  const inArray = { name: 'a.json', text: JSON.stringify([{ lastModifiedDateTime: '2025-01-02T00:00:00Z', settings: [] }]) };
  const wrapped = { name: 'b.json', text: JSON.stringify({ value: [{ lastModifiedDateTime: '2025-03-04T00:00:00Z', settings: [] }] }) };
  assert.equal(latestModified([inArray, wrapped]), '2025-03-04');
});

test('latestModified gives the UTC date, so a late evening in a western zone moves to the next day', () => {
  assert.equal(latestModified([dated('2026-06-15T23:59:59-05:00')]), '2026-06-16');
});

test('latestModified ignores values that are not dates and returns null when none remain', () => {
  assert.equal(latestModified([dated('not a date')]), null);
  assert.equal(latestModified([dated('')]), null);
  assert.equal(latestModified([{ name: 'a.json', text: JSON.stringify({ settings: [] }) }]), null);
});

test('latestModified skips a file that is not JSON and still reads the others', () => {
  assert.equal(latestModified([{ name: 'bad.json', text: 'not json' }, dated('2026-01-01T00:00:00Z')]), '2026-01-01');
});

test('latestModified reads a file that starts with a byte order mark', () => {
  assert.equal(latestModified([{ name: 'a.json', text: `﻿${JSON.stringify({ lastModifiedDateTime: '2026-02-03T00:00:00Z', settings: [] })}` }]), '2026-02-03');
});

import { readManual } from '../src/lib/policy.ts';

const profile = (extra: Record<string, unknown>) => ({
  name: 'profile.json',
  text: JSON.stringify([{ '@odata.type': '#microsoft.graph.iosGeneralDeviceConfiguration', ...extra }]),
});

test('reads a device configuration profile: one recommendation per property', () => {
  const { recommendations, count } = readPolicies([
    profile({ passcodeRequired: true, passcodeMinimumLength: 6, lastModifiedDateTime: '2026-06-15T00:00:00Z' }),
  ]);
  const odataType = 'microsoft.graph.iosGeneralDeviceConfiguration';
  assert.deepEqual(recommendations, [
    { ref: null, target: { type: 'deviceConfiguration', odataType, property: 'passcodeRequired' }, rule: { op: 'equals', value: 'true' } },
    { ref: null, target: { type: 'deviceConfiguration', odataType, property: 'passcodeMinimumLength' }, rule: { op: 'equals', value: '6' } },
  ]);
  assert.equal(count, 2);
});

test('a profile list of plain values is an exact list; nulls, empties and housekeeping are skipped', () => {
  const { recommendations } = readPolicies([
    profile({ blockedApps: ['b', 'a'], emptyList: [], blank: '', missing: null, roleScopeTagIds: ['0'], supportsScopeTags: true }),
  ]);
  assert.deepEqual(recommendations.map((r) => [r.target.type === 'deviceConfiguration' ? r.target.property : '', r.rule]), [
    ['blockedApps', { op: 'exactly', values: ['b', 'a'] }],
  ]);
});

test('a profile property holding an object is skipped and counted', () => {
  const result = readPolicies([profile({ dock: [{ name: 'x' }], layout: { a: 1 }, passcodeRequired: true })]);
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.skipped, 2);
});

test('the same profile property set two ways is marked mixed', () => {
  const { recommendations } = readPolicies([profile({ passcodeRequired: true }), profile({ passcodeRequired: false })]);
  assert.equal(recommendations.length, 1);
  assert.equal(recommendations[0]!.mixed, true);
});

test('latestModified also reads device configuration profiles', () => {
  assert.equal(latestModified([profile({ lastModifiedDateTime: '2026-03-04T10:00:00Z' })]), '2026-03-04');
});

test('readManual turns entries into recommendations', () => {
  const text = JSON.stringify({ settings: [{ ref: '5.1', category: 'System Services', name: 'BTAGService', value: 'Disabled' }, { category: 'X', name: 'Y', value: 'Z' }] });
  assert.deepEqual(readManual(text, 'm.json'), [
    { ref: null, target: { type: 'manual', category: 'System Services', name: 'BTAGService', ref: '5.1' }, rule: { op: 'equals', value: 'Disabled' } },
    { ref: null, target: { type: 'manual', category: 'X', name: 'Y', ref: null }, rule: { op: 'equals', value: 'Z' } },
  ]);
});

test('readManual names the file and entry when something is wrong', () => {
  assert.throws(() => readManual('not json', 'm.json'), /m\.json is not valid JSON/);
  assert.throws(() => readManual('{}', 'm.json'), /m\.json.*"settings" list/);
  assert.throws(() => readManual(JSON.stringify({ settings: [{ category: 'A', name: 'B' }] }), 'm.json'), /m\.json.*entry 1.*value/);
  const twice = { category: 'A', name: 'B', value: 'C' };
  assert.throws(() => readManual(JSON.stringify({ settings: [twice, { ...twice, name: 'b' }] }), 'm.json'), /m\.json.*twice/);
});

test('one file can hold settings catalog policies and a compliance policy', () => {
  const text = JSON.stringify([
    { settings: [{ settingInstance: choice('a_b', 'a_b_1') }] },
    { '@odata.type': '#microsoft.graph.windows10CompliancePolicy', lastModifiedDateTime: '2026-09-01T00:00:00Z', bitLockerEnabled: true },
  ]);
  const { recommendations, count } = readPolicies([{ name: 'm.json', text }]);
  assert.equal(count, 2);
  assert.deepEqual(recommendations.map((r) => r.target.type), ['settingsCatalog', 'deviceConfiguration']);
  assert.equal(latestModified([{ name: 'm.json', text }]), '2026-09-01');
});
