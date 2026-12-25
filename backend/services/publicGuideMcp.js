const express = require('express');

const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const serverInfo = { name: 'navta-public-guide', title: 'NAVTA public guide', version: '1.0.0' };
const capabilities = { tools: { listChanged: false } };
const tool = {
  name: 'list_navta_public_pages',
  description: 'List NAVTA public information pages with their official URLs and brief descriptions.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};
const publicPaths = new Set(['/', '/about', '/contact', '/privacy', '/terms']);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function createPublicMcpRouter({ origin, pages }) {
  const router = express.Router();
  const endpoint = origin + '/mcp';
  const allowedOrigins = new Set([origin, origin.replace('https://www.', 'https://')]);
  // Build one immutable response from the public page definitions. Never query
  // accounts, session data, the database, or a URL supplied by the caller.
  const directory = pages.filter(page => publicPaths.has(page.path))
    .map(({ path, title, description }) => '## ' + title + '\n' + description + '\n' + origin + path)
    .join('\n\n');
  const card = {
    $schema: 'https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json',
    version: '1.0',
    protocolVersion: versions[0],
    name: serverInfo.name,
    serverInfo,
    description: tool.description,
    documentationUrl: origin + '/about',
    endpoint,
    transport: { type: 'streamable-http', endpoint },
    capabilities,
    authentication: { required: false },
    tools: [tool],
  };

  router.all('/.well-known/mcp/server-card.json', (req, res) => {
    res.set({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (!['GET', 'HEAD'].includes(req.method)) return res.set('Allow', 'GET, HEAD, OPTIONS').status(405).end();
    return res.set('Cache-Control', 'public, max-age=3600').json(card);
  });

  // Stateless Streamable HTTP. No SSE stream, cookies or server-side sessions.
  const parse = express.json({ limit: '8kb', inflate: false, strict: false });
  router.all('/mcp', (req, res) => {
    res.set('Cache-Control', 'no-store').vary('Origin');
    const source = req.get('Origin');
    if (source !== undefined && !allowedOrigins.has(source)) return res.status(403).end();
    if (source) res.set('Access-Control-Allow-Origin', source);
    if (req.method === 'OPTIONS') {
      return res.set({
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, MCP-Protocol-Version',
      }).status(204).end();
    }
    if (req.method !== 'POST') return res.set('Allow', 'POST, OPTIONS').status(405).end();
    const version = req.get('MCP-Protocol-Version');
    if (version !== undefined && !versions.includes(version)) return res.status(400).end();
    if (!req.is('application/json')) return res.status(415).end();

    parse(req, res, err => {
      const error = (id, code, message, status = 200) =>
        res.status(status).json({ jsonrpc: '2.0', id, error: { code, message } });
      if (err) {
        if (err.status === 413 || err.status === 415) return res.status(err.status).end();
        return error(null, -32700, 'Invalid JSON.', 400);
      }
      const request = req.body;
      if (!isObject(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string' ||
          (request.id !== undefined && typeof request.id !== 'string' && !Number.isSafeInteger(request.id))) {
        return error(null, -32600, 'Invalid request.', 400);
      }

      const { id, method, params = {} } = request;
      if (id === undefined) return res.status(202).end();
      if (!isObject(params)) return error(id, -32602, 'Invalid parameters.');
      const reply = result => res.json({ jsonrpc: '2.0', id, result });
      switch (method) {
        case 'initialize':
          if (typeof params.protocolVersion !== 'string') return error(id, -32602, 'Protocol version required.');
          return reply({
            protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
            serverInfo, capabilities,
          });
        case 'ping':
          return reply({});
        case 'tools/list':
          return reply({ tools: [tool] });
        case 'tools/call': {
          const { name, arguments: args = {} } = params;
          if (name !== tool.name || !isObject(args) || Object.keys(args).length !== 0) {
            return error(id, -32602, 'Choose the public directory tool with no arguments.');
          }
          return reply({ content: [{ type: 'text', text: directory }] });
        }
        default:
          return error(id, -32601, 'Method not found.');
      }
    });
  });
  return router;
}

module.exports = { createPublicMcpRouter };
