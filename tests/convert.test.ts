import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertRows } from '../tools/convert.ts';
import { parseCsv } from '../tools/csv.ts';

const row = (values: Record<string, string>) => ({ SettingDefinitionId: 'a', Expected: 'a_1', ...values });

test('parses quotes, commas, doubled quotes and a BOM', () => {
  assert.deepEqual(parseCsv('﻿"A","B"\r\n"1,2","say ""hi"""\r\n'), [{ A: '1,2', B: 'say "hi"' }]);
});

test('folds repeated parent rows and nests children', () => {
  const result = convertRows([row({}), row({ ChildSettingDefinitionId: 'a_c', ChildExpected: 'a_c_4' })]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0]?.children, [{ id: 'a_c', rule: { op: 'equals', value: 'a_c_4' } }]);
});

test('keeps semicolons in an equals value and splits them for a list operator', () => {
  const [sddl] = convertRows([row({ Expected: 'O:BAG:BAD:(A;;RC;;;BA)' })]);
  assert.deepEqual(sddl?.rule, { op: 'equals', value: 'O:BAG:BAD:(A;;RC;;;BA)' });
  const [rights] = convertRows([row({ Operator: 'in', Expected: 'x;y' })]);
  assert.deepEqual(rights?.rule, { op: 'onlyFrom', values: ['x', 'y'] });
});

test('rejoins name and value children', () => {
  const [result] = convertRows([
    row({ ChildSettingDefinitionId: 'p_value', ChildExpected: 'M=1, I=1' }),
    row({ ChildSettingDefinitionId: 'p_key', ChildOperator: 'contains', ChildExpected: 'x|y' }),
  ]);
  assert.deepEqual(result?.children, [
    {
      id: 'p',
      rule: { op: 'entries', keys: { op: 'includes', values: ['x', 'y'] }, values: { op: 'equals', value: 'M=1,I=1' } },
    },
  ]);
});

test('reads a deviceConfiguration property', () => {
  const [result] = convertRows([
    row({ SettingDefinitionId: '', Source: 'deviceConfiguration', ODataType: '#t', Property: 'p', Expected: 'none' }),
  ]);
  assert.deepEqual(result?.target, { type: 'deviceConfiguration', odataType: '#t', property: 'p' });
});

test('rejects what it cannot represent', () => {
  assert.throws(() => convertRows([row({ Operator: 'match' })]), /no equivalent/);
  assert.throws(() => convertRows([row({}), row({ Expected: 'a_0' })]), /different value/);
  assert.throws(() => convertRows([row({ SettingDefinitionId: '' })]), /no SettingDefinitionId/);
});
