# Filter the compare table by column values

**Intent.** Filter each baseline column by its values, for example Not set in one baseline and Enabled in another.

**Goals.**
- Each baseline header has a filter button that opens a checklist of that column's values with counts. Not set is first.
- A menu offers only values found in rows that pass the other columns' filters and the main search. The column's own ticks do not narrow it. A ticked value stays listed with 0.
- Several values can be ticked. Within a column a row matches any of them; across columns it must satisfy every filtered column.
- The menu has a search box, scrolls, and shortens very long values.
- A filtered column says so, and Clear filters resets them all.
- The main search, the shown count and Export CSV follow the filters.
- Filters reset on operating system or product change. Unticking a baseline drops its filter.

**Non-goals.** Filtering by Match or Conflict (the legend stays a colour key). Filtering the Setting column. Saving filters in the address. Merging near-identical values such as Disable and Disabled.

**Constraints.** Imported values are untrusted, so add them as text only. State is never shown by colour alone.

**Approaches.**
- Excel-style checklist per column (chosen): allows any combination of columns and values.
- Legend buttons: quick, but cannot say "Not set here, Enabled there". Built first, then dropped.

**Left to the builder.** Menu styling and positioning.
