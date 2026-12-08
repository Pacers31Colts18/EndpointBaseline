import type { BaselineFile } from '../lib/baseline.ts';
import type { NameCatalog } from '../lib/catalog.ts';
import { compareBaselines, type Status } from '../lib/compare.ts';
import { operatingSystems, type IndexEntry } from '../lib/index.ts';
import { decode, readPolicies } from '../lib/policy.ts';
import { toViewRows, type ViewRow } from '../lib/view.ts';

const IMPORTED = 'imported';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const os = $<HTMLSelectElement>('os');
const product = $<HTMLSelectElement>('product');
const baselines = $<HTMLDivElement>('baselines');
const search = $<HTMLInputElement>('search');

let index: IndexEntry[] = [];
let imported: BaselineFile | null = null;
let latest = 0;
/** Unticked baselines, remembered while you switch around. */
const hidden = new Set<string>();
const cache = new Map<string, Promise<unknown>>();

function load<T>(path: string): Promise<T> {
  let request = cache.get(path);
  if (!request) {
    request = fetch(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/data/${path}`).then((response) => {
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

const nameOf = (id: string) => {
  const entry = index.find((e) => e.id === id);
  return entry ? `${entry.label} ${entry.version}` : 'Your policy';
};

function fillProducts() {
  const system = operatingSystems.find((s) => s.id === os.value)!;
  product.replaceChildren(...system.products.map((p) => new Option(p, p)));
  fillBaselines();
}

function fillBaselines() {
  const ids = index.filter((e) => e.os === os.value && e.product === product.value).map((e) => e.id);
  if (imported) ids.push(IMPORTED);
  baselines.replaceChildren(
    ...ids.map((id) => {
      const box = element('input');
      box.type = 'checkbox';
      box.value = id;
      box.checked = !hidden.has(id);
      box.addEventListener('change', () => {
        if (box.checked) hidden.delete(id);
        else hidden.add(id);
        void show();
      });
      const label = element('label');
      label.append(box, ` ${nameOf(id)}`);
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
    message.textContent = boxes.length ? 'Tick at least one baseline.' : 'No baselines for this yet.';
    return;
  }
  message.textContent = 'Loading...';
  try {
    const [catalog, ...files] = await Promise.all([
      load<NameCatalog>(`catalog-${os.value}.json`),
      ...ids.map((id) => (id === IMPORTED ? Promise.resolve(imported!) : load<BaselineFile>(`baselines/${id}.json`))),
    ]);
    // A slower, older request must not overwrite a newer choice.
    if (request !== latest) return;
    render(toViewRows(compareBaselines(files as BaselineFile[]), catalog as NameCatalog), ids.map(nameOf));
    message.textContent = '';
    results.hidden = false;
  } catch (error) {
    if (request !== latest) return;
    results.hidden = true;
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

function render(rows: ViewRow[], names: string[]) {
  const columns = ['Setting', ...names];
  $('headings').replaceChildren(
    ...columns.map((text) => {
      const th = element('th', text);
      th.scope = 'col';
      return th;
    }),
  );

  const table = document.querySelector('table')!;
  for (const body of table.querySelectorAll('tbody')) body.remove();
  const sorted = [...rows].sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id));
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
    tr.dataset.text = `${row.name} ${row.parent ?? ''} ${category} ${row.id}`.toLowerCase();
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
  const picked = [...((event.target as HTMLInputElement).files ?? [])];
  if (picked.length === 0) return;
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
    $('message').textContent = (error as Error).message;
  }
});

os.addEventListener('change', fillProducts);
product.addEventListener('change', fillBaselines);
search.addEventListener('input', apply);

load<IndexEntry[]>('index.json')
  .then((entries) => {
    index = entries;
    fillProducts();
  })
  .catch((error: Error) => ($('message').textContent = error.message));
