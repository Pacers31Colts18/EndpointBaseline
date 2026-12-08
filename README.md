# BaselineCompare

A static website for browsing Windows policy settings and comparing what different security baselines recommend. Early days: there is one placeholder page and no baseline data yet.

## Run it

```sh
npm install
npm run dev
```

`npm run build` type-checks and writes the site to `dist/`.

Needs Node.js 22.23.4 or later.

## Baseline data

The format is in [src/lib/baseline.ts](src/lib/baseline.ts). To convert a JLMaesterTools test CSV:

```sh
npm run convert -- --csv path/to/baseline.csv --info tools/baselines/msft-win11-26h2.json --out data/baselines/msft-win11/26H2.json
```

Severity and recommendation numbers are not carried over. `data/` is ignored by git until each publisher's reuse terms are checked.

To compare two converted baselines:

```sh
npm run compare -- data/baselines/msft-win11/26H2.json data/baselines/ncsc-win11/2025.json
```

Each setting comes out as `same`, `compatible` (different rules that one configuration satisfies), `conflict`, `needsReview` (the tool can't tell), `onlyLeft` or `onlyRight`.

## Setting catalog

Setting names and options come from Microsoft Graph. From PowerShell 7, with the `Microsoft.Graph.Authentication` module:

```powershell
./tools/Export-SettingCatalog.ps1 -TenantId <your test tenant>
```

It only reads, needs `DeviceManagementConfiguration.Read.All`, and writes `data/catalog/settings.json`.

## Compare page

With both baselines converted and the catalog exported, `npm run dev` serves the comparison at `/compare`. The page is built from `data/`, so without it you get a list of the missing files.
