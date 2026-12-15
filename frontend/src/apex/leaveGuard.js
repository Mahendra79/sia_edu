import { useEffect, useEffectEvent, useRef } from "react";

// A short loss of focus, such as a browser prompt, is not leaving. Right after entering full
// screen the browser may show such a prompt for longer.
const AWAY_MS = 1000;
const FULLSCREEN_PROMPT_MS = 5000;

// Must be called directly from a click: browsers refuse full screen otherwise. Where the browser
// supports it, keyboard lock also hands Esc, Alt+Tab and similar keys to the page.
export async function enterFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    await Promise.race([navigator.keyboard?.lock?.(), new Promise((done) => window.setTimeout(done, 1500))]);
  } catch {
    // It works without full screen too; leaving is still noticed.
  }
}

export function leaveFullscreen() {
  navigator.keyboard?.unlock?.();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// While `active`, calls onAway when the person switches tab, app or window, and onAsk when they
// try to leave on purpose: leaving full screen, Esc, or the browser's Back button.
// Returns a function to call after going back to full screen, so its prompt does not count.
export function useLeaveGuard({ active, onAway, onAsk }) {
  const promptUntil = useRef(0);
  const away = useEffectEvent(onAway);
  const ask = useEffectEvent(onAsk);

  useEffect(() => {
    if (!active) return undefined;
    let blurTimer = 0;
    let isAway = false;
    let isUnloading = false;
    promptUntil.current = Date.now() + FULLSCREEN_PROMPT_MS;
    const goneAway = () => {
      if (isAway) return;
      isAway = true;
      away();
    };
    const onReturn = () => {
      if (!document.hidden && document.hasFocus()) isAway = false;
    };
    const onVisibility = () => {
      if (!document.hidden) onReturn();
      // A reload also hides the page; the server counts that when the challenge is reopened.
      else if (!isUnloading) goneAway();
    };
    // Covers another window coming to the front while this one stays visible. Clicking into
    // the game frame also blurs this window, but focus is then still inside the page.
    const onBlur = () => {
      window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(
        () => {
          if (!document.hasFocus()) goneAway();
        },
        Math.max(AWAY_MS, promptUntil.current - Date.now()),
      );
    };
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) ask();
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
      ask();
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        ask();
      } else if (event.ctrlKey || event.altKey || event.metaKey || /^F\d+$/.test(event.key)) {
        event.preventDefault();
      }
    };
    const onMenu = (event) => event.preventDefault();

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
  }, [active]);

  return () => {
    promptUntil.current = Date.now() + FULLSCREEN_PROMPT_MS;
  };
}
