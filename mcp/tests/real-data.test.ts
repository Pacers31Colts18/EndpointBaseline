import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Dataset } from '../src/dataset.ts';
import { runTool } from '../src/tools.ts';

// Needs `npm run build:dataset` first. CI runs it before the tests.
const path = new URL('../src/dataset.generated.json', import.meta.url);
const skip = !existsSync(path) && 'run npm run build:dataset first';
const data = (): Dataset => JSON.parse(readFileSync(path, 'utf8')) as Dataset;
const ask = (name: string, args: unknown) => {
  const result = runTool(data(), name, args);
  return { ...result, json: result.isError ? null : JSON.parse(result.text) };
};

test('list_baselines lists the published baselines', { skip }, () => {
  const { json } = ask('list_baselines', {});
  assert.ok(json.length > 0);
  assert.ok(json.some((b: { id: string }) => b.id === 'cis-win11-l1'));
});

test('a label shared by several products is ambiguous and names its candidates', { skip }, () => {
  const result = ask('list_settings', { baseline: 'CIS Level 1' });
  assert.equal(result.isError, true);
  assert.match(result.text, /cis-win11-l1/);
  assert.match(result.text, /cis-edge-l1/);
});

test('find_setting finds Cortana settings', { skip }, () => {
  assert.ok(ask('find_setting', { query: 'cortana' }).json.total > 0);
});

test('baselines from different products only ever differ by being in one or the other', { skip }, () => {
  for (const [a, b] of [['cis-win11-l1', 'cis-edge-l1'], ['ncsc-win11', 'ncsc-edge']]) {
    const { counts } = ask('compare_baselines', { baseline_a: a, baseline_b: b }).json;
    assert.deepEqual([counts.conflict, counts.compatible, counts.needsReview, counts.same], [0, 0, 0, 0], `${a} vs ${b}`);
    assert.ok(counts.onlyA > 0 && counts.onlyB > 0);
  }
});

test('unique_settings runs on a real baseline', { skip }, () => {
  assert.equal(ask('unique_settings', { baseline: 'cis-win11-l1' }).isError, false);
});
