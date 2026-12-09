import type { BaselineFile } from '../../src/lib/baseline.ts';
import type { NameCatalog } from '../../src/lib/catalog.ts';
import { compareBaselines } from '../../src/lib/compare.ts';
import type { IndexEntry } from '../../src/lib/index.ts';
import { toViewRows, type ViewRow } from '../../src/lib/view.ts';

export interface BaselineEntry extends IndexEntry {
  file: BaselineFile;
}

export interface Dataset {
  baselines: BaselineEntry[];
  catalog: NameCatalog;
  /** Each product's comparison, worked out when the dataset is built so a cold request does not have to. */
  groups?: { os: string; product: string; rows: ViewRow[] }[];
}

export interface PageOpts {
  limit?: number;
  cursor?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  nextCursor: string | null;
}

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

/** The cursor is the position of the next row, as text. */
export function paginate<T>(all: T[], { limit = DEFAULT_LIMIT, cursor }: PageOpts): Page<T> {
  const size = Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT);
  const start = cursor === undefined ? 0 : Number(cursor);
  if (cursor !== undefined && (!/^\d+$/.test(cursor) || start > all.length)) {
    throw new Error(`Invalid cursor "${cursor}". Use the nextCursor from the previous page.`);
  }
  const end = start + size;
  return { items: all.slice(start, end), total: all.length, nextCursor: end < all.length ? String(end) : null };
}

/** Accepts an id, or a label with its product ("CIS Level 1 Windows 11"), or a label that is unique. */
export function resolveBaseline(d: Dataset, ref: string): BaselineEntry {
  const wanted = ref.trim().toLowerCase();
  const byId = d.baselines.find((b) => b.id.toLowerCase() === wanted);
  if (byId) return byId;
  const full = d.baselines.filter((b) => `${b.label} ${b.product}`.toLowerCase() === wanted);
  const matches = full.length ? full : d.baselines.filter((b) => b.label.toLowerCase() === wanted);
  if (matches.length === 1) return matches[0]!;
  if (matches.length === 0) throw new Error(`No baseline matches "${ref}". Use list_baselines to see the ids.`);
  throw new Error(
    `"${ref}" matches more than one baseline: ${matches.map((b) => b.id).join(', ')}. Use one of those ids.`,
  );
}

export interface GroupRows {
  entries: BaselineEntry[];
  /** rows[i].values[j] belongs to entries[j]. */
  rows: ViewRow[];
}

const groups = new WeakMap<Dataset, Map<string, GroupRows>>();

/** The baselines of one operating system and product compared side by side, worked out once per dataset. */
export function groupRows(d: Dataset, os: string, product: string): GroupRows {
  const cache = groups.get(d) ?? new Map<string, GroupRows>();
  groups.set(d, cache);
  const key = `${os}|${product}`;
  let group = cache.get(key);
  if (!group) {
    const entries = d.baselines.filter((b) => b.os === os && b.product === product);
    const ready = d.groups?.find((g) => g.os === os && g.product === product);
    group = { entries, rows: ready?.rows ?? toViewRows(compareBaselines(entries.map((e) => e.file)), d.catalog) };
    cache.set(key, group);
  }
  return group;
}

const pairs = new WeakMap<Dataset, Map<string, ViewRow[]>>();

/** Two baselines compared with each other, worked out once per dataset. */
export function pairRows(d: Dataset, a: BaselineEntry, b: BaselineEntry): ViewRow[] {
  const cache = pairs.get(d) ?? new Map<string, ViewRow[]>();
  pairs.set(d, cache);
  const key = `${a.id}|${b.id}`;
  let rows = cache.get(key);
  if (!rows) {
    rows = toViewRows(compareBaselines([a.file, b.file]), d.catalog);
    cache.set(key, rows);
  }
  return rows;
}
