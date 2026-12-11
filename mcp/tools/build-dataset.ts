/** Builds mcp/src/dataset.generated.json from the published data in public/data. */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import type { BaselineFile } from '../../src/lib/baseline.ts';
import type { NameCatalog, NamedSetting } from '../../src/lib/catalog.ts';
import type { IndexEntry } from '../../src/lib/index.ts';
import { groupRows, type BaselineEntry, type Dataset } from '../src/dataset.ts';

const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;

/** Every setting id a baseline mentions, lowercased: the setting itself and its child settings. */
function referencedIds(files: BaselineFile[]): Set<string> {
  const ids = new Set<string>();
  for (const { recommendations } of files) {
    for (const { target, children } of recommendations) {
      // A custom profile key has no catalog entry to name.
      if (target.type !== 'customProfile') {
        ids.add((target.type === 'settingsCatalog' ? target.id : target.type === 'manual' ? target.name : target.property).toLowerCase());
      }
      for (const child of children ?? []) ids.add(child.id.toLowerCase());
    }
  }
  return ids;
}

export function buildDataset(publicData: string): Required<Dataset> {
  const index = read<IndexEntry[]>(join(publicData, 'index.json'));
  const baselines = index.map((entry) => ({ ...entry, file: read<BaselineFile>(join(publicData, 'baselines', `${entry.id}.json`)) }));
  const wanted = referencedIds(baselines.map((b) => b.file));

  const settings = new Map<string, NamedSetting>();
  const categories = new Map<string, NameCatalog['categories'][number]>();
  for (const name of readdirSync(publicData).filter((n) => /^catalog-.*\.json$/.test(n)).sort()) {
    const catalog = read<NameCatalog>(join(publicData, name));
    for (const category of catalog.categories) categories.set(category.id, category);
    for (const setting of catalog.settings) {
      const key = setting.id.toLowerCase();
      if (wanted.has(key) && !settings.has(key)) settings.set(key, setting);
    }
  }

  // A setting's name needs its whole category path, so keep each kept setting's ancestors too.
  const kept = new Set<string>();
  for (const { categoryId } of settings.values()) {
    for (let id = categoryId; id && !kept.has(id); id = categories.get(id)?.parentId ?? null) kept.add(id);
  }
  const catalog: NameCatalog = {
    categories: [...categories.values()].filter((c) => kept.has(c.id)),
    settings: [...settings.values()],
  };
  const groups = [...new Set(baselines.map((b) => `${b.os}|${b.product}`))].map((key) => {
    const [os, product] = key.split('|') as [string, string];
    return { os, product, rows: groupRows({ baselines, catalog }, os, product).rows };
  });
  return { baselines, catalog, groups };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = fileURLToPath(new URL('../src/dataset.generated.json', import.meta.url));
  const json = JSON.stringify(buildDataset(fileURLToPath(new URL('../../public/data', import.meta.url))));
  writeFileSync(out, json);
  console.log(`dataset.generated.json: ${statSync(out).size} bytes, ${gzipSync(json).length} bytes gzipped`);
}
