// Where to go after login, carried in /login?next=... Only paths inside this site
// are accepted, so a crafted link can never send someone to another website.
export function getNextPath(search) {
  const next = new URLSearchParams(search).get("next") || "";
  return /^\/(?![/\\])/.test(next) ? next : "";
}

export function withNext(path, next) {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}
