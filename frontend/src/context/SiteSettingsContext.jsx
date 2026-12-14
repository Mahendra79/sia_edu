import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { analyticsService } from "../services/analyticsService";
import { useAuth } from "./AuthContext";

const SiteSettingsContext = createContext(null);

// Site-wide switches set by the admin. The chatbot counts as off until the server
// says otherwise, so it never flashes on screen while the setting loads.
export function SiteSettingsProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let active = true;
    analyticsService
      .getSiteSettings()
      .then((response) => active && setEnabled(response.data.chatbot_enabled))
      .catch(() => active && setEnabled(false));
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const setChatbotEnabled = useCallback(async (value) => {
    const response = await analyticsService.updateSiteSettings({ chatbot_enabled: value });
    setEnabled(response.data.chatbot_enabled);
  }, []);

  const chatbotEnabled = isAuthenticated && enabled;
  const value = useMemo(() => ({ chatbotEnabled, setChatbotEnabled }), [chatbotEnabled, setChatbotEnabled]);

  return <SiteSettingsContext.Provider value={value}>{children}</SiteSettingsContext.Provider>;
}

export function useSiteSettings() {
  const context = useContext(SiteSettingsContext);
  if (!context) {
    throw new Error("useSiteSettings must be used within SiteSettingsProvider.");
  }
  return context;
}
