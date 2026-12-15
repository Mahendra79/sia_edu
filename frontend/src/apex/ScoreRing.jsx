import { useEffect, useState } from "react";

const RADIUS = 52;
const LENGTH = 2 * Math.PI * RADIUS;
const DURATION_MS = 1100;

export default function ScoreRing({ score, total }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : DURATION_MS;
    let frame = 0;
    let start = 0;
    const step = (time) => {
      start ||= time;
      const t = Math.min(1, (time - start) / duration);
      setProgress(1 - (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, []);

  const fraction = total ? (score / total) * progress : 0;
  return (
    <div className="ax-score" role="img" aria-label={`Score: ${score} out of ${total}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={RADIUS} />
        {fraction > 0 ? (
          <circle
            className="ax-score-arc"
            cx="60"
            cy="60"
            r={RADIUS}
            strokeDasharray={`${fraction * LENGTH} ${LENGTH}`}
          />
        ) : null}
      </svg>
      <p aria-hidden="true">
        {/* The Hidden Qubit gives half and quarter points, so those scores keep their decimals. */}
        <strong>{Number.isInteger(score) ? Math.round(score * progress) : (score * progress).toFixed(2)}</strong>
        <span>out of {total}</span>
      </p>
    </div>
  );
}
