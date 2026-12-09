import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareHref, formatUpdated, hiddenFrom, readSelection } from '../src/lib/links.ts';

test('compareHref puts the choice in the address with commas left readable', () => {
  const href = compareHref('', { os: 'windows', product: 'Windows 11', baselines: ['cis-win11-l1', 'dod-win11'] });
  assert.equal(href, '/compare/?os=windows&product=Windows+11&baselines=cis-win11-l1,dod-win11');
});

test('compareHref puts the site base path first', () => {
  assert.ok(compareHref('/site', { os: 'macos', product: 'macOS', baselines: ['a'] }).startsWith('/site/compare/?'));
});

test('readSelection reads os, product and baselines, dropping empty entries', () => {
  assert.deepEqual(readSelection('?os=macos&product=macOS&baselines=a,,b'), {
    os: 'macos',
    product: 'macOS',
    baselines: ['a', 'b'],
  });
});

test('readSelection reads a product written with plus signs for spaces', () => {
  assert.equal(readSelection('?product=Windows+11').product, 'Windows 11');
});

test('readSelection leaves baselines undefined when absent or empty', () => {
  assert.equal(readSelection('').baselines, undefined);
  assert.equal(readSelection('?baselines=').baselines, undefined);
  assert.equal(readSelection('?baselines=,,').baselines, undefined);
});

test('hiddenFrom hides what was not chosen', () => {
  assert.deepEqual(hiddenFrom(['a', 'b', 'c'], ['a', 'c']), ['b']);
});

test('hiddenFrom hides nothing when nothing was chosen or nothing chosen exists here', () => {
  assert.deepEqual(hiddenFrom(['a', 'b'], undefined), []);
  assert.deepEqual(hiddenFrom(['a', 'b'], ['zzz']), []);
});

test('formatUpdated shows the date in the visitor format', () => {
  assert.equal(formatUpdated('2026-06-15', 'en-US'), 'Last updated Jun 15, 2026');
});

test('formatUpdated says so when the source has no usable date', () => {
  assert.equal(formatUpdated(null), 'No date in source');
  assert.equal(formatUpdated(undefined), 'No date in source');
  assert.equal(formatUpdated('garbage'), 'No date in source');
  assert.equal(formatUpdated('2026-13-45'), 'No date in source');
});
