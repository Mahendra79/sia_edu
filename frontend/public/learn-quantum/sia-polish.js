// SIA Education: presentation fixes for upstream guide text (SIA-owned, not from upstream).
// Loaded after app.js and sia-extend.js. Upstream files stay untouched; this rewrites what
// they render, every time they render it:
//  - lesson headings that read oddly as page titles ("Measurement in observation.")
//  - the product name, shown as "SIA Script" everywhere (upstream mixes "Sia Script")
(() => {
  const HEADINGS = new Map([
    ['Entanglement in connection.', 'Quantum Entanglement'],
    ['Measurement in observation.', 'Quantum Measurement'],
    ['Quantum Gates.', 'Quantum Gates'],
    ['Single-Qubit Gates.', 'Single-Qubit Gates'],
    ['Multi-Qubit Gates.', 'Multi-Qubit Gates'],
    ['Universal Gates.', 'Universal Gates'],
    ['Gates in circuits.', 'Gates in Quantum Circuits'],
  ]);
  const PRODUCT_NAME = /\bSia[ -]Script\b/g;
  const SKIP = new Set(['CODE', 'PRE', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT']);
  const TEXT_ROOTS = ['#lesson-header', '#lesson-body', '#sidebar', '#doc-breadcrumb', '#mobile-breadcrumb', '#search-results', '.lesson-footer'];

  const normalise = (text) => text.replace(/\s+/g, ' ').trim();

  const fixHeading = () => {
    const title = document.getElementById('lesson-title');
    if (!title) return;
    // Upstream splits headings with <br>, which textContent drops ("Entanglementin connection.").
    const text = normalise(title.innerHTML.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ''));
    let replacement = HEADINGS.get(text);
    if (!replacement && text === 'Quantum Fundamentals') {
      const crumb = document.getElementById('doc-breadcrumb');
      if (crumb && /Introduction\s*$/.test(crumb.textContent)) replacement = 'What Is Quantum Computing?';
    }
    if (replacement) title.textContent = replacement;
  };

  const fixProductName = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) {
          if (SKIP.has(el.tagName)) return NodeFilter.FILTER_REJECT;
        }
        PRODUCT_NAME.lastIndex = 0;
        return PRODUCT_NAME.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) node.nodeValue = node.nodeValue.replace(PRODUCT_NAME, 'SIA Script');
    // Image alt text, tooltips and accessible labels carry the name too.
    for (const el of root.querySelectorAll('[alt], [title], [aria-label]')) {
      for (const attribute of ['alt', 'title', 'aria-label']) {
        const value = el.getAttribute(attribute);
        if (value && /Sia[ -]Script/.test(value)) el.setAttribute(attribute, value.replace(PRODUCT_NAME, 'SIA Script'));
      }
    }
  };

  const fixAll = () => {
    fixHeading();
    for (const selector of TEXT_ROOTS) {
      const root = document.querySelector(selector);
      if (root) fixProductName(root);
    }
  };

  fixAll();
  // The guide re-renders with innerHTML; only childList changes need a pass, and the fixes
  // themselves only change text values, so they never trigger another pass.
  new MutationObserver(fixAll).observe(document.body, { childList: true, subtree: true });
})();
