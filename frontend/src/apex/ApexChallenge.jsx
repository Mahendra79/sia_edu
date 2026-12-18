import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { Contrast } from "lucide-react";

import logo from "../assets/image.webp";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import { apexService } from "../services/apexService";
import { patchCachedPortal } from "../utils/apexCache";
import { withNext } from "../utils/nextPath";
import { apiMessage, formatClock } from "./apexUtils";
import { StageSkeleton } from "./ApexSkeletons";
import BlochSphere from "./BlochSphere";
import HiddenQubitFrame, { GAME_PAGES } from "./HiddenQubitFrame";
import DuelFrame from "./DuelFrame";
import LeaveDialog from "./LeaveDialog";
import { enterFullscreen, leaveFullscreen, useLeaveGuard } from "./leaveGuard";
import { applyGates, describe, GATES, isSameState } from "./qubit";
import "./challenge.css";

const PORTAL_PATH = "/apex-quantum/portal?section=challenges";
const ZERO = [
  [1, 0],
  [0, 0],
];
// One gate at a time: presses wait for the arrow to finish turning.
const TURN_MS = 800;
// Lets the winning turn finish and the "Hit!" show before the results replace it.
const LAST_HIT_MS = 1800;
const CONFIRM_MS = 3000;

// The server sends durations; turn them into points on this device's clock.
function withClocks(attempt) {
  // A finished run has no clock, and a duel keeps its game on its own page.
  if (attempt.finished || !attempt.task) return attempt;
  const now = Date.now();
  return {
    ...attempt,
    endsAt: now + attempt.remaining_seconds * 1000,
    taskStartedAt: now - attempt.task.seconds * 1000,
  };
}

function Section({ title, children }) {
  return (
    <details className="tq-group" open>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

function ConfirmButton({ children, confirmText, onConfirm, ...props }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = window.setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      {...props}
      onClick={() => {
        setArmed(!armed);
        if (armed) onConfirm();
      }}
    >
      {armed ? confirmText : children}
    </button>
  );
}

function StateLine({ name, className, state }) {
  const { zero, one, phase } = describe(state);
  return (
    <p className={`tq-state ${className}`}>
      <span>{name}</span> chance of 0: <b>{zero}</b> · chance of 1: <b>{one}</b> · phase: <b>{phase}</b>
    </p>
  );
}

function Game({ initial, onFinished }) {
  const [attempt, setAttempt] = useState(initial);
  const [gates, setGates] = useState(initial.task.gates);
  const [turn, setTurn] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [leaveCount, setLeaveCount] = useState(initial.leave_count);
  // Coming back after closing the page already counted as leaving, so the warning shows at once.
  const [dialog, setDialog] = useState(initial.leave_count > 0 ? "warning" : null);
  const busyUntil = useRef(0);
  const timeUp = useRef(false);

  const { task } = attempt;
  const state = applyGates(gates, task.start);
  const hit = task.solved || (gates.length > 0 && isSameState(state, task.target));
  const left = Math.max(0, Math.ceil((attempt.endsAt - now) / 1000));
  const taskSeconds = task.solved ? task.seconds : Math.max(0, Math.floor((now - attempt.taskStartedAt) / 1000));

  const send = async (action, extra = {}) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await apexService.playChallenge(attempt.id, { action, task: task.number, ...extra });
      if (data.finished) {
        if (action === "solve") await new Promise((done) => window.setTimeout(done, LAST_HIT_MS));
        onFinished(data);
        return;
      }
      setAttempt(withClocks(data));
      if (data.task.number !== task.number) {
        setGates(data.task.gates);
        setTurn(null);
      }
      setBusy(false);
    } catch (requestError) {
      setBusy(false);
      setError(apiMessage(requestError, "That was not saved. Please try again."));
    }
  };

  const press = (gate) => {
    if (busy || hit || left === 0 || window.performance.now() < busyUntil.current) return;
    busyUntil.current = window.performance.now() + TURN_MS;
    const pressed = [...gates, gate];
    setTurn({ gate, from: state });
    setGates(pressed);
    if (isSameState(applyGates(pressed, task.start), task.target)) send("solve", { gates: pressed });
  };

  const rewindTo = (kept) => {
    setTurn(null);
    setGates(kept);
  };

  const onTick = useEffectEvent(() => {
    const time = Date.now();
    setNow(time);
    if (time >= attempt.endsAt && !timeUp.current && !busy) {
      timeUp.current = true;
      send("finish");
    }
  });
  useEffect(() => {
    const timer = window.setInterval(() => onTick(), 250);
    return () => window.clearInterval(timer);
  }, []);

  const allowPrompt = useLeaveGuard({
    active: true,
    onAway: () => {
      const leaves = leaveCount + 1;
      setLeaveCount(leaves);
      setDialog("warning");
      // On the second time the server finishes the challenge and the results replace this page.
      send("leave", { leave_count: leaves });
    },
    onAsk: () => setDialog((open) => open || "ask"),
  });
  const backToGame = () => {
    setDialog(null);
    allowPrompt();
    enterFullscreen();
  };

  const locked = busy || hit || left === 0;
  const showTarget = task.show_target || hit;
  return (
    <>
      {dialog ? (
        <LeaveDialog
          mode={dialog}
          busy={busy}
          error={dialog === "ask" ? error : ""}
          onBack={backToGame}
          onFinish={() => send("finish")}
        />
      ) : null}
      <div className="tq-wrap" inert={Boolean(dialog)}>
        <div className="tq-stage">
          <div className="tq-box tq-sphere">
            <p className="tq-caption">
              {task.show_target
                ? "Blue: your qubit · orange: the target"
                : "Blue: your qubit · the target is hidden: use the numbers"}
            </p>
            <BlochSphere
              state={state}
              target={showTarget ? task.target : null}
              turn={turn}
              label="Your qubit on the sphere. The numbers below describe the same state."
            />
            <span className="tq-hint">drag to rotate · pinch or scroll to zoom · double-tap to reset</span>
          </div>
          <section className="tq-box tq-card">
            <header>
              <div>
                <h2>
                  Target {task.number} / {attempt.total}
                  {task.show_target ? "" : " · arrow hidden"}
                </h2>
                <p className="tq-note">{task.note}</p>
              </div>
              <dl>
                <div>
                  <dt>this target</dt>
                  <dd>{formatClock(taskSeconds)}</dd>
                </div>
                <div className={left <= 60 ? "is-low" : ""}>
                  <dt>time left</dt>
                  <dd role="timer">{formatClock(left)}</dd>
                </div>
              </dl>
            </header>
            <StateLine name="Target" className="is-target" state={task.target} />
            <StateLine name="Your qubit" className="is-qubit" state={state} />
            <p className="tq-note">gates so far: {gates.length ? gates.join(" → ") : "—"}</p>
            <p className="tq-note">
              score:{" "}
              <b>
                {attempt.solved} / {attempt.total}
              </b>
            </p>
            <div role="status">
              {task.solved ? (
                <p className="tq-hit">
                  Hit! {formatClock(task.seconds)} · {gates.length} {gates.length === 1 ? "gate" : "gates"} (fewest
                  possible: {task.best})
                </p>
              ) : hit ? (
                <p className="tq-hit">Hit!</p>
              ) : null}
              {left === 0 && !error ? <p className="tq-hit">Time is up</p> : null}
            </div>
            {error ? (
              <p className="tq-error" role="alert">
                {error}{" "}
                {(hit && !task.solved) || left === 0 ? (
                  <button type="button" onClick={() => (left === 0 ? send("finish") : send("solve", { gates }))}>
                    Try again
                  </button>
                ) : null}
              </p>
            ) : null}
          </section>
        </div>

        <aside className="tq-box tq-panel">
          <Section title="Gates">
            <div className="tq-buttons tq-gates">
              {GATES.map((gate) => (
                <button key={gate} type="button" onClick={() => press(gate)} disabled={locked}>
                  {gate}
                </button>
              ))}
            </div>
          </Section>
          <Section title="Help">
            <div className="tq-buttons">
              <button type="button" onClick={() => rewindTo(gates.slice(0, -1))} disabled={locked || !gates.length}>
                undo
              </button>
              <button type="button" onClick={() => rewindTo([])} disabled={locked || !gates.length}>
                start again
              </button>
              <ConfirmButton
                key={task.number}
                confirmText="Press again to skip"
                onConfirm={() => send("next")}
                disabled={locked}
              >
                skip this one
              </ConfirmButton>
            </div>
          </Section>
          <Section title="Next">
            <div className="tq-buttons">
              <button
                type="button"
                className={task.solved ? "is-on" : ""}
                onClick={() => send("next")}
                disabled={busy || !task.solved || left === 0}
              >
                next target →
              </button>
              <ConfirmButton confirmText="Press again to finish" onConfirm={() => send("finish")} disabled={busy}>
                Finish
              </ConfirmButton>
            </div>
          </Section>
        </aside>
      </div>
    </>
  );
}

function Ready({ challenge, starting, error, onStart, resuming }) {
  return (
    <div className="tq-wrap">
      <div className="tq-box tq-sphere">
        <p className="tq-caption">Press Start when you are ready</p>
        <BlochSphere state={ZERO} label="A qubit at 0 on the sphere" />
        <span className="tq-hint">drag to rotate · pinch or scroll to zoom · double-tap to reset</span>
      </div>
      <aside className="tq-box tq-ready">
        <p className="tq-ready-facts">
          <b>{challenge.task_count}</b> targets · <b>{challenge.duration_minutes}</b> minutes
        </p>
        <p className="tq-note">
          Each target has its own clock, and only the targets you hit count. You can play once. The challenge opens full
          screen: switching to another tab, app or window counts as leaving. The first time you get a warning, the
          second time it finishes.
        </p>
        {resuming ? (
          <p className="tq-error">
            Your challenge is still running. Coming back after closing the page counts as leaving it.
          </p>
        ) : null}
        {error ? (
          <p className="tq-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="button" className="is-on tq-start" onClick={onStart} disabled={starting}>
          {starting ? "Starting..." : resuming ? "Resume" : "Start"}
        </button>
      </aside>
    </div>
  );
}

function Results({ result, isPreview, starting, onStart }) {
  return (
    <section className="tq-box tq-results">
      {result.practice ? <p className="tq-note">Practice run: this score is not saved. Your first score stays.</p> : null}
      <h2>
        Score: {result.solved} / {result.total} · Time: {formatClock(result.time_seconds)}
      </h2>
      <p className="tq-note">Only the targets you hit count towards the time.</p>
      <table>
        <thead>
          <tr>
            <th>Target</th>
            <th>Result</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody>
          {result.tasks.map((task, index) => (
            <tr key={index} className={task.solved ? "is-hit" : ""}>
              <td>{index + 1}</td>
              <td>{task.solved ? "✓ Hit" : "Not complete"}</td>
              <td>{task.solved ? formatClock(task.seconds) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tq-buttons">
        <Link className="is-on" to={PORTAL_PATH}>
          Back to program
        </Link>
        {isPreview ? (
          <button type="button" onClick={onStart} disabled={starting}>
            Play again (admin only)
          </button>
        ) : result.can_play_again ? (
          <button type="button" onClick={onStart} disabled={starting}>
            Play again (not saved)
          </button>
        ) : null}
      </div>
    </section>
  );
}

export default function ApexChallenge() {
  const { challengeId } = useParams();
  const { isAuthenticated, loading: authLoading, user } = useAuth();
  const userId = user?.id;
  const { toggleTheme } = useTheme();
  const [page, setPage] = useState(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  // A running challenge continues only after a click here, which also brings back full screen.
  const [entered, setEntered] = useState(false);

  useDocumentMeta({ title: `${page?.challenge.title || "Challenge"} | Apex Quantum` });

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let active = true;
    apexService
      .getChallenge(challengeId)
      .then(({ data }) => active && setPage({ ...data, attempt: data.attempt && withClocks(data.attempt) }))
      .catch((requestError) => active && setError(apiMessage(requestError, "The challenge could not be loaded.")));
    return () => {
      active = false;
    };
  }, [challengeId, isAuthenticated]);

  const finished = page?.attempt?.finished ? page.attempt : null;
  useEffect(() => leaveFullscreen, []);
  useEffect(() => {
    if (!finished) return;
    leaveFullscreen();
    // A practice run never changes the score shown in the portal.
    if (finished.practice) return;
    const { solved, total, time_seconds } = finished;
    const attemptCard = { finished: true, solved, total, time_seconds };
    patchCachedPortal(userId, (portal) => ({
      ...portal,
      challenges: {
        ...portal.challenges,
        items: portal.challenges.items.map((item) =>
          item.id === Number(challengeId) ? { ...item, attempt: attemptCard } : item,
        ),
      },
    }));
  }, [finished, challengeId, userId]);

  const setAttempt = useCallback((attempt) => setPage((prev) => ({ ...prev, attempt })), []);

  const handleStart = async () => {
    setStarting(true);
    setError("");
    const fullscreen = enterFullscreen();
    try {
      const { data } = await apexService.startChallenge(challengeId);
      await fullscreen;
      setAttempt(withClocks(data));
      setEntered(true);
    } catch (requestError) {
      leaveFullscreen();
      setError(apiMessage(requestError, "The challenge could not be started. Please try again."));
    } finally {
      setStarting(false);
    }
  };

  if (!authLoading && !isAuthenticated) {
    return <Navigate to={withNext("/login", `/apex-quantum/challenge/${challengeId}`)} replace />;
  }

  // The Quantum Core duel: two players, live, on its own page.
  if (page?.challenge.kind === "quantum_core") {
    return <DuelFrame challengeId={challengeId} />;
  }

  // The Hidden Qubit and Phase Run keep their own page and look, shown full screen.
  const gamePage = GAME_PAGES[page?.challenge.kind];
  if (gamePage) {
    return (
      <HiddenQubitFrame challengeId={challengeId} userName={user?.name} onFinished={setAttempt} game={gamePage} />
    );
  }

  let content;
  if (!page) {
    content = error ? (
      <section className="tq-box tq-results" role="alert">
        <h2>Challenge unavailable</h2>
        <p>{error}</p>
        <div className="tq-buttons">
          <Link className="is-on" to={PORTAL_PATH}>
            Back to program
          </Link>
        </div>
      </section>
    ) : (
      <StageSkeleton className="tq-box" />
    );
  } else if (!page.attempt || (!page.attempt.finished && !entered)) {
    content = (
      <Ready
        challenge={page.challenge}
        starting={starting}
        error={error}
        onStart={handleStart}
        resuming={Boolean(page.attempt)}
      />
    );
  } else if (page.attempt.finished) {
    content = <Results result={page.attempt} isPreview={page.is_preview} starting={starting} onStart={handleStart} />;
  } else {
    content = <Game key={page.attempt.id} initial={page.attempt} onFinished={setAttempt} />;
  }

  return (
    <div className="tq">
      <main>
        <header className="tq-head">
          <img src={logo} alt="Sia Software Innovations" width="34" height="34" />
          <div>
            <h1>{page?.challenge.title || "Challenge"}</h1>
            <p>
              Seven targets, each from a new starting point. Use H, X, Y, Z, S, S†, T and T† to turn your qubit onto the
              target.
            </p>
          </div>
        </header>
        <div className="tq-buttons tq-tools">
          <button type="button" onClick={toggleTheme}>
            <Contrast size={14} aria-hidden="true" /> light / dark
          </button>
        </div>
        {content}
      </main>
    </div>
  );
}
