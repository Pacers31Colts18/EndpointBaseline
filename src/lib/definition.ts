import type { BaselineFile, ChildRecommendation, Recommendation, Rule, Target } from './baseline.ts';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

function text(value: unknown, where: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(`${where} must be text.`);
  return value;
}

function list(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${where} must be a list with at least one value.`);
  return value.map(String);
}

/**
 * The pack tools write rules with more operators than the site compares. Anything the site cannot compare is an
 * error, not a guess. Booleans and numbers under "equals" become text, as the site's own exports hold them.
 */
function toRule(raw: unknown, where: string): Rule {
  if (!isObject(raw)) throw new Error(`${where} has no rule.`);
  const op = raw.op;
  switch (op) {
    case 'equals': {
      const value = raw.value;
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw new Error(`${where}: equals needs a text, number or true/false value.`);
      }
      return { op, value: String(value) };
    }
    case 'atLeast':
    case 'atMost':
      if (typeof raw.value !== 'number') throw new Error(`${where}: ${op} needs a number.`);
      return { op, value: raw.value };
    case 'onlyFrom':
    case 'includes':
    case 'exactly':
      return { op, values: list(raw.values, `${where}: ${op} values`) };
    case 'matches':
      // Only shown, never run here, and the pack side is .NET: `(?-i)` is valid there and not in JavaScript.
      return { op, value: text(raw.value, `${where}: matches value`) };
    case 'exists':
      return { op };
    default:
      throw new Error(`${where}: the rule '${String(op)}' is not one the site can compare yet.`);
  }
}

function toTarget(raw: unknown, ref: string | null, where: string): Target {
  if (!isObject(raw)) throw new Error(`${where} has no target.`);
  switch (raw.type) {
    case 'settingsCatalog':
      return { type: 'settingsCatalog', id: text(raw.id, `${where}: target id`) };
    case 'deviceConfiguration':
      return {
        type: 'deviceConfiguration',
        odataType: text(raw.odataType, `${where}: target odataType`),
        property: text(raw.property, `${where}: target property`),
      };
    case 'customProfile':
      return {
        type: 'customProfile',
        payloadType: text(raw.payloadType, `${where}: target payloadType`),
        key: Array.isArray(raw.key) ? list(raw.key, `${where}: target key`) : text(raw.key, `${where}: target key`),
      };
    case 'manual':
      return { type: 'manual', category: text(raw.category, `${where}: target category`), name: text(raw.name, `${where}: target name`), ref };
    default:
      throw new Error(`${where}: the target type '${String(raw.type)}' is not one the site can show yet.`);
  }
}

const targetKey = (target: Target): string =>
  (target.type === 'settingsCatalog' ? target.id
  : target.type === 'deviceConfiguration' ? `${target.odataType}/${target.property}`
  : target.type === 'customProfile' ? `${target.payloadType}/${[target.key].flat().join('.')}`
  : `${target.category}/${target.name}`).toLowerCase();

/** Lists that must include values add up and identical rules collapse. Any other pair is an error. */
function mergeRules<T extends ChildRecommendation['rule']>(first: T, next: T, where: string): T {
  if (first.op === 'includes' && next.op === 'includes') return { ...first, values: [...new Set([...first.values, ...next.values])] };
  if (JSON.stringify(first) !== JSON.stringify(next)) throw new Error(`${where} with different rules, and the site cannot combine them.`);
  return first;
}

/** Child settings from both rows, one entry per setting id. */
function mergeChildren(first: ChildRecommendation[], next: ChildRecommendation[], refs: string, path: string): ChildRecommendation[] {
  const merged = new Map<string, ChildRecommendation>();
  for (const child of [...first, ...next]) {
    const key = child.id.toLowerCase();
    const seen = merged.get(key);
    merged.set(key, seen ? { id: seen.id, rule: mergeRules(seen.rule, child.rule, `${path}: ${refs} both set ${key}`) } : child);
  }
  return [...merged.values()];
}

/**
 * A pack scores every rule on its own, so several rows can check one setting: each needs a different member of the
 * same list, or a different child setting. The site holds one row per setting, so rows for one target become one row.
 * Anything that cannot be combined cannot be told apart from a mistake, so it is an error.
 */
function mergeSameTarget(recommendations: Recommendation[], path: string): Recommendation[] {
  const merged = new Map<string, Recommendation>();
  for (const next of recommendations) {
    const key = `${next.target.type}|${targetKey(next.target)}`;
    const first = merged.get(key);
    if (!first) {
      merged.set(key, next);
      continue;
    }
    const refs = [first.ref, next.ref].filter((r): r is string => r !== null);
    const names = refs.join(' and ') || 'two recommendations';
    const where = `${path}: ${names} both set ${targetKey(next.target)}`;
    if (!first.rule || !next.rule) throw new Error(`${where}, and the site cannot combine them.`);
    first.rule = mergeRules(first.rule, next.rule, where);
    if (first.children || next.children) first.children = mergeChildren(first.children ?? [], next.children ?? [], names, path);
    first.ref = [...new Set(refs)].join(', ') || null;
    if (first.target.type === 'manual') first.target.ref = first.ref;
  }
  return [...merged.values()];
}

/**
 * Reads a pack definition (the baseline format with a 'test' block per recommendation) as a baseline file for the
 * site. The pack-only fields (pack, policies, test, a child's name and valueName) are left out.
 */
export function fromDefinition(source: string, path: string): BaselineFile {
  let file: unknown;
  try {
    file = JSON.parse(source);
  } catch (error) {
    throw new Error(`${path} is not JSON: ${(error as Error).message}`);
  }
  if (!isObject(file) || file.schemaVersion !== 1) throw new Error(`${path} is not a schemaVersion 1 definition.`);
  const info = file.baseline;
  if (!isObject(info)) throw new Error(`${path} has no baseline.`);
  if (!Array.isArray(file.recommendations)) throw new Error(`${path} has no recommendations.`);

  const recommendations = file.recommendations.map((raw, index): Recommendation => {
    if (!isObject(raw)) throw new Error(`${path}: recommendation ${index + 1} is not an object.`);
    const ref = typeof raw.ref === 'string' ? raw.ref : null;
    const where = `${path}: recommendation ${index + 1}${ref ? ` (${ref})` : ''}`;
    const children = raw.children === undefined ? undefined : raw.children;
    if (children !== undefined && !Array.isArray(children)) throw new Error(`${where}: children must be a list.`);
    const recommendation: Recommendation = {
      ref,
      target: toTarget(raw.target, ref, where),
      rule: raw.rule === null ? null : toRule(raw.rule, where),
    };
    if (children) {
      recommendation.children = children.map((child, i): ChildRecommendation => {
        if (!isObject(child)) throw new Error(`${where}: child ${i + 1} is not an object.`);
        return { id: text(child.id, `${where}: child ${i + 1} id`), rule: toRule(child.rule, `${where}: child ${i + 1}`) };
      });
    }
    return recommendation;
  });

  return {
    schemaVersion: 1,
    baseline: {
      id: text(info.id, `${path}: baseline id`),
      name: text(info.name, `${path}: baseline name`),
      version: text(info.version, `${path}: baseline version`),
      sourceUrl: typeof info.sourceUrl === 'string' ? info.sourceUrl : null,
      license: typeof info.license === 'string' ? info.license : null,
      retrieved: typeof info.retrieved === 'string' ? info.retrieved : null,
    },
    recommendations: mergeSameTarget(recommendations, path),
  };
}
