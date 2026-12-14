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
  /** This list, no more and no less. */
  | { op: 'exactly'; values: string[] }
  /** Nothing outside this list may be configured. */
  | { op: 'onlyFrom'; values: string[] }
  /** All of these must be configured. Extras are fine. */
  | { op: 'includes'; values: string[] }
  /** The value must match this regular expression. Compared with other rules, it always needs a person to read it. */
  | { op: 'matches'; value: string }
  /** Configured, with any value. Compared with other rules, it always needs a person to read it. */
  | { op: 'exists' };

/** A name/value list such as Hardened UNC Paths: one rule for the names, one for every entry's value. */
export interface EntriesRule {
  op: 'entries';
  keys: Rule | null;
  values: Rule | null;
}

export interface ChildRecommendation {
  id: string;
  rule: Rule | EntriesRule;
  /** The source files set this more than one way. rule holds the first. */
  mixed?: true;
}

export type Target =
  | { type: 'settingsCatalog'; id: string }
  | { type: 'deviceConfiguration'; odataType: string; property: string }
  /** A key in a custom configuration profile's payload. A list of names is a path into nested keys. */
  | { type: 'customProfile'; payloadType: string; key: string | string[] }
  /** Kept by hand for recommendations Intune cannot set. ref is the publisher's number for it. */
  | { type: 'manual'; category: string; name: string; ref: string | null };

export interface Recommendation {
  /** The publisher's own identifier. null when they publish none. */
  ref: string | null;
  target: Target;
  /** null for a group that only holds other settings. */
  rule: Rule | null;
  children?: ChildRecommendation[];
  mixed?: true;
}
