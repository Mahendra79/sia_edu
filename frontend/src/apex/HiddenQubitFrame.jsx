import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { apexService } from "../services/apexService";
import { apiMessage } from "./apexUtils";
import LeaveDialog from "./LeaveDialog";
import { enterFullscreen, leaveFullscreen, useLeaveGuard } from "./leaveGuard";

const PORTAL_PATH = "/apex-quantum/portal?section=challenges";

const withMessage = (fallback) => (error) => {
  throw new Error(apiMessage(error, fallback));
};

// The games that keep their own page. `bridge` is the name the page uses to reach this one:
// parent[bridge].
export const GAME_PAGES = {
  hidden_qubit: { src: "/apex-games/hidden-qubit.html", title: "The Hidden Qubit", bridge: "hiddenQubit" },
  phase_run: { src: "/apex-games/phase-run.html", title: "Phase Run", bridge: "phaseRun" },
};

// Shows a game's own page full screen. The page asks this one to reach the server,
// so it uses the site's login, and the answers, scores and clock stay on the server.
// Leaving works as in a quiz: the first time is a warning, the second finishes the challenge.
export default function HiddenQubitFrame({ challengeId, userName, onFinished, game = GAME_PAGES.hidden_qubit }) {
  const { src, title, bridge } = game;
  const navigate = useNavigate();
  // The run being played on this page: { id, leaves }.
  const [run, setRun] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Reloading the frame makes the page show the results the server now has.
  const [frameKey, setFrameKey] = useState(0);
  // Set as soon as the run ends. Leaving full screen at the end can be noticed before the page
  // has updated, and must not ask whether to leave.
  const ended = useRef(false);

  useEffect(() => {
    const stop = () => {
      ended.current = true;
      setRun(null);
      setDialog(null);
      leaveFullscreen();
    };
    window[bridge] = {
      user: userName,
      load: () =>
        apexService
          .getChallenge(challengeId)
          .then(({ data }) => data)
          .catch(withMessage("The challenge could not be loaded.")),
      // Called from the Start or Resume click, which full screen needs.
      start: () => {
        const fullscreen = enterFullscreen();
        return apexService
          .startChallenge(challengeId)
          .then(async ({ data }) => {
            await fullscreen;
            if (data.finished) stop();
            else {
              ended.current = false;
              setRun({ id: data.id, leaves: data.leave_count });
              // Coming back after closing the page already counted as leaving.
              setDialog(data.leave_count > 0 ? "warning" : null);
            }
            return data;
          })
          .catch((requestError) => {
            leaveFullscreen();
            return withMessage("The challenge could not be started. Please try again.")(requestError);
          });
      },
      play: (attemptId, payload) =>
        apexService
          .playChallenge(attemptId, payload)
          .then(({ data }) => data)
          .catch(withMessage("That was not saved. Please try again.")),
      finished: (result) => {
        stop();
        onFinished(result);
      },
      back: () => navigate(PORTAL_PATH),
    };
    return () => {
      delete window[bridge];
    };
  }, [challengeId, userName, onFinished, navigate, bridge]);

  useEffect(() => leaveFullscreen, []);

  const send = async (payload) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await apexService.playChallenge(run.id, payload);
      if (data.finished) {
        ended.current = true;
        setRun(null);
        setDialog(null);
        leaveFullscreen();
        setFrameKey((key) => key + 1);
      }
    } catch (requestError) {
      setError(apiMessage(requestError, "That was not saved. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const allowPrompt = useLeaveGuard({
    active: Boolean(run),
    onAway: () => {
      if (ended.current) return;
      const leaves = run.leaves + 1;
      setRun({ ...run, leaves });
      setDialog("warning");
      // On the second time the server finishes the challenge.
      send({ action: "leave", leave_count: leaves });
    },
    onAsk: () => {
      if (!ended.current) setDialog((open) => open || "ask");
    },
  });

  return (
    <>
      <iframe
        key={frameKey}
        className="hq-frame"
        title={title}
        src={src}
        inert={Boolean(dialog)}
      />
      {dialog ? (
        <LeaveDialog
          mode={dialog}
          busy={busy}
          error={error}
          onBack={() => {
            setDialog(null);
            allowPrompt();
            enterFullscreen();
          }}
          onFinish={() => send({ action: "finish" })}
        />
      ) : null}
    </>
  );
}
