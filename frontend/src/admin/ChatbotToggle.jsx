import { useState } from "react";

import { useSiteSettings } from "../context/SiteSettingsContext";
import { useToast } from "../context/ToastContext";

export default function ChatbotToggle() {
  const { chatbotEnabled, setChatbotEnabled } = useSiteSettings();
  const { addToast } = useToast();
  const [saving, setSaving] = useState(false);

  const handleToggle = async () => {
    const next = !chatbotEnabled;
    setSaving(true);
    try {
      await setChatbotEnabled(next);
      addToast({ type: "success", message: next ? "Chatbot is on for everyone." : "Chatbot is off everywhere." });
    } catch {
      addToast({ type: "error", message: "Could not change the chatbot setting. Please try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel-card chatbot-toggle">
      <div>
        <h2 id="chatbot-toggle-label">Chatbot</h2>
        <p className="meta-note">
          {chatbotEnabled ? "On: logged-in users see the chat button." : "Off: hidden on every page, for everyone."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        className="toggle-switch"
        aria-checked={chatbotEnabled}
        aria-labelledby="chatbot-toggle-label"
        onClick={handleToggle}
        disabled={saving}
      />
    </section>
  );
}
