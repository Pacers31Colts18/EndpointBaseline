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
    [{ target: { type: 'settingsCatalog', id: 'a' }, childId: 'a_c', status: 'single', rules: [{ op: 'equals', value: 'A_C_1' }, null] }],
    catalog,
  );
  assert.deepEqual(row, {
    status: 'single', id: 'a_c', name: 'Child', parent: 'Parent', category: 'Top > Sub', values: ['Enabled', null],
  });
});

test('falls back to IDs for settings the catalog does not have', () => {
  const [row] = toViewRows(
    [{ target: { type: 'settingsCatalog', id: 'zz' }, childId: null, status: 'single', rules: [null, { op: 'atLeast', value: 14 }] }],
    catalog,
  );
  assert.equal(row?.name, 'zz');
  assert.equal(row?.category, 'Uncategorized');
  assert.equal(row?.values[1], '14 or more');
});

test('device configuration properties are shown as words; manual rows use their category and reference', () => {
  const rows = toViewRows(
    [
      { target: { type: 'deviceConfiguration', odataType: 'x', property: 'passcodeMinimumLength' }, childId: null, status: 'single', rules: [{ op: 'equals', value: '6' }] },
      { target: { type: 'deviceConfiguration', odataType: 'x', property: 'blockMDMEnrollment' }, childId: null, status: 'single', rules: [{ op: 'equals', value: 'true' }] },
      { target: { type: 'manual', category: 'System Services', name: 'BTAGService', ref: '5.1' }, childId: null, status: 'single', rules: [{ op: 'equals', value: 'Disabled' }] },
      { target: { type: 'manual', category: 'System Services', name: 'Other', ref: null }, childId: null, status: 'single', rules: [{ op: 'equals', value: 'Manual' }] },
    ],
    catalog,
  );
  assert.deepEqual(rows.map((r) => [r.name, r.category, r.id]), [
    ['Passcode minimum length', 'Device configuration profile', 'passcodeMinimumLength'],
    ['Block MDM enrollment', 'Device configuration profile', 'blockMDMEnrollment'],
    ['BTAGService', 'System Services', '5.1'],
    ['Other', 'System Services', 'Other'],
  ]);
});
