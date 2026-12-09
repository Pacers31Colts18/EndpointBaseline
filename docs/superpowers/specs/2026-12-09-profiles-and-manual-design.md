# Device configuration profiles and manual settings: design

Status: draft, waiting for approval. Written 2026-12-09.

## Why

Every baseline now comes from policies in the tenant (`tools/Export-TenantBaseline.ps1`), but two kinds of recommendation do not fit that:

- The CIS iOS 26 baseline is built from Device Restrictions and Device Features profiles. These are `deviceManagement/deviceConfigurations`, not settings catalog policies, so the export finds nothing.
- Some recommendations cannot be set in Intune at all, for example the Services list in CIS Windows 11 Level 1. They never appear in any policy.

Goal: the table shows a baseline's full recommendation list, whichever way it is delivered. Anti-goal: the table says nothing about where or how a setting is configured. Manual rows look like any other row.

## What it does

### 1. Device configuration profiles

- A baseline in `tools/baselines.json` may set `"source": "deviceConfigurations"`. The default stays settings catalog. `cis-ios-l1` uses the new source.
- `Export-TenantBaseline.ps1` reads `deviceManagement/deviceConfigurations` for those baselines. It matches on `displayName` (the settings catalog endpoint calls it `name`). It writes the same `data/tenant/<id>.json`, one object per profile: `@odata.type`, `lastModifiedDateTime` and the settings properties. It leaves out identity: id, names, description, created date, version, role scope tags. Secret values are not present in these profiles; any property whose name contains `password` or `secret` is blanked as a precaution.
- `readPolicies` in `src/lib/policy.ts` accepts an object with `@odata.type` and no `settings` array. Each property becomes one recommendation with target `{ type: 'deviceConfiguration', odataType, property }` and rule `equals` with the value as text (`true`, `false`, numbers as written). A list of plain values becomes `exactly`. `null`, empty and housekeeping properties are skipped. A property holding a nested object is skipped and counted, and the build prints how many, so nothing is silently lost.
- `src/lib/view.ts` shows the property name split into words ("Passcode required"). The category stays "Device configuration profile", as today.
- Rows compare only against rows with the same profile type and property.

### 2. Manual settings

- A hand-kept file per baseline: `tools/manual/<baseline id>.json`, committed to git.

  ```json
  {
    "settings": [
      { "ref": "5.1", "category": "System Services", "name": "Bluetooth Audio Gateway Service (BTAGService)", "value": "Disabled" }
    ]
  }
  ```

  `ref` is optional (the publisher's recommendation number). `category`, `name` and `value` are required text.
- `tools/build-data.ts` merges the file into that baseline. Each entry becomes a recommendation with a new target `{ type: 'manual', category, name }` and rule `equals` with `value`. A name that also appears among the tenant settings is not merged away: it is a separate row.
- Two baselines compare on a manual row only when category and name match, ignoring case. Use the same spelling in every file.
- `src/lib/compare.ts` keys manual rows as `manual|category|name`. `src/lib/view.ts` shows `name` as the setting, `category` as the category, and `value` as the value. `ref` goes in the row's tooltip with the ID.
- `mcp/tools/build-dataset.ts` indexes a manual setting by its name, so `find_setting` and the baseline tools see it.
- A manual file with an unknown baseline id, or an entry missing a field, stops the build with a message naming the file and entry.
- The date shown for a baseline stays the newest date in the tenant export. Manual files carry none.

## Goals and non-goals

- Goals: iOS baseline from the tenant; Services (and anything else Intune cannot set) in the table; no new look; build fails loudly on a bad manual file.
- Non-goals: no label or marker on manual rows; no editing screen; no writing to the tenant; no support for nested objects in device configuration profiles; no names for profile properties beyond splitting the camelCase.

## Approaches considered

- **Manual file per baseline in the repo (chosen).** Survives re-exports, reviewable in git, one way to add a row.
- Manual entries inside `data/tenant/<id>.json`. Rejected: that folder is git-ignored and overwritten by every export.
- Manual entries as fake `deviceConfiguration` targets. Rejected: the table and MCP would describe a Services list as a profile property.

## Parts

- `src/lib/baseline.ts`: `Target` gains `{ type: 'manual'; category: string; name: string }`.
- `src/lib/policy.ts`: device configuration profile reading, plus `readManual`.
- `src/lib/compare.ts`, `src/lib/view.ts`: key and show manual rows; split property names into words.
- `tools/build-data.ts`: merge `tools/manual/<id>.json`; report skipped nested properties.
- `tools/Export-TenantBaseline.ps1`, `tools/baselines.json`: `source`.
- `mcp/tools/build-dataset.ts`: index manual rows by name.
- `README.md`: manual file format, the new source, the limits below.
- Tests: profile reading (booleans, numbers, lists, nulls, nested skipped, housekeeping dropped); manual reading and validation; compare keys; view naming; MCP dataset.

## Left to the builder (my calls)

- The exact list of housekeeping properties to skip and the camelCase splitting rules (acronyms such as "MDM" stay together).
- The wording of build messages.
- `ref` is shown only in the tooltip.

## Risks

- I have not seen your real iOS profile JSON. Device Features profiles hold nested objects (home screen layout, for example), which this skips. The build reports how many, and I will check the real export before calling it done.
- Several profile types carry the same property name. Keying on type plus property keeps them apart.
- Manual rows are only as accurate as the file you write. Typos in a name stop two baselines from lining up.
- The branch is still uncommitted and builds on `landing-page`. This work goes on the same branch.
