import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { apexService } from "../services/apexService";
import { apiMessage } from "./apexUtils";

const PORTAL_PATH = "/apex-quantum/portal?section=challenges";

// The Quantum Core duel page. It reaches the server through parent.quantumCore, so it uses
// the site's login. Pairing, moves and the result are kept on the server.
export default function DuelFrame({ challengeId }) {
  const navigate = useNavigate();

  useEffect(() => {
    window.quantumCore = {
      duel: (payload) =>
        apexService
          .playDuel(challengeId, payload)
          .then(({ data }) => data)
          .catch((error) => {
            throw new Error(apiMessage(error, "Connection problem. Retrying…"));
          }),
      back: () => navigate(PORTAL_PATH),
    };
    return () => {
      delete window.quantumCore;
    };
  }, [challengeId, navigate]);

  return <iframe className="hq-frame" title="Quantum Core" src="/apex-games/quantum-core.html" />;
}
