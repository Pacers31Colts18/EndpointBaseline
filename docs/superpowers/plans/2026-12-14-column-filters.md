# Column Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Filter each baseline column of the compare table by one or more values.

**Architecture:** Pure functions in `src/lib/filter.ts` decide which rows stay and which values a column offers. `src/scripts/app.ts` keeps the picked values per baseline id and draws one shared popover menu.

**Tech Stack:** Astro, TypeScript, the Popover API, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-14-column-filters-design.md`

## Global Constraints

- `null` means Not set. Imported text is added with `textContent` only.
- No commit or push without Joe's say-so.

## Review Focus

- A ticked value that no row has any more stays in the menu with 0, so it can be unticked.
- Filters that leave nothing show "0 settings shown" and can still be changed.
- Very long values do not stretch the menu.
- Ticking a value keeps the menu open, even when the page gets shorter.
- Importing a new policy drops the old policy's filter.

---

### Task 1: Filter rules

**Files:** Create `src/lib/filter.ts`, `tests/filter.test.ts`.

**Produces:**
- `type Picked = ReadonlySet<string | null>`
- `passesColumns(values: (string | null)[], picked: (Picked | undefined)[]): boolean`
- `columnValues(rows: { values: (string | null)[] }[], column: number, picked?: Picked): { value: string | null; count: number }[]`

- [ ] Write the failing tests, run `npm test`, see them fail.
- [ ] Implement; Not set sorts first, then text with numbers in numeric order.
- [ ] Run `npm test`, see them pass.

### Task 2: Menus

**Files:** Modify `src/scripts/app.ts`, `src/pages/compare.astro`.

**Consumes:** Task 1.

- [ ] Add the popover, the Clear filters button and a filter button per baseline header.
- [ ] Use one check for search and filters in the table and the CSV.
- [ ] Run `npm run build`, then exercise the menus in a headless browser.
