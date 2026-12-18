import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";

import crest from "../assets/ksv-logo.webp";
import { useAuth } from "../context/AuthContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import { apexService } from "../services/apexService";
import { patchCachedPortal } from "../utils/apexCache";
import { withNext } from "../utils/nextPath";
import { apiMessage, formatClock, plural } from "./apexUtils";
import { StageSkeleton } from "./ApexSkeletons";
import RayField from "./RayField";
import ScoreRing from "./ScoreRing";
import "./apex.css";

const PORTAL_PATH = "/apex-quantum/portal";
const ADMIN_QUIZZES_PATH = "/admin/apex?tab=quizzes";
const SAVE_DELAY_MS = 500;
const LOW_TIME_SECONDS = 60;
// A short loss of focus, such as a browser prompt, is not leaving. Right after entering full
// screen the browser may show such a prompt for longer.
const AWAY_MS = 1000;
const FULLSCREEN_PROMPT_MS = 5000;
const LETTERS = "ABCDEF";

// Must be called directly from a click: browsers refuse full screen otherwise.
// Where the browser supports it (Chrome, Edge), keyboard lock also hands Esc, Alt+Tab,
// Ctrl+T and similar keys to the page. iPhones have no full screen API; there the quiz
// still covers the page and leaving it is still detected.
async function enterFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    // Newer browsers may ask for permission first; never hold the quiz up for that.
    await Promise.race([navigator.keyboard?.lock?.(), new Promise((done) => window.setTimeout(done, 1500))]);
  } catch {
    // The quiz works without it.
  }
}

function leaveFullscreen() {
  navigator.keyboard?.unlock?.();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

function LeaveDialog({ remaining, unanswered, submitting, error, warning, leftTooOften, onSubmit, onResume }) {
  const resumeRef = useRef(null);
  const timeUp = remaining === 0;
  // The quiz is over either way; only the final submit is still on its way.
  const isOver = timeUp || leftTooOften;
  let title = "Do you want to submit the quiz?";
  if (leftTooOften) title = "You left the quiz again";
  else if (timeUp) title = "Time is up";
  else if (warning) title = "Warning: you left the quiz";
  useEffect(() => resumeRef.current?.focus(), []);

  return (
    <div className="ax-dialog-wrap">
      <div
        className="ax-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ax-leave"
        aria-describedby="ax-leave-text"
      >
        <h2 id="ax-leave">{title}</h2>
        {warning && !isOver ? (
          <p className="ax-warning">If you switch to another app or tab again, your quiz is submitted automatically.</p>
        ) : null}
        <p id="ax-leave-text">
          {isOver
            ? error
              ? "Your last saved answers are safe and will be scored."
              : "Your answers are being submitted."
            : `${unanswered ? `${plural(unanswered, "question")} not answered yet.` : "You have answered every question."} The timer is still running.`}
        </p>
        <p className="ax-dialog-clock" role="timer">
          {formatClock(remaining)}
        </p>
        {error ? (
          <p className="ax-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="ax-actions">
          <button type="button" className="ax-btn ax-btn-flame" onClick={onSubmit} disabled={submitting}>
            {submitting ? "Submitting..." : isOver ? "Submit again" : "Yes, submit"}
          </button>
          {isOver ? null : (
            <button
              type="button"
              className="ax-btn ax-btn-line"
              onClick={onResume}
              disabled={submitting}
              ref={resumeRef}
            >
              No, continue quiz
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Intro({ quiz, trial, starting, error, onStart }) {
  const resuming = Boolean(quiz.attempt);
  const crestRef = useRef(null);
  return (
    <>
      <RayField anchorRef={crestRef} />
      <section className="ax-intro">
        <img src={crest} alt="Kadi Sarva Vishwavidyalaya crest" width="222" height="228" ref={crestRef} />
        <h1>{quiz.title}</h1>
        <p className="ax-quiz-facts">
          <strong>{quiz.duration_minutes}</strong> min
          <i aria-hidden="true" />
          <strong>{quiz.question_count}</strong> {quiz.question_count === 1 ? "question" : "questions"}
        </p>
        {trial ? (
          <p className="ax-warning">
            Testing only: nothing is saved and participants never see this run. There is no full screen and leaving is
            not counted.{" "}
            {quiz.jumbled
              ? "Questions and options are jumbled, as participants will get them."
              : "Jumbled is off for this quiz, so it runs in the saved order."}{" "}
            After you submit you see the score and every correct answer.
          </p>
        ) : (
          <ul>
            <li>The quiz opens in full screen. One timer covers all the questions.</li>
            <li>
              Do not switch to another app or tab, reload or close this page. The first time you get a warning; the
              second time your quiz is submitted automatically.
            </li>
            <li>Pressing Esc asks whether you want to submit. The timer keeps running.</li>
            <li>When the time ends, your answers are submitted automatically.</li>
            <li>You can take this quiz once.</li>
          </ul>
        )}
        {error ? (
          <p className="ax-error" role="alert">
            {error}
          </p>
        ) : null}
        {resuming ? (
          <p className="ax-warning">
            Your quiz is still running. Coming back after closing the page counts as leaving it.
          </p>
        ) : null}
        {resuming || quiz.can_start ? (
          <button type="button" className="ax-btn ax-btn-flame ax-btn-lg" onClick={onStart} disabled={starting}>
            {starting ? "Starting..." : resuming ? "Resume quiz" : trial ? "Start trial" : "Start quiz"}
          </button>
        ) : (
          <p>This quiz has closed.</p>
        )}
        <Link to={trial ? ADMIN_QUIZZES_PATH : PORTAL_PATH}>{trial ? "Back to quizzes" : "Back to program"}</Link>
      </section>
    </>
  );
}

// Sent by the server only when the admin shows the answers of this quiz.
function Review({ questions }) {
  return (
    <div className="ax-review">
      <h2>Questions and answers</h2>
      <ol>
        {questions.map((question, index) => {
          const isRight = question.chosen === question.correct;
          const isSkipped = question.chosen === null;
          return (
            <li key={index}>
              <p className={`ax-review-mark ${isRight ? "is-right" : "is-wrong"}`}>
                Question {index + 1}: {isRight ? "Correct" : isSkipped ? "Not answered" : "Wrong"}
              </p>
              <h3>{question.text}</h3>
              <ul>
                {question.options.map((option, position) => {
                  const isCorrect = position === question.correct;
                  const isChosen = position === question.chosen;
                  return (
                    <li key={position} className={isCorrect ? "is-right" : isChosen ? "is-wrong" : ""}>
                      <b>{LETTERS[position]}</b>
                      <span>{option}</span>
                      {isCorrect || isChosen ? (
                        <em>
                          {isCorrect && isChosen
                            ? "Your answer, correct"
                            : isCorrect
                              ? "Correct answer"
                              : "Your answer"}
                        </em>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Result({ quiz, result, trial, onTryAgain }) {
  const ringRef = useRef(null);
  return (
    <section className="ax-result">
      <RayField anchorRef={ringRef} />
      <h1>{trial ? "Trial submitted" : "Quiz submitted"}</h1>
      <p>{quiz.title}</p>
      {trial ? <p className="ax-warning">Trial run: this score is not saved anywhere.</p> : null}
      {result.leave_count >= result.max_leaves ? (
        <p className="ax-warning">It was submitted automatically because you left the quiz twice.</p>
      ) : null}
      <div ref={ringRef}>
        <ScoreRing score={result.score} total={result.total} />
      </div>
      <dl>
        <div>
          <dt>Answered</dt>
          <dd>
            {result.answered} of {result.total}
          </dd>
        </div>
        <div>
          <dt>Time taken</dt>
          <dd>{formatClock(result.time_taken_seconds)}</dd>
        </div>
      </dl>
      {trial ? (
        <div className="ax-actions">
          <button type="button" className="ax-btn ax-btn-flame ax-btn-lg" onClick={onTryAgain}>
            Try again
          </button>
          <Link className="ax-btn ax-btn-line ax-btn-lg" to={ADMIN_QUIZZES_PATH} replace>
            Back to quizzes
          </Link>
        </div>
      ) : (
        <Link className="ax-btn ax-btn-flame ax-btn-lg" to={PORTAL_PATH} replace>
          Back to program
        </Link>
      )}
      {result.review ? <Review questions={result.review} /> : null}
    </section>
  );
}

function RunningQuiz({ quiz, attempt, trial, onFinished }) {
  const { questions } = attempt;
  const [answers, setAnswers] = useState(attempt.answers);
  const [current, setCurrent] = useState(0);
  const [remaining, setRemaining] = useState(Math.ceil(attempt.remaining_seconds));
  // Reopening a running quiz already counted as leaving, so that warning shows at once.
  const [leaving, setLeaving] = useState(attempt.leave_count > 0);
  const [warning, setWarning] = useState(attempt.leave_count > 0);
  const [leaveCount, setLeaveCount] = useState(attempt.leave_count);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const submittingRef = useRef(false);
  const timeUpRef = useRef(false);
  const isAwayRef = useRef(false);
  const promptUntilRef = useRef(0);

  const question = questions[current];
  const answeredCount = Object.keys(answers).length;
  const isLast = current === questions.length - 1;

  const submit = async (leaves = leaveCount) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    try {
      const response = trial
        ? await apexService.submitQuizTrial(quiz.id, attempt.token, answers)
        : await apexService.submitQuiz(attempt.id, answers, leaves);
      onFinished(response.data);
    } catch (requestError) {
      submittingRef.current = false;
      setSubmitting(false);
      setLeaving(true);
      setError(apiMessage(requestError, "The quiz could not be submitted. Please try again."));
    }
  };

  const resume = () => {
    setLeaving(false);
    setWarning(false);
    setError("");
    promptUntilRef.current = Date.now() + FULLSCREEN_PROMPT_MS;
    if (!trial) enterFullscreen();
  };

  const choose = (option) => setAnswers((prev) => ({ ...prev, [current]: option }));
  const goTo = (index) => setCurrent(Math.min(questions.length - 1, Math.max(0, index)));

  const onTick = useEffectEvent((deadline) => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    setRemaining(left);
    if (left === 0 && !timeUpRef.current) {
      timeUpRef.current = true;
      submit();
    }
  });

  useEffect(() => {
    const timer = window.setInterval(() => onTick(attempt.deadline), 250);
    return () => window.clearInterval(timer);
  }, [attempt]);

  useEffect(() => {
    // A trial is never saved, so its answers only go to the server on submit.
    if (trial || answers === attempt.answers) return undefined;
    const timer = window.setTimeout(() => {
      apexService
        .saveAnswers(attempt.id, answers, leaveCount)
        .then(() => setSaveFailed(false))
        .catch(() => setSaveFailed(true));
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [answers, attempt, leaveCount, trial]);

  const askToLeave = useEffectEvent(() => {
    if (!submittingRef.current) setLeaving(true);
  });

  const onAway = useEffectEvent(() => {
    if (trial || isAwayRef.current || submittingRef.current) return;
    isAwayRef.current = true;
    const leaves = leaveCount + 1;
    setLeaveCount(leaves);
    setWarning(true);
    setLeaving(true);
    if (leaves >= attempt.max_leaves) submit(leaves);
    // If this save is lost, the next one carries the same count.
    else apexService.saveAnswers(attempt.id, answers, leaves).catch(() => setSaveFailed(true));
  });

  const onKeyDown = useEffectEvent((event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      askToLeave();
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey || /^F\d+$/.test(event.key)) {
      event.preventDefault();
      return;
    }
    if (leaving) return;
    const option = /^[1-6]$/.test(event.key) ? Number(event.key) - 1 : LETTERS.indexOf(event.key.toUpperCase());
    if (event.key === "ArrowRight") goTo(current + 1);
    else if (event.key === "ArrowLeft") goTo(current - 1);
    else if (event.key.length === 1 && option >= 0 && option < question.options.length) choose(option);
  });

  useEffect(() => {
    let blurTimer = 0;
    let isUnloading = false;
    promptUntilRef.current = Date.now() + FULLSCREEN_PROMPT_MS;
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) askToLeave();
    };
    const onReturn = () => {
      if (!document.hidden && document.hasFocus()) isAwayRef.current = false;
    };
    const onVisibility = () => {
      if (!document.hidden) onReturn();
      // A reload also hides the page; the server counts that when the quiz is reopened.
      else if (!isUnloading) onAway();
    };
    // Covers switching to another window while this one stays visible.
    const onBlur = () => {
      window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(
        () => {
          if (!document.hasFocus()) onAway();
        },
        Math.max(AWAY_MS, promptUntilRef.current - Date.now()),
      );
    };
    const onUnload = (event) => {
      event.preventDefault();
      isUnloading = true;
      // Runs only if the person chose to stay.
      window.setTimeout(() => {
        isUnloading = false;
      }, 500);
    };
    const onBack = () => {
      window.history.pushState(window.history.state, "", window.location.href);
      askToLeave();
    };
    const onMenu = (event) => event.preventDefault();
    const onKey = (event) => onKeyDown(event);

    // A spare history entry, so the browser's Back button asks first instead of leaving.
    window.history.pushState(window.history.state, "", window.location.href);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("contextmenu", onMenu);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onReturn);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("popstate", onBack);
    return () => {
      window.clearTimeout(blurTimer);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("contextmenu", onMenu);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("popstate", onBack);
    };
  }, []);

  return (
    <>
      <div className={`ax-run ${remaining <= LOW_TIME_SECONDS ? "is-low" : ""}`.trim()} inert={leaving || submitting}>
        <div className="ax-fuse" style={{ "--left": remaining / (quiz.duration_minutes * 60) }} aria-hidden="true" />
        <header className="ax-run-head">
          <img src={crest} alt="" width="222" height="228" />
          <p>
            <strong>{quiz.title}</strong>
            <span role="status">
              {saveFailed
                ? "Answers not saved yet. Check your connection."
                : `${answeredCount} of ${questions.length} answered`}
            </span>
          </p>
          <p className="ax-clock" role="timer" aria-label={`Time left ${formatClock(remaining)}`}>
            {formatClock(remaining)}
          </p>
        </header>

        <main className="ax-question" key={current}>
          <p className="ax-question-number">
            Question {current + 1} of {questions.length}
          </p>
          <h1 id="ax-question-text">{question.text}</h1>
          <div className="ax-options" role="radiogroup" aria-labelledby="ax-question-text">
            {question.options.map((option, index) => (
              <button
                key={index}
                type="button"
                role="radio"
                aria-checked={answers[current] === index}
                className="ax-option"
                onClick={() => choose(index)}
              >
                <span aria-hidden="true">
                  {answers[current] === index ? <Check size={20} strokeWidth={3} /> : LETTERS[index]}
                </span>
                {option}
              </button>
            ))}
          </div>
        </main>

        <footer className="ax-run-foot">
          <button
            type="button"
            className="ax-btn ax-btn-line"
            onClick={() => goTo(current - 1)}
            disabled={current === 0}
          >
            <ArrowLeft size={18} aria-hidden="true" /> Back
          </button>
          <ol className="ax-palette" aria-label="Questions">
            {questions.map((_, index) => (
              <li key={index}>
                <button
                  type="button"
                  className={index in answers ? "is-answered" : ""}
                  aria-current={index === current ? "step" : undefined}
                  aria-label={`Question ${index + 1}${index in answers ? ", answered" : ""}`}
                  onClick={() => goTo(index)}
                >
                  {index + 1}
                </button>
              </li>
            ))}
          </ol>
          {isLast ? (
            <button type="button" className="ax-btn ax-btn-flame" onClick={() => setLeaving(true)}>
              Submit quiz
            </button>
          ) : (
            <button type="button" className="ax-btn ax-btn-flame" onClick={() => goTo(current + 1)}>
              Next <ArrowRight size={18} aria-hidden="true" />
            </button>
          )}
        </footer>
      </div>
      {leaving || submitting ? (
        <LeaveDialog
          remaining={remaining}
          unanswered={questions.length - answeredCount}
          submitting={submitting}
          error={error}
          warning={warning}
          leftTooOften={leaveCount >= attempt.max_leaves}
          onSubmit={() => submit()}
          onResume={resume}
        />
      ) : null}
    </>
  );
}

export default function ApexQuiz({ trial = false }) {
  const { quizId } = useParams();
  const { isAuthenticated, loading: authLoading, user } = useAuth();
  const userId = user?.id;
  const [quiz, setQuiz] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [result, setResult] = useState(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  useDocumentMeta({ title: `${quiz?.title || "Quiz"} | Apex Quantum` });

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let active = true;
    (trial ? apexService.getQuizTrial(quizId) : apexService.getQuiz(quizId))
      .then((response) => {
        if (!active) return;
        setQuiz(response.data);
        setResult(response.data.result);
      })
      .catch((requestError) => active && setError(apiMessage(requestError, "The quiz could not be loaded.")));
    return () => {
      active = false;
    };
  }, [quizId, isAuthenticated, trial]);

  useEffect(() => leaveFullscreen, []);

  useEffect(() => {
    if (!result || trial) return;
    const attemptCard = { submitted: true, score: result.score, total: result.total };
    patchCachedPortal(userId, (portal) => ({
      ...portal,
      days: portal.days.map((day) => ({
        ...day,
        quizzes: day.quizzes.map((item) => (item.id === Number(quizId) ? { ...item, attempt: attemptCard } : item)),
      })),
    }));
  }, [result, quizId, userId, trial]);

  const handleFinished = (data) => {
    setAttempt(null);
    setResult(data);
    leaveFullscreen();
  };

  const handleStart = async () => {
    setStarting(true);
    setError("");
    const fullscreen = trial ? null : enterFullscreen();
    try {
      const { data } = trial ? await apexService.startQuizTrial(quizId) : await apexService.startQuiz(quizId);
      const deadline = Date.now() + data.remaining_seconds * 1000;
      await fullscreen;
      if (data.submitted) handleFinished(data);
      else setAttempt({ ...data, deadline });
    } catch (requestError) {
      leaveFullscreen();
      setError(apiMessage(requestError, "The quiz could not be started. Please try again."));
    } finally {
      setStarting(false);
    }
  };

  if (!authLoading && !isAuthenticated) {
    return <Navigate to={withNext("/login", `/apex-quantum/quiz/${quizId}`)} replace />;
  }

  let content;
  if (result) content = <Result quiz={quiz} result={result} trial={trial} onTryAgain={() => setResult(null)} />;
  else if (attempt) content = <RunningQuiz quiz={quiz} attempt={attempt} trial={trial} onFinished={handleFinished} />;
  else if (quiz) {
    content = <Intro quiz={quiz} trial={trial} starting={starting} error={error} onStart={handleStart} />;
  }
  else if (error) {
    content = (
      <section className="ax-intro" role="alert">
        <h1>Quiz unavailable</h1>
        <p>{error}</p>
        <Link className="ax-btn ax-btn-flame" to={trial ? ADMIN_QUIZZES_PATH : PORTAL_PATH}>
          {trial ? "Back to quizzes" : "Back to program"}
        </Link>
      </section>
    );
  } else content = <StageSkeleton />;

  return <div className="ax ax-stage">{content}</div>;
}
