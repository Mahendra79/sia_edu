import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { apexService } from "../services/apexService";
import { apiMessage } from "./apexUtils";

const PORTAL_PATH = "/apex-quantum/portal?section=challenges";

const withMessage = (fallback) => (error) => {
  throw new Error(apiMessage(error, fallback));
};

// Shows the original Hidden Qubit page full screen. The page asks this one to reach the server,
// so it uses the site's login, and the answers, scores and clock stay on the server.
export default function HiddenQubitFrame({ challengeId, userName, onFinished }) {
  const navigate = useNavigate();

  useEffect(() => {
    window.hiddenQubit = {
      user: userName,
      load: () =>
        apexService
          .getChallenge(challengeId)
          .then(({ data }) => data)
          .catch(withMessage("The challenge could not be loaded.")),
      start: () =>
        apexService
          .startChallenge(challengeId)
          .then(({ data }) => data)
          .catch(withMessage("The challenge could not be started. Please try again.")),
      play: (attemptId, payload) =>
        apexService
          .playChallenge(attemptId, payload)
          .then(({ data }) => data)
          .catch(withMessage("That was not saved. Please try again.")),
      finished: onFinished,
      back: () => navigate(PORTAL_PATH),
    };
    return () => {
      delete window.hiddenQubit;
    };
  }, [challengeId, userName, onFinished, navigate]);

  return <iframe className="hq-frame" title="The Hidden Qubit" src="/apex-games/hidden-qubit.html" />;
}
