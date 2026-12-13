import { lazy, useEffect } from "react";
import { useLocation } from "react-router-dom";

import LoadingSpinner from "./LoadingSpinner";

const NotFound = lazy(() => import("../pages/NotFound"));

// /quantum/... pages are static HTML files (scripts/prerender-learn.mjs), served by the host only
// at their exact folder URL, e.g. /quantum/gates/hadamard-gate/. Any /quantum URL that reaches the
// React app instead (no trailing slash, a click from inside the app, or the dev server) is sent
// on to the static file with a full page load. If even that fails, the page does not exist.
export default function StaticPageRedirect() {
  const { pathname, search, hash } = useLocation();
  const target = pathname.endsWith("/index.html")
    ? null
    : `${pathname.endsWith("/") ? pathname : `${pathname}/`}index.html`;

  useEffect(() => {
    if (!target) return;
    // The folder URL is what the host serves in production; index.html covers the dev server.
    const folderUrl = target.replace(/index\.html$/, "");
    window.location.replace(`${pathname.endsWith("/") ? target : folderUrl}${search}${hash}`);
  }, [target, pathname, search, hash]);

  return target ? <LoadingSpinner label="Loading lesson..." /> : <NotFound />;
}
