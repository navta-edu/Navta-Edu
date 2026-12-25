const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
const { createPublicMcpRouter } = require('../services/publicGuideMcp');

const origin = 'https://www.navta.in';
const cardPath = '/.well-known/mcp/server-card.json';
const pages = [
  { path: '/', title: 'NAVTA', description: 'Exam practice', internal: 'ignored' },
  { path: '/about', title: 'About NAVTA', description: 'Our work' },
  { path: '/contact', title: 'Contact', description: 'Public support' },
  { path: '/terms', title: 'Terms', description: 'Site terms' },
  { path: '/privacy', title: 'Privacy', description: 'Privacy information' },
  { path: '/admin', title: 'Admin dashboard', description: 'Not public' },
  { path: '/api/content', title: 'API', description: 'Not public' },
];

async function fixture(t) {
  const app = express();
  app.use(createPublicMcpRouter({ origin, pages }));
  app.use((req, res) => res.status(404).end());
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const get = (path, options) => fetch('http://127.0.0.1:' + server.address().port + path, options);
  const post = (data, headers) => get('/mcp', {
    method: 'POST',
    headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data),
  });
  const rpc = async (method, params) => {
    const response = await post({ jsonrpc: '2.0', id: 'abc', method, params });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.id, 'abc');
    return data;
  };
  return { get, post, rpc };
}

test('public MCP discovery describes the available tool and negotiates a stateless session', async t => {
  const { get, post, rpc } = await fixture(t);
  const response = await get(cardPath, { headers: { Origin: 'https://reader.example' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.match(response.headers.get('content-type'), /^application\/json/);
  const card = await response.json();
  assert.equal(card.transport.endpoint, origin + '/mcp');
  assert.equal(card.transport.type, 'streamable-http');
  assert.equal(card.authentication.required, false);
  assert.deepEqual(Object.keys(card.capabilities), ['tools']);
  for (const version of [card.protocolVersion, '2025-06-18', 'unsupported']) {
    const { result } = await rpc('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(result.protocolVersion, version === 'unsupported' ? card.protocolVersion : version);
    assert.deepEqual(result.serverInfo, card.serverInfo);
    assert.deepEqual(result.capabilities, card.capabilities);
  }
  const notified = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(notified.status, 202);
  assert.equal(await notified.text(), '');
  assert.deepEqual((await rpc('ping')).result, {});
  const { tools } = (await rpc('tools/list')).result;
  assert.deepEqual(tools, card.tools);
  assert.equal(tools.length, 1);
  assert.equal(tools[0].annotations.readOnlyHint, true);
  const params = { name: tools[0].name, arguments: {} };
  const { result } = await rpc('tools/call', params);
  const text = result.content[0].text;
  for (const page of pages.slice(0, 5)) assert.ok(text.includes(origin + page.path));
  assert.doesNotMatch(text, /admin|api|ignored|not public/i);
  for (const bad of [{ name: 'write' }, { ...params, arguments: { url: '/api' } }, { ...params, arguments: [] }]) {
    assert.equal((await rpc('tools/call', bad)).error.code, -32602);
  }
  assert.equal((await rpc('resources/read')).error.code, -32601);
});

test('public MCP rejects invalid origins, methods and oversized or malformed requests', async t => {
  const { get, post } = await fixture(t);
  const ping = { jsonrpc: '2.0', id: 0, method: 'ping' };
  for (const source of [origin, 'https://navta.in']) {
    const response = await post(ping, { Origin: source, 'MCP-Protocol-Version': '2025-11-25' });
    assert.equal(response.headers.get('access-control-allow-origin'), source);
    assert.equal((await response.json()).id, 0);
    assert.equal((await get('/mcp', { method: 'OPTIONS', headers: { Origin: source } })).status, 204);
  }
  for (const source of ['null', 'https://navta.in.invalid', 'http://www.navta.in']) {
    assert.equal((await post(ping, { Origin: source })).status, 403);
  }
  assert.equal((await get('/mcp')).status, 405);
  assert.equal((await get(cardPath, { method: 'POST' })).status, 405);
  assert.equal((await get('/mcp/other')).status, 404);
  assert.equal((await post(ping, { 'MCP-Protocol-Version': 'invalid' })).status, 400);
  assert.equal((await post(ping, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post({ ...ping, params: { extra: 'a'.repeat(8192) } })).status, 413);
  for (const [body, code] of [['{broken', -32700], [[ping], -32600], [{ ...ping, id: null }, -32600]]) {
    const response = await post(body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, code);
  }
});
