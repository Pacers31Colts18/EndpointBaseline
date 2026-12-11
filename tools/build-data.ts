/**
 * Builds public/data, one file per baseline in tools/baselines.json: from the tenant exports in data/tenant, or,
 * for an entry with a "definition", from that file in definitions/.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { BaselineFile } from '../src/lib/baseline.ts';
import type { Catalog } from '../src/lib/catalog.ts';
import { fromDefinition } from '../src/lib/definition.ts';
import type { IndexEntry } from '../src/lib/index.ts';
import { decode, latestModified, readManual, readPolicies } from '../src/lib/policy.ts';
import { complianceSection, isCompliancePolicy } from '../src/lib/view.ts';

/** The policy name patterns are only used by the export; the build needs the rest. A definition is a file name in definitions/. */
type Source = IndexEntry & { policies?: string[]; compliancePolicies?: string[]; source?: string; definition?: string };

const tenant = 'data/tenant';
const manual = 'tools/manual';
const definitions = 'definitions';

const sources = JSON.parse(readFileSync('tools/baselines.json', 'utf8')) as Source[];
// A manual file for a baseline that is not in the list is a typo, so stop rather than ignore it.
const known = new Set(sources.map((s) => s.id));
for (const name of existsSync(manual) ? readdirSync(manual) : []) {
  if (name.endsWith('.json') && !known.has(name.slice(0, -5))) {
    throw new Error(`${join(manual, name)} does not match any baseline id in tools/baselines.json.`);
  }
}

const out = 'public/data';
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'baselines'), { recursive: true });

function manualFor(id: string) {
  const path = join(manual, `${id}.json`);
  return existsSync(path) ? readManual(decode(new Uint8Array(readFileSync(path)).buffer), path) : [];
}

const index: IndexEntry[] = [];
for (const { policies: _patterns, compliancePolicies: _compliance, source: _source, definition, ...entry } of sources) {
  if (definition) {
    const definitionPath = join(definitions, definition);
    if (!existsSync(definitionPath)) {
      console.warn(`${entry.id}: no file ${definitionPath}, left out. Copy the definition there.`);
      continue;
    }
    let parsed: BaselineFile;
    try {
      parsed = fromDefinition(decode(new Uint8Array(readFileSync(definitionPath)).buffer), definitionPath);
    } catch (error) {
      console.warn(`${entry.id}: skipped. ${(error as Error).message}`);
      continue;
    }
    // The pack's id is its own (msft-edge-intune); the site's id comes from tools/baselines.json.
    if (parsed.baseline.version !== entry.version) {
      throw new Error(
        `${definitionPath} is version ${parsed.baseline.version}, but tools/baselines.json lists ${entry.id} as ${entry.version}.`,
      );
    }
    const baseline: BaselineFile = { ...parsed, baseline: { ...parsed.baseline, id: entry.id, name: entry.label } };
    writeFileSync(join(out, 'baselines', `${entry.id}.json`), JSON.stringify(baseline));
    index.push({ ...entry, updated: parsed.baseline.retrieved });
    console.log(`${entry.id}: ${baseline.recommendations.length} recommendations from ${definitionPath}`);
    continue;
  }
  const path = join(tenant, `${entry.id}.json`);
  if (!existsSync(path)) {
    console.warn(`${entry.id}: no file in ${tenant}, left out. Run tools/Export-TenantBaseline.ps1.`);
    continue;
  }
  const file = { name: basename(path), text: decode(new Uint8Array(readFileSync(path)).buffer) };
  let result: ReturnType<typeof readPolicies>;
  try {
    result = readPolicies([file]);
  } catch (error) {
    console.warn(`${entry.id}: skipped. ${(error as Error).message}`);
    continue;
  }

  // A compliance property Microsoft's documentation does not place shows under plain "Device Compliance".
  for (const { target } of result.recommendations) {
    if (target.type === 'deviceConfiguration' && isCompliancePolicy(target.odataType) && !complianceSection(target.odataType, target.property)) {
      console.warn(`  ${entry.id}: no documented section for ${target.odataType} ${target.property}`);
    }
  }

  const baseline: BaselineFile = {
    schemaVersion: 1,
    baseline: { id: entry.id, name: entry.label, version: entry.version, sourceUrl: null, license: null, retrieved: null },
    recommendations: [...result.recommendations, ...manualFor(entry.id)],
  };
  writeFileSync(join(out, 'baselines', `${entry.id}.json`), JSON.stringify(baseline));
  index.push({ ...entry, updated: latestModified([file]) });
  const extra = manualFor(entry.id).length;
  const note = [extra && `${extra} manual`, result.skipped && `${result.skipped} nested profile properties skipped`].filter(Boolean).join(', ');
  console.log(`${entry.id}: ${result.count} settings${note ? ` (${note})` : ''}`);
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
