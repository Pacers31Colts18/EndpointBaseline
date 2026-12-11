import type { BaselineFile, ChildRecommendation, EntriesRule, Rule, Target } from './baseline.ts';

/** compatible: the rules differ, but one configuration satisfies both. needsReview: we cannot tell, so we do not guess. */
export type Verdict = 'same' | 'compatible' | 'conflict' | 'needsReview';
/** single: only one of the compared baselines sets it. */
export type Status = Verdict | 'single';

type AnyRule = Rule | EntriesRule;

export interface ComparisonRow {
  target: Target;
  /** null for the setting itself. */
  childId: string | null;
  status: Status;
  /** One per compared baseline, in the same order. null where that baseline does not set it. */
  rules: (AnyRule | null)[];
}

/** Well-known Windows accounts, which publishers write either as a name or as a SID. */
const wellKnownSids: Record<string, string> = {
  everyone: 's-1-1-0',
  service: 's-1-5-6',
  'authenticated users': 's-1-5-11',
  'local service': 's-1-5-19',
  'network service': 's-1-5-20',
  'local account': 's-1-5-113',
  'local account and member of administrators group': 's-1-5-114',
  administrators: 's-1-5-32-544',
  users: 's-1-5-32-545',
  guests: 's-1-5-32-546',
  'backup operators': 's-1-5-32-551',
  'remote desktop users': 's-1-5-32-555',
};

function canonical(value: string): string {
  const lower = value.toLowerCase();
  const sid = wellKnownSids[lower.replace(/^(builtin|nt authority)\\/, '')];
  return sid ?? lower.replace(/^\*(?=s-1-)/, '');
}

const listOf = (values: string[]): string[] => [...new Set(values.map(canonical))].sort();
const isSubset = (small: string[], big: string[]): boolean => small.every((v) => big.includes(v));

/** Ignores case, order and duplicates. "Only from [x]" says the same thing as "equals x". */
function normalize(rule: Rule): Rule {
  switch (rule.op) {
    case 'equals':
      return { op: 'equals', value: canonical(rule.value) };
    case 'onlyFrom': {
      const values = listOf(rule.values);
      return values.length === 1 ? { op: 'equals', value: values[0]! } : { op: 'onlyFrom', values };
    }
    case 'includes':
      return { op: 'includes', values: listOf(rule.values) };
    case 'exactly': {
      const values = listOf(rule.values);
      return values.length === 1 ? { op: 'equals', value: values[0]! } : { op: 'exactly', values };
    }
    default:
      return rule;
  }
}

const valuesOf = (rule: Rule): string[] =>
  rule.op === 'equals' ? [rule.value] : 'values' in rule ? rule.values : [];

/** A name we cannot translate, next to SIDs, might be the same account as one of them. */
function mixesAccountForms(a: Rule, b: Rule): boolean {
  const all = [...valuesOf(a), ...valuesOf(b)];
  const isSid = (v: string) => v.startsWith('s-1-');
  return all.some(isSid) && !all.every(isSid);
}

const possible = (yes: boolean): Verdict => (yes ? 'compatible' : 'conflict');

/** Both rules are normalized and not identical. Returns null when this ordering of operators is not handled. */
function judge(a: Rule, b: Rule): Verdict | null {
  if (a.op === 'exactly') {
    switch (b.op) {
      case 'equals':
      case 'exactly':
        return 'conflict';
      case 'onlyFrom':
        return possible(a.values.length > 0 && isSubset(a.values, b.values));
      case 'includes':
        return possible(isSubset(b.values, a.values));
      default:
        return 'needsReview';
    }
  }
  if (a.op === 'equals') {
    switch (b.op) {
      case 'equals':
      case 'exactly':
        return 'conflict';
      case 'onlyFrom':
        return possible(b.values.includes(a.value));
      case 'includes':
        // "equals" means exactly one value, so every required value has to be that one.
        return possible(isSubset(b.values, [a.value]));
      case 'atLeast':
      case 'atMost': {
        const number = a.value.trim() === '' ? Number.NaN : Number(a.value);
        if (!Number.isFinite(number)) return 'needsReview';
        return possible(b.op === 'atLeast' ? number >= b.value : number <= b.value);
      }
    }
  }
  if (a.op === 'onlyFrom') {
    if (b.op === 'onlyFrom') return possible(a.values.some((v) => b.values.includes(v)));
    if (b.op === 'includes') return possible(isSubset(b.values, a.values));
  }
  if (a.op === 'includes' && b.op === 'includes') return 'compatible';
  if (a.op === 'atLeast') {
    if (b.op === 'atLeast') return 'compatible';
    if (b.op === 'atMost') return possible(a.value <= b.value);
  }
  if (a.op === 'atMost' && b.op === 'atMost') return 'compatible';
  return null;
}

function compareSimple(left: Rule, right: Rule): Verdict {
  const a = normalize(left);
  const b = normalize(right);
  if (JSON.stringify(a) === JSON.stringify(b)) return 'same';
  const verdict = judge(a, b) ?? judge(b, a) ?? 'needsReview';
  return verdict === 'conflict' && mixesAccountForms(a, b) ? 'needsReview' : verdict;
}

/** A missing half of a name/value rule places no limit, so it differs from a rule without conflicting. */
function compareHalf(a: Rule | null, b: Rule | null): Verdict {
  if (a && b) return compareSimple(a, b);
  return a || b ? 'compatible' : 'same';
}

export function compareRules(left: AnyRule, right: AnyRule): Verdict {
  if (left.op !== 'entries' && right.op !== 'entries') return compareSimple(left, right);
  if (left.op !== 'entries' || right.op !== 'entries') return 'needsReview';

  const halves = [compareHalf(left.keys, right.keys), compareHalf(left.values, right.values)];
  const worstFirst: Verdict[] = ['conflict', 'needsReview', 'compatible'];
  return worstFirst.find((v) => halves.includes(v)) ?? 'same';
}

interface Leaf {
  target: Target;
  childId: string | null;
  rule: AnyRule;
  mixed: boolean;
}

function leaves(file: BaselineFile): Map<string, Leaf> {
  const result = new Map<string, Leaf>();
  const add = (target: Target, childId: string | null, rule: AnyRule, mixed = false) => {
    const setting =
      target.type === 'settingsCatalog' ? target.id
      : target.type === 'manual' ? `${target.category}/${target.name}`
      : target.type === 'customProfile' ? `${target.payloadType}/${[target.key].flat().join('.')}`
      : `${target.odataType}/${target.property}`;
    const key = `${target.type}|${setting}|${childId ?? ''}`.toLowerCase();
    if (result.has(key)) throw new Error(`${file.baseline.id} lists '${childId ?? setting}' twice.`);
    result.set(key, { target, childId, rule, mixed });
  };
  for (const { target, rule, children, mixed } of file.recommendations) {
    if (rule) add(target, null, rule, mixed);
    for (const child of children ?? ([] as ChildRecommendation[])) add(target, child.id, child.rule, child.mixed);
  }
  return result;
}

/** The worst result of any two of them. */
function judgeAll(found: Leaf[]): Status {
  if (found.some((leaf) => leaf.mixed)) return 'needsReview';
  if (found.length === 1) return 'single';
  const verdicts = found.flatMap((a, i) => found.slice(i + 1).map((b) => compareRules(a.rule, b.rule)));
  const worstFirst: Verdict[] = ['conflict', 'needsReview', 'compatible'];
  return worstFirst.find((v) => verdicts.includes(v)) ?? 'same';
}

/** One row per setting or child setting found in any of the baselines. */
export function compareBaselines(files: BaselineFile[]): ComparisonRow[] {
  const sets = files.map(leaves);

  return [...new Set(sets.flatMap((set) => [...set.keys()]))].sort().map((key) => {
    const each = sets.map((set) => set.get(key));
    const found = each.filter((leaf) => leaf !== undefined);
    const { target, childId } = found[0]!;
    return { target, childId, status: judgeAll(found), rules: each.map((leaf) => leaf?.rule ?? null) };
  });
}
