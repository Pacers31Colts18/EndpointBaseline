import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import type { BaselineFile, BaselineInfo } from '../src/lib/baseline.ts';
import { convertRows } from './convert.ts';
import { parseCsv } from './csv.ts';

const { values } = parseArgs({
  options: { csv: { type: 'string' }, info: { type: 'string' }, out: { type: 'string' } },
});
if (!values.csv || !values.info || !values.out) {
  throw new Error('Usage: npm run convert -- --csv <file.csv> --info <info.json> --out <baseline.json>');
}

const info = JSON.parse(readFileSync(values.info, 'utf8')) as BaselineInfo;
const rows = parseCsv(readFileSync(values.csv, 'utf8'));
const file: BaselineFile = { schemaVersion: 1, baseline: info, recommendations: convertRows(rows) };

mkdirSync(dirname(values.out), { recursive: true });
writeFileSync(values.out, `${JSON.stringify(file, null, 2)}\n`);
console.log(`${rows.length} rows -> ${file.recommendations.length} recommendations -> ${values.out}`);
