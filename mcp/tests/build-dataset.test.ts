import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildDataset } from '../tools/build-dataset.ts';

const rule = (value: string) => ({ op: 'equals', value });
const baselineFile = (id: string, recommendations: unknown[]) => ({
  schemaVersion: 1,
  baseline: { id, name: id, version: '1', sourceUrl: null, license: null, retrieved: null },
  recommendations,
});
const setting = (id: string, categoryId: string) => ({ id, name: id, categoryId, options: [] });

function makeFolder() {
  const root = mkdtempSync(join(tmpdir(), 'epb-'));
  mkdirSync(join(root, 'baselines'));
  const write = (name: string, data: unknown) => writeFileSync(join(root, name), JSON.stringify(data));
  write('index.json', [
    { id: 'b1', os: 'windows', product: 'Windows 11', label: 'One', version: '1' },
    { id: 'b2', os: 'macos', product: 'macOS', label: 'Two', version: '2' },
  ]);
  write('baselines/b1.json', baselineFile('b1', [
    {
      ref: null,
      target: { type: 'settingsCatalog', id: 'Ref_A' },
      rule: rule('ref_a_1'),
      children: [{ id: 'ref_a_child', rule: rule('x') }],
    },
  ]));
  write('baselines/b2.json', baselineFile('b2', [
    { ref: null, target: { type: 'settingsCatalog', id: 'ref_b' }, rule: rule('ref_b_1') },
    { ref: null, target: { type: 'settingsCatalog', id: 'ref_a' }, rule: rule('ref_a_1') },
  ]));
  const categories = [
    { id: 'c1', name: 'Top', parentId: null },
    { id: 'c2', name: 'Sub', parentId: 'c1' },
    { id: 'c3', name: 'Unrelated', parentId: null },
  ];
  write('catalog-windows.json', {
    categories,
    settings: [setting('ref_a', 'c2'), setting('REF_A_CHILD', 'c2'), setting('unref_x', 'c3')],
  });
  write('catalog-macos.json', { categories, settings: [setting('ref_a', 'c2'), setting('ref_b', 'c1')] });
  return root;
}

test('builds one entry per baseline, each with its recommendations', () => {
  const { baselines } = buildDataset(makeFolder());
  assert.equal(baselines.length, 2);
  assert.deepEqual(baselines.map((b) => b.id), ['b1', 'b2']);
  for (const entry of baselines) assert.ok(entry.file.recommendations.length > 0);
  assert.equal(baselines[0]!.label, 'One');
});

test('keeps only the catalog settings that a baseline uses, matching ids in any case', () => {
  const { catalog } = buildDataset(makeFolder());
  const ids = catalog.settings.map((s) => s.id.toLowerCase()).sort();
  assert.deepEqual(ids, ['ref_a', 'ref_a_child', 'ref_b']);
});

test('lists a setting once even when two operating system catalogs have it', () => {
  const { catalog } = buildDataset(makeFolder());
  assert.equal(catalog.settings.filter((s) => s.id.toLowerCase() === 'ref_a').length, 1);
});

test('keeps the full category chain of every kept setting and drops the rest', () => {
  const { catalog } = buildDataset(makeFolder());
  assert.deepEqual(catalog.categories.map((c) => c.id).sort(), ['c1', 'c2']);
});

test("works out each product's comparison ahead of time", () => {
  const { groups } = buildDataset(makeFolder());
  assert.deepEqual(groups.map((g) => `${g.os}|${g.product}`).sort(), ['macos|macOS', 'windows|Windows 11']);
  assert.equal(groups.find((g) => g.os === 'windows')!.rows.length, 2);
});
