import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTool, tools } from '../src/tools.ts';
import { fixture } from './fixture.ts';

test('offers the six tools in order', () => {
  assert.deepEqual(tools.map((t) => t.name), [
    'list_baselines',
    'list_sections',
    'find_setting',
    'list_settings',
    'compare_baselines',
    'unique_settings',
  ]);
});

test('every tool has a short description', () => {
  for (const { name, description } of tools) {
    assert.ok(description.length > 0 && description.length < 300, `${name} description length ${description.length}`);
  }
});

test('runs a tool and returns its result as JSON text', () => {
  const result = runTool(fixture, 'find_setting', { query: 'allow b' });
  assert.equal(result.isError, false);
  assert.equal(JSON.parse(result.text).total, 1);
});

test('turns a lookup error into an error result that keeps the message', () => {
  const result = runTool(fixture, 'list_settings', { baseline: 'Fix One' });
  assert.equal(result.isError, true);
  assert.match(result.text, /fx-1/);
});

test('reports a missing argument as an error result', () => {
  const result = runTool(fixture, 'find_setting', {});
  assert.equal(result.isError, true);
  assert.match(result.text, /query/);
});

test('reports an unknown tool as an error result', () => {
  assert.equal(runTool(fixture, 'nope', {}).isError, true);
});

test('compare_baselines accepts the show option and paging', () => {
  const result = runTool(fixture, 'compare_baselines', { baseline_a: 'fx-1', baseline_b: 'fx-2', show: 'same', limit: 10 });
  assert.equal(result.isError, false);
  assert.equal(JSON.parse(result.text).page.total, 1);
});
