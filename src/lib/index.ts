import type { BaselineInfo } from './baseline.ts';

export const operatingSystems = [
  { id: 'windows', name: 'Windows', products: ['Windows'] },
  { id: 'macos', name: 'macOS', products: ['macOS'] },
  { id: 'ios', name: 'iOS', products: ['iOS and iPadOS'] },
  { id: 'android', name: 'Android', products: ['Android'] },
] as const;

export interface IndexEntry extends Pick<BaselineInfo, 'id' | 'version'> {
  os: string;
  product: string;
  label: string;
  /** When the newest source policy file was last modified, as YYYY-MM-DD. null when the sources carry no date. */
  updated?: string | null;
}
