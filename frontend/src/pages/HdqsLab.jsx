import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import { useTheme } from "../context/ThemeContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import MainLayout from "../layouts/MainLayout";
import "./HdqsLab.css";

// Bump when public/hdqs-lab/index.html changes so browsers fetch the new version.
const LAB_VERSION = "8.3-5";

export default function HdqsLab() {
  const { theme } = useTheme();
  const { hash } = useLocation();
  const frameRef = useRef(null);
  const [ready, setReady] = useState(false);
  // Fixed for the visit: later theme changes go through postMessage, so switching
  // theme never reloads the lab or loses the circuit being built.
  const [initialTheme] = useState(theme);

  useDocumentMeta({
    title: "HDQS Quantum Visual Lab | SIA Software Innovations",
    description:
      "Build and run quantum circuits in your browser, with live Bloch spheres, phase wheels, noise channels and step-by-step demonstrations.",
    path: "/hdqs-visual-lab",
  });

  const sendTheme = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage({ type: "sia-education-theme", theme }, window.location.origin);
  }, [theme]);

  useEffect(() => {
    sendTheme();
  }, [sendTheme]);

  const handleLoad = () => {
    sendTheme();
    setReady(true);
  };

  // A shared link (/hdqs-visual-lab#circuit=...) opens that circuit in the lab.
  const circuitHash = hash.startsWith("#circuit=") ? hash : "";

  return (
    <MainLayout contentClassName="hdqs-lab-page" showFooter={false}>
      {!ready ? (
        <div className="hdqs-lab-loading" role="status" aria-live="polite">
          <div className="spinner" />
          <span>Loading HDQS Quantum Visual Lab…</span>
        </div>
      ) : null}
      <iframe
        ref={frameRef}
        className={`hdqs-lab-frame ${ready ? "is-ready" : ""}`.trim()}
        src={`/hdqs-lab/index.html?theme=${initialTheme}&v=${LAB_VERSION}${circuitHash}`}
        title="HDQS Quantum Visual Lab"
        allow="clipboard-write"
        onLoad={handleLoad}
      />
    </MainLayout>
  );
}
