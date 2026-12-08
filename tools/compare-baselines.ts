import { readFileSync } from 'node:fs';
import type { BaselineFile } from '../src/lib/baseline.ts';
import { compareBaselines, type ComparisonRow } from '../src/lib/compare.ts';

const paths = process.argv.slice(2);
if (paths.length !== 2) throw new Error('Usage: npm run compare -- <left.json> <right.json>');

const [left, right] = paths.map((path) => JSON.parse(readFileSync(path, 'utf8')) as BaselineFile) as [
  BaselineFile,
  BaselineFile,
];
const rows = compareBaselines(left, right);
const label = (file: BaselineFile) => `${file.baseline.id} ${file.baseline.version}`;

console.log(`left:  ${label(left)}\nright: ${label(right)}\n`);
for (const status of ['same', 'compatible', 'conflict', 'needsReview', 'onlyLeft', 'onlyRight']) {
  console.log(`${status.padEnd(12)} ${rows.filter((row) => row.status === status).length}`);
}

const name = ({ target, childId }: ComparisonRow) =>
  childId ?? (target.type === 'settingsCatalog' ? target.id : target.property);
for (const status of ['conflict', 'needsReview', 'compatible']) {
  for (const row of rows.filter((r) => r.status === status)) {
    console.log(`\n[${status}] ${name(row)}`);
    console.log(`  left:  ${JSON.stringify(row.left)}\n  right: ${JSON.stringify(row.right)}`);
  }
}
