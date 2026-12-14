// Keeps the last Apex Quantum pages in localStorage, so they open at once and are then
// refreshed from the server. Entries belong to one person and to one day, because what is
// open changes daily, and they are removed at logout.
const PREFIX = "sia_apex:";

// The program runs on Indian time, wherever the device is.
const programDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const keyFor = (kind, userId) => `${PREFIX}${kind}:${userId || "guest"}`;

export function readApexCache(kind, userId) {
  try {
    const entry = JSON.parse(localStorage.getItem(keyFor(kind, userId)));
    return entry?.day === programDay() ? entry.data : null;
  } catch {
    return null;
  }
}

export function saveApexCache(kind, userId, data) {
  try {
    localStorage.setItem(keyFor(kind, userId), JSON.stringify({ day: programDay(), data }));
  } catch {
    // Storage full or blocked: the page simply loads from the server each time.
  }
}

// Shows a result finished a moment ago, before the portal has been refreshed.
export function patchCachedPortal(userId, change) {
  const portal = readApexCache("portal", userId);
  if (portal) saveApexCache("portal", userId, change(portal));
}

export function clearApexCache() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Nothing was stored.
  }
}
