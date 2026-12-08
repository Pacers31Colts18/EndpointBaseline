/** One file per baseline version: what that baseline requires, and nothing about the settings themselves. */
export interface BaselineFile {
  schemaVersion: 1;
  baseline: BaselineInfo;
  recommendations: Recommendation[];
}

export interface BaselineInfo {
  id: string;
  name: string;
  version: string;
  /** null until someone has checked it. */
  sourceUrl: string | null;
  license: string | null;
  retrieved: string | null;
}

export type Rule =
  | { op: 'equals'; value: string }
  | { op: 'atLeast' | 'atMost'; value: number }
  /** Nothing outside this list may be configured. */
  | { op: 'onlyFrom'; values: string[] }
  /** All of these must be configured. Extras are fine. */
  | { op: 'includes'; values: string[] };

/** A name/value list such as Hardened UNC Paths: one rule for the names, one for every entry's value. */
export interface EntriesRule {
  op: 'entries';
  keys: Rule | null;
  values: Rule | null;
}

export interface ChildRecommendation {
  id: string;
  rule: Rule | EntriesRule;
}

export type Target =
  | { type: 'settingsCatalog'; id: string }
  | { type: 'deviceConfiguration'; odataType: string; property: string };

export interface Recommendation {
  /** The publisher's own identifier. null when they publish none. */
  ref: string | null;
  target: Target;
  rule: Rule;
  children?: ChildRecommendation[];
}
