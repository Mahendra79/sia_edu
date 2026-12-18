import { useState } from "react";
import { CalendarClock, Check, ChevronDown, Crown, Download, RotateCcw, Search, Users } from "lucide-react";

import { apiMessage, formatBytes } from "../apex/apexUtils";
import { CAPSTONE_SLOTS, CAPSTONE_STATUS, formatLimit } from "../apex/CapstoneSection";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { Meter, spanText, StatTile, StatusBadge, Switch, useNow } from "./ApexAdminBits";
import { dateTime, exportRows, fromIndiaInput, toIndiaInput, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";

const SHORT_SLOT = { zip: "ZIP", ppt: "PPT", doc: "DOCX" };
const STATUS_TONE = { not_started: "muted", draft: "warning", submitted: "success", late: "danger" };
const isSubmitted = (team) => team.status === "submitted" || team.status === "late";

const FILTERS = [
  { id: "all", label: "All teams", test: () => true },
  { id: "submitted", label: "Submitted", test: isSubmitted },
  { id: "draft", label: "Working on it", test: (team) => team.status === "draft" },
  { id: "not_started", label: "Not started", test: (team) => team.status === "not_started" },
  { id: "unlocked", label: "Re-upload on", test: (team) => team.unlocked },
];

// One sentence on what teams can do right now, so nobody has to work it out from the settings.
function capstoneState(data, now) {
  const deadline = data.deadline ? new Date(data.deadline).getTime() : null;
  if (!data.is_open) {
    return {
      tone: "muted",
      badge: "Hidden from teams",
      text: "Teams cannot see the capstone yet. Turn on “Open to teams” when it is ready.",
    };
  }
  if (deadline && deadline <= now) {
    return {
      tone: "danger",
      badge: "Deadline passed",
      text: `Closed ${spanText(now - deadline)} ago. Teams can only change their work if you allow a re-upload.`,
    };
  }
  return {
    tone: "success",
    badge: "Open to teams",
    text: deadline
      ? `Teams can upload and submit. The deadline is in ${spanText(deadline - now)}.`
      : "Teams can upload and submit. There is no deadline, so it stays open until you close it.",
  };
}

function Overview({ data, isAdmin, filter, onFilter, onSaved }) {
  const { addToast } = useToast();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const state = capstoneState(data, now);
  const count = (id) => data.teams.filter(FILTERS.find((item) => item.id === id).test).length;

  const setOpen = async (isOpen) => {
    setBusy(true);
    try {
      const { data: next } = await apexService.saveCapstoneSettings({ is_open: isOpen });
      onSaved(next);
      addToast({
        type: "success",
        message: isOpen ? "The capstone is open: teams can see it now." : "The capstone is hidden from teams.",
      });
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not change that.") });
    } finally {
      setBusy(false);
    }
  };

  const tile = (id, label, tone, note) => (
    <StatTile
      label={label}
      value={count(id)}
      note={note}
      tone={tone}
      active={filter === id}
      onClick={() => onFilter(filter === id ? "all" : id)}
    />
  );

  return (
    <section className={`panel-card apex-hero is-${state.tone}`}>
      <div className="apex-hero-top">
        <div className="apex-hero-title">
          <p className="apex-eyebrow">Capstone project</p>
          <h2>{data.title}</h2>
          <p className="apex-hero-state">
            <StatusBadge tone={state.tone}>{state.badge}</StatusBadge>
            <span>{state.text}</span>
          </p>
          <p className="apex-hero-facts">
            <span>
              <CalendarClock size={16} aria-hidden="true" />
              {data.deadline ? `Deadline ${dateTime(data.deadline)}` : "No deadline"}
            </span>
            <span>
              <Users size={16} aria-hidden="true" />
              {data.max_total_mb} MB per team, all files together
            </span>
          </p>
        </div>
        <Switch
          checked={data.is_open}
          onChange={setOpen}
          busy={busy}
          disabled={!isAdmin}
          label="Open to teams"
          hint={data.is_open ? "Teams see it in their menu." : "Off: teams do not see it."}
        />
      </div>

      <div className="apex-stats" aria-label="Teams by progress, select one to show only those teams">
        {tile("submitted", "Submitted", "success", `of ${data.teams.length} teams`)}
        {tile("draft", "Working on it", "warning", "files added, not submitted")}
        {tile("not_started", "Not started", "muted", "nothing uploaded")}
        {tile("unlocked", "Re-upload on", "accent", "can change and submit again")}
      </div>

      <div className="apex-meters">
        <Meter
          label="Capstone files, all teams"
          used={data.storage.capstone_bytes}
          limit={data.storage.capstone_limit_bytes}
          limitText={formatLimit(data.storage.capstone_limit_bytes)}
          note="Uploads stop when this is full, to protect the database."
        />
        {data.storage.database_bytes ? (
          <Meter
            label="Whole database (Supabase free plan)"
            used={data.storage.database_bytes}
            limit={data.storage.database_limit_bytes}
            limitText={formatLimit(data.storage.database_limit_bytes)}
            note="Everything on the site: people, quizzes, activities and these files."
          />
        ) : null}
      </div>
    </section>
  );
}

function DetailsForm({ capstone, onSaved }) {
  const { addToast } = useToast();
  const initial = () => ({
    title: capstone.title,
    instructions: capstone.instructions,
    deadline: toIndiaInput(capstone.deadline),
    max_total_mb: capstone.max_total_mb,
  });
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const update = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const changed = JSON.stringify(form) !== JSON.stringify(initial());

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await apexService.saveCapstoneSettings({
        ...form,
        deadline: fromIndiaInput(form.deadline),
        max_total_mb: Number(form.max_total_mb),
      });
      addToast({ type: "success", message: "Capstone details saved." });
      onSaved(data);
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the capstone.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="panel-card apex-fold">
      <summary>
        <span>
          <strong>Capstone details</strong>
          <small>Title, instructions, deadline and size limit</small>
        </span>
        <ChevronDown size={20} aria-hidden="true" />
      </summary>
      <form className="apex-admin-form apex-fold-body" onSubmit={handleSubmit}>
        <fieldset className="apex-form-group">
          <legend>What teams see</legend>
          <label>
            Title
            <input value={form.title} onChange={update("title")} maxLength={200} required />
          </label>
          <label>
            Instructions <span className="apex-optional">optional</span>
            <textarea rows={4} value={form.instructions} onChange={update("instructions")} maxLength={5000} />
            <small className="apex-help">Shown to teams above the upload boxes. Line breaks are kept.</small>
          </label>
        </fieldset>
        <fieldset className="apex-form-group">
          <legend>Rules</legend>
          <div className="apex-admin-row">
            <label>
              Deadline, India time <span className="apex-optional">optional</span>
              <span className="apex-input-row">
                <input type="datetime-local" value={form.deadline} onChange={update("deadline")} />
                {form.deadline ? (
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={() => setForm((prev) => ({ ...prev, deadline: "" }))}
                  >
                    No deadline
                  </button>
                ) : null}
              </span>
              <small className="apex-help">After this, teams cannot change or submit unless you allow a re-upload.</small>
            </label>
            <label>
              Size limit per team (MB)
              <input
                type="number"
                min={1}
                max={capstone.max_team_mb}
                value={form.max_total_mb}
                onChange={update("max_total_mb")}
                required
              />
              <small className="apex-help">
                All of a team&apos;s files together, 1 to {capstone.max_team_mb} MB. Every team shares{" "}
                {formatLimit(capstone.storage.capstone_limit_bytes)}.
              </small>
            </label>
          </div>
        </fieldset>
        <div className="apex-form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving || !changed}>
            {saving ? "Saving..." : "Save details"}
          </button>
          {changed ? (
            <button type="button" className="btn btn-muted" onClick={() => setForm(initial())} disabled={saving}>
              Undo changes
            </button>
          ) : (
            <span className="meta-note">No unsaved changes.</span>
          )}
        </div>
      </form>
    </details>
  );
}

function FileChips({ team }) {
  return (
    <ul className="apex-file-chips" aria-label="Files">
      {CAPSTONE_SLOTS.map((slot) => {
        const { kind, label } = slot;
        const file = team.files.find((item) => item.kind === kind);
        return (
          <li key={kind}>
            {file ? (
              <a
                className="apex-file-chip"
                href={file.url}
                title={`${file.file_name}, uploaded ${dateTime(file.uploaded_at)}${file.uploaded_by ? ` by ${file.uploaded_by}` : ""}`}
              >
                <slot.Icon size={18} aria-hidden="true" />
                <span>
                  <strong>{label}</strong>
                  <small>
                    {file.file_name}, {formatBytes(file.file_size)}
                  </small>
                </span>
                <Download size={16} aria-hidden="true" className="apex-file-chip-go" />
              </a>
            ) : (
              <span className="apex-file-chip is-missing">
                <slot.Icon size={18} aria-hidden="true" />
                <span>
                  <strong>{label}</strong>
                  <small>No {SHORT_SLOT[kind]} uploaded</small>
                </span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function TeamCard({ team, limitBytes, isAdmin, switching, onUnlock, onSubmitter }) {
  const submitted = isSubmitted(team);
  let unlockHint = "Lets the team change its files and submit again.";
  if (team.unlocked) unlockHint = "On: the team can change files and submit again. Submitting turns it off.";
  else if (!submitted) unlockHint = "Only needed after a team submits or misses the deadline.";

  return (
    <li className={`apex-team-card is-${STATUS_TONE[team.status]}`}>
      <header className="apex-team-head">
        <h3>{team.name}</h3>
        <StatusBadge tone={STATUS_TONE[team.status]}>{CAPSTONE_STATUS[team.status]}</StatusBadge>
        {team.unlocked ? (
          <StatusBadge tone="accent">
            <RotateCcw size={13} aria-hidden="true" /> Re-upload on
          </StatusBadge>
        ) : null}
      </header>

      {team.title ? (
        <p className="apex-team-project">{team.title}</p>
      ) : (
        <p className="apex-team-project is-empty">No project title yet</p>
      )}
      {team.description ? <p className="apex-team-description">{team.description}</p> : null}
      {submitted ? (
        <p className="apex-team-when">
          <Check size={15} aria-hidden="true" />
          Submitted {dateTime(team.submitted_at)}
          {team.submitted_by ? ` by ${team.submitted_by}` : ""}
        </p>
      ) : null}

      <FileChips team={team} />
      {team.files.length ? (
        <Meter
          label="Space used by this team"
          used={team.used_bytes}
          limit={limitBytes}
          limitText={formatLimit(limitBytes)}
        />
      ) : null}

      <div className="apex-team-controls">
        <div className="apex-team-people">
          <p className="apex-team-label">Who can upload and submit</p>
          <div className="apex-people-chips">
            {team.members.length ? (
              team.members.map((member) =>
                member.is_leader ? (
                  <span key={member.id} className="apex-person-chip is-on is-leader" title="The leader can always submit">
                    <Crown size={14} aria-hidden="true" /> {member.full_name}
                  </span>
                ) : (
                  <button
                    key={member.id}
                    type="button"
                    className={`apex-person-chip ${member.can_submit ? "is-on" : ""}`.trim()}
                    aria-pressed={member.can_submit}
                    disabled={!isAdmin || switching === `person-${member.id}`}
                    onClick={() => onSubmitter(member, !member.can_submit)}
                  >
                    {member.can_submit ? <Check size={14} aria-hidden="true" /> : null} {member.full_name}
                  </button>
                ),
              )
            ) : (
              <span className="meta-note">No members in this team.</span>
            )}
          </div>
          <small className="apex-help">The leader always can. Select a member to let them upload and submit too.</small>
        </div>
        <Switch
          checked={team.unlocked}
          onChange={(value) => onUnlock(team, value)}
          busy={switching === `team-${team.id}`}
          disabled={!isAdmin}
          label="Allow re-upload"
          hint={unlockHint}
        />
      </div>
    </li>
  );
}

export function CapstoneTab() {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [data, reload, change, error] = useList(apexService.getAdminCapstone, "Could not load the capstone.");
  const [switching, setSwitching] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  if (!data) return <ApexLoading shape="form" panel error={error} onRetry={reload} />;

  const toggle = async (key, request, apply, message) => {
    setSwitching(key);
    try {
      await request();
      change(apply);
      addToast({ type: "success", message });
    } catch (requestError) {
      addToast({ type: "error", message: apiMessage(requestError, "Could not change that.") });
    } finally {
      setSwitching("");
    }
  };

  const updateTeam = (teamId, update) => (prev) => ({
    ...prev,
    teams: prev.teams.map((team) => (team.id === teamId ? update(team) : team)),
  });

  const handleUnlock = (team, unlocked) =>
    toggle(
      `team-${team.id}`,
      () => apexService.setCapstoneUnlocked(team.id, unlocked),
      updateTeam(team.id, (item) => ({ ...item, unlocked })),
      unlocked ? `${team.name} can re-upload now.` : `${team.name} can no longer re-upload.`,
    );

  const handleSubmitter = (team) => (member, canSubmit) =>
    toggle(
      `person-${member.id}`,
      () => apexService.setCapstoneSubmitter(member.id, canSubmit),
      updateTeam(team.id, (item) => ({
        ...item,
        members: item.members.map((person) =>
          person.id === member.id ? { ...person, can_submit: canSubmit, can_submit_capstone: canSubmit } : person,
        ),
      })),
      canSubmit ? `${member.full_name} can upload and submit.` : `${member.full_name} can no longer submit.`,
    );

  const handleExport = () =>
    exportRows(
      "capstone-submissions.csv",
      [
        { key: "team", label: "Team" },
        { key: "status", label: "Status" },
        { key: "title", label: "Project title" },
        { key: "description", label: "Description" },
        { key: "submitted_at", label: "Submitted at" },
        { key: "submitted_by", label: "Submitted by" },
        { key: "files", label: "Files" },
        { key: "size", label: "Total size" },
      ],
      data.teams.map((team) => ({
        team: team.name,
        status: CAPSTONE_STATUS[team.status],
        title: team.title,
        description: team.description,
        submitted_at: dateTime(team.submitted_at),
        submitted_by: team.submitted_by,
        files: team.files.map((file) => file.file_name).join("; "),
        size: team.files.length ? formatBytes(team.used_bytes) : "",
      })),
    );

  const words = query.trim().toLowerCase();
  const matches = (team) =>
    !words ||
    [team.name, team.title, ...team.members.map((member) => member.full_name)]
      .join(" ")
      .toLowerCase()
      .includes(words);
  const activeFilter = FILTERS.find((item) => item.id === filter);
  const shown = data.teams.filter((team) => activeFilter.test(team) && matches(team));

  return (
    <div className="apex-admin-stack">
      <Overview data={data} isAdmin={isAdmin} filter={filter} onFilter={setFilter} onSaved={change} />
      {isAdmin ? (
        <DetailsForm
          key={`${data.title}|${data.instructions}|${data.max_total_mb}|${data.deadline}`}
          capstone={data}
          onSaved={change}
        />
      ) : null}

      <section className="panel-card">
        <div className="apex-list-head">
          <div>
            <h2>Teams</h2>
            <p className="meta-note">
              Showing {shown.length} of {data.teams.length}. Select a file to download it.
            </p>
          </div>
          <div className="apex-list-tools">
            <label className="apex-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search team, project or member"
                aria-label="Search teams"
              />
            </label>
            <button type="button" className="btn btn-muted btn-icon" onClick={handleExport} disabled={!data.teams.length}>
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
              {item.label} <span>{data.teams.filter(item.test).length}</span>
            </button>
          ))}
        </div>

        {shown.length ? (
          <ul className="apex-team-grid">
            {shown.map((team) => (
              <TeamCard
                key={team.id}
                team={team}
                limitBytes={data.max_total_bytes}
                isAdmin={isAdmin}
                switching={switching}
                onUnlock={handleUnlock}
                onSubmitter={handleSubmitter(team)}
              />
            ))}
          </ul>
        ) : (
          <p className="apex-empty">
            {data.teams.length ? "No teams match. Try another filter or search." : "No teams yet. Form them in the Teams tab first."}
          </p>
        )}
      </section>
    </div>
  );
}
