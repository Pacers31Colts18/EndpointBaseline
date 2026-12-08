/** Reads Intune settings catalog policy JSON. Runs in the browser and at build time, and sends nothing anywhere. */
import type { ChildRecommendation, EntriesRule, Recommendation, Rule } from './baseline.ts';

interface SettingValue {
  '@odata.type'?: string;
  value?: unknown;
  children?: Instance[];
}

interface Instance {
  settingDefinitionId?: string;
  choiceSettingValue?: SettingValue;
  choiceSettingCollectionValue?: SettingValue[];
  simpleSettingValue?: SettingValue;
  simpleSettingCollectionValue?: SettingValue[];
  groupSettingValue?: SettingValue;
  groupSettingCollectionValue?: SettingValue[];
}

interface Found {
  id: string;
  rule: Rule | EntriesRule | null;
  children: Found[];
}

/** Secret values are placeholders or sensitive, so they are never kept. */
const text = (v: SettingValue): string =>
  v['@odata.type']?.includes('SecretSettingValue') ? '(secret)' : String(v.value ?? '');

const list = (values: string[]): Rule => ({ op: 'exactly', values });

/** A name/value list such as Hardened UNC Paths, or null when the group is something else. */
function asEntries(groups: SettingValue[]): EntriesRule | null {
  const keys: string[] = [];
  const values: string[] = [];
  for (const group of groups) {
    const children = group.children ?? [];
    const key = children.find((c) => c.settingDefinitionId?.endsWith('_key'))?.simpleSettingValue;
    const value = children.find((c) => c.settingDefinitionId?.endsWith('_value'))?.simpleSettingValue;
    if (children.length !== 2 || !key || !value) return null;
    keys.push(text(key));
    values.push(text(value).replace(/\s*,\s*/g, ','));
  }
  const distinct = [...new Set(values)];
  return {
    op: 'entries',
    keys: list(keys),
    values: distinct.length === 1 ? { op: 'equals', value: distinct[0]! } : { op: 'onlyFrom', values: distinct },
  };
}

function summary({ id, rule }: Found): string {
  const value = rule && 'value' in rule ? rule.value : rule && 'values' in rule && Array.isArray(rule.values) ? rule.values.join('|') : '';
  return `${id.split('_').at(-1)}=${value}`;
}

function read(instance: Instance): Found[] {
  const id = instance.settingDefinitionId;
  if (!id) return [];
  const nested = (values: SettingValue[]) => values.flatMap((v) => v.children ?? []).flatMap(read);

  if (instance.choiceSettingValue) {
    const v = instance.choiceSettingValue;
    return [{ id, rule: { op: 'equals', value: text(v) }, children: nested([v]) }];
  }
  if (instance.simpleSettingValue) {
    return [{ id, rule: { op: 'equals', value: text(instance.simpleSettingValue) }, children: [] }];
  }
  const collection = instance.choiceSettingCollectionValue ?? instance.simpleSettingCollectionValue;
  if (collection) return [{ id, rule: list(collection.map(text)), children: nested(collection) }];

  const groups = instance.groupSettingCollectionValue ?? (instance.groupSettingValue && [instance.groupSettingValue]);
  if (!groups) return [];
  const entries = asEntries(groups);
  if (entries) return [{ id, rule: entries, children: [] }];
  // A single group is only a container, so its members stand as settings of their own.
  if (groups.length === 1) return nested(groups);
  // Several groups, such as a list of rules, compare as a whole.
  return [{ id, rule: list(groups.map((g) => nested([g]).map(summary).sort().join('; '))), children: [] }];
}

type Policy = { settings: { settingInstance?: Instance }[] };

function policiesIn(json: unknown): Policy[] {
  if (Array.isArray(json)) return json.flatMap(policiesIn);
  if (json && typeof json === 'object') {
    const object = json as { settings?: unknown; value?: unknown };
    if (Array.isArray(object.settings)) return [object as Policy];
    if (Array.isArray(object.value)) return object.value.flatMap(policiesIn);
  }
  return [];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a).toLowerCase() === JSON.stringify(b).toLowerCase();

/** Merges any number of policy files into one set of requirements. */
export function readPolicies(files: { name: string; text: string }[]): { recommendations: Recommendation[]; count: number } {
  const settings = new Map<string, { rec: Recommendation; kids: Map<string, ChildRecommendation> }>();

  const addChildren = (kids: Map<string, ChildRecommendation>, found: Found[]) => {
    for (const child of found) {
      if (child.rule) {
        const existing = kids.get(child.id);
        if (!existing) kids.set(child.id, { id: child.id, rule: child.rule });
        else if (!same(existing.rule, child.rule)) existing.mixed = true;
      }
      addChildren(kids, child.children);
    }
  };

  for (const file of files) {
    let json: unknown;
    try {
      json = JSON.parse(file.text.replace(/^﻿/, ''));
    } catch {
      throw new Error(`${file.name} is not valid JSON.`);
    }
    const policies = policiesIn(json);
    // Older profile types also have a "settings" list, so look for what this can actually read.
    if (!policies.some((p) => p.settings.some((s) => s?.settingInstance))) throw new Error(`${file.name} is not a settings catalog policy export.`);

    const found = policies.flatMap((p) => p.settings).flatMap((s) => (s.settingInstance ? read(s.settingInstance) : []));
    for (const item of found) {
      const rule = item.rule && item.rule.op !== 'entries' ? item.rule : null;
      let entry = settings.get(item.id);
      if (!entry) {
        entry = { rec: { ref: null, target: { type: 'settingsCatalog', id: item.id }, rule }, kids: new Map() };
        settings.set(item.id, entry);
      } else if (rule && !same(entry.rec.rule, rule)) {
        entry.rec.mixed = true;
      }
      // Only children can hold a name/value rule, so a top-level one is stored as a child of itself.
      if (item.rule?.op === 'entries') addChildren(entry.kids, [{ ...item, children: [] }]);
      addChildren(entry.kids, item.children);
    }
  }

  const recommendations = [...settings.values()].map(({ rec, kids }) =>
    kids.size > 0 ? { ...rec, children: [...kids.values()] } : rec,
  );
  const count = recommendations.reduce((n, r) => n + (r.rule ? 1 : 0) + (r.children?.length ?? 0), 0);
  return { recommendations, count };
}

/** Windows PowerShell often writes UTF-16, so the byte order mark decides the encoding. */
export function decode(bytes: ArrayBuffer): string {
  const [first, second] = new Uint8Array(bytes);
  const encoding = first === 0xff && second === 0xfe ? 'utf-16le' : first === 0xfe && second === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}
