// Prerenders every Learn Quantum lesson into its own static, crawlable page under public/quantum/.
//
// Why: the guide routes by URL hash (/learn#gate-h) inside an iframe, and Google ignores
// hashes, so all lessons counted as one page. Each lesson now gets a real URL with its full
// content already in the HTML, its own title, description, canonical and structured data.
// The page still loads the guide's scripts, so it stays fully interactive.
//
// Run it whenever the guide content or scripts/learn-seo.mjs changes, then commit public/quantum/:
//   npm run prerender:learn
// Needs Chrome or Edge installed (set CHROME_PATH otherwise). Not part of the Render build.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildHdqsEnginePage } from "./hdqs-engine-page.mjs";
import { launchChrome, serveDirectory } from "./lib/chrome-render.mjs";
import { fetchMainCourse } from "./lib/main-course.mjs";
import {
  BRAND,
  CHAPTERS,
  GUIDE_PUBLISHED,
  GUIDE_UPDATED,
  HDQS_ENGINE_PATH,
  HUB_PATH,
  LESSONS,
  SITE_URL,
  chapterById,
  hasHdqsNote,
} from "./learn-seo.mjs";

const frontendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(frontendDir, "public");
const guideDir = path.join(publicDir, "learn-quantum");
const outDir = path.join(publicDir, "quantum");
const dumpTextPath = process.argv.includes("--dump-text") ? process.argv[process.argv.indexOf("--dump-text") + 1] : null;

const OG_IMAGE = `${SITE_URL}/sia-logo.png`;
const ORGANIZATION = {
  "@type": "Organization",
  name: "SIA Software Innovations",
  url: SITE_URL,
  logo: OG_IMAGE,
};

const escapeHtml = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// JSON-LD lives in a <script>, so "</" must not appear literally.
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

function checkRoutes(guideRoutes) {
  const known = new Set(LESSONS.map((lesson) => lesson.hash));
  const missing = guideRoutes.filter((hash) => !known.has(hash));
  const stale = [...known].filter((hash) => !guideRoutes.includes(hash));
  const paths = LESSONS.map((lesson) => lesson.path);
  const duplicatePaths = paths.filter((p, i) => paths.indexOf(p) !== i);
  if (missing.length || stale.length || duplicatePaths.length) {
    throw new Error(
      [
        missing.length && `Guide lessons with no SEO entry in learn-seo.mjs: ${missing.join(", ")}`,
        stale.length && `SEO entries for lessons the guide no longer has: ${stale.join(", ")}`,
        duplicatePaths.length && `Duplicate paths: ${duplicatePaths.join(", ")}`,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
}

// Points in-guide hash links at the real lesson URLs, so crawlers can follow them.
function linkRoutes(html, pathByHash) {
  return html.replace(/href="(#[a-z0-9-]+)"/gi, (match, hash) => (pathByHash.has(hash) ? `href="${pathByHash.get(hash)}"` : match));
}

function replaceElement(html, openTag, closeTag, replacement) {
  const start = html.indexOf(openTag);
  const end = html.indexOf(closeTag, start);
  if (start < 0 || end < 0) throw new Error(`Template is missing ${openTag}`);
  return html.slice(0, start) + replacement + html.slice(end + closeTag.length);
}

function lessonHead(lesson, position) {
  const chapter = chapterById[lesson.chapter];
  const url = `${SITE_URL}${lesson.path}`;
  const fullTitle = `${lesson.title} | ${BRAND}`.length <= 70 ? `${lesson.title} | ${BRAND}` : lesson.title;
  const article = {
    "@context": "https://schema.org",
    "@type": ["Article", "LearningResource"],
    headline: lesson.title,
    description: lesson.description,
    url,
    mainEntityOfPage: url,
    inLanguage: "en",
    image: OG_IMAGE,
    datePublished: GUIDE_PUBLISHED,
    dateModified: GUIDE_UPDATED,
    author: ORGANIZATION,
    publisher: ORGANIZATION,
    learningResourceType: "Lesson",
    educationalLevel: "Beginner to intermediate",
    isAccessibleForFree: true,
    about: chapter.name,
    isPartOf: { "@type": "Course", name: "Learn Quantum: Quantum Computing Guide", url: `${SITE_URL}${HUB_PATH}`, provider: ORGANIZATION },
    position,
  };
  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Learn Quantum", item: `${SITE_URL}${HUB_PATH}` },
      { "@type": "ListItem", position: 2, name: chapter.name, item: `${SITE_URL}${HUB_PATH}#${chapter.id}` },
      { "@type": "ListItem", position: 3, name: lesson.title, item: url },
    ],
  };
  return [
    `<base href="/learn-quantum/">`,
    `<title>${escapeHtml(fullTitle)}</title>`,
    `<meta name="description" content="${escapeHtml(lesson.description)}">`,
    `<meta name="robots" content="${lesson.index ? "index, follow, max-image-preview:large, max-snippet:-1" : "noindex, follow"}">`,
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:site_name" content="SIA Software Innovations">`,
    `<meta property="og:title" content="${escapeHtml(lesson.title)}">`,
    `<meta property="og:description" content="${escapeHtml(lesson.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${OG_IMAGE}">`,
    `<meta property="article:section" content="${escapeHtml(chapter.name)}">`,
    `<meta property="article:modified_time" content="${GUIDE_UPDATED}">`,
    `<meta name="twitter:card" content="summary">`,
    `<meta name="twitter:title" content="${escapeHtml(lesson.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(lesson.description)}">`,
    jsonLd(article),
    jsonLd(breadcrumbs),
    `<link rel="stylesheet" href="/learn-quantum/sia-seo.css?v=${GUIDE_UPDATED}">`,
  ].join("\n  ");
}

// Plain links under each lesson: chapter lessons plus previous/next. They are real <a> tags, so
// they work without JavaScript and let search engines discover every lesson.
function lessonLinks(lesson, index) {
  const chapter = chapterById[lesson.chapter];
  const siblings = LESSONS.filter((item) => item.chapter === lesson.chapter);
  const previous = LESSONS[index - 1];
  const next = LESSONS[index + 1];
  const hdqsNote = hasHdqsNote(lesson)
    ? `
        <p class="sia-hdqs-note">The examples in this lesson run on <a href="${HDQS_ENGINE_PATH}"><code>hdqs_engine</code></a>, the offline HDQS (Hyper Dimensional Quantum System) simulator in the <code>sia-script</code> Python package. Install it with <code>pip install sia-script</code>.</p>`
    : "";
  return `
      <nav class="sia-seo-links" aria-label="More lessons">${hdqsNote}
        <div class="sia-seo-pager">
          ${previous ? `<a rel="prev" href="${previous.path}"><small>Previous lesson</small>${escapeHtml(previous.title)}</a>` : "<span></span>"}
          ${next ? `<a rel="next" href="${next.path}"><small>Next lesson</small>${escapeHtml(next.title)}</a>` : "<span></span>"}
        </div>
        <h2>More in ${escapeHtml(chapter.name)}</h2>
        <ul>
          ${siblings
            .map((item) =>
              item === lesson
                ? `<li aria-current="page">${escapeHtml(item.title)}</li>`
                : `<li><a href="${item.path}">${escapeHtml(item.title)}</a></li>`,
            )
            .join("\n          ")}
        </ul>
        <p><a href="${HUB_PATH}">All quantum computing lessons</a> · <a href="${HDQS_ENGINE_PATH}">hdqs_engine</a> · <a href="/">SIA Education</a></p>
      </nav>`;
}

// Course box shown under every lesson (stays visible while moving between lessons).
// mainCourse: the flagship course as fetched from the database (title, path).
function courseBox(mainCourse) {
  return `
      <aside class="sia-course-cta" aria-label="Quantum computing course">
        <p class="sia-course-kicker">Go deeper · Online quantum course</p>
        <p class="sia-course-title"><a href="${mainCourse.path}">${escapeHtml(mainCourse.title)}</a></p>
        <p>A programming-first quantum computing course from SIA Software Innovations, delivered on the Hyper Dimensional Quantum System (HDQS) platform: circuits, algorithms and hybrid optimisation.</p>
        <a class="sia-course-button" href="${mainCourse.path}">View the course</a>
      </aside>`;
}

function buildLessonPage(template, lesson, index, rendered, pathByHash, mainCourse) {
  let html = template;
  // Drop the template's own title, description and noindex (it is the iframe copy of the guide).
  html = html.replace(/\s*<title>[\s\S]*?<\/title>/, "");
  html = html.replace(/\s*<meta name="description"[^>]*>/, "");
  html = html.replace(/\s*<meta name="robots"[^>]*>/, "");
  html = html.replace(/\s*<!-- SIA: noindex[^>]*-->/, "");
  html = html.replace(
    /(<meta name="viewport"[^>]*>)/,
    `$1\n  ${lessonHead(lesson, index + 1)}`,
  );
  html = replaceElement(html, '<aside class="sidebar" id="sidebar">', "</aside>", linkRoutes(rendered.aside, pathByHash));
  const main = linkRoutes(rendered.main, pathByHash).replace(
    /<\/main>$/,
    `${courseBox(mainCourse)}${lessonLinks(lesson, index)}\n    </main>`,
  );
  html = replaceElement(html, '<main class="main-content">', "</main>", main);
  html = html.replace(
    /(\s*)<script src="sia-embed\.js/,
    `$1<script>window.SIA_LEARN_PAGE = ${JSON.stringify({ hash: lesson.hash })};</script>` +
      `$1<script src="sia-routes.js?v=${GUIDE_UPDATED}"></script>` +
      `$1<script src="sia-seo-route.js?v=${GUIDE_UPDATED}"></script>` +
      `$1<script src="sia-embed.js`,
  );
  return html;
}

function buildHubPage(mainCourse) {
  const url = `${SITE_URL}${HUB_PATH}`;
  const title = "Learn Quantum Computing: Free Interactive Guide | SIA";
  const description =
    "A free, interactive quantum computing course: qubits, superposition, entanglement, quantum gates, circuits, algorithms like Grover's, Qiskit and more.";
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Learn Quantum lessons",
    itemListElement: LESSONS.filter((lesson) => lesson.index).map((lesson, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: `${SITE_URL}${lesson.path}`,
      name: lesson.title,
    })),
  };
  const course = {
    "@context": "https://schema.org",
    "@type": "Course",
    name: "Learn Quantum: Quantum Computing Guide",
    description,
    url,
    inLanguage: "en",
    isAccessibleForFree: true,
    provider: ORGANIZATION,
    hasPart: CHAPTERS.map((chapter) => ({ "@type": "CreativeWork", name: chapter.name, description: chapter.summary })),
  };
  const sections = CHAPTERS.map((chapter, i) => {
    const lessons = LESSONS.filter((lesson) => lesson.chapter === chapter.id);
    return `
    <section class="hub-chapter" id="${chapter.id}">
      <p class="hub-number">${chapter.id === "sia-script" ? "Reference" : `Chapter ${String(i + 1).padStart(2, "0")}`}</p>
      <h2>${escapeHtml(chapter.name)}</h2>
      <p class="hub-summary">${escapeHtml(chapter.summary)}</p>
      <ul>
        ${lessons.map((lesson) => `<li><a href="${lesson.path}">${escapeHtml(lesson.title)}</a></li>`).join("\n        ")}
      </ul>
    </section>`;
  }).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="${url}">
  <link rel="icon" href="/favicon.ico">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="SIA Software Innovations">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${OG_IMAGE}">
  <meta name="twitter:card" content="summary">
  <meta name="color-scheme" content="light dark">
  <script>try{if(localStorage.getItem('sia_edu_theme')==='dark')document.documentElement.classList.add('theme-dark')}catch(e){}</script>
  ${jsonLd(course)}
  ${jsonLd(itemList)}
  <link rel="stylesheet" href="/learn-quantum/sia-seo.css?v=${GUIDE_UPDATED}">
</head>
<body class="hub">
  <header class="hub-top">
    <a class="hub-brand" href="/">SIA Education</a>
    <nav><a href="/learn">Open the interactive guide</a></nav>
  </header>
  <main class="hub-main">
    <section class="hub-hero">
      <p class="hub-number">Free course · ${LESSONS.filter((lesson) => lesson.index).length} lessons</p>
      <h1>Learn quantum computing</h1>
      <p>An interactive guide from SIA Software Innovations. Start with qubits and superposition, work through the maths and the gates, then build circuits and run real quantum algorithms. Every lesson has visuals you can play with.</p>
      <a class="hub-start" href="${LESSONS[0].path}">Start with lesson 1: What is quantum computing?</a>
    </section>
    <section class="hub-cards">
      <a class="hub-card" href="${HDQS_ENGINE_PATH}">
        <span class="hub-number">Simulator</span>
        <strong>hdqs_engine</strong>
        <span>SIA's offline quantum simulator, in the <code>sia-script</code> Python package. Install, first circuit, features.</span>
      </a>
      <a class="hub-card" href="${mainCourse.path}">
        <span class="hub-number">Online course</span>
        <strong>${escapeHtml(mainCourse.title)}</strong>
        <span>Our full quantum computing course on the Hyper Dimensional Quantum System (HDQS) platform.</span>
      </a>
    </section>
${sections}
  </main>
  <footer class="hub-footer">
    <p>© SIA Software Innovations Private Limited · <a href="/">Courses</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
  </footer>
</body>
</html>
`;
}

async function main() {
  // Fetched first: every page links to the course, so stop before rendering if the API is down.
  const mainCourse = await fetchMainCourse();
  console.log(`prerender-learn: main course is "${mainCourse.title}" at ${mainCourse.path}`);
  const { server, origin } = await serveDirectory(publicDir);
  const page = await launchChrome();
  try {
    await page.goto(`${origin}/learn-quantum/index.html`);
    const guideRoutes = await page.evaluate(`[
      ...fundamentalsTopics.map((t, i) => '#basics-' + (i + 1)),
      ...mathematicsTopics.map((t) => '#math-' + t.slug),
      ...gatePageOrder.map((p) => '#gate-' + p),
      ...circuitTopics.map((t, i) => '#circuit-' + (i + 1)),
      ...circuitStudyTopics.map((t, i) => '#circuit-guide-' + (i + 1)),
      ...algorithmTopics.map((t, i) => '#algorithm-' + (i + 1)),
      ...simulationTopics.map((t, i) => '#simulation-' + (i + 1)),
      ...frameworkTopics.map((t, i) => '#framework-' + (i + 1)),
      ...applicationTopics.map((t, i) => '#application-' + (i + 1)),
      ...siaDocTopics.map((t, i) => '#sia-doc-' + (i + 1)),
    ]`);
    checkRoutes(guideRoutes);

    const template = readFileSync(path.join(guideDir, "index.html"), "utf-8");
    const pathByHash = new Map(LESSONS.map((lesson) => [lesson.hash, lesson.path]));
    rmSync(outDir, { recursive: true, force: true });
    const texts = [];

    for (const [index, lesson] of LESSONS.entries()) {
      await page.goto(`${origin}/learn-quantum/index.html?prerender=${index}${lesson.hash}`, 500);
      const rendered = await page.evaluate(`({
        aside: document.querySelector('#sidebar').outerHTML,
        main: document.querySelector('main.main-content').outerHTML,
        text: document.querySelector('main.main-content').innerText,
      })`);
      if (rendered.text.trim().split(/\s+/).length < 40) throw new Error(`${lesson.hash} rendered almost no content`);
      texts.push({ hash: lesson.hash, path: lesson.path, text: rendered.text });
      const html = buildLessonPage(template, lesson, index, rendered, pathByHash, mainCourse);
      const target = path.join(outDir, lesson.path.replace(/^\/quantum\//, ""), "index.html");
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, html, "utf-8");
    }
    if (page.errors.length) throw new Error(`Guide script errors while rendering:\n${page.errors.join("\n")}`);

    writeFileSync(path.join(outDir, "index.html"), buildHubPage(mainCourse), "utf-8");
    const hdqsEngineFile = path.join(outDir, HDQS_ENGINE_PATH.replace(/^\/quantum\//, ""), "index.html");
    mkdirSync(path.dirname(hdqsEngineFile), { recursive: true });
    writeFileSync(hdqsEngineFile, buildHdqsEnginePage(mainCourse), "utf-8");
    const routes = LESSONS.map((lesson) => [
      lesson.hash,
      lesson.path,
      `${lesson.title} | ${BRAND}`.length <= 70 ? `${lesson.title} | ${BRAND}` : lesson.title,
    ]);
    writeFileSync(
      path.join(guideDir, "sia-routes.js"),
      `// Generated by scripts/prerender-learn.mjs: guide route -> public lesson URL. Do not edit.\nwindow.SIA_LEARN_ROUTES = ${JSON.stringify(routes)};\n`,
      "utf-8",
    );
    if (dumpTextPath) writeFileSync(dumpTextPath, JSON.stringify(texts, null, 1), "utf-8");
    console.log(`prerender-learn: wrote ${LESSONS.length} lesson pages and the hub to public/quantum/`);
  } finally {
    await page.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
