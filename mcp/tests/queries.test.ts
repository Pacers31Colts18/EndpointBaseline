import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findSetting, listBaselines, listSections } from '../src/queries.ts';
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
