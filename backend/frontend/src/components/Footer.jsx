import React from "react";
import site from "../../../config/publicPages.json";

const Footer = () => {
  return (
    <footer
      className="
        relative
        w-full
        border-t
        border-slate-200/80
        bg-white/80
        px-5
        py-6
        backdrop-blur-xl
        transition-colors
        duration-300
        dark:border-slate-800/80
        dark:bg-slate-950/80
        sm:px-8
        lg:px-10
      "
    >
      <div
        className="
          mx-auto
          flex
          w-full
          max-w-7xl
          flex-col
          items-center
          justify-center
          gap-1
          text-center
        "
      >
        <nav aria-label="NAVTA information" className="mb-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
          {site.pages.filter(page => page.path !== '/').map(page =>
            <a className="hover:underline" key={page.path} href={page.path}>{page.label}</a>
          )}
          {site.email && <a className="break-all hover:underline" href={'mailto:' + site.email}>{site.email}</a>}
        </nav>
        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
          © 2026 Navta. All rights reserved.
        </p>
        <p className="text-xs text-slate-400 dark:text-slate-500">
          Learn. Practise. Test. Improve.
        </p>
      </div>
    </footer>
  );
};

export default Footer;
