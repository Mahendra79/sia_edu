import { useState } from "react";
import { CalendarClock, Download, FileText, Search, Trash2 } from "lucide-react";

import { apiMessage, formatBytes } from "../apex/apexUtils";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { spanText, StatTile, StatusBadge, Switch, useNow } from "./ApexAdminBits";
import { dateTime, exportRows, fromIndiaInput, toIndiaInput, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";

const FILTERS = [
  { id: "all", label: "Everyone", test: () => true },
  { id: "student", label: "Student researchers", test: (idea) => idea.researcher_type === "student" },
  { id: "faculty", label: "Faculty researchers", test: (idea) => idea.researcher_type === "faculty" },
  { id: "document", label: "With a document", test: (idea) => Boolean(idea.file_name) },
];
// Longer abstracts start folded, with "Read more".
const FOLD_AT = 420;
// Edited this long after the first save counts as a change worth showing.
const CHANGED_AFTER_MS = 60 * 1000;

function researchState(settings, now) {
  const closesAt = settings.closes_at ? new Date(settings.closes_at).getTime() : null;
  if (!settings.is_active) {
    return {
      tone: "muted",
      badge: "Hidden",
      text: "Participants do not see Rising Researcher at all, not even ideas they already sent.",
    };
  }
  if (closesAt && closesAt <= now) {
    return {
      tone: "danger",
      badge: "Closed",
      text: `Stopped taking ideas ${spanText(now - closesAt)} ago. Participants who sent one can still read it.`,
    };
  }
  return {
    tone: "success",
    badge: "Accepting ideas",
    text: closesAt
      ? `Participants can submit and change ideas for ${spanText(closesAt - now)} more.`
      : "Participants can submit and change ideas. No closing time is set.",
  };
}

function SettingsPanel({ data, isAdmin, onSaved, filter, onFilter }) {
  const { addToast } = useToast();
  const now = useNow();
  const [busy, setBusy] = useState("");
  // null until the admin edits the box, so a new closing time from the server shows at once.
  const [closeInput, setCloseInput] = useState(null);
  const saved = toIndiaInput(data.closes_at);
  const value = closeInput ?? saved;
  const state = researchState(data, now);
  const count = (id) => data.ideas.filter(FILTERS.find((item) => item.id === id).test).length;

  const save = async (key, payload, message) => {
    setBusy(key);
    try {
      const { data: next } = await apexService.saveResearchSettings(payload);
      onSaved(next);
      setCloseInput(null);
      addToast({ type: "success", message });
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not change that.") });
    } finally {
      setBusy("");
    }
  };

  const tile = (id, label, tone) => (
    <StatTile
      label={label}
      value={count(id)}
      tone={tone}
      active={filter === id}
      onClick={() => onFilter(filter === id ? "all" : id)}
    />
  );

  return (
    <section className={`panel-card apex-hero is-${state.tone}`}>
      <div className="apex-hero-top">
        <div className="apex-hero-title">
          <p className="apex-eyebrow">Rising Researcher</p>
          <h2>Research idea submissions</h2>
          <p className="apex-hero-state">
            <StatusBadge tone={state.tone}>{state.badge}</StatusBadge>
            <span>{state.text}</span>
          </p>
        </div>
        <Switch
          checked={data.is_active}
          onChange={(isActive) =>
            save(
              "active",
              { is_active: isActive },
              isActive ? "Rising Researcher is shown to participants." : "Rising Researcher is hidden from participants.",
            )
          }
          busy={busy === "active"}
          disabled={!isAdmin}
          label="Show to participants"
          hint={data.is_active ? "The button is on their program page." : "Off: the button and page are gone."}
        />
      </div>

      <form
        className="apex-close-time"
        onSubmit={(event) => {
          event.preventDefault();
          save("time", { closes_at: fromIndiaInput(value) }, value ? "Closing time saved." : "Closing time removed.");
        }}
      >
        <label htmlFor="apex-research-close">
          <CalendarClock size={18} aria-hidden="true" />
          Stop taking ideas at <span className="apex-optional">India time, optional</span>
        </label>
        <div className="apex-input-row">
          <input
            id="apex-research-close"
            type="datetime-local"
            value={value}
            onChange={(event) => setCloseInput(event.target.value)}
            disabled={!isAdmin}
          />
          {isAdmin ? (
            <>
              <button type="submit" className="btn btn-primary" disabled={Boolean(busy) || value === saved}>
                {busy === "time" ? "Saving..." : "Save time"}
              </button>
              {data.closes_at ? (
                <button
                  type="button"
                  className="btn btn-muted"
                  disabled={Boolean(busy)}
                  onClick={() => save("time", { closes_at: null }, "Closing time removed.")}
                >
                  No closing time
                </button>
              ) : null}
            </>
          ) : null}
        </div>
        <small className="apex-help">
          After this time participants cannot submit or change ideas; they can still read their own. Leave it empty to
          stay open until you hide it.
        </small>
      </form>

      <div className="apex-stats" aria-label="Ideas by kind, select one to show only those ideas">
        {tile("all", "Ideas received", "accent")}
        {tile("student", "Student researchers", "muted")}
        {tile("faculty", "Faculty researchers", "muted")}
        {tile("document", "With a document", "muted")}
      </div>
    </section>
  );
}

function IdeaCard({ idea, open, onToggle, isAdmin, onDelete }) {
  const long = idea.abstract.length > FOLD_AT;
  const changed = new Date(idea.updated_at) - new Date(idea.created_at) > CHANGED_AFTER_MS;
  return (
    <li className="apex-idea-card">
      <div className="apex-idea-top">
        <StatusBadge tone={idea.researcher_type === "faculty" ? "accent" : "success"}>
          {idea.researcher_type_label}
        </StatusBadge>
        <span className="meta-note">
          Sent {dateTime(idea.created_at)}
          {changed ? `, changed ${dateTime(idea.updated_at)}` : ""}
        </span>
      </div>
      <h3>{idea.title}</h3>
      <p className="apex-idea-person">
        <strong>{idea.name}</strong>
        {[idea.designation, idea.organization].filter(Boolean).map((part) => (
          <span key={part}>{part}</span>
        ))}
        {idea.email ? <a href={`mailto:${idea.email}`}>{idea.email}</a> : null}
      </p>
      <p className={`apex-idea-abstract ${long && !open ? "is-folded" : ""}`.trim()}>{idea.abstract}</p>
      {long ? (
        <button type="button" className="apex-link-btn" aria-expanded={open} onClick={onToggle}>
          {open ? "Show less" : "Read the whole abstract"}
        </button>
      ) : null}
      <div className="apex-idea-foot">
        {idea.file_url ? (
          <a className="apex-file-chip" href={idea.file_url}>
            <FileText size={18} aria-hidden="true" />
            <span>
              <strong>{idea.file_name}</strong>
              <small>{formatBytes(idea.file_size)}</small>
            </span>
            <Download size={16} aria-hidden="true" className="apex-file-chip-go" />
          </a>
        ) : (
          <span className="meta-note">No supporting document</span>
        )}
        {isAdmin ? (
          <button type="button" className="btn btn-muted btn-icon apex-delete" onClick={() => onDelete(idea)}>
            <Trash2 size={16} aria-hidden="true" /> Delete
          </button>
        ) : null}
      </div>
    </li>
  );
}

export function ResearchIdeasTab({ askConfirm }) {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [data, reload, change, error] = useList(apexService.getAdminResearchIdeas, "Could not load the research ideas.");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState(() => new Set());

  // An older visit may have cached the list in its previous shape; wait for the new one.
  if (!data || !Array.isArray(data.ideas)) return <ApexLoading panel error={error} onRetry={reload} />;

  const words = query.trim().toLowerCase();
  const activeFilter = FILTERS.find((item) => item.id === filter);
  const shown = data.ideas.filter(
    (idea) =>
      activeFilter.test(idea) &&
      (!words ||
        [idea.title, idea.name, idea.organization, idea.email, idea.abstract].join(" ").toLowerCase().includes(words)),
  );

  const toggleOpen = (id) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleExport = () =>
    exportRows(
      "rising-researcher-ideas.csv",
      [
        { key: "name", label: "Name" },
        { key: "organization", label: "Organization" },
        { key: "designation", label: "Designation" },
        { key: "email", label: "Email" },
        { key: "researcher_type_label", label: "Type" },
        { key: "title", label: "Title" },
        { key: "abstract", label: "Abstract" },
        { key: "file_name", label: "Supporting document" },
        { key: "submitted", label: "Submitted" },
        { key: "changed", label: "Last changed" },
      ],
      shown.map((idea) => ({ ...idea, submitted: dateTime(idea.created_at), changed: dateTime(idea.updated_at) })),
    );

  const handleDelete = (idea) =>
    askConfirm({
      title: `Delete "${idea.title}"?`,
      message: `${idea.name}'s idea and its supporting document will be deleted. They can submit a new one while ideas are being accepted.`,
      confirmText: "Delete idea",
      action: async () => {
        await apexService.deleteResearchIdea(idea.id);
        change((prev) => ({ ...prev, ideas: prev.ideas.filter((item) => item.id !== idea.id) }));
        addToast({ type: "success", message: "Research idea deleted." });
      },
    });

  return (
    <div className="apex-admin-stack">
      <SettingsPanel data={data} isAdmin={isAdmin} onSaved={change} filter={filter} onFilter={setFilter} />

      <section className="panel-card">
        <div className="apex-list-head">
          <div>
            <h2>Ideas</h2>
            <p className="meta-note">
              Showing {shown.length} of {data.ideas.length}. Submitting is optional for participants.
            </p>
          </div>
          <div className="apex-list-tools">
            <label className="apex-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title, name or abstract"
                aria-label="Search ideas"
              />
            </label>
            <button type="button" className="btn btn-muted btn-icon" onClick={handleExport} disabled={!shown.length}>
              <Download size={16} aria-hidden="true" /> CSV
            </button>
          </div>
        </div>
        <div className="apex-chips" role="group" aria-label="Show">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`apex-chip ${filter === item.id ? "is-active" : ""}`.trim()}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label} <span>{data.ideas.filter(item.test).length}</span>
            </button>
          ))}
        </div>

        {shown.length ? (
          <ul className="apex-idea-list">
            {shown.map((idea) => (
              <IdeaCard
                key={idea.id}
                idea={idea}
                open={openIds.has(idea.id)}
                onToggle={() => toggleOpen(idea.id)}
                isAdmin={isAdmin}
                onDelete={handleDelete}
              />
            ))}
          </ul>
        ) : (
          <p className="apex-empty">
            {data.ideas.length ? "No ideas match. Try another filter or search." : "No research ideas submitted yet."}
          </p>
        )}
      </section>
    </div>
  );
}
