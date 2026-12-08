import type { BaselineFile, ChildRecommendation, EntriesRule, Rule, Target } from './baseline.ts';

/** compatible: the rules differ, but one configuration satisfies both. needsReview: we cannot tell, so we do not guess. */
export type Verdict = 'same' | 'compatible' | 'conflict' | 'needsReview';
export type Status = Verdict | 'onlyLeft' | 'onlyRight';

type AnyRule = Rule | EntriesRule;

export interface ComparisonRow {
  target: Target;
  /** null for the setting itself. */
  childId: string | null;
  status: Status;
  left: AnyRule | null;
  right: AnyRule | null;
}

const listOf = (values: string[]): string[] => [...new Set(values.map((v) => v.toLowerCase()))].sort();
const isSubset = (small: string[], big: string[]): boolean => small.every((v) => big.includes(v));

/** Ignores case, order and duplicates. "Only from [x]" says the same thing as "equals x". */
function normalize(rule: Rule): Rule {
  switch (rule.op) {
    case 'equals':
      return { op: 'equals', value: rule.value.toLowerCase() };
    case 'onlyFrom': {
      const values = listOf(rule.values);
      return values.length === 1 ? { op: 'equals', value: values[0]! } : { op: 'onlyFrom', values };
    }
    case 'includes':
      return { op: 'includes', values: listOf(rule.values) };
    default:
      return rule;
  }
}

const valuesOf = (rule: Rule): string[] =>
  rule.op === 'equals' ? [rule.value] : rule.op === 'onlyFrom' || rule.op === 'includes' ? rule.values : [];

/** An account can be written as a SID or a name, and we cannot match the two from text alone. */
function mixesAccountForms(a: Rule, b: Rule): boolean {
  const isSid = (v: string) => /^\*?s-1-/.test(v);
  const left = valuesOf(a);
  const right = valuesOf(b);
  return left.some(isSid) !== right.some(isSid) && [...left, ...right].some(isSid);
}

const possible = (yes: boolean): Verdict => (yes ? 'compatible' : 'conflict');

/** Both rules are normalized and not identical. Returns null when this ordering of operators is not handled. */
function judge(a: Rule, b: Rule): Verdict | null {
  if (a.op === 'equals') {
    switch (b.op) {
      case 'equals':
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
}

function leaves(file: BaselineFile): Map<string, Leaf> {
  const result = new Map<string, Leaf>();
  const add = (target: Target, childId: string | null, rule: AnyRule) => {
    const setting = target.type === 'settingsCatalog' ? target.id : `${target.odataType}/${target.property}`;
    const key = `${target.type}|${setting}|${childId ?? ''}`.toLowerCase();
    if (result.has(key)) throw new Error(`${file.baseline.id} lists '${childId ?? setting}' twice.`);
    result.set(key, { target, childId, rule });
  };
  for (const { target, rule, children } of file.recommendations) {
    add(target, null, rule);
    for (const child of children ?? ([] as ChildRecommendation[])) add(target, child.id, child.rule);
  }
  return result;
}

/** One row per setting or child setting found in either baseline. */
export function compareBaselines(left: BaselineFile, right: BaselineFile): ComparisonRow[] {
  const a = leaves(left);
  const b = leaves(right);

  return [...new Set([...a.keys(), ...b.keys()])].sort().map((key) => {
    const l = a.get(key);
    const r = b.get(key);
    const { target, childId } = (l ?? r)!;
    const status: Status = l && r ? compareRules(l.rule, r.rule) : l ? 'onlyLeft' : 'onlyRight';
    return { target, childId, status, left: l?.rule ?? null, right: r?.rule ?? null };
  });
}
