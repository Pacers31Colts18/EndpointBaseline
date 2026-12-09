# EndpointBaseline MCP server: design

Status: draft, waiting for approval. Written 2026-12-09.

## Why

People who use Claude (or another MCP client) for Intune work should be able to ask questions about the baselines in plain language, without opening the site: which baseline sets a given setting, what a baseline contains, how two baselines differ. It uses the same public data the site already publishes, so the answers match what the site shows.

## What it does

A hosted, read-only MCP server at `https://mcp.endpointbaseline.com/mcp`. Anyone can add the URL to an MCP client. No sign-in.

| Tool | Answers |
|---|---|
| `list_baselines` | Which baselines exist, per operating system and product, with ids and versions. |
| `list_sections` | The sections (categories) of a baseline, with setting counts. |
| `find_setting` | "Which baselines set this?" Search by name or setting ID. Returns each baseline that sets it and the value it wants. |
| `list_settings` | All settings in a baseline, optionally limited to one section. Paged. |
| `compare_baselines` | Two baselines: settings with conflicting values, settings only in A, settings only in B. Paged. |
| `unique_settings` | Settings that only one baseline sets, compared with the other baselines for the same product. Paged. |

Values are written the way the site writes them ("Block", "14 or more"), using the same `describeRule` code.

## Goals

- Answer the four questions above correctly and match the site.
- One set of comparison code for the site and the server (`src/lib`), not a copy.
- Cheap to run and nothing to secure: public data in, public answers out.

## Non-goals

- No policy building, no writing anything, no user accounts.
- No importing your own policy (the site does that in the browser; a server would have to receive it).
- No raw Intune exports. Only the converted setting IDs and values that are already public.

## Constraints

- Hosting is a Cloudflare Worker (you own the domain there). Streamable HTTP, as Cloudflare's current guide for a remote server without sign-in describes.
- Cloudflare's Workers limits page lists 10 ms of CPU per request on the free plan and 3 MB compressed script size (10 MB paid). The site's Windows catalog is 8 MB, so the server cannot parse it per request. See the approach below.
- Cloudflare free plan: 100,000 requests per day.

## Approaches considered

1. **Run on your own machine (stdio).** Simplest, no hosting. Rejected by you: community members would need Node and a clone.
2. **Hosted Worker (chosen).** One URL to paste. Costs a Worker to deploy and keep running.
3. **Publish to npm.** One `npx` command, but publishing and supply-chain risk. Not chosen.

## How it is built

- New folder `mcp/` in this repo with its own `package.json` and Wrangler config. It imports `../src/lib` (compare, view, policy types) so the site and server cannot drift.
- A build step makes a compact search index from the already-published `public/data`: every baseline plus the names, options and categories of only the settings those baselines use (a few thousand, not the 16,000 in the full catalog). The Worker bundles this index, so a request needs no network calls and no large JSON parsing.
- Tools are plain functions over that index. A thin layer registers them with the MCP handler, so the logic is testable with `node --test` without Cloudflare.
- Results are capped (default 50 rows, with a `cursor` for the next page) so one question cannot return thousands of lines.
- The server is on a custom domain, `mcp.endpointbaseline.com`, set up through Wrangler's custom-domain route. Cloudflare creates the DNS record and certificate for it. It does not touch the GitHub Pages records for the main site.

## Deploy

- First deploy by you from your machine: `wrangler login` (opens a browser) then `npm run deploy` in `mcp/`. No API token is stored anywhere.
- Later, optional: a GitHub Actions deploy using a Cloudflare API token kept as a GitHub secret. Not part of this first build.

## Decisions for you

- **Subdomain:** `mcp.endpointbaseline.com` (my pick). Say if you want a different name.
- **Plan:** start on the free plan. If the index is too heavy for the 3 MB or 10 ms limits when tested, the Workers Paid plan lifts both. I'd measure first and tell you before anything costs money.

## Left to the builder (my calls)

- Exact index format and size, tool parameter names, and baseline ids accepted (id, or label plus product).
- Tests: tool functions against a small fixture; one test that the built index loads and answers each of the four questions.

## Verify before building

Cloudflare's MCP SDK moved to v2 recently (changelog dated 2026-07-27), so the exact handler API names, the compressed size limit and the CPU limit will be checked against the current docs and a real deploy before relying on them.

## Risks

- Free-plan CPU or size limits may force the paid plan or a smaller index.
- Anyone can call the endpoint. It is public data, but a flood could use up the free daily requests. Cloudflare rate limiting can be added if it happens.
