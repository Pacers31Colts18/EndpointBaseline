import type { EntriesRule, Rule } from './baseline.ts';
import type { NameCatalog, NamedSetting } from './catalog.ts';
import type { ComparisonRow, Status } from './compare.ts';

export interface ViewRow {
  status: Status;
  name: string;
  /** The parent setting's name when this row is a child setting. */
  parent: string | null;
  id: string;
  category: string;
  values: (string | null)[];
}

/** Turns a rule into words, using the catalog's option names where there are any. */
export function describeRule(rule: Rule | EntriesRule, setting: NamedSetting | undefined): string {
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
    case 'exactly':
      return rule.values.map(label).join(', ') || 'Empty list';
  }
}

/** "passcodeMinimumLength" becomes "Passcode minimum length". Runs of capitals such as MDM stay together. */
export function humanize(property: string): string {
  const words = property.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ');
  const text = words.map((w, i) => (i === 0 || w === w.toUpperCase() ? w : w.toLowerCase())).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function toViewRows(rows: ComparisonRow[], catalog: NameCatalog): ViewRow[] {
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

  return rows.map(({ target, childId, status, rules }) => {
    if (target.type === 'manual') {
      return {
        status,
        id: target.ref ?? target.name,
        name: target.name,
        parent: null,
        category: target.category,
        values: rules.map((rule) => rule && describeRule(rule, undefined)),
      };
    }
    const parentId = target.type === 'settingsCatalog' ? target.id : target.property;
    const id = childId ?? parentId;
    const parent = settings.get(parentId.toLowerCase());
    const setting = settings.get(id.toLowerCase());
    return {
      status,
      id,
      name: setting?.name || (target.type === 'deviceConfiguration' ? humanize(id) : id),
      parent: childId ? parent?.name || parentId : null,
      category:
        target.type === 'deviceConfiguration' ? 'Device configuration profile' : categoryPath(parent?.categoryId),
      values: rules.map((rule) => rule && describeRule(rule, setting)),
    };
  });
}
