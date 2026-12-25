import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mail, ArrowRight } from 'lucide-react';
import site from '../../../config/publicPages.json';
import { publicSchema } from '../../../config/publicSchema.mjs';

function currentPage(pathname) {
  return site.pages.find(page => page.path === (pathname.replace(/\/+$/, '').toLowerCase() || '/'));
}

// Direct visits get their metadata from Express. Keep it in sync when the
// router moves between public pages or into a signed-in workspace.
export function PageMetadata() {
  const { pathname } = useLocation();
  useEffect(() => {
    const page = currentPage(pathname);
    document.title = page?.title || 'NAVTA';
    const schema = document.getElementById('navta-schema');
    if (page) {
      const script = schema || document.createElement('script');
      script.id = 'navta-schema';
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify(publicSchema(site, page));
      if (!schema) document.head.append(script);
    } else {
      schema?.remove();
    }
    const tags = [
      ['meta', { name: 'description', content: page?.description }],
      ['link', { rel: 'canonical', href: site.origin + page?.path }],
      ['link', { rel: 'alternate', type: 'text/markdown', href: site.origin + (page?.path === '/' ? '/index' : page?.path) + '.md' }]
    ];
    for (const [tag, attributes] of tags) {
      const selector = tag === 'meta' ? 'meta[name="description"]' :
        attributes.rel === 'canonical' ? 'link[rel="canonical"]' : 'link[rel="alternate"][type="text/markdown"]';
      const element = document.head.querySelector(selector);
      if (!page) {
        element?.remove();
        continue;
      }
      const target = element || document.createElement(tag);
      Object.assign(target, attributes);
      if (!element) document.head.append(target);
    }
  }, [pathname]);
  return null;
}

export default function PublicInformation() {
  const page = currentPage(useLocation().pathname);
  if (!page) return null;
  const isContact = page.path === '/contact';
  return (
    <article className="mx-auto max-w-3xl px-6 py-12 text-slate-900 sm:py-20 dark:text-white">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">{page.heading}</h1>
      <p className="mt-4 text-lg leading-8 text-slate-600 dark:text-slate-300">{page.description}</p>
      {isContact && site.email && (
        <a href={'mailto:' + site.email} className="mt-5 inline-flex max-w-full items-center gap-2 break-all font-semibold text-blue-700 underline underline-offset-4 dark:text-blue-300">
          <Mail size={19} aria-hidden="true" />{site.email}
        </a>
      )}
      <div className="mt-9 divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700">
        {page.sections.map(([heading, text]) => (
          <section key={heading} className="py-6">
            <h2 className="mb-2 text-xl font-bold">{heading}</h2>
            <p className="leading-7 text-slate-600 dark:text-slate-300">{text}</p>
          </section>
        ))}
      </div>
      <div className="mt-8 flex flex-wrap gap-6 font-semibold text-blue-700 dark:text-blue-300">
        <Link to={isContact ? '/about' : '/contact'} className="inline-flex items-center gap-1 hover:underline">
          {isContact ? 'Meet the team' : 'Contact NAVTA'} <ArrowRight size={16} aria-hidden="true" />
        </Link>
        {isContact && <Link to="/forgot-password" className="hover:underline">Reset password</Link>}
      </div>
    </article>
  );
}
