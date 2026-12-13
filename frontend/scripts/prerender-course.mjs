// Runs after `vite build`. Writes dist/course/<main course id>/index.html: the app shell with the
// main course's title, description, image and Course structured data already in the HTML, so link
// previews (WhatsApp, LinkedIn, X) and crawlers that skip JavaScript see the course, not the
// generic site title. React then starts normally on top of it.
//
// Everything comes from the database (course API); only the course id is in code. The file sits
// in a folder named by id, not by title, so renaming the course never breaks the Render rule
// that serves it (add it above the catch-all, as a Rewrite):
//   /course/52-*  ->  /course/52/index.html
// Never fails the build: if the course API is unreachable it logs a warning and skips.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MAIN_COURSE_ID, MAIN_COURSE_SEO_DESCRIPTION, mainCourseSeoTitle } from "../src/data/mainCourse.js";
import { fetchMainCourse } from "./lib/main-course.mjs";

const SITE_URL = "https://edu.siasoftwareinnovations.com";
const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");

const escapeHtml = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function setMeta(html, attribute, key, content) {
  const tag = `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
  const pattern = new RegExp(`<meta\\s+${attribute}="${key}"[\\s\\S]*?\\/>`);
  return pattern.test(html) ? html.replace(pattern, tag) : html.replace("</head>", `    ${tag}\n  </head>`);
}

async function main() {
  const shellPath = path.join(distDir, "index.html");
  if (!existsSync(shellPath)) throw new Error("dist/index.html not found; run vite build first");

  const course = await fetchMainCourse();
  const url = `${SITE_URL}${course.path}`;
  const seoTitle = mainCourseSeoTitle(course.title);
  const image = course.image || `${SITE_URL}/sia-logo.png`;
  const summary = course.short_description || MAIN_COURSE_SEO_DESCRIPTION;
  // Same shape as the runtime structured data in CourseDetails.jsx.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Course",
    name: course.title,
    description: summary,
    url,
    image,
    inLanguage: "en",
    educationalLevel: "Advanced",
    provider: { "@type": "Organization", name: "SIA Software Innovations Private Limited", alternateName: "SIA", url: SITE_URL },
    hasCourseInstance: { "@type": "CourseInstance", courseMode: "Online" },
    offers: {
      "@type": "Offer",
      category: "Paid",
      price: String(course.final_price ?? course.discounted_price ?? course.price ?? "0"),
      priceCurrency: "INR",
      url,
      availability: course.allow_purchase ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    },
  };

  let html = readFileSync(shellPath, "utf-8");
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(seoTitle)}</title>`);
  html = setMeta(html, "name", "description", MAIN_COURSE_SEO_DESCRIPTION);
  html = setMeta(html, "property", "og:title", seoTitle);
  html = setMeta(html, "property", "og:description", MAIN_COURSE_SEO_DESCRIPTION);
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:image", image);
  html = setMeta(html, "property", "og:type", "website");
  html = setMeta(html, "name", "twitter:card", "summary_large_image");
  html = setMeta(html, "name", "twitter:image", image);
  html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/>/, `<link rel="canonical" href="${url}" />`);
  // Same id CourseDetails.jsx uses, so React updates this script instead of adding a second one.
  html = html.replace(
    "</head>",
    `    <script type="application/ld+json" id="course-jsonld">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>\n  </head>`,
  );
  // Readable content for crawlers that do not run JavaScript; React replaces it when it starts.
  html = html.replace(
    '<div id="root"></div>',
    `<div id="root"><main style="max-width:760px;margin:3rem auto;padding:0 1rem;font-family:system-ui,sans-serif"><h1>${escapeHtml(
      course.title,
    )}</h1><p>${escapeHtml(summary)}</p><p>An online quantum computing course from SIA Software Innovations. <a href="/quantum/">Free quantum computing lessons</a> · <a href="/quantum/hdqs-engine/">hdqs_engine</a></p></main></div>`,
  );

  const target = path.join(distDir, "course", String(MAIN_COURSE_ID), "index.html");
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, html, "utf-8");
  console.log(`prerender-course: wrote course/${MAIN_COURSE_ID}/index.html for "${course.title}" (${course.path})`);
}

main().catch((error) => {
  console.warn(`prerender-course: skipped (${error.message}). The course page still works as a normal app route.`);
});
