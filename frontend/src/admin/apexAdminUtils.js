import { useCallback, useEffect, useRef, useState } from "react";

import { apiMessage, formatDateTime, formatDay } from "../apex/apexUtils";
import { useToast } from "../context/ToastContext";
import { downloadCsv } from "../utils/export";
import { getCached, hasCached, setCached } from "../utils/sessionCache";

export const shortDate = (value) =>
  formatDay(value, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

export const dateTime = (value) => (value ? formatDateTime(value) : "");

// Spreadsheets run cells that start with these characters as formulas.
const safeCell = (value) => (/^[=+\-@\t\r]/.test(String(value ?? "")) ? `'${value}` : value);

export function exportRows(filename, headers, rows) {
  downloadCsv({
    filename,
    headers,
    rows: rows.map((row) => Object.fromEntries(headers.map(({ key }) => [key, safeCell(row[key])]))),
  });
}

// Shows what was loaded last time at once, while the newest version is on its way.
export function useList(request, fallback, cacheKey = request) {
  const { addToast } = useToast();
  const [items, setItems] = useState(() => getCached(cacheKey) ?? null);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const load = useCallback(async () => {
    latest.current += 1;
    const turn = latest.current;
    setError("");
    try {
      const { data } = await request();
      if (turn !== latest.current) return;
      setCached(cacheKey, data);
      setItems(data);
    } catch (requestError) {
      if (turn !== latest.current) return;
      const message = apiMessage(requestError, fallback);
      if (hasCached(cacheKey)) addToast({ type: "error", message });
      else setError(message);
    }
  }, [request, fallback, cacheKey, addToast]);
  // For a change made on this page. An answer already on its way is older than the change, so it is ignored.
  const change = useCallback(
    (update) => {
      latest.current += 1;
      setItems((prev) => setCached(cacheKey, typeof update === "function" ? update(prev) : update));
    },
    [cacheKey],
  );
  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  return [items, load, change, error];
}

// <input type="datetime-local"> has no time zone; admins always mean Indian time.
export function toIndiaInput(value) {
  return value
    ? new Date(value).toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" }).slice(0, 16).replace(" ", "T")
    : "";
}

export function fromIndiaInput(value) {
  return value ? `${value}:00+05:30` : null;
}

// Same order as the server: higher percentage first, then less time, people without a result last.
export function rankBy(rows) {
  return [...rows].sort((a, b) => b.percent - a.percent || b.has_result - a.has_result || a.seconds - b.seconds);
}

export function percentOf(score, possible) {
  return possible ? (score / possible) * 100 : 0;
}
