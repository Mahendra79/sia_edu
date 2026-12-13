// SIA Education: real lesson URLs for the Learn Quantum guide (SIA-owned, not from upstream).
// Loaded only by the prerendered pages under /quantum/ (scripts/prerender-learn.mjs), before
// sia-embed.js and app.js. The guide routes by URL hash; this maps each hash to its public
// path (/quantum/gates/hadamard-gate/) and back, so addresses stay clean and shareable.
(() => {
  const page = window.SIA_LEARN_PAGE;
  const routes = window.SIA_LEARN_ROUTES || [];
  if (!page) return;

  const byHash = new Map(routes.map(([hash, path, title]) => [hash, { path, title }]));
  const byPath = new Map(routes.map(([hash, path]) => [path, hash]));
  const withSlash = (pathname) => (pathname.endsWith('/') ? pathname : `${pathname}/`);

  // app.js opens the lesson named in the hash, so point it at this page's lesson
  // (unless an old-style link already names a lesson, e.g. /quantum/#gate-h).
  if (!byHash.has(window.location.hash)) {
    history.replaceState(history.state, '', window.location.pathname + window.location.search + page.hash);
  }

  const canonical = () => document.querySelector('link[rel="canonical"]');
  // Keep the canonical on the production domain even when opened on another host (onrender.com).
  let siteOrigin = null;
  const showRoute = (hash) => {
    const route = byHash.get(hash);
    if (!route) return;
    if (window.location.pathname !== route.path || window.location.hash) {
      history.replaceState(history.state, '', route.path + window.location.search);
    }
    document.title = route.title;
    const link = canonical();
    if (link) {
      siteOrigin = siteOrigin || new URL(link.href).origin;
      link.href = siteOrigin + route.path;
    }
    // The static "More in this chapter" links describe the lesson this page was loaded as.
    const links = document.querySelector('.sia-seo-links');
    if (links) links.hidden = hash !== page.hash;
  };

  // Once the guide has rendered, swap the hash for the lesson's own URL.
  window.addEventListener('DOMContentLoaded', () => {
    showRoute(window.location.hash || page.hash);

    // Standalone page (not inside /learn): give people a way back to the main site.
    const brand = document.querySelector('.brand');
    if (brand) brand.href = '/quantum/';
    const actions = document.querySelector('.header-actions');
    if (actions && !actions.querySelector('.sia-home-link')) {
      const home = document.createElement('a');
      home.className = 'sia-home-link';
      home.href = '/';
      home.textContent = 'SIA Education';
      actions.prepend(home);
    }
  });

  // The guide changes lessons by setting the hash. Let its own hashchange handler read the
  // hash first, then replace it with the clean URL.
  window.addEventListener('hashchange', () => {
    const hash = window.location.hash;
    if (byHash.has(hash)) setTimeout(() => showRoute(hash), 0);
  });

  // Back/forward between clean URLs changes no hash, so open the lesson ourselves.
  window.addEventListener('popstate', () => {
    if (window.location.hash) return;
    const hash = byPath.get(withSlash(window.location.pathname));
    if (hash && typeof window.loadRouteFromHash === 'function') {
      window.loadRouteFromHash(hash);
      showRoute(hash);
    }
  });

  // These pages use <base href="/learn-quantum/"> so the guide's relative assets load, which
  // would make "#lesson" links leave the page. Keep them in place, and open links to other
  // lessons inside the running guide instead of reloading.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target.closest && event.target.closest('a[href]');
    if (!anchor || (anchor.target && anchor.target !== '_self')) return;
    const href = anchor.getAttribute('href');
    if (href.startsWith('#')) {
      event.preventDefault();
      if (byHash.has(href)) {
        window.location.hash = href;
      } else if (href.length > 1) {
        const target = document.getElementById(decodeURIComponent(href.slice(1)));
        if (target) target.scrollIntoView({ block: 'start' });
      }
      return;
    }
    const url = new URL(anchor.href, window.location.href);
    const hash = url.origin === window.location.origin ? byPath.get(withSlash(url.pathname)) : undefined;
    if (hash) {
      event.preventDefault();
      if (byPath.get(withSlash(window.location.pathname)) === hash) return;
      window.location.hash = hash;
    }
  });
})();
