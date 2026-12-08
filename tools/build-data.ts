/** Builds public/data from the publishers' policy files listed in tools/baselines.json. */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import type { BaselineFile } from '../src/lib/baseline.ts';
import type { Catalog } from '../src/lib/catalog.ts';
import type { IndexEntry } from '../src/lib/index.ts';
import { decode, readPolicies } from '../src/lib/policy.ts';

type Source = IndexEntry & { files: string[]; exclude?: string[] };

const { values } = parseArgs({ options: { root: { type: 'string', default: homedir() } } });
const sources = JSON.parse(readFileSync('tools/baselines.json', 'utf8')) as Source[];
const out = 'public/data';
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'baselines'), { recursive: true });

const index: IndexEntry[] = [];
for (const { files, exclude = [], ...entry } of sources) {
  const paths = files
    .flatMap((file) => {
      // data/ is this repository's own folder. Everything else is under the root.
      const path = file.startsWith('data/') ? file : join(values.root, file);
      if (!existsSync(path)) return [];
      if (!statSync(path).isDirectory()) return [path];
      return readdirSync(path).filter((n) => n.toLowerCase().endsWith('.json')).sort().map((n) => join(path, n));
    })
    .filter((path) => !exclude.includes(basename(path)));

  // Some folders mix settings catalog policies with other profile types, which this cannot compare.
  const usable = paths.flatMap((path) => {
    const file = { name: basename(path), text: decode(new Uint8Array(readFileSync(path)).buffer) };
    try {
      readPolicies([file]);
      return [file];
    } catch (error) {
      console.warn(`  ${entry.id}: skipped. ${(error as Error).message}`);
      return [];
    }
  });
  if (usable.length === 0) {
    console.warn(`${entry.id}: no source files, left out`);
    continue;
  }

  const { recommendations, count } = readPolicies(usable);
  const baseline: BaselineFile = {
    schemaVersion: 1,
    baseline: { id: entry.id, name: entry.label, version: entry.version, sourceUrl: null, license: null, retrieved: null },
    recommendations,
  };
  writeFileSync(join(out, 'baselines', `${entry.id}.json`), JSON.stringify(baseline));
  index.push(entry);
  console.log(`${entry.id}: ${usable.length} files, ${count} settings`);
}
writeFileSync(join(out, 'index.json'), JSON.stringify(index));

// One trimmed catalog per OS, so imported policies get names too.
const catalog = JSON.parse(readFileSync('data/catalog/settings.json', 'utf8')) as Catalog;
const platforms = { windows: ['windows10'], macos: ['macos'], ios: ['ios'], android: ['android', 'aosp'] };
for (const [os, wanted] of Object.entries(platforms)) {
  const settings = catalog.settings
    .filter((s) => (s.platform ?? '').toLowerCase().split(',').some((p) => wanted.some((w) => p.startsWith(w))))
    .map(({ id, name, categoryId, options }) => ({ id, name, categoryId, options }));
  writeFileSync(join(out, `catalog-${os}.json`), JSON.stringify({ categories: catalog.categories, settings }));
}
