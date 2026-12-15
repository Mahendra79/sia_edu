import { useEffect, useState } from "react";

const SLOW_MS = 7000;

// The server sleeps when nobody uses it, and the first visit waits for it to start.
export function useSlowServer() {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return isSlow;
}
