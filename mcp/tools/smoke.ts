/** Calls a running MCP server over HTTP. Usage: node tools/smoke.ts http://localhost:8787/mcp */
export {};
const url = process.argv[2];
if (!url) throw new Error('Pass the /mcp address as the first argument.');

let nextId = 1;
async function rpc(method: string, params: unknown = {}): Promise<any> {
  const response = await fetch(url!, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status} ${body.slice(0, 300)}`);
  // The reply is either plain JSON or a single server-sent event.
  const json = body.startsWith('{') ? body : body.split('\n').find((l) => l.startsWith('data:'))?.slice(5);
  const message = JSON.parse(json ?? 'null');
  if (message?.error) throw new Error(`${method}: ${JSON.stringify(message.error)}`);
  return message.result;
}

const expected = ['list_baselines', 'list_sections', 'find_setting', 'list_settings', 'compare_baselines', 'unique_settings'];
const listed = (await rpc('tools/list')).tools.map((t: { name: string }) => t.name);
if (JSON.stringify(listed) !== JSON.stringify(expected)) throw new Error(`Unexpected tools: ${listed.join(', ')}`);
console.log('tools:', listed.join(', '));

const call = async (name: string, args: unknown) => {
  const result = await rpc('tools/call', { name, arguments: args });
  if (result.isError) throw new Error(`${name}: ${result.content[0].text}`);
  const value = JSON.parse(result.content[0].text);
  console.log(`${name}: ok`);
  return value;
};

const baselines = await call('list_baselines', {});
const windows = baselines.filter((b: { product: string }) => b.product === 'Windows 11');
await call('find_setting', { query: 'cortana' });
await call('list_sections', { baseline: windows[0].id });
await call('list_settings', { baseline: windows[0].id, limit: 5 });
const compared = await call('compare_baselines', { baseline_a: windows[0].id, baseline_b: windows[1].id, limit: 5 });
console.log('counts:', JSON.stringify(compared.counts));
await call('unique_settings', { baseline: windows[0].id, limit: 5 });
