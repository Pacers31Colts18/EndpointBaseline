# EndpointBaseline landing page: design

Status: draft, waiting for approval. Written 2026-12-09.

## Why

Today the site opens straight into a large comparison table. A first-time visitor has to understand the left rail before they see anything. A landing page lets them pick an operating system, see which baselines exist and how fresh each one is, choose which to compare, and then open the comparison.

## What it does

1. **Landing page at `/`.** Logo, one line saying what the site does, and four operating system buttons: Windows, macOS, iOS, Android.
2. **Choosing an OS** scrolls the page smoothly to a baselines section (an instant jump for visitors whose system asks for reduced motion). When the OS has more than one product (Windows has Windows 11 and Edge), product buttons appear and the first is selected. Baselines are toggle buttons, all on by default. Each shows its name, its version, and "Last updated <date>". An OS with no baselines (iOS, Android) says so.
3. **Compare button** ("Compare 5 baselines") opens `/compare/` with the choice in the address: `/compare/?os=windows&product=Windows%2011&baselines=cis-win11-l1,dod-win11`. The button is disabled when nothing is selected.
4. **Comparison page at `/compare/`** is today's page, moved. It reads the address on load, so a shared or bookmarked link opens with the same baselines, and it keeps the address up to date as you change the rail. A "Choose different baselines" link goes back to the landing page.
5. The sources and "as is, no warranty" text appears on both pages from one shared component.

## Last updated dates

- Taken from the `lastModifiedDateTime` field inside the publisher's policy JSON files. A baseline made of several files shows the newest date. Both ISO dates and the older `/Date(1694...)/` form (found in DoD files) are read.
- This is when the publisher's policy file was last modified, which is not always the benchmark's release date. The page says how the date is worked out.
- Microsoft and ASD come from tenant exports, which do not keep dates. They show "No date in source". Re-exporting with dates kept is a possible later change to `tools/Export-TenantBaseline.ps1`.
- The date is stored as `updated` (YYYY-MM-DD or null) on each entry in `public/data/index.json`. It is shown in the visitor's own date format.

## Goals and non-goals

- Goals: a clear first step for new visitors, dates visible before comparing, shareable comparison links, keyboard and screen reader friendly (the toggles are real checkboxes styled as buttons), same look as the site in light and dark.
- Non-goals: no change to how comparison, highlighting, import or CSV work; no dates on the comparison table headings; no MCP change; no inventing dates.

## Approaches considered

- **Separate comparison page (chosen by you).** Shareable links, Back button works, small pages.
- One long page with the table below the buttons. Rejected: long page, no shareable links.

## Parts

- `tools/build-data.ts` and `src/lib/policy.ts`: read the newest last-modified date; `src/lib/index.ts`: `updated` on `IndexEntry`.
- `src/lib/links.ts`: build and read the comparison address (pure, tested).
- `src/pages/index.astro` (new landing) and `src/scripts/landing.ts`.
- `src/pages/compare.astro` (today's `index.astro`, moved) and `src/scripts/app.ts` (read and write the address).
- `src/components/Sources.astro`: the shared sources and disclaimer.
- `README.md`: new routes. Tests added for date reading and address building; a headless-browser check of the whole flow.

## Left to the builder (my calls)

- Exact wording, spacing, and the button styling; product buttons shown only when an OS has more than one product.
- A baseline missing from the address is treated as unticked, and unknown values in the address are ignored.

## Risks

- Pull request #4 (the MCP page) also edits `index.astro`. This branch starts from that branch, so it merges cleanly after #4.
- Anyone with the old address `/` expecting the table now sees the landing page first.
