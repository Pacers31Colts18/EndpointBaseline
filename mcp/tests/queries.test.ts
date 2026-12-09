import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareTwo, findSetting, listBaselines, listSections, listSettings, uniqueSettings } from '../src/queries.ts';
import { fixture } from './fixture.ts';

test('listBaselines counts the settings each baseline sets', () => {
  const list = listBaselines(fixture);
  assert.equal(list.length, 3);
  assert.equal(list.find((b) => b.id === 'fx-1')!.settings, 3);
  assert.deepEqual(list.find((b) => b.id === 'fx-3'), {
    id: 'fx-3', label: 'Fix One', version: '1.0', os: 'windows', product: 'Edge', settings: 1,
  });
});

test('listSections counts the settings in each section of a baseline', () => {
  assert.deepEqual(listSections(fixture, 'fx-1'), [
    { section: 'Cat1', settings: 2 },
    { section: 'Cat1 > Sub', settings: 1 },
  ]);
});

test('findSetting lists the baselines that set a setting, with the value each wants', () => {
  const page = findSetting(fixture, 'allow b', {});
  assert.equal(page.total, 1);
  assert.equal(page.items[0]!.id, 's_b');
  assert.deepEqual(page.items[0]!.baselines, [
    { id: 'fx-1', label: 'Fix One', value: 'Block' },
    { id: 'fx-2', label: 'Fix Two', value: 'Allow' },
  ]);
});

test('findSetting joins one setting across products into a single result', () => {
  const page = findSetting(fixture, 'allow a', {});
  assert.equal(page.total, 1);
  assert.deepEqual(page.items[0]!.baselines.map((b) => b.id), ['fx-1', 'fx-2', 'fx-3']);
});

test('findSetting returns an empty page when nothing matches', () => {
  const page = findSetting(fixture, 'zzz', {});
  assert.equal(page.total, 0);
  assert.deepEqual(page.items, []);
});

test('findSetting treats regex characters as plain text', () => {
  assert.equal(findSetting(fixture, '(*[', {}).total, 0);
});

test('findSetting asks for at least two characters', () => {
  assert.throws(() => findSetting(fixture, '', {}), /at least 2/);
  assert.throws(() => findSetting(fixture, 'a', {}), /at least 2/);
});

test('listSettings lists every setting a baseline sets', () => {
  const page = listSettings(fixture, 'fx-1', {});
  assert.equal(page.total, 3);
  assert.deepEqual(page.items.find((i) => i.id === 's_b'), {
    id: 's_b', name: 'Allow B', parent: null, section: 'Cat1', value: 'Block',
  });
});

test('listSettings limits to a section and its subsections, ignoring case', () => {
  assert.equal(listSettings(fixture, 'fx-1', { section: 'cat1' }).total, 3);
  const sub = listSettings(fixture, 'fx-1', { section: 'Cat1 > Sub' });
  assert.deepEqual(sub.items.map((i) => i.id), ['s_c']);
});

test('listSettings names the real sections when the section does not exist', () => {
  assert.throws(() => listSettings(fixture, 'fx-1', { section: 'nope' }), /Cat1 > Sub/);
});

test('compareTwo counts every kind of difference and lists the differences by default', () => {
  const { counts, page } = compareTwo(fixture, 'fx-1', 'fx-2', {});
  assert.deepEqual(counts, { conflict: 1, compatible: 0, needsReview: 0, onlyA: 1, onlyB: 1, same: 1 });
  assert.equal(page.total, 3);
  assert.deepEqual(page.items.find((i) => i.id === 's_b'), {
    id: 's_b', name: 'Allow B', parent: null, section: 'Cat1', kind: 'conflict', a: 'Block', b: 'Allow',
  });
  assert.equal(page.items.find((i) => i.id === 's_c')!.kind, 'onlyA');
  assert.equal(page.items.find((i) => i.id === 's_d')!.kind, 'onlyB');
});

test('compareTwo can list the settings that match instead', () => {
  const { page } = compareTwo(fixture, 'fx-1', 'fx-2', { show: 'same' });
  assert.deepEqual(page.items.map((i) => i.id), ['s_a']);
});

test('compareTwo compares baselines from different products', () => {
  const { counts } = compareTwo(fixture, 'fx-1', 'fx-3', {});
  assert.equal(counts.onlyA, 2);
  assert.equal(counts.same, 1);
});

test('uniqueSettings returns what no other baseline of the same product sets', () => {
  assert.deepEqual(uniqueSettings(fixture, 'fx-1', {}).items.map((i) => i.id), ['s_c']);
});

test('uniqueSettings treats a baseline that is alone in its product as all unique', () => {
  assert.deepEqual(uniqueSettings(fixture, 'fx-3', {}).items.map((i) => i.id), ['s_a']);
});

test('compareTwo reports a setting only one baseline sets as onlyA even when its source marks it mixed', () => {
  const mixed = structuredClone(fixture);
  const rec = mixed.baselines[0]!.file.recommendations.find((r) => r.target.type === 'settingsCatalog' && r.target.id === 's_c')!;
  rec.mixed = true;
  const { counts, page } = compareTwo(mixed, 'fx-1', 'fx-2', {});
  assert.equal(counts.needsReview, 0);
  assert.equal(counts.onlyA, 1);
  assert.equal(page.items.find((i) => i.id === 's_c')!.kind, 'onlyA');
});
