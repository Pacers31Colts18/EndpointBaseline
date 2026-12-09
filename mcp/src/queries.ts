import type { Status } from '../../src/lib/compare.ts';
import type { ViewRow } from '../../src/lib/view.ts';
import { groupRows, paginate, pairRows, resolveBaseline, type BaselineEntry, type Dataset, type Page, type PageOpts } from './dataset.ts';

export interface SettingRef {
  id: string;
  name: string;
  parent: string | null;
  section: string;
}

const refOf = (row: ViewRow): SettingRef => ({ id: row.id, name: row.name, parent: row.parent, section: row.category });

/** The baselines' products, in the order they first appear. */
function products(d: Dataset): { os: string; product: string }[] {
  const seen = new Map<string, { os: string; product: string }>();
  for (const { os, product } of d.baselines) seen.set(`${os}|${product}`, { os, product });
  return [...seen.values()];
}

/** The rows one baseline sets, with the value it wants. */
function rowsOf(d: Dataset, entry: BaselineEntry): { row: ViewRow; value: string }[] {
  const { entries, rows } = groupRows(d, entry.os, entry.product);
  const column = entries.indexOf(entry);
  return rows.flatMap((row) => (row.values[column] === null ? [] : [{ row, value: row.values[column]! }]));
}

export function listBaselines(d: Dataset) {
  return d.baselines.map((entry) => {
    const { id, label, version, os, product } = entry;
    return { id, label, version, os, product, settings: rowsOf(d, entry).length };
  });
}

export function listSections(d: Dataset, ref: string): { section: string; settings: number }[] {
  const counts = new Map<string, number>();
  for (const { row } of rowsOf(d, resolveBaseline(d, ref))) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
  return [...counts].map(([section, settings]) => ({ section, settings })).sort((a, b) => a.section.localeCompare(b.section));
}

export function findSetting(
  d: Dataset,
  query: string,
  opts: PageOpts,
): Page<SettingRef & { baselines: { id: string; label: string; value: string }[] }> {
  const text = query.trim().toLowerCase();
  if (text.length < 2) throw new Error('The search needs at least 2 characters.');

  const found = new Map<string, SettingRef & { baselines: { id: string; label: string; value: string }[] }>();
  for (const { os, product } of products(d)) {
    const { entries, rows } = groupRows(d, os, product);
    for (const row of rows) {
      if (!`${row.name} ${row.parent ?? ''} ${row.category} ${row.id}`.toLowerCase().includes(text)) continue;
      const key = `${row.parent ?? ''}|${row.id}`.toLowerCase();
      const item = found.get(key) ?? { ...refOf(row), baselines: [] };
      entries.forEach(({ id, label }, column) => {
        const value = row.values[column];
        if (value !== null && value !== undefined) item.baselines.push({ id, label, value });
      });
      if (item.baselines.length) found.set(key, item);
    }
  }
  const sorted = [...found.values()].sort(bySection);
  return paginate(sorted, opts);
}

const bySection = (a: SettingRef, b: SettingRef) => a.section.localeCompare(b.section) || a.id.localeCompare(b.id);

export function listSettings(
  d: Dataset,
  ref: string,
  { section, ...opts }: PageOpts & { section?: string },
): Page<SettingRef & { value: string }> {
  const entry = resolveBaseline(d, ref);
  let found = rowsOf(d, entry);
  if (section) {
    const wanted = section.trim().toLowerCase();
    const inside = (name: string) => name.toLowerCase() === wanted || name.toLowerCase().startsWith(`${wanted} > `);
    found = found.filter(({ row }) => inside(row.category));
    if (found.length === 0) {
      const names = listSections(d, ref).map((s) => s.section).join(', ');
      throw new Error(`"${entry.id}" has no section "${section}". Its sections are: ${names}.`);
    }
  }
  return paginate(found.map(({ row, value }) => ({ ...refOf(row), value })).sort(bySection), opts);
}

export type Kind = 'conflict' | 'compatible' | 'needsReview' | 'onlyA' | 'onlyB' | 'same';

export function compareTwo(
  d: Dataset,
  refA: string,
  refB: string,
  { show = 'differences', ...opts }: PageOpts & { show?: 'differences' | 'same' },
): { counts: Record<Kind, number>; page: Page<SettingRef & { kind: Kind; a: string | null; b: string | null }> } {
  const [a, b] = [resolveBaseline(d, refA), resolveBaseline(d, refB)];
  const rows = pairRows(d, a, b).map((row) => {
    // Presence decides first: a setting only one baseline sets can still carry a needsReview status when its source marks it mixed.
    const kind: Kind =
      row.values[1] === null ? 'onlyA' : row.values[0] === null ? 'onlyB' : (row.status as Exclude<Status, 'single'>);
    return { ...refOf(row), kind, a: row.values[0] ?? null, b: row.values[1] ?? null };
  });
  const counts: Record<Kind, number> = { conflict: 0, compatible: 0, needsReview: 0, onlyA: 0, onlyB: 0, same: 0 };
  for (const { kind } of rows) counts[kind]++;
  const shown = rows.filter(({ kind }) => (show === 'same') === (kind === 'same')).sort(bySection);
  return { counts, page: paginate(shown, opts) };
}

export function uniqueSettings(d: Dataset, ref: string, opts: PageOpts): Page<SettingRef & { value: string }> {
  const entry = resolveBaseline(d, ref);
  const { entries } = groupRows(d, entry.os, entry.product);
  const column = entries.indexOf(entry);
  const unique = rowsOf(d, entry).filter(({ row }) => row.values.every((v, i) => i === column || v === null));
  return paginate(unique.map(({ row, value }) => ({ ...refOf(row), value })).sort(bySection), opts);
}
