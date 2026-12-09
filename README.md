# EndpointBaseline

A static website that compares security baselines setting by setting, and compares your own Intune policy against them. Imported files are read in the browser and are not uploaded.

The site's address will be endpointbaseline.com. It isn't live yet.

## Run it

```sh
npm install
npm run data
npm run dev
```

Needs Node.js 22.23.4 or later.

## Data

`npm run data` reads the publishers' own Intune policy JSON listed in [tools/baselines.json](tools/baselines.json), relative to your user folder (`-- --root <folder>` to change it). Baselines with no files are left out. It needs the setting catalog first:

```powershell
./tools/Export-SettingCatalog.ps1 -TenantId <your test tenant>
```

That only reads, needs `DeviceManagementConfiguration.Read.All`, and writes `data/catalog/settings.json`.

The Microsoft and ASD baselines come from policies in a tenant, matched by name (`W11_D_MSFT*`, `W11_D_ASD*`), so they reflect any changes made to those policies:

```powershell
./tools/Export-TenantBaseline.ps1 -TenantId <tenant>
```

Source and generated data (`data/`, `public/data/`) is not in git. `npm run build` copies `public/data` into `dist/`, so check what is in it before publishing.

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
