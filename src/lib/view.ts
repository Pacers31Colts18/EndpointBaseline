import type { EntriesRule, Rule } from './baseline.ts';
import type { Catalog, CatalogSetting } from './catalog.ts';
import type { ComparisonRow, Status } from './compare.ts';

export interface ViewRow {
  status: Status;
  name: string;
  /** The parent setting's name when this row is a child setting. */
  parent: string | null;
  id: string;
  category: string;
  left: string | null;
  right: string | null;
}

/** Turns a rule into words, using the catalog's option names where there are any. */
export function describeRule(rule: Rule | EntriesRule, setting: CatalogSetting | undefined): string {
  if (rule.op === 'entries') {
    const parts = [
      rule.keys && `Names: ${describeRule(rule.keys, undefined)}`,
      rule.values && `Each value: ${describeRule(rule.values, undefined)}`,
    ];
    return parts.filter(Boolean).join('. ');
  }
  const label = (value: string) =>
    setting?.options.find((o) => o.id.toLowerCase() === value.toLowerCase())?.name ?? value;
  switch (rule.op) {
    case 'equals':
      return label(rule.value);
    case 'atLeast':
      return `${rule.value} or more`;
    case 'atMost':
      return `${rule.value} or less`;
    case 'onlyFrom':
      return rule.values.length === 1 ? label(rule.values[0]!) : `Only from: ${rule.values.map(label).join(', ')}`;
    case 'includes':
      return `Must include: ${rule.values.map(label).join(', ')}`;
  }
}

export function toViewRows(rows: ComparisonRow[], catalog: Catalog): ViewRow[] {
  const settings = new Map(catalog.settings.map((s) => [s.id.toLowerCase(), s]));
  const categories = new Map(catalog.categories.map((c) => [c.id, c]));

  const categoryPath = (id: string | null | undefined): string => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (let next = id ? categories.get(id) : undefined; next && !seen.has(next.id); ) {
      seen.add(next.id);
      names.unshift(next.name);
      next = next.parentId ? categories.get(next.parentId) : undefined;
    }
    return names.join(' > ') || 'Uncategorized';
  };

  return rows.map(({ target, childId, status, left, right }) => {
    const parentId = target.type === 'settingsCatalog' ? target.id : target.property;
    const id = childId ?? parentId;
    const parent = settings.get(parentId.toLowerCase());
    const setting = settings.get(id.toLowerCase());
    return {
      status,
      id,
      name: setting?.name || id,
      parent: childId ? parent?.name || parentId : null,
      category:
        target.type === 'deviceConfiguration' ? 'Device configuration profile' : categoryPath(parent?.categoryId),
      left: left && describeRule(left, setting),
      right: right && describeRule(right, setting),
    };
  });
}
