// Program dates arrive as "YYYY-MM-DD". Reading them as local calendar days avoids
// the one-day shift that new Date("YYYY-MM-DD") causes west of UTC.
export function parseDay(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function formatDay(value, options) {
  return parseDay(value).toLocaleDateString("en-IN", options);
}

export function daysBetween(from, to) {
  return Math.round((parseDay(to) - parseDay(from)) / 86400000);
}

export function todayInIndia() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function programStatus(program) {
  const { start_date: start, end_date: end, today } = program;
  if (!start) return "";
  const last = end || start;
  if (today < start) return `Starts in ${plural(daysBetween(today, start), "day")}`;
  if (today > last) return "Program completed";
  return `Today is day ${daysBetween(start, today) + 1} of ${daysBetween(start, last) + 1}`;
}

export function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// First readable message from an API error, whatever shape the server used.
export function apiMessage(error, fallback) {
  // Only a request that got no answer is a connection problem. A mistake in the page's own code is not.
  if (!error?.response) return error?.isAxiosError ? "Could not reach the server. Check your connection and try again." : fallback;
  if (error.response.status >= 500) return fallback;
  let data = error.response.data;
  while (data && typeof data === "object") {
    data = Array.isArray(data) ? data[0] : (data.detail ?? Object.values(data)[0]);
  }
  return typeof data === "string" && data ? data : fallback;
}

export function formatDateTime(value) {
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
