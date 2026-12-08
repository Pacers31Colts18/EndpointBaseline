import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, readPolicies } from '../src/lib/policy.ts';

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
