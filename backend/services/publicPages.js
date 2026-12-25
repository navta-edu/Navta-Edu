const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const site = require('../config/publicPages.json');
const { origin, pages, team, email, lastModified } = site;

// Keep this list in sync with App.jsx. Unknown paths must not receive the SPA shell.
const appRoutes = [
  '/login', '/signup', '/forgot-password', '/account-action', '/unauthorized', '/onboarding',
  '/guardian', '/guardian/settings', '/dashboard', '/mistake-notebook', '/streak', '/panic-mode',
  '/analytics', '/rewards', '/results/:resultId', '/teacher', '/external-teacher',
  '/teacher/question-paper-builder', '/educator/question-paper-builder',
  '/admin', '/admin/navta-test', '/admin/institutions', '/admin/learning-tools', '/admin/import-quality',
  '/admin/guardians', '/admin/qa', '/admin/team', '/admin/active-users', '/admin/team-chat',
  '/admin/chapter-revision', '/admin/pdf-check', '/admin/question-duplicates', '/admin/tocho',
  '/admin/pdf-question-cropper', '/admin/question-paper-builder', '/institution', '/revision',
  '/notes', '/pyqs', '/navta-test', '/assessments', '/profile', '/settings',
];

const url = page => origin + page.path;
const mdPath = page => (page.path === '/' ? '/index' : page.path) + '.md';
const esc = value => value.replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const links = pages.map(page => '[' + page.label + '](' + url(page) + ')');
const guide = '# NAVTA\n\n> ' + pages[0].description + '\n\n## Public pages\n\n' +
  pages.map((p, i) => '- ' + links[i] + ': ' + p.description).join('\n') + '\n';
const robots = [
  'User-agent: *', 'Content-Signal: search=yes, ai-train=no', 'Allow: /',
  ...new Set(['/api/', ...appRoutes.map(p => p.split('/:')[0])].map(p => 'Disallow: ' + p)),
  '', 'Sitemap: ' + origin + '/sitemap.xml', ''
].join('\n');
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  pages.map(p => '  <url><loc>' + esc(url(p)) + '</loc><lastmod>' + lastModified + '</lastmod></url>').join('\n') +
  '\n</urlset>\n';

function markdown(page) {
  return ['# ' + page.heading, page.description,
    ...page.sections.map(([heading, text]) => '## ' + heading + '\n\n' + text),
    ...(page.path === '/about' ? team.map(person => '[' + person.name + ' on LinkedIn](' + person.linkedin + ')') : []),
    ...(email ? ['[Email NAVTA](mailto:' + email + ')'] : []),
    '## NAVTA', ...links.map(link => '- ' + link), ''].join('\n\n');
}

// Runs before React mounts. The tool returns only fixed public links, even
// after navigating to a signed-in screen. It never reads a live page or store.
function publicTool(directory) {
  const name = 'list_navta_public_pages';
  const description = 'Find the official NAVTA website, About, Contact, Privacy and Terms pages.';
  const inputSchema = { type: 'object', properties: {}, additionalProperties: false };
  const execute = async () => ({ content: [{ type: 'text', text: directory }] });
  try {
    if (navigator.modelContext?.registerTool) {
      Promise.resolve(navigator.modelContext.registerTool({
        name, description, inputSchema, execute, annotations: { readOnlyHint: true }
      })).catch(() => {});
    } else if (window.toolManager?.registerTool) {
      Promise.resolve(window.toolManager.registerTool({
        name, execute, naturalLanguageProperties: { description, inputSchema }
      })).catch(() => {});
    }
  } catch { /* Experimental browser APIs must never prevent application startup. */ }
}

function render(template, page, publicSchema) {
  const head = [
    '<title>' + esc(page.title) + '</title>',
    '<meta name="description" content="' + esc(page.description) + '">',
    '<link rel="canonical" href="' + url(page) + '">',
    '<link rel="alternate" type="text/markdown" href="' + origin + mdPath(page) + '">',
    '<script id="navta-schema" type="application/ld+json">' + json(publicSchema(site, page)) + '</script>',
    '<script>(' + publicTool.toString() + ')(' + json(links.join('\n')) + ')</script>'
  ].join('\n');
  const nav = pages.map(p => '<a href="' + p.path + '">' + esc(p.label) + '</a>').join(' ');
  const html = '<div id="root"><div class="mx-auto max-w-3xl px-6 py-10">' +
    '<header><a href="/">NAVTA</a> &nbsp; <a href="/login">Log in</a> &nbsp; <a href="/signup">Sign up</a></header>' +
    '<main><h1 class="mt-8 text-3xl font-bold">' + esc(page.heading) + '</h1><p>' + esc(page.description) + '</p>' +
    page.sections.map(([title, text]) => '<h2 class="mt-6 text-xl font-bold">' + esc(title) + '</h2><p>' +
      esc(text) + '</p>').join('') +
    (page.path === '/about' ? team.map(person => '<p><a class="underline" href="' + esc(person.linkedin) +
      '">' + esc(person.name) + ' on LinkedIn</a></p>').join('') : '') +
    (page.path === '/contact' ? '<p><a class="underline" href="/forgot-password">Reset password</a></p>' : '') +
    '</main><footer class="mt-8"><nav>' + nav + '</nav>' +
    (email ? '<a href="mailto:' + esc(email) + '">' + esc(email) + '</a>' : '') + '</footer></div></div>';
  return template.replace(/<title>.*?<\/title>/is, () => head).replace('<div id="root"></div>', () => html);
}

function createPublicPagesRouter(frontendPath) {
  const router = express.Router();
  const index = path.join(frontendPath, 'index.html');
  router.get('/robots.txt', (req, res) => res.type('text/plain').send(robots));
  router.get('/sitemap.xml', (req, res) => res.type('application/xml').send(sitemap));
  router.get('/llms.txt', (req, res) => res.type('text/plain').send(guide));
  router.get('/index.html', (req, res) => res.redirect(301, '/'));

  for (const page of pages) {
    const md = markdown(page);
    const alternate = origin + mdPath(page);
    const resources = ['<' + origin + '/llms.txt>; rel="describedby"; type="text/plain"',
      '<' + alternate + '>; rel="alternate"; type="text/markdown"',
      '<' + origin + '/.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"'].join(', ');
    router.get(mdPath(page), (req, res) => res.set('Link', '<' + url(page) + '>; rel="canonical"').type('text/markdown').send(md));
    let html;
    router.get(page.path, (req, res, next) => {
      res.vary('Accept').set('Link', resources).set('Cache-Control', 'no-cache');
      if (req.accepts(['text/html', 'text/markdown']) === 'text/markdown') return res.type('text/markdown').send(md);
      if (html) return res.type('html').send(html);
      Promise.all([fs.promises.readFile(index, 'utf8'), import('../config/publicSchema.mjs')])
        .then(([template, { publicSchema }]) => {
          html = render(template, page, publicSchema);
          res.type('html').send(html);
        }).catch(next);
    });
  }
  router.use(express.static(frontendPath, { index: false, redirect: false }));
  router.get(appRoutes, (req, res) => res.set('X-Robots-Tag', 'noindex, nofollow').sendFile(index));
  router.use((req, res) => res.status(404).set('X-Robots-Tag', 'noindex').type('html').send(
    '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Page not found | NAVTA</title></head><body><main><h1>Page not found</h1>' +
    '<p>Check the link or <a href="/">return to NAVTA</a>.</p></main></body></html>'));
  return router;
}

module.exports = { createPublicPagesRouter };
