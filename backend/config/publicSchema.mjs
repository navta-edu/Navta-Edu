// Use the same JSON-LD on first load and after React Router navigation.
export function publicSchema({ origin, organization, pages, profiles, email }, page) {
  const url = origin + page.path;
  const orgId = origin + '/#organization';
  const website = origin + '/#website';
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': orgId, name: organization, url: origin + '/',
      description: pages[1].description, logo: origin + '/favicon.svg.png', sameAs: profiles,
      ...(email && { email }),
      contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', url: origin + '/contact',
        ...(email && { email }) } },
    { '@type': 'WebSite', '@id': website, url: origin + '/', name: organization, publisher: { '@id': orgId } },
    { '@type': ({ '/about': 'AboutPage', '/contact': 'ContactPage' })[page.path] || 'WebPage',
      '@id': url + '#page', url: url, name: page.title, description: page.description,
      isPartOf: { '@id': website }, about: { '@id': orgId } }
  ] };
}
