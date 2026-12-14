import { useCallback, useEffect, useState } from "react";

import { apiMessage, formatDateTime, formatDay } from "../apex/apexUtils";
import { useToast } from "../context/ToastContext";
import { downloadCsv } from "../utils/export";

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

export function useList(request, fallback) {
  const { addToast } = useToast();
  const [items, setItems] = useState(null);
  const load = useCallback(async () => {
    try {
      const response = await request();
      setItems(response.data);
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, fallback) });
    }
  }, [request, fallback, addToast]);
  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  return [items, load, setItems];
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
