// Carries the landing-page choice to the compare page through the address,
// so the compare page can be bookmarked and shared.

export interface Selection {
  os?: string;
  product?: string;
  baselines?: string[];
}

export function compareHref(base: string, selection: Required<Selection>): string {
  const query = new URLSearchParams({ os: selection.os, product: selection.product });
  // Commas stay readable in the address; URLSearchParams would encode them.
  return `${base}/compare/?${query.toString()}&baselines=${selection.baselines.join(',')}`;
}

export function readSelection(search: string): Selection {
  const query = new URLSearchParams(search);
  const ids = (query.get('baselines') ?? '').split(',').filter(Boolean);
  return {
    os: query.get('os') ?? undefined,
    product: query.get('product') ?? undefined,
    baselines: ids.length > 0 ? ids : undefined,
  };
}

/** The compare page hides what was not chosen. An empty or unmatched choice hides nothing. */
export function hiddenFrom(available: string[], chosen: string[] | undefined): string[] {
  if (!chosen || !available.some((id) => chosen.includes(id))) return [];
  return available.filter((id) => !chosen.includes(id));
}

export function formatUpdated(updated: string | null | undefined, locale?: string): string {
  const missing = 'No date in source';
  if (!updated || !/^\d{4}-\d{2}-\d{2}$/.test(updated)) return missing;
  const date = new Date(`${updated}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== updated) return missing;
  const text = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
  return `Last updated ${text}`;
}
