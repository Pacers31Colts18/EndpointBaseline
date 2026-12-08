import type { ChildRecommendation, EntriesRule, Recommendation, Rule, Target } from '../src/lib/baseline.ts';

type Row = Record<string, string>;

const cell = (row: Row, name: string): string => (row[name] ?? '').trim();
const split = (text: string, separator: string): string[] =>
  text.split(separator).map((part) => part.trim()).filter(Boolean);

/** Turns a JLMaesterTools operator and cell into a rule. listSeparator is ';' for Expected, '|' for ChildExpected. */
function toRule(operator: string, expected: string, listSeparator: string, where: string): Rule {
  if (expected === '') throw new Error(`${where}: no expected value.`);
  switch (operator) {
    case '':
    case 'eq':
      return { op: 'equals', value: expected };
    case 'ge':
    case 'le': {
      const value = Number(expected);
      if (!Number.isFinite(value)) throw new Error(`${where}: '${operator}' needs a number, not '${expected}'.`);
      return { op: operator === 'ge' ? 'atLeast' : 'atMost', value };
    }
    case 'in':
    case 'contains':
      return { op: operator === 'in' ? 'onlyFrom' : 'includes', values: split(expected, listSeparator) };
    default:
      throw new Error(`${where}: operator '${operator}' has no equivalent in the baseline format.`);
  }
}

function toTarget(row: Row, where: string): Target {
  const id = cell(row, 'SettingDefinitionId');
  if (id.includes(';')) throw new Error(`${where}: several setting IDs in one row are not supported.`);
  if (id) return { type: 'settingsCatalog', id };

  const odataType = cell(row, 'ODataType');
  const property = cell(row, 'Property');
  if (cell(row, 'Source') === 'deviceConfiguration' && odataType && property) {
    return { type: 'deviceConfiguration', odataType, property };
  }
  throw new Error(`${where}: no SettingDefinitionId and not a deviceConfiguration property.`);
}

function toChildren(row: Row, where: string): ChildRecommendation[] {
  const ids = split(cell(row, 'ChildSettingDefinitionId'), ';');
  // Empty positions matter here: a blank operator means 'eq' for the child in that position.
  const expected = cell(row, 'ChildExpected').split(';').map((v) => v.trim());
  const operators = cell(row, 'ChildOperator').split(';').map((v) => v.trim());
  if (ids.length === 0) return [];
  if (expected.length !== ids.length) throw new Error(`${where}: child IDs and values do not pair up.`);

  return ids.map((id, i) => ({ id, rule: toRule(operators[i] ?? '', expected[i] ?? '', '|', where) }));
}

/** Flags such as 'A=1, B=1' and 'A=1,B=1' are the same value. */
function tidyFlags(rule: Rule): Rule {
  const tidy = (text: string) => text.replace(/\s*,\s*/g, ',');
  if (rule.op === 'equals') return { op: rule.op, value: tidy(rule.value) };
  if (rule.op === 'onlyFrom' || rule.op === 'includes') return { op: rule.op, values: rule.values.map(tidy) };
  return rule;
}

/** Rejoins the separate '..._key' and '..._value' children of a name/value list. */
function joinEntries(children: ChildRecommendation[]): ChildRecommendation[] {
  const joined = new Map<string, ChildRecommendation>();
  for (const child of children) {
    const match = /^(.*)_(key|value)$/.exec(child.id);
    if (!match || child.rule.op === 'entries') {
      joined.set(child.id, child);
      continue;
    }
    const [, id = '', part] = match;
    const existing = joined.get(id)?.rule;
    const rule: EntriesRule = existing?.op === 'entries' ? existing : { op: 'entries', keys: null, values: null };
    if (part === 'key') rule.keys = child.rule;
    else rule.values = tidyFlags(child.rule);
    joined.set(id, { id, rule });
  }
  return [...joined.values()];
}

/** One recommendation per setting, with the CSV's repeated parent rows folded together. */
export function convertRows(rows: Row[]): Recommendation[] {
  const bySetting = new Map<string, { target: Target; rule: Rule; children: Map<string, ChildRecommendation> }>();

  rows.forEach((row, index) => {
    const where = `Row ${index + 2} (${cell(row, 'SettingDisplayName')})`;
    const target = toTarget(row, where);
    const rule = toRule(cell(row, 'Operator'), cell(row, 'Expected'), ';', where);
    const key = target.type === 'settingsCatalog' ? target.id : `${target.odataType}/${target.property}`;

    let entry = bySetting.get(key);
    if (!entry) {
      entry = { target, rule, children: new Map() };
      bySetting.set(key, entry);
    } else if (JSON.stringify(entry.rule) !== JSON.stringify(rule)) {
      throw new Error(`${where}: this setting already has a different value on an earlier row.`);
    }

    for (const child of toChildren(row, where)) {
      if (entry.children.has(child.id)) throw new Error(`${where}: child '${child.id}' is listed twice.`);
      entry.children.set(child.id, child);
    }
  });

  return [...bySetting.values()].map(({ target, rule, children }) => ({
    // Recommendation numbers in these CSVs are our own, so they are not carried over. Neither is severity.
    ref: null,
    target,
    rule,
    ...(children.size > 0 ? { children: joinEntries([...children.values()]) } : {}),
  }));
}
