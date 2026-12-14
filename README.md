# EndpointBaseline

A static website that compares security baselines setting by setting, and compares your own Intune policy against them. Imported files are read in the browser and are not uploaded.

The site is live at https://endpointbaseline.com.

## Run it

```sh
npm install
npm run data
npm run dev
```

Needs Node.js 22.23.4 or later.

## Pages

- `/` is the landing page. Pick an operating system, choose baselines (each shows its version and when it was last updated), then open the comparison.
- `/compare/` is the comparison table. The choice is kept in the address, for example `/compare/?os=windows&product=Windows+11&baselines=cis-win11-l1,dod-win11`, so a link can be shared or bookmarked.
- `/mcp/` explains how to use the MCP server.

## Data

Every baseline comes from policies in a tenant. [tools/baselines.json](tools/baselines.json) lists each baseline with the policy name patterns behind it (for example `W11_D_MSFT*`). Export them, then build:

```powershell
./tools/Export-SettingCatalog.ps1 -TenantId <your test tenant>
./tools/Export-TenantBaseline.ps1 -TenantId <your test tenant>
npm run data
```

`Export-SettingCatalog.ps1` writes `data/catalog/settings.json`, which supplies the setting names. `Export-TenantBaseline.ps1` writes one file per baseline into `data/tenant/` (`-Id` exports only some). Both only read and need `DeviceManagementConfiguration.Read.All`. Baselines with no file are left out.

A baseline can instead come from a definition file, the JSON the Maester packs are built from. Copy the file into `definitions/` and give the baseline an entry with `"definition": "<file name>"` and no `policies`. The build reads that file alone, with no tenant export, and the entry's `version` must match the file's `baseline.version`. The site uses the entry's `id`, whatever the file's `baseline.id` says. `updated` is the file's `retrieved` date. The site compares `equals`, `atLeast`, `atMost`, `onlyFrom`, `includes`, `matches` and `exists` rules and `settingsCatalog`, `deviceConfiguration`, `customProfile` and `manual` targets; `npm run data` stops with the entry named when a definition uses anything else. A `matches` or `exists` rule is shown but never judged against different rules.

A baseline can be built from device configuration profiles (Device Restrictions, Device Features) instead of settings catalog policies by setting `"source": "deviceConfigurations"` in `tools/baselines.json`. Each profile property becomes one row, named from the property. Properties that hold nested objects are skipped, and `npm run data` says how many.

A baseline can also list `"compliancePolicies"`: name patterns for device compliance policies, such as the CIS device health checks. Only properties with a real value are kept (true, non-zero numbers, text other than `notConfigured`), because a compliance policy returns every unconfigured property as false, null or zero. Check the exported file for placeholder values this misses.

Recommendations Intune cannot set, such as Services, go in `tools/manual/<baseline id>.json`. They are committed to git and show as ordinary rows:

```json
{ "settings": [ { "ref": "5.1", "category": "System Services", "name": "Bluetooth Audio Gateway Service (BTAGService)", "value": "Disabled" } ] }
```

`ref` is optional (the publisher's number, shown in the Setting ID column). Two baselines line up on a manual row when category and name match, ignoring case, so spell them the same way.

"Last updated" is the newest `lastModifiedDateTime` among a baseline's policies. That is when the policy last changed in your tenant, not when the publisher released the benchmark.

Source and generated data (`data/`) is not in git. The converted output in `public/data` is, and `npm run build` copies it into `dist/`, so check it before publishing.

## Highlighting

- Green: every ticked baseline that sets it requires the same thing.
- Yellow: at least two of them conflict.
- Red: that baseline does not set it.
- No highlight: only one sets it, or the values differ without clearly conflicting.

## Known limitations

- Policy JSON holds exact values, so a recommendation such as "14 or more" compares as exactly 14.
- Only settings catalog policies are read. Older endpoint security, administrative template, OMA-URI and script profiles are skipped.

## MCP server

A read-only MCP server answers questions about the baselines (which baselines set a setting, what a baseline contains, how two differ). See [mcp/README.md](mcp/README.md).
