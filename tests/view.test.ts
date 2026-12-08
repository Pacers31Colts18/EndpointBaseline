import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Catalog, CatalogSetting } from '../src/lib/catalog.ts';
import { toViewRows } from '../src/lib/view.ts';

const setting = (id: string, name: string, extra: Partial<CatalogSetting> = {}): CatalogSetting => ({
  id, name, description: null, type: '', categoryId: 'c2', rootId: null, platform: null, options: [], ...extra,
});
const catalog: Catalog = {
  schemaVersion: 1,
  retrieved: '2000-01-01',
  categories: [
    { id: 'c1', name: 'Top', parentId: null },
    { id: 'c2', name: 'Sub', parentId: 'c1' },
  ],
  settings: [setting('A', 'Parent'), setting('a_c', 'Child', { options: [{ id: 'a_c_1', name: 'Enabled' }] })],
};

test('names rows and values from the catalog', () => {
  const [row] = toViewRows(
    [{ target: { type: 'settingsCatalog', id: 'a' }, childId: 'a_c', status: 'onlyLeft', left: { op: 'equals', value: 'A_C_1' }, right: null }],
    catalog,
  );
  assert.deepEqual(row, {
    status: 'onlyLeft', id: 'a_c', name: 'Child', parent: 'Parent', category: 'Top > Sub', left: 'Enabled', right: null,
  });
});

test('falls back to IDs for settings the catalog does not have', () => {
  const [row] = toViewRows(
    [{ target: { type: 'settingsCatalog', id: 'zz' }, childId: null, status: 'onlyRight', left: null, right: { op: 'atLeast', value: 14 } }],
    catalog,
  );
  assert.equal(row?.name, 'zz');
  assert.equal(row?.category, 'Uncategorized');
  assert.equal(row?.right, '14 or more');
});
