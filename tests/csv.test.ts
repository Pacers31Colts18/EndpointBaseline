import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toCsv } from '../src/lib/csv.ts';

const body = (rows: string[][]) => toCsv(rows).slice(1);

test('starts with a byte order mark and ends each row with CRLF', () => {
  assert.equal(toCsv([['a', 'b']]), '﻿a,b\r\n');
  assert.equal(body([['a'], ['b']]), 'a\r\nb\r\n');
});

test('quotes values that hold commas, quotes or line breaks', () => {
  assert.equal(body([['a,b', 'say "hi"', 'one\ntwo']]), '"a,b","say ""hi""","one\ntwo"\r\n');
});

test('stops spreadsheet formulas but leaves plain numbers alone', () => {
  assert.equal(body([['=SUM(A1)', '+1+2', '-cmd', '@x', '-1', '900', '3.5']]), "'=SUM(A1),'+1+2,'-cmd,'@x,-1,900,3.5\r\n");
});

test('keeps empty cells empty', () => {
  assert.equal(body([['a', '', 'c']]), 'a,,c\r\n');
});
