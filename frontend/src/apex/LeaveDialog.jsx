import { useEffect, useRef } from "react";

// Shown over a running challenge. "warning": they left once. "ask": they tried to leave on purpose.
export default function LeaveDialog({ mode, busy, error, onBack, onFinish }) {
  const backRef = useRef(null);
  useEffect(() => backRef.current?.focus(), []);
  const isWarning = mode === "warning";
  return (
    <div className="cl-wrap">
      <div className="cl-box" role="alertdialog" aria-modal="true" aria-labelledby="cl-title">
        <h2 id="cl-title">{isWarning ? "Warning: you left the challenge" : "Do you want to finish the challenge?"}</h2>
        <p>
          {isWarning
            ? "Switching to another tab, app or window counts as leaving. If you leave once more, the challenge finishes and your score is saved as it is."
            : "Your score is saved as it is, and you cannot play again."}
        </p>
        <p>The clock keeps running.</p>
        {error ? (
          <p className="cl-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="cl-buttons">
          <button type="button" className="cl-main" ref={backRef} onClick={onBack} disabled={busy}>
            Back to the challenge
          </button>
          {isWarning ? null : (
            <button type="button" onClick={onFinish} disabled={busy}>
              {busy ? "Finishing..." : "Finish"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
