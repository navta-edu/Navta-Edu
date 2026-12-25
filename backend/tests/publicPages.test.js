const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const express = require('express');
const { createPublicPagesRouter } = require('../services/publicPages');

const origin = 'https://www.navta.in';
const pages = ['/', '/about', '/contact', '/privacy', '/terms'];

test('NAVTA public pages through the Express frontend router', async t => {
  const dist = await fs.mkdtemp(path.join(os.tmpdir(), 'navta-public-pages-'));
  t.after(() => fs.rm(dist, { recursive: true, force: true }));
  const asset = '/assets/main-test.js';
  const script = 'console.log("SPA entry");';
  const html = '<!doctype html><html lang="en"><head><title>Navta - Modern Educational Platform</title>' +
    '<script type="module" crossorigin src="' + asset + '"></script></head><body><div id="root"></div></body></html>';
  await fs.mkdir(path.join(dist, 'assets'));
  await fs.writeFile(path.join(dist, 'index.html'), html);
  await fs.writeFile(path.join(dist, asset), script);

  const app = express();
  app.use(createPublicPagesRouter(dist));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function get(route, accept = '*/*', status = 200) {
    const response = await fetch(base + route, { headers: { Accept: accept }, redirect: 'manual' });
    const body = await response.text();
    assert.equal(response.status, status, route + ' with Accept ' + accept);
    return { body, headers: response.headers, type: response.headers.get('content-type') };
  }

  await t.test('raw public HTML has readable headings, canonical metadata and valid linked data', async () => {
    for (const page of pages) {
      const { body, headers, type } = await get(page);
      assert.match(type, /^text\/html/i);
      assert.match(headers.get('vary') || '', /\bAccept\b/i);
      const visible = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
      assert.equal((visible.match(/<h1\b/gi) || []).length, 1, page);
      assert.match(visible, /<h1\b[^>]*>[^<]*\w[^<]*<\/h1>/i);
      assert.match(visible, /<h2\b/i);
      assert.match(visible, /<p\b[^>]*>[^<]{30}/i);
      assert.match(body, /<title>[^<]+<\/title>/i);
      assert.match(body, /<meta\b(?=[^>]*name="description")(?=[^>]*content="[^"]+")[^>]*>/i);
      const canonical = body.match(/<link\b(?=[^>]*rel="canonical")[^>]*href="([^"]+)"/i);
      assert.equal(canonical?.[1], origin + page);
      const blocks = [...body.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
      assert.ok(blocks.length, page);
      const data = blocks.map(match => JSON.parse(match[1]));
      const graph = data.flat().flatMap(block => block['@graph'] || block);
      const org = graph.find(node => node['@type'] === 'Organization');
      assert.equal(org.contactPoint.url, origin + '/contact');
      assert.ok(org.sameAs.some(profile => profile === 'https://github.com/navta-edu'));
      assert.ok(!org.sameAs.some(profile => profile.includes('linkedin.com/in/')));
      if (org.email) assert.ok(visible.includes('mailto:' + org.email));
      if (page === '/about') assert.match(visible, /href="https:\/\/www\.linkedin\.com\/in\//);
      if (page === '/contact') assert.ok(visible.includes('href="/forgot-password"'));
      if (page === '/') {
        assert.ok(body.includes(asset), 'The React entry must still load');
        assert.match(headers.get('link') || '', /llms\.txt/);
        for (const route of pages.slice(1)) {
          assert.ok(body.includes('href="' + route + '"') || body.includes('href="' + origin + route + '"'), route);
        }
        const types = graph.flatMap(node => node['@type']);
        assert.ok(types.includes('Organization'));
        assert.ok(types.includes('WebSite'));
      }
    }
  });

  await t.test('WebMCP lists only public links through both browser APIs and tolerates unsupported browsers', async () => {
    const { body } = await get('/');
    const inline = [...body.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
      .map(match => match[1]).find(script => script.includes('registerTool'));
    assert.ok(inline, 'The tool must be available on initial page load');
    const run = (modelContext, toolManager) =>
      vm.runInNewContext(inline, { navigator: { modelContext }, window: { toolManager } }, { timeout: 1000 });
    assert.doesNotThrow(() => run());
    assert.doesNotThrow(() => run({ registerTool() { throw new Error('API unavailable'); } }));
    for (const legacy of [true, false]) {
      const tools = [];
      const registry = { registerTool(tool) { tools.push(tool); } };
      if (legacy) run(registry);
      else run(undefined, registry);
      assert.equal(tools.length, 1);
      const tool = tools[0];
      const metadata = tool.naturalLanguageProperties || tool;
      assert.ok(tool.name && metadata.description);
      assert.equal(metadata.inputSchema.additionalProperties, false);
      assert.deepEqual(Object.keys(metadata.inputSchema.properties), []);
      const answer = await tool.execute({});
      const links = [...answer.content[0].text.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
      assert.deepEqual(new Set(links), new Set(pages.map(page => origin + page)));
    }
  });

  await t.test('Markdown alternates work without replacing HTML for browser requests', async () => {
    for (const page of pages) {
      const md = await get(page, 'text/markdown');
      assert.match(md.type, /^text\/markdown/i);
      assert.match(md.headers.get('vary') || '', /\bAccept\b/i);
      assert.match(md.body, /^# \S/);
      assert.doesNotMatch(md.body, /<!doctype html|<script\b/i);
      const alias = await get((page === '/' ? '/index' : page) + '.md');
      assert.match(alias.type, /^text\/markdown/i);
      assert.equal(alias.body, md.body);
    }
    assert.match((await get('/', 'text/html, text/markdown;q=0.5')).type, /^text\/html/i);
    assert.match((await get('/', 'text/markdown;q=0, */*')).type, /^text\/html/i);
  });

  await t.test('discovery resources list only public pages and do not reflect request parameters', async () => {
    const robots = await get('/robots.txt');
    assert.match(robots.type, /^text\/plain/i);
    assert.match(robots.body, /^Content-Signal:\s*.+/mi);
    assert.match(robots.body, /^Sitemap:\s*https:\/\/www\.navta\.in\/sitemap\.xml\s*$/mi);
    const sitemap = await get('/sitemap.xml');
    assert.match(sitemap.type, /^(application|text)\/xml/i);
    const urls = [...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
    assert.deepEqual(urls.sort(), pages.map(page => origin + page).sort());
    assert.equal((sitemap.body.match(/<lastmod>\d{4}-\d\d-\d\d/g) || []).length, pages.length);
    const guide = await get('/llms.txt');
    assert.match(guide.type, /^text\/plain/i);
    assert.match(guide.body, /^# \S/);
    assert.match(guide.body, /^> \S/m);
    assert.match(guide.body, /^## \S/m);
    const links = [...guide.body.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map(match => new URL(match[1], origin));
    const listed = links.map(link => {
      assert.equal(link.origin, origin);
      return link.pathname.replace(/^\/index\.md$/, '/').replace(/\.md$/, '');
    });
    assert.deepEqual(new Set(listed), new Set(pages));
    assert.doesNotMatch((await get('/?next=private-test-marker')).body, /private-test-marker/);
  });

  await t.test('all React deep links survive reload and stay out of search results', async () => {
    const source = await fs.readFile(path.join(__dirname, '../frontend/src/App.jsx'), 'utf8');
    const routes = [...source.matchAll(/\bpath\s*=\s*["'](\/[^"']*)["']/g)].map(match => match[1]);
    assert.ok(routes.includes('/admin') && routes.includes('/results/:resultId'));
    for (const route of new Set(routes)) {
      if (pages.includes(route)) continue;
      const url = route.replace(':resultId', '0123456789abcdef01234567');
      const { type, body, headers } = await get(url);
      assert.match(type, /^text\/html/i);
      assert.ok(body.includes(asset), route);
      assert.match(headers.get('x-robots-tag') || body, /noindex/i, route);
    }
  });

  await t.test('existing files stay intact and missing URLs return HTTP 404', async () => {
    const js = await get(asset);
    assert.match(js.type, /javascript/i);
    assert.equal(js.body, script);
    for (const url of ['/missing-page', '/admin/nonexistent', '/results/one/extra', '/assets/missing.js', '/missing.md']) {
      await get(url, '*/*', 404);
    }
  });
});
