import { operatingSystems, type IndexEntry } from '../lib/index.ts';
import { compareHref, formatUpdated } from '../lib/links.ts';

const base = import.meta.env.BASE_URL.replace(/\/$/, '');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const section = $('baselines');
const productPicker = $('product-picker');
const products = $('products');
const cards = $('cards');
const empty = $('empty');
const compare = $<HTMLAnchorElement>('compare');

let index: IndexEntry[] = [];
let system: (typeof operatingSystems)[number] | null = null;

// Text only, never HTML: names and dates come from data files.
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function fillProducts() {
  const list: readonly string[] = system!.products;
  productPicker.hidden = list.length < 2;
  products.replaceChildren(
    ...list.map((name, i) => {
      const input = element('input');
      input.type = 'radio';
      input.name = 'product';
      input.value = name;
      input.checked = i === 0;
      input.addEventListener('change', fillBaselines);
      const label = element('label');
      label.append(input, element('span', name));
      return label;
    }),
  );
  fillBaselines();
}

function fillBaselines() {
  const product = document.querySelector<HTMLInputElement>('input[name="product"]:checked')!.value;
  const entries = index.filter((e) => e.os === system!.id && e.product === product);
  empty.textContent = entries.length === 0 ? `No ${system!.name} baselines yet. You can still import your own policy on the compare page.` : '';
  cards.replaceChildren(
    ...entries.map((entry) => {
      const input = element('input');
      input.type = 'checkbox';
      input.value = entry.id;
      input.checked = true;
      input.addEventListener('change', updateCompare);
      const label = element('label');
      label.append(input, element('strong', entry.label), element('small', `Version ${entry.version}`), element('small', formatUpdated(entry.updated)));
      return label;
    }),
  );
  updateCompare();
}

function updateCompare() {
  const product = document.querySelector<HTMLInputElement>('input[name="product"]:checked')!.value;
  const ids = [...cards.querySelectorAll('input:checked')].map((box) => (box as HTMLInputElement).value);
  if (ids.length === 0) {
    compare.removeAttribute('href');
    compare.setAttribute('aria-disabled', 'true');
    compare.textContent = cards.children.length === 0 ? 'Open the comparison page' : 'Tick at least one baseline';
    if (cards.children.length === 0) {
      compare.href = compareHref(base, { os: system!.id, product, baselines: [] }).replace(/&baselines=$/, '');
      compare.removeAttribute('aria-disabled');
    }
    return;
  }
  compare.removeAttribute('aria-disabled');
  compare.href = compareHref(base, { os: system!.id, product, baselines: ids });
  compare.textContent = ids.length === 1 ? 'Compare 1 baseline' : `Compare ${ids.length} baselines`;
}

// Disabled like a button should be: no navigation while nothing is chosen.
compare.addEventListener('click', (event) => {
  if (compare.getAttribute('aria-disabled') === 'true') event.preventDefault();
});

function choose(id: string) {
  system = operatingSystems.find((s) => s.id === id) ?? null;
  if (!system) return;
  section.hidden = false;
  fillProducts();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
}

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="os"]')) {
  // click, not change: picking the already chosen OS again should scroll again.
  radio.addEventListener('click', () => choose(radio.value));
}

fetch(`${base}/data/index.json`)
  .then((response) => {
    if (!response.ok) throw new Error('Could not load the baseline list. Run "npm run data" and reload.');
    return response.json() as Promise<IndexEntry[]>;
  })
  .then((entries) => {
    index = entries;
    // An OS may have been picked before the list arrived.
    if (system) fillProducts();
  })
  .catch((error: Error) => {
    section.hidden = false;
    empty.textContent = error.message;
  });
