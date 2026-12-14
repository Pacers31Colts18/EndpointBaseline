/** The values ticked in one column. null is Not set. */
export type Picked = ReadonlySet<string | null>;

/** A row stays when every filtered column holds one of its ticked values. */
export function passesColumns(values: (string | null)[], picked: (Picked | undefined)[]): boolean {
  return picked.every((set, column) => !set?.size || set.has(values[column] ?? null));
}

/**
 * What a column's menu offers: the values in rows that pass every other column's filter. A column's own
 * ticks do not narrow it, and a ticked value stays listed with 0 so it can always be unticked.
 */
export function columnValues(rows: { values: (string | null)[] }[], column: number, picked: (Picked | undefined)[]) {
  const counts = new Map<string | null, number>([...(picked[column] ?? [])].map((value) => [value, 0]));
  const others = picked.map((set, i) => (i === column ? undefined : set));
  for (const row of rows.filter((r) => passesColumns(r.values, others))) {
    const value = row.values[column] ?? null;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) return a.value === null ? -1 : 1;
      return a.value.localeCompare(b.value, 'en', { numeric: true });
    });
}
