import { useEffect, useState } from "react";

import { formatBytes } from "../apex/apexUtils";

// An on/off switch that says what it does. It saves at once, so there is no separate Save button.
export function Switch({ checked, onChange, label, hint, disabled = false, busy = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`apex-switch ${checked ? "is-on" : ""}`.trim()}
      disabled={disabled || busy}
      onClick={() => onChange(!checked)}
    >
      <span className="apex-switch-track" aria-hidden="true">
        <span className="apex-switch-thumb" />
      </span>
      <span className="apex-switch-text">
        <strong>{busy ? "Saving..." : label}</strong>
        {hint ? <small>{hint}</small> : null}
      </span>
    </button>
  );
}

// tone: "success", "warning", "danger", "accent" or "muted".
export function StatusBadge({ tone = "muted", children }) {
  return <span className={`apex-badge is-${tone}`}>{children}</span>;
}

export function StatTile({ label, value, note, tone = "muted", active = false, onClick }) {
  const body = (
    <>
      <span className="apex-stat-label">{label}</span>
      <strong className="apex-stat-value">{value}</strong>
      {note ? <span className="apex-stat-note">{note}</span> : null}
    </>
  );
  const className = `apex-stat is-${tone} ${active ? "is-active" : ""}`.trim();
  // A tile that filters the list below is a button; a plain number is not.
  return onClick ? (
    <button type="button" className={className} aria-pressed={active} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}

// Above this share the bar turns amber, and red when full.
const WARN_SHARE = 0.8;

export function Meter({ label, used, limit, limitText, note }) {
  const share = limit ? Math.min(used / limit, 1) : 0;
  const tone = share >= 1 ? "danger" : share >= WARN_SHARE ? "warning" : "accent";
  return (
    <div className={`apex-meter is-${tone}`}>
      <div className="apex-meter-head">
        <span>{label}</span>
        <span>
          <strong>{formatBytes(used)}</strong> of {limitText || formatBytes(limit)}
        </span>
      </div>
      <div
        className="apex-meter-bar"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
      >
        <span style={{ width: `${Math.max(share * 100, used ? 1.5 : 0)}%` }} />
      </div>
      {note ? <small className="apex-meter-note">{note}</small> : null}
    </div>
  );
}

// The current time, moved on every minute, for "closes in ..." lines.
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

const UNITS = [
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

const unitText = (count, unit) => `${count} ${unit}${count === 1 ? "" : "s"}`;

// "2 days 4 hours" or "5 hours 10 minutes": the biggest unit and the one after it, rounded down.
export function spanText(ms) {
  const rest = Math.abs(ms);
  const first = UNITS.findIndex(([, size]) => rest >= size);
  if (first === -1) return "less than a minute";
  const [unit, size] = UNITS[first];
  const count = Math.floor(rest / size);
  const next = UNITS[first + 1];
  const nextCount = next ? Math.floor((rest - count * size) / next[1]) : 0;
  return nextCount ? `${unitText(count, unit)} ${unitText(nextCount, next[0])}` : unitText(count, unit);
}
