import type { BaselineFile } from '../lib/baseline.ts';
import type { NameCatalog } from '../lib/catalog.ts';
import { compareBaselines, type Status } from '../lib/compare.ts';
import { toCsv } from '../lib/csv.ts';
import { operatingSystems, type IndexEntry } from '../lib/index.ts';
import { compareHref, hiddenFrom, readSelection, type Selection } from '../lib/links.ts';
import { decode, readPolicies } from '../lib/policy.ts';
import { toViewRows, type ViewRow } from '../lib/view.ts';

const IMPORTED = 'imported';
const base = import.meta.env.BASE_URL.replace(/\/$/, '');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const products = $<HTMLDivElement>('products');
const chosen = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)!.value;
const baselines = $<HTMLDivElement>('baselines');
const search = $<HTMLInputElement>('search');
const exportButton = $<HTMLButtonElement>('export');

let index: IndexEntry[] = [];
/** What the table last drew, kept so Export CSV can write the same thing. */
let current: { rows: ViewRow[]; sources: { label: string; version: string }[]; name: string } | null = null;
let imported: BaselineFile | null = null;
let latest = 0;
/** Unticked baselines, remembered while you switch around. */
const hidden = new Set<string>();
const cache = new Map<string, Promise<unknown>>();

function load<T>(path: string): Promise<T> {
  let request = cache.get(path);
  if (!request) {
    request = fetch(`${base}/data/${path}`).then((response) => {
      if (!response.ok) throw new Error(`Could not load ${path}. Run "npm run data" and reload.`);
      return response.json();
    });
    cache.set(path, request);
  }
  return request as Promise<T>;
}

// Imported files are untrusted, so everything is added as text, never as HTML.
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

const describe = (id: string) => index.find((e) => e.id === id) ?? { label: 'Your policy', version: '' };

/** A label wrapping a radio button or tick box, with optional small print. */
function choice(type: 'radio' | 'checkbox', value: string, text: string, checked: boolean, detail = '') {
  const input = element('input');
  input.type = type;
  input.value = value;
  input.checked = checked;
  const label = element('label');
  label.append(input, text);
  if (detail) label.append(element('small', detail));
  return { label, input };
}

function fillProducts(preferred?: string) {
  const system = operatingSystems.find((s) => s.id === chosen('os'))!;
  const pick = preferred && (system.products as readonly string[]).includes(preferred) ? preferred : system.products[0];
  products.replaceChildren(
    ...system.products.map((name) => {
      const { label, input } = choice('radio', name, name, name === pick);
      input.name = 'product';
      input.addEventListener('change', fillBaselines);
      return label;
    }),
  );
  fillBaselines();
}

function fillBaselines() {
  const ids = index.filter((e) => e.os === chosen('os') && e.product === chosen('product')).map((e) => e.id);
  if (imported) ids.push(IMPORTED);
  baselines.replaceChildren(
    ...ids.map((id) => {
      const { label: text, version } = describe(id);
      const { label, input } = choice('checkbox', id, text, !hidden.has(id), version);
      input.addEventListener('change', () => {
        if (input.checked) hidden.delete(id);
        else hidden.add(id);
        void show();
      });
      return label;
    }),
  );
  void show();
}

async function show() {
  const request = ++latest;
  const message = $('message');
  const results = $('results');
  const boxes = [...baselines.querySelectorAll('input')];
  const ids = boxes.filter((box) => box.checked).map((box) => box.value);
  if (ids.length === 0) {
    results.hidden = true;
    exportButton.disabled = true;
    $('shown').textContent = '';
    message.textContent = boxes.length ? 'Tick at least one baseline.' : 'No baselines for this yet.';
    return;
  }
  // Keep the address in step with the choice so the page can be bookmarked or shared.
  const real = ids.filter((id) => id !== IMPORTED);
  if (real.length > 0) history.replaceState(null, '', compareHref(base, { os: chosen('os'), product: chosen('product'), baselines: real }));
  message.textContent = 'Loading...';
  try {
    const [catalog, ...files] = await Promise.all([
      load<NameCatalog>(`catalog-${chosen('os')}.json`),
      ...ids.map((id) => (id === IMPORTED ? Promise.resolve(imported!) : load<BaselineFile>(`baselines/${id}.json`))),
    ]);
    // A slower, older request must not overwrite a newer choice.
    if (request !== latest) return;
    render(toViewRows(compareBaselines(files as BaselineFile[]), catalog as NameCatalog), ids.map(describe));
    message.textContent = '';
    results.hidden = false;
  } catch (error) {
    if (request !== latest) return;
    results.hidden = true;
    exportButton.disabled = true;
    message.textContent = (error as Error).message;
  }
}

/** Colour never stands alone: each highlight also carries a mark and a spoken word. */
const highlights: Partial<Record<Status, { className: string; mark: string; word: string }>> = {
  same: { className: 'match', mark: '✓', word: 'Match: ' },
  conflict: { className: 'differs', mark: '≠', word: 'Conflict: ' },
};

function valueCell(value: string | null, status: Status) {
  if (value === null) return element('td', 'Not set', 'unset');
  const highlight = highlights[status];
  if (!highlight) return element('td', value);
  const cell = element('td', '', highlight.className);
  const mark = element('span', `${highlight.mark} `);
  mark.ariaHidden = 'true';
  cell.append(mark, element('span', highlight.word, 'hidden-text'), value);
  return cell;
}

/** The words the search box looks in, for both the table and the CSV. */
const searchText = (row: ViewRow) => `${row.name} ${row.parent ?? ''} ${row.category} ${row.id}`.toLowerCase();

function render(rows: ViewRow[], sources: { label: string; version: string }[]) {
  const columns = [{ label: 'Setting', version: '' }, ...sources];
  $('headings').replaceChildren(
    ...columns.map(({ label, version }) => {
      const th = element('th', label);
      th.scope = 'col';
      if (version) th.append(element('small', version));
      return th;
    }),
  );

  const table = document.querySelector('table')!;
  for (const body of table.querySelectorAll('tbody')) body.remove();
  const sorted = [...rows].sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id));
  current = { rows: sorted, sources, name: chosen('product') };
  exportButton.disabled = false;
  let body: HTMLTableSectionElement | null = null;
  let category = '';
  for (const row of sorted) {
    if (!body || row.category !== category) {
      category = row.category;
      body = table.createTBody();
      const heading = element('th');
      heading.append(element('span', category));
      heading.colSpan = columns.length;
      heading.scope = 'colgroup';
      const headingRow = body.insertRow();
      headingRow.className = 'category';
      headingRow.append(heading);
    }
    const tr = body.insertRow();
    tr.dataset.text = searchText(row);
    const setting = element('th');
    setting.scope = 'row';
    if (row.parent) setting.append(element('span', row.parent, 'parent'));
    const name = element('span', row.name);
    name.title = row.id;
    setting.append(name);
    tr.append(setting, ...row.values.map((value) => valueCell(value, row.status)));
  }
  apply();
}

function apply() {
  const text = search.value.trim().toLowerCase();
  let total = 0;
  for (const body of document.querySelectorAll('tbody')) {
    let visible = 0;
    for (const row of body.querySelectorAll<HTMLTableRowElement>('tr[data-text]')) {
      const match = (row.dataset.text ?? '').includes(text);
      row.hidden = !match;
      if (match) visible++;
    }
    body.hidden = visible === 0;
    total += visible;
  }
  $('shown').textContent = total === 1 ? '1 setting shown' : `${total} settings shown`;
}

$<HTMLInputElement>('import').addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement;
  const picked = [...(input.files ?? [])];
  if (picked.length === 0) return;
  // Cleared so that choosing the same file again still counts as a change.
  input.value = '';
  try {
    const files = await Promise.all(picked.map(async (f) => ({ name: f.name, text: decode(await f.arrayBuffer()) })));
    imported = {
      schemaVersion: 1,
      baseline: { id: IMPORTED, name: 'Your policy', version: '', sourceUrl: null, license: null, retrieved: null },
      recommendations: readPolicies(files).recommendations,
    };
    hidden.delete(IMPORTED);
    fillBaselines();
  } catch (error) {
    imported = null;
    fillBaselines();
    // fillBaselines starts a new comparison, so cancel it to keep this error on screen.
    latest++;
    $('results').hidden = true;
    exportButton.disabled = true;
    $('message').textContent = (error as Error).message;
    window.scrollTo(0, 0);
  }
});

const resultNames = { same: 'Match', conflict: 'Conflict' } as Partial<Record<Status, string>>;

/** Downloads the rows the search leaves showing, in the same columns as the table. */
exportButton.addEventListener('click', () => {
  if (!current) return;
  const text = search.value.trim().toLowerCase();
  const heading = ['Category', 'Setting', 'Parent setting', 'Setting ID'];
  const rows = [
    [...heading, ...current.sources.map((s) => (s.version ? `${s.label} ${s.version}` : s.label)), 'Result'],
    ...current.rows
      .filter((row) => searchText(row).includes(text))
      .map((row) => [
        row.category, row.name, row.parent ?? '', row.id,
        ...row.values.map((value) => value ?? 'Not set'),
        resultNames[row.status] ?? '',
      ]),
  ];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  link.download = `endpointbaseline-${current.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toLocaleDateString('en-CA')}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
});

for (const radio of document.querySelectorAll('input[name="os"]')) radio.addEventListener('change', () => fillProducts());
search.addEventListener('input', apply);

let wanted: Selection = {};

/** Applies the choice carried in the address: operating system, then product and which baselines stay ticked. */
function applySelection(selection: Selection) {
  wanted = selection;
  const radio = document.querySelector<HTMLInputElement>(`input[name="os"][value="${selection.os}"]`);
  if (radio) radio.checked = true;
  const available = index.filter((e) => e.os === chosen('os') && e.product === selection.product).map((e) => e.id);
  for (const id of hiddenFrom(available, selection.baselines)) hidden.add(id);
}

load<IndexEntry[]>('index.json')
  .then((entries) => {
    index = entries;
    applySelection(readSelection(location.search));
    fillProducts(wanted.product);
  })
  .catch((error: Error) => ($('message').textContent = error.message));
