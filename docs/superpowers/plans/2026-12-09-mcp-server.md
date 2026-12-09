# EndpointBaseline MCP Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A hosted, read-only MCP server at `https://mcp.endpointbaseline.com/mcp` that answers: which baselines set a setting, what a baseline (or one section of it) contains, how two baselines differ, and which settings are unique to one baseline.

**Architecture:** Pure query functions in `mcp/src` run over a compact dataset built from the already-published `public/data` and bundled into a Cloudflare Worker, so a request needs no network calls and no large JSON parsing. The functions reuse `compareBaselines` and `toViewRows` from `src/lib`. A thin `tools.ts` layer describes the six tools, and `worker.ts` registers them with Cloudflare's MCP handler.

**Tech Stack:** TypeScript (Node type stripping, `node --test`), Cloudflare Workers + Wrangler, Cloudflare Agents SDK MCP handler (`createMcpHandler`), `@modelcontextprotocol/sdk`, `zod`.

**Spec:** `docs/superpowers/specs/2026-12-09-mcp-server-design.md`

## Global Constraints

- Read-only. No sign-in. No writes. No imported user policy.
- Only the converted `public/data` is used. Never read the root `data/` folder (raw exports) and never commit it.
- One copy of the compare logic: import from `../../src/lib`, never copy it. Values are described with the existing `describeRule` (via `toViewRows`).
- Results are paged: default 50, maximum 200 rows, `cursor` for the next page.
- Transport: Streamable HTTP at `/mcp`, hostname `mcp.endpointbaseline.com` via a Wrangler custom-domain route.
- Free plan limits to check against (Cloudflare Workers limits page): 10 ms CPU per request, 3 MB compressed script, 100,000 requests per day.
- No secrets in the repo. The first deploy is run by the user (`wrangler login`), with no API token stored anywhere.
- `main` is protected: work is on branch `mcp-server` and merged by pull request.

## Review Focus

- A baseline reference that matches more than one baseline (for example "CIS Level 1", which exists for Windows 11, Edge and macOS): error that lists the candidate ids, never a guess.
- A search that matches nothing: an empty page with `total: 0`, not an error.
- A garbage, negative or too-large `cursor`, and a `limit` of 0 or 100000: a clear error for the cursor, and the limit clamped to 1 to 200.
- A `section` that does not exist in the baseline: an error listing that baseline's real sections.
- A search containing regex characters (`(`, `*`, `[`): treated as plain text.
- Two baselines from different products compared: allowed, and every row is `onlyA` or `onlyB`.

---

## File Structure

- `mcp/package.json`, `mcp/tsconfig.json`, `mcp/wrangler.jsonc`: the Worker package.
- `mcp/tools/build-dataset.ts`: reads `public/data`, writes `mcp/src/dataset.generated.json` (git-ignored).
- `mcp/src/dataset.ts`: types, `paginate`, `resolveBaseline`, `groupRows`.
- `mcp/src/queries.ts`: the six query functions.
- `mcp/src/tools.ts`: tool names, descriptions, input shapes, and `run` wrappers.
- `mcp/src/worker.ts`: Worker entry, registers `tools` with the MCP handler.
- `mcp/tests/fixture.ts`: a small hand-built `Dataset` shared by tests.
- `mcp/tests/*.test.ts`: tests per module.
- `mcp/README.md`, root `README.md`: how to connect and how to deploy.

---

### Task 1: Package scaffold and dataset build

**Files:**
- Create: `mcp/package.json`, `mcp/tsconfig.json`, `mcp/tools/build-dataset.ts`, `mcp/tests/build-dataset.test.ts`
- Modify: `.gitignore`, `tsconfig.json` (exclude `mcp` so the site's `astro check` ignores it)

**Interfaces:**
- Produces: `mcp/src/dataset.generated.json` shaped `{ baselines: BaselineEntry[]; catalog: NameCatalog }` (types defined in Task 2), and `export function buildDataset(publicData: string): { baselines: ...; catalog: NameCatalog }` in `build-dataset.ts`.
- `package.json` scripts: `"test": "node --test \"tests/**/*.test.ts\""`, `"build:dataset": "node tools/build-dataset.ts"`, `"dev": "wrangler dev"`, `"deploy": "npm run build:dataset && wrangler deploy"`.

- [ ] **Step 1: Write the failing test** in `mcp/tests/build-dataset.test.ts` using a temp folder holding a two-baseline `index.json`, matching `baselines/*.json`, and two `catalog-*.json` files. Assert: `baselines.length === 2`; each entry has `file.recommendations`; the catalog holds only settings referenced by the baselines (parent and child ids, case-insensitive) and not an unreferenced one; every referenced setting's category chain is present in `catalog.categories`; the same setting id appearing in two OS catalogs appears once.
- [ ] **Step 2: Run** `cd mcp && node --test tests/build-dataset.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement `buildDataset(publicData: string)`** in `mcp/tools/build-dataset.ts`; the script body (guarded so importing it in tests does not run it) writes `mcp/src/dataset.generated.json` and prints its size and gzipped size. Use `node:zlib` `gzipSync` for the second number.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Add `mcp/package.json`** with dependencies `agents`, `@modelcontextprotocol/sdk`, `zod` and dev dependency `wrangler`; run `npm install` in `mcp/`. Install the versions Cloudflare's current remote-MCP guide uses (see Task 6, Step 1).
- [ ] **Step 6: Add to `.gitignore`:** `mcp/src/dataset.generated.json` and `.wrangler/`. Add `"mcp"` to `exclude` in the root `tsconfig.json`.
- [ ] **Step 7: Build the real dataset.** Run `cd mcp && npm run build:dataset`. Expected: prints dataset size and gzipped size. Record both in the commit message. If gzipped size is over 3 MB, stop and tell the user.
- [ ] **Step 8: Confirm the site is untouched.** Run `npm run build && npm test` at the repo root. Expected: 0 errors, all tests pass.
- [ ] **Step 9: Commit** `mcp/package.json`, `mcp/package-lock.json`, `mcp/tsconfig.json`, `mcp/tools`, `mcp/tests`, `.gitignore`, `tsconfig.json`.

### Task 2: Dataset helpers

**Files:**
- Create: `mcp/src/dataset.ts`, `mcp/tests/fixture.ts`, `mcp/tests/dataset.test.ts`

**Interfaces:**
- Produces (all exported from `mcp/src/dataset.ts`):
  - `interface BaselineEntry extends IndexEntry { file: BaselineFile }` (`IndexEntry` from `src/lib/index.ts`)
  - `interface Dataset { baselines: BaselineEntry[]; catalog: NameCatalog }`
  - `interface PageOpts { limit?: number; cursor?: string }`
  - `interface Page<T> { items: T[]; total: number; nextCursor: string | null }`
  - `const DEFAULT_LIMIT = 50`, `const MAX_LIMIT = 200`
  - `function paginate<T>(all: T[], opts: PageOpts): Page<T>`
  - `function resolveBaseline(d: Dataset, ref: string): BaselineEntry`
  - `interface GroupRows { entries: BaselineEntry[]; rows: ViewRow[] }` (`ViewRow` from `src/lib/view.ts`; `rows[i].values[j]` belongs to `entries[j]`)
  - `function groupRows(d: Dataset, os: string, product: string): GroupRows`, memoized per `Dataset`.
- `fixture.ts` exports `fixture: Dataset`: catalog categories `c1 "Cat1"` (no parent) and `c2 "Sub"` (parent `c1`); settings `s_a "Allow A"` and `s_b "Allow B"` in `c1`, `s_c "Setting C"` and `s_d "Setting D"` in `c2`, each with `_1` option named "Block" and `_0` named "Allow". Baselines: `fx-1` ("Fix One", windows / Windows 11): `s_a`=_1, `s_b`=_1, `s_c`=_1. `fx-2` ("Fix Two", windows / Windows 11): `s_a`=_1, `s_b`=_0, `s_d`=_1. `fx-3` ("Fix One", windows / Edge): `s_a`=_1. All `equals` rules.

- [ ] **Step 1: Write failing tests** in `dataset.test.ts`: `paginate` of 120 items with no options returns 50 items and `nextCursor === '50'`; with `{ cursor: '100' }` returns 20 and `nextCursor === null`; `{ limit: 0 }` and `{ limit: 100000 }` return 1 and 120 clamped to 200 rows respectively (assert lengths 1 and 120); cursors `'abc'`, `'-5'`, `'999'` each throw an Error whose message contains `Invalid cursor`. `resolveBaseline(fixture, 'fx-2')` returns the entry; `resolveBaseline(fixture, 'fix two windows 11')` (label plus product, case-insensitive) returns the same; `resolveBaseline(fixture, 'Fix One')` throws a message containing both `fx-1` and `fx-3`; an unknown ref throws a message containing `list_baselines`. `groupRows(fixture, 'windows', 'Windows 11')` returns `entries` ids `['fx-1','fx-2']`, a row for `s_b` whose `values` are `['Block','Allow']` and `status` is `'conflict'`; calling it twice returns the same object.
- [ ] **Step 2: Run** `cd mcp && npm test`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** the helpers. `groupRows` calls `compareBaselines(entries.map(e => e.file))` then `toViewRows(rows, d.catalog)` and caches in a `WeakMap<Dataset, Map<string, GroupRows>>`. Cursor is the string offset; valid when it is an integer from 0 to `total` (a cursor equal to `total` returns an empty page).
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit.**

### Task 3: list_baselines, list_sections, find_setting

**Files:**
- Create: `mcp/src/queries.ts`, `mcp/tests/queries.test.ts`

**Interfaces:**
- Consumes: Task 2 exports.
- Produces (exported from `mcp/src/queries.ts`):
  - `interface SettingRef { id: string; name: string; parent: string | null; section: string }`
  - `function listBaselines(d: Dataset): { id: string; label: string; version: string; os: string; product: string; settings: number }[]`, where `settings` counts rows with a non-null value for that baseline.
  - `function listSections(d: Dataset, ref: string): { section: string; settings: number }[]`, sorted by section name.
  - `function findSetting(d: Dataset, query: string, opts: PageOpts): Page<SettingRef & { baselines: { id: string; label: string; value: string }[] }>`: case-insensitive plain-text match over name, parent, section and id across every group; the `baselines` list holds only baselines that set it.

- [ ] **Step 1: Write failing tests:** `listBaselines(fixture)` has 3 entries and `fx-1.settings === 3`; `listSections(fixture, 'fx-1')` equals `[{ section: 'Cat1', settings: 2 }, { section: 'Cat1 > Sub', settings: 1 }]`; `findSetting(fixture, 'allow b', {})` has `total 1`, id `s_b`, and baselines `[{id:'fx-1',label:'Fix One',value:'Block'},{id:'fx-2',label:'Fix Two',value:'Allow'}]`; `findSetting(fixture, 'allow a', {})` lists `fx-1`, `fx-2` and `fx-3`; `findSetting(fixture, 'zzz', {})` has `total 0` and `items []`; `findSetting(fixture, '(*[', {})` has `total 0` and does not throw; an empty or one-character query throws a message containing `at least 2`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the three functions. Match with `String.prototype.includes` on lowercase text (never build a regex from input).
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 4: list_settings, compare_baselines, unique_settings

**Files:**
- Modify: `mcp/src/queries.ts`, `mcp/tests/queries.test.ts`

**Interfaces:**
- Consumes: Task 2 and Task 3 exports.
- Produces (exported from `mcp/src/queries.ts`):
  - `function listSettings(d: Dataset, ref: string, opts: PageOpts & { section?: string }): Page<SettingRef & { value: string }>`: `section` matches case-insensitively and includes subsections (`Cat1` includes `Cat1 > Sub`); an unknown section throws a message listing the baseline's sections.
  - `type Kind = 'conflict' | 'compatible' | 'needsReview' | 'onlyA' | 'onlyB' | 'same'`
  - `function compareTwo(d: Dataset, refA: string, refB: string, opts: PageOpts & { show?: 'differences' | 'same' }): { counts: Record<Kind, number>; page: Page<SettingRef & { kind: Kind; a: string | null; b: string | null }> }`: `differences` (the default) is every kind except `same`. Counts cover all rows regardless of the page.
  - `function uniqueSettings(d: Dataset, ref: string, opts: PageOpts): Page<SettingRef & { value: string }>`: settings the baseline sets that no other baseline of the same os and product sets.

- [ ] **Step 1: Write failing tests:** `listSettings(fixture,'fx-1',{})` has 3 items; with `section: 'cat1'` has 3; with `section: 'Cat1 > Sub'` has 1 (`s_c`); with `section: 'nope'` throws a message containing `Cat1 > Sub`. `compareTwo(fixture,'fx-1','fx-2',{})` has `counts` `{ conflict:1, compatible:0, needsReview:0, onlyA:1, onlyB:1, same:1 }`, and its page holds 3 items with `s_b` as `{kind:'conflict', a:'Block', b:'Allow'}`; with `show:'same'` the page holds only `s_a`. `compareTwo(fixture,'fx-1','fx-3',{})` runs and reports `onlyA` 2, `same` 1. `uniqueSettings(fixture,'fx-1',{})` returns only `s_c` (`s_a` and `s_b` are also in `fx-2`). The other baselines considered are those with the same os and product, so `uniqueSettings(fixture,'fx-3',{})` returns `s_a`: `fx-3` is alone in the Windows Edge group, even though `fx-1` also sets `s_a`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the three functions. For `compareTwo`, run `compareBaselines([a.file, b.file])` then `toViewRows`; map status `same` to `same`, `single` to `onlyA` when `values[0] !== null` else `onlyB`, and pass the other statuses through.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 5: Tool definitions

**Files:**
- Create: `mcp/src/tools.ts`, `mcp/tests/tools.test.ts`

**Interfaces:**
- Consumes: all of `queries.ts`; `zod`.
- Produces:
  - `interface ToolSpec { name: string; description: string; input: Record<string, z.ZodType>; run(d: Dataset, args: Record<string, unknown>): unknown }`
  - `const tools: ToolSpec[]` with names `list_baselines`, `list_sections`, `find_setting`, `list_settings`, `compare_baselines`, `unique_settings`.
  - Input names: `baseline` (id, or label plus product), `query`, `section`, `baseline_a`, `baseline_b`, `show`, `limit`, `cursor`.
  - `function runTool(d: Dataset, name: string, args: unknown): { text: string; isError: boolean }`: validates `args` with the tool's zod shape, runs it, returns `JSON.stringify` of the result; any thrown Error becomes `{ text: error.message, isError: true }`.

- [ ] **Step 1: Write failing tests:** `tools.map(t => t.name)` equals the six names in order; every description is non-empty and under 300 characters; `runTool(fixture,'find_setting',{query:'allow b'})` returns `isError false` and JSON whose `total` is 1; `runTool(fixture,'list_settings',{baseline:'Fix One'})` returns `isError true` with text containing `fx-1`; `runTool(fixture,'find_setting',{})` returns `isError true`; an unknown tool name returns `isError true`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** `tools` and `runTool`. Descriptions say what the tool answers in plain words and that paging uses `cursor`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 6: Worker, local run, size check

**Files:**
- Create: `mcp/src/worker.ts`, `mcp/wrangler.jsonc`, `mcp/tools/smoke.ts`

**Interfaces:**
- Consumes: `tools`, `runTool`, `mcp/src/dataset.generated.json`.
- Produces: a Worker whose `fetch` serves the MCP endpoint at `/mcp` and a plain-text 200 at `/` that says what the server is and links to https://endpointbaseline.com. Custom-domain route `mcp.endpointbaseline.com` with `custom_domain: true`.

- [ ] **Step 1: Read Cloudflare's current docs** before writing any import: https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/, https://developers.cloudflare.com/agents/model-context-protocol/protocol/transport/ and https://developers.cloudflare.com/agents/model-context-protocol/guides/migrate-to-mcp-sdk-v2/. The MCP SDK moved to v2 recently, so copy the exact import paths, the handler call and the tool-registration call from those pages (and the `zod` version they require) into a short comment at the top of `worker.ts`. Do not write these from memory.
- [ ] **Step 2: Implement `worker.ts`:** build one `McpServer` named `endpointbaseline`, register every `ToolSpec` (its `run` goes through `runTool`, returning the text content and `isError`), and export `{ fetch }` that serves `/mcp` through `createMcpHandler` and `/` as plain text.
- [ ] **Step 3: Write `wrangler.jsonc`** with `name`, today's date as `compatibility_date`, `main: "src/worker.ts"`, and `routes: [{ pattern: "mcp.endpointbaseline.com", custom_domain: true }]`.
- [ ] **Step 4: Write `tools/smoke.ts`:** posts JSON-RPC to a base URL argument: `initialize`, `tools/list`, then `tools/call` for `list_baselines`, `find_setting` (`query: "cortana"`) and `compare_baselines` (two Windows 11 baseline ids read from `list_baselines`). Exits non-zero unless `tools/list` returns the six names and each call returns non-error content. Use the exact request headers and session handling from the transport page read in Step 1.
- [ ] **Step 5: Run locally.** In one terminal `cd mcp && npm run build:dataset && npm run dev`; in another `node tools/smoke.ts http://localhost:8787/mcp`. Expected: exit code 0 and the six tool names printed.
- [ ] **Step 6: Check against the free-plan limits.** Run `npx wrangler deploy --dry-run --outdir dist-check` (VERIFY the flags with `npx wrangler deploy --help`). Expected: the output lists the upload size and gzip size; record both. If gzip is over 3 MB, or the smoke run's `compare_baselines` is slow enough to suspect the 10 ms CPU limit, stop and tell the user about the paid plan before changing anything.
- [ ] **Step 7: Commit.**

### Task 7: Docs, CI check, and handoff for the first deploy

**Files:**
- Create: `mcp/README.md`, `.github/workflows/mcp-test.yml`
- Modify: `README.md`

- [ ] **Step 1: Write `mcp/README.md`:** what the server answers (the six tools with one example question each), how to add `https://mcp.endpointbaseline.com/mcp` to a client, the sizes recorded in Task 6, and the deploy steps for the owner (`wrangler login`, then `npm run deploy` in `mcp/`). State that the data is the same public data as the site. No tokens.
- [ ] **Step 2: Add one line to the root `README.md`** linking to `mcp/README.md`.
- [ ] **Step 3: Add `.github/workflows/mcp-test.yml`:** on pull requests touching `mcp/**` or `src/lib/**` or `public/data/**`, run `npm ci` in the root and in `mcp/`, `npm run build:dataset`, then `npm test` in `mcp/`.
- [ ] **Step 4: Run** `cd mcp && npm test` and, at the root, `npm run build && npm test`. Expected: all pass, 0 errors.
- [ ] **Step 5: Commit, push the branch `mcp-server`, open a pull request.** Do not merge.
- [ ] **Step 6: Hand off to the user:** they merge, run `cd mcp && npx wrangler login` then `npm run deploy` (this creates the `mcp.endpointbaseline.com` DNS record and certificate), then give the address back. Then run `node tools/smoke.ts https://mcp.endpointbaseline.com/mcp` and report the result.

## Self-review notes

- Spec coverage: six tools (Tasks 3, 4, 5), reuse of site code (Task 2 `groupRows`), paging (Task 2), index and size limits (Tasks 1, 6), custom domain and manual first deploy (Tasks 6, 7), SDK version check (Task 6 Step 1), non-goals respected (no write, no import).
- The unique-settings rule (same os and product) is pinned by the Task 4 tests.
