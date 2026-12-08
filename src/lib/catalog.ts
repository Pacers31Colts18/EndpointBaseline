/** The shape written by tools/Export-SettingCatalog.ps1. */
export interface Catalog {
  schemaVersion: 1;
  retrieved: string;
  categories: { id: string; name: string; parentId: string | null }[];
  settings: CatalogSetting[];
}

export interface CatalogSetting {
  id: string;
  name: string | null;
  description: string | null;
  type: string;
  categoryId: string | null;
  rootId: string | null;
  platform: string | null;
  options: { id: string; name: string }[];
}

/** The parts of the catalog the page needs. */
export type NamedSetting = Pick<CatalogSetting, 'id' | 'name' | 'categoryId' | 'options'>;
export interface NameCatalog {
  categories: Catalog['categories'];
  settings: NamedSetting[];
}
