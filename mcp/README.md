# EndpointBaseline MCP server

A read-only MCP server that answers questions about the baselines on https://endpointbaseline.com. It uses the same converted data as the site, so answers match what the site shows.

**Status:** not deployed yet. The address below is where it will live.

## Connect

```sh
claude mcp add --transport http endpointbaseline https://mcp.endpointbaseline.com/mcp
```

Other MCP clients that support remote (Streamable HTTP) servers take the same URL. There is no sign-in.

## What you can ask

| Tool | Example question |
|---|---|
| `list_baselines` | Which baselines are there, and for which products? |
| `list_sections` | What sections does the DoD STIG baseline for Windows 11 have? |
| `find_setting` | Which baselines set Allow Cortana Above Lock, and to what? |
| `list_settings` | List every setting in the CIS Microsoft Intune for Windows 11 Benchmark, or only the Printers section. |
| `compare_baselines` | What are the differences between the CIS Windows 11 benchmark and the DoD STIG? |
| `unique_settings` | Which settings does NCSC set that no other Windows 11 baseline does? |

A baseline can be named by its id (from `list_baselines`) or by its label plus product, such as "CIS Level 1 macOS". A label that matches more than one baseline returns an error that lists the candidate ids.

Long results are paged. Each page holds 50 rows by default, up to 200 with `limit`. Pass the `nextCursor` from one page as `cursor` to get the next.

## How it works

`npm run build:dataset` reads `public/data` (the converted baselines and the catalog names the site publishes) and writes a small index, `src/dataset.generated.json`, with only the settings the baselines use. That index is bundled into the Worker, so a request makes no network calls. The comparison code is the site's own, imported from `../src/lib`.

## Develop

```sh
npm install
npm run build:dataset
npm test
npm run dev                                   # serves http://localhost:8787/mcp
node tools/smoke.ts http://localhost:8787/mcp # calls every tool once
```

## Deploy

You need a Cloudflare account that owns endpointbaseline.com.

```sh
npx wrangler login
npm run deploy
```

The first deploy creates the `mcp.endpointbaseline.com` DNS record and certificate through the custom-domain route in `wrangler.jsonc`. It does not touch the GitHub Pages records for the main site. Check it with `node tools/smoke.ts https://mcp.endpointbaseline.com/mcp`.

## Limits

- On Cloudflare's free plan a request gets 10 ms of CPU, the script can be 3 MB compressed, and the account gets 100,000 requests a day. The bundle is about 390 KB compressed. Whether 10 ms is enough for a large comparison is checked by the live smoke test; if it is not, the Workers Paid plan lifts it.
- Only the baselines the site publishes. Your own policy can't be imported here; use the site for that.
