# Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A landing page at `/` where a visitor picks an OS, scrolls smoothly to toggle-button baselines that show their last-updated date, and opens the comparison on a separate `/compare/` page.

**Architecture:** The existing comparison page moves to `/compare/` and learns to read and write its selection in the address. A new landing page reads `public/data/index.json` in the browser. Last-updated dates are read from the policy JSON when `npm run data` builds that index. Small pure functions (date reading, address building, label formatting) hold the logic and carry the tests; the pages only wire them to the DOM.

**Tech Stack:** Astro 7 static site, TypeScript, `node --test`, headless Edge for the browser check.

**Spec:** `docs/superpowers/specs/2026-12-09-landing-page-design.md`

## Global Constraints

- **Do not commit any code or data.** The owner wants to view the result locally first. Leave all changes uncommitted on branch `landing-page`; the design doc is already committed.
- Dates come only from the `lastModifiedDateTime` field inside the policy JSON files. Never invent a date: a baseline with none shows "No date in source".
- No change to comparison, highlighting, import or CSV behaviour.
- Same look as the site in light and dark; the baseline toggles are real checkboxes styled as buttons; smooth scroll is instant when the visitor prefers reduced motion.
- Dates display in the visitor's own format, computed in UTC so they never shift a day.
- Raw policy files and the root `data/` folder stay out of Git; only `public/data` is published.

## Review Focus

- An address with an unknown `os`, `product` or baseline id: ignored, the page falls back to the first OS and product with everything ticked (tested in Task 2).
- `baselines=` empty or missing: everything stays ticked (tested in Task 2).
- A policy file with a garbage or empty `lastModifiedDateTime`: ignored; if no file has a valid date the result is `null` (tested in Task 1).
- A date near midnight UTC: shown as that UTC date, not shifted by the visitor's time zone (tested in Task 2).
- iOS and Android have no baselines: the landing page says so and offers no Compare button (browser check, Task 4).
- Changing OS or product resets the toggles to all on (browser check, Task 4).

---

### Task 1: Last-updated dates in the data

**Files:**
- Modify: `src/lib/policy.ts`, `src/lib/index.ts`, `tools/build-data.ts`, `tests/policy.test.ts`
- Regenerate (uncommitted): `public/data/index.json`

**Interfaces:**
- Produces: `export function latestModified(files: { name: string; text: string }[]): string | null` in `src/lib/policy.ts`: the newest `lastModifiedDateTime` across all policies in the files, as `YYYY-MM-DD` in UTC, or `null`. Accepts ISO strings and the legacy `/Date(<milliseconds>)/` form; ignores unparseable values and files that are not valid JSON.
- Produces: `IndexEntry.updated?: string | null` in `src/lib/index.ts`.

- [ ] **Step 1: Write failing tests** in `tests/policy.test.ts` for `latestModified`: an ISO `"2026-06-15T10:30:00Z"` gives `'2026-06-15'`; `"/Date(1694131200000)/"` gives `'2023-09-08'`; two files with 2026-06-15 and 2026-10-06 give `'2026-10-06'`; a top-level array of policies and a `{ value: [...] }` wrapper are both read; `"not a date"`, `""` and a missing field give `null`; a file whose text is not JSON is skipped without throwing; `"2026-06-15T23:59:59-05:00"` gives `'2026-06-16'` (UTC).
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, `latestModified` is not exported.
- [ ] **Step 3: Implement `latestModified`** next to `policiesIn` in `src/lib/policy.ts`, reusing `policiesIn` and widening its `Policy` type with `lastModifiedDateTime?: unknown`. Add `updated?: string | null` to `IndexEntry`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: In `tools/build-data.ts`** set `updated: latestModified(usable)` on each index entry it pushes. Run `npm run data`, then `git diff --stat public/data`. Expected: only `public/data/index.json` changed, every publisher baseline has a date, `msft-win11` and `asd-win11` have `null`. Print the id and date of each entry to check them by eye.
- [ ] **Step 6: Do not commit.** Record the result in the ledger.

### Task 2: Address and label helpers

**Files:**
- Create: `src/lib/links.ts`, `tests/links.test.ts`

**Interfaces:**
- Produces (all exported from `src/lib/links.ts`):
  - `interface Selection { os?: string; product?: string; baselines?: string[] }`
  - `function compareHref(base: string, selection: { os: string; product: string; baselines: string[] }): string`: `${base}/compare/?os=…&product=…&baselines=a,b`, built with `URLSearchParams` and commas left unencoded.
  - `function readSelection(search: string): Selection`: reads `os`, `product`, `baselines` from a query string; `baselines` is split on commas with empty entries dropped, and is `undefined` when absent or empty.
  - `function hiddenFrom(available: string[], chosen: string[] | undefined): string[]`: ids in `available` that are not chosen; when `chosen` is undefined, or none of its ids are in `available`, returns `[]`.
  - `function formatUpdated(updated: string | null | undefined, locale?: string): string`: `"Last updated <date>"` with the date in `Intl` medium style for `locale` in UTC, or `"No date in source"` when null, undefined or not a valid `YYYY-MM-DD`.

- [ ] **Step 1: Write failing tests** in `tests/links.test.ts`: `compareHref('', { os: 'windows', product: 'Windows 11', baselines: ['cis-win11-l1', 'dod-win11'] })` equals `/compare/?os=windows&product=Windows+11&baselines=cis-win11-l1,dod-win11`, and with base `/site` starts `/site/compare/`; `readSelection('?os=macos&product=macOS&baselines=a,,b')` gives `{ os: 'macos', product: 'macOS', baselines: ['a', 'b'] }`; `readSelection('')` and `readSelection('?baselines=')` give `baselines: undefined`; `hiddenFrom(['a','b','c'], ['a','c'])` is `['b']`; `hiddenFrom(['a','b'], undefined)` and `hiddenFrom(['a','b'], ['zzz'])` are `[]`; `formatUpdated('2026-06-15', 'en-US')` is `Last updated Jun 15, 2026`; `formatUpdated(null)` and `formatUpdated('garbage')` are `No date in source`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** the four functions in `src/lib/links.ts`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.

### Task 3: Move the comparison to /compare/ and make it read the address

**Files:**
- Move: `src/pages/index.astro` to `src/pages/compare.astro` (use `mv`, not git, since nothing is committed)
- Create: `src/components/Sources.astro`
- Modify: `src/pages/compare.astro`, `src/scripts/app.ts`

**Interfaces:**
- Consumes: `readSelection`, `hiddenFrom` from Task 2.
- Produces: `/compare/` honours `?os=&product=&baselines=` on load and keeps the address current with `history.replaceState` whenever OS, product or a baseline tick changes. `Sources.astro` renders the existing `<footer id="about">` block (sources list and "As is, no warranty") with its own scoped styles; the footer rules are removed from `compare.astro`.

- [ ] **Step 1: Move the page** to `src/pages/compare.astro`, extract the footer into `Sources.astro` and use it. Add a "← Choose different baselines" link to the rail (above the OS fieldset) pointing at `${base}/`. Make the rail logo link to `${base}/`.
- [ ] **Step 2: Run** `npm run build`. Expected: 0 errors, and `dist/compare/index.html` exists.
- [ ] **Step 3: In `app.ts`** read `readSelection(location.search)` after the index loads. A valid `os` selects that OS radio before `fillProducts`; a valid `product` selects that product radio; `hidden` is seeded from `hiddenFrom(idsOfThatProduct, selection.baselines)`. Unknown values are ignored. After every change to OS, product or a baseline tick, call `history.replaceState(null, '', '?os=…&product=…&baselines=<ticked ids>')`.
- [ ] **Step 4: Browser check** (headless Edge against `astro preview`, script kept outside the repo): open `/compare/?os=windows&product=Windows+11&baselines=cis-win11-l1,dod-win11` and expect exactly two columns, "CIS Level 1" and "DoD STIG"; open `/compare/?os=nope&baselines=zzz` and expect the default seven Windows 11 columns; untick one baseline and expect the address to lose that id; open `/compare/` with no query and expect the same as before this change. Expected: all four hold, no script errors.

### Task 4: The landing page

**Files:**
- Create: `src/pages/index.astro`, `src/scripts/landing.ts`

**Interfaces:**
- Consumes: `operatingSystems` and `IndexEntry` from `src/lib/index.ts`; `compareHref`, `formatUpdated` from Task 2; `Sources.astro` from Task 3.
- Produces: the landing page. OS buttons (`<button>`s with `aria-pressed`) in the hero. A `#baselines-section` that the script fills and scrolls to. Product buttons only when the chosen OS has more than one product. Each baseline is `<label class="toggle"><input type="checkbox">name, version, formatUpdated(updated)</label>` styled as a button, all checked by default. A `Compare N baselines` link whose `href` comes from `compareHref` and updates as toggles change; it is hidden when the OS has no baselines and `aria-disabled` when none are ticked. The page also holds a short line saying how the date is worked out, a link to `/mcp/`, and `<Sources />`.

- [ ] **Step 1: Build the page and script.** Scroll with `scrollIntoView({ behavior })` where `behavior` is `'auto'` when `matchMedia('(prefers-reduced-motion: reduce)').matches` and `'smooth'` otherwise. Use `textContent` only, never HTML, for anything from the data. Match the site's colours, font and dark mode.
- [ ] **Step 2: Run** `npm run build`. Expected: 0 errors.
- [ ] **Step 3: Browser check** (same headless approach): open `/`; click Windows and expect the baselines section to be visible, Windows 11 and Edge product buttons, seven toggles, each showing a version and a date line, `msft-win11` and `asd-win11` showing "No date in source"; untick two and expect the Compare link text to say 5 and its `href` to list five ids; click Compare and expect `/compare/` with exactly those five columns; go back, click Edge and expect all Edge toggles on again; click iOS and expect a "no baselines yet" message and no Compare link; click macOS and expect two toggles. Take light, dark and 400px-wide screenshots and look at them. Expected: all hold, no script errors, no requests to outside sites.

### Task 5: Docs and local handoff

**Files:**
- Modify: `README.md`, `mcp/README.md` only if it names the old comparison address

- [ ] **Step 1: Update `README.md`** to describe the landing page, `/compare/` and the address parameters, and to note the date source and the Microsoft/ASD gap. Plain language, no filler.
- [ ] **Step 2: Run the full checks:** `npm test`, `npm --prefix mcp test`, `npm run build`. Expected: all pass, 0 errors.
- [ ] **Step 3: Confirm nothing was committed:** `git status -sb` shows only uncommitted changes on `landing-page`, and `git log --oneline -3` shows the design commit on top.
- [ ] **Step 4: Hand off.** Tell the owner to run `npm run dev` and open the site, send the screenshots, and list what changed. Do not commit, push or open a pull request until they say so.

## Self-review notes

- Spec coverage: landing flow (Task 4), smooth scroll and reduced motion (Task 4), dates and "No date in source" (Tasks 1, 2, 4), shareable `/compare/` links (Tasks 2, 3), shared sources text (Task 3), README (Task 5), non-goals untouched.
- Types match across tasks: `Selection`, `compareHref`, `readSelection`, `hiddenFrom`, `formatUpdated` are defined in Task 2 and used in Tasks 3 and 4; `latestModified` and `IndexEntry.updated` are defined in Task 1 and used in Tasks 1 and 4.
