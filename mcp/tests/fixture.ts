import type { BaselineFile } from '../../src/lib/baseline.ts';
import type { BaselineEntry, Dataset } from '../src/dataset.ts';

const option = (setting: string, suffix: string, name: string) => ({ id: `${setting}_${suffix}`, name });
const setting = (id: string, name: string, categoryId: string) => ({
  id,
  name,
  categoryId,
  options: [option(id, '1', 'Block'), option(id, '0', 'Allow')],
});
const recommendation = (id: string, suffix: string) => ({
  ref: null,
  target: { type: 'settingsCatalog' as const, id },
  rule: { op: 'equals' as const, value: `${id}_${suffix}` },
});
const entry = (
  id: string,
  label: string,
  product: string,
  recommendations: BaselineFile['recommendations'],
): BaselineEntry => ({
  id,
  label,
  product,
  os: 'windows',
  version: '1.0',
  file: {
    schemaVersion: 1,
    baseline: { id, name: label, version: '1.0', sourceUrl: null, license: null, retrieved: null },
    recommendations,
  },
});

/** fx-1 and fx-2 are Windows 11 baselines. fx-3 shares fx-1's label but is for Edge. */
export const fixture: Dataset = {
  catalog: {
    categories: [
      { id: 'c1', name: 'Cat1', parentId: null },
      { id: 'c2', name: 'Sub', parentId: 'c1' },
    ],
    settings: [
      setting('s_a', 'Allow A', 'c1'),
      setting('s_b', 'Allow B', 'c1'),
      setting('s_c', 'Setting C', 'c2'),
      setting('s_d', 'Setting D', 'c2'),
    ],
  },
  baselines: [
    entry('fx-1', 'Fix One', 'Windows 11', [recommendation('s_a', '1'), recommendation('s_b', '1'), recommendation('s_c', '1')]),
    entry('fx-2', 'Fix Two', 'Windows 11', [recommendation('s_a', '1'), recommendation('s_b', '0'), recommendation('s_d', '1')]),
    entry('fx-3', 'Fix One', 'Edge', [recommendation('s_a', '1')]),
  ],
};
