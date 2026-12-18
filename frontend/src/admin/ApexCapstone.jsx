import { useState } from "react";
import { Download } from "lucide-react";

import { apiMessage, formatBytes } from "../apex/apexUtils";
import { CAPSTONE_SLOTS, CAPSTONE_STATUS, formatLimit } from "../apex/CapstoneSection";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { dateTime, exportRows, fromIndiaInput, toIndiaInput, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";

const SLOT_LABEL = Object.fromEntries(CAPSTONE_SLOTS.map((slot) => [slot.kind, slot.label]));
const SLOT_ORDER = CAPSTONE_SLOTS.map((slot) => slot.kind);
// Above this share of the 500 MB database, the storage line turns into a warning.
const DATABASE_WARN_SHARE = 0.8;

function SettingsForm({ capstone, onSaved }) {
  const { addToast } = useToast();
  const [form, setForm] = useState(() => ({
    title: capstone.title,
    instructions: capstone.instructions,
    is_open: capstone.is_open,
    deadline: toIndiaInput(capstone.deadline),
    max_total_mb: capstone.max_total_mb,
  }));
  const [saving, setSaving] = useState(false);
  const update = (key) => (event) =>
    setForm((prev) => ({ ...prev, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await apexService.saveCapstoneSettings({
        ...form,
        deadline: fromIndiaInput(form.deadline),
        max_total_mb: Number(form.max_total_mb),
      });
      addToast({ type: "success", message: form.is_open ? "Capstone saved and open to teams." : "Capstone saved." });
      onSaved(data);
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the capstone.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel-card apex-admin-form" onSubmit={handleSubmit}>
      <h2>Capstone project</h2>
      <label>
        Title
        <input value={form.title} onChange={update("title")} maxLength={200} required />
      </label>
      <label>
        Instructions for the teams (optional)
        <textarea rows={4} value={form.instructions} onChange={update("instructions")} maxLength={5000} />
      </label>
      <div className="apex-admin-row">
        <label>
          Deadline, India time (optional)
          <input type="datetime-local" value={form.deadline} onChange={update("deadline")} />
        </label>
        <label>
          Size limit per team, all files together (MB)
          <input
            type="number"
            min={1}
            max={capstone.max_team_mb}
            value={form.max_total_mb}
            onChange={update("max_total_mb")}
            required
          />
        </label>
      </div>
      <label className="toggle-row">
        <input type="checkbox" checked={form.is_open} onChange={update("is_open")} />
        Open: teams see the capstone and can upload and submit
      </label>
      <div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save capstone"}
        </button>
      </div>
    </form>
  );
}

function StorageLine({ storage }) {
  const databaseShare = (storage.database_bytes || 0) / storage.database_limit_bytes;
  return (
    <p className={`meta-note ${databaseShare >= DATABASE_WARN_SHARE ? "apex-capstone-warn" : ""}`.trim()}>
      Capstone files: {formatBytes(storage.capstone_bytes)} of {formatLimit(storage.capstone_limit_bytes)} allowed for
      all teams together.
      {storage.database_bytes
        ? ` Whole database: ${formatBytes(storage.database_bytes)} of ${formatLimit(storage.database_limit_bytes)} (Supabase free plan).`
        : ""}
    </p>
  );
}

function TeamRow({ team, isAdmin, switching, onUnlock, onSubmitter }) {
  const submitted = team.status === "submitted" || team.status === "late";
  return (
    <li className="apex-capstone-team">
      <div className="apex-capstone-team-head">
        <strong>{team.name}</strong>
        <span className={`apex-admin-state ${submitted ? "is-live" : ""}`.trim()}>{CAPSTONE_STATUS[team.status]}</span>
        {team.unlocked ? <span className="apex-admin-state">Re-upload allowed</span> : null}
      </div>
      {team.title ? <p className="apex-capstone-title">{team.title}</p> : null}
      {team.description ? <p className="meta-note apex-capstone-description">{team.description}</p> : null}
      {submitted ? (
        <p className="meta-note">
          Submitted {dateTime(team.submitted_at)}
          {team.submitted_by ? ` by ${team.submitted_by}` : ""}
        </p>
      ) : null}
      {team.files.length ? (
        <ul className="apex-capstone-files">
          {[...team.files]
            .sort((a, b) => SLOT_ORDER.indexOf(a.kind) - SLOT_ORDER.indexOf(b.kind))
            .map((file) => (
            <li key={file.id}>
              <a className="btn btn-muted btn-icon" href={file.url}>
                <Download size={16} aria-hidden="true" /> {SLOT_LABEL[file.kind]}
              </a>
              <span className="meta-note">
                {file.file_name}, {formatBytes(file.file_size)}
                {file.uploaded_by ? `, by ${file.uploaded_by}` : ""}, {dateTime(file.uploaded_at)}
              </span>
            </li>
            ))}
        </ul>
      ) : (
        <p className="meta-note">No files uploaded.</p>
      )}
      {team.files.length ? <p className="meta-note">{formatBytes(team.used_bytes)} used.</p> : null}

      <fieldset className="apex-capstone-people" disabled={!isAdmin}>
        <legend>Who can upload and submit</legend>
        {team.members.length
          ? team.members.map((member) => (
              <label key={member.id} className="toggle-row">
                <input
                  type="checkbox"
                  checked={member.can_submit}
                  disabled={member.is_leader || switching === `person-${member.id}`}
                  onChange={(event) => onSubmitter(member, event.target.checked)}
                />
                {member.full_name}
                {member.is_leader ? " (leader, always)" : ""}
              </label>
            ))
          : "No members in this team."}
      </fieldset>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={team.unlocked}
          disabled={!isAdmin || switching === `team-${team.id}`}
          onChange={(event) => onUnlock(team, event.target.checked)}
        />
        Allow re-upload: this team can change its files and submit again, even after submitting or after the
        deadline. Submitting again turns this off.
      </label>
    </li>
  );
}

export function CapstoneTab() {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [data, reload, change, error] = useList(apexService.getAdminCapstone, "Could not load the capstone.");
  const [switching, setSwitching] = useState("");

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

  const submittedCount = data.teams.filter((team) => ["submitted", "late"].includes(team.status)).length;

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

  return (
    <>
      {isAdmin ? (
        <SettingsForm key={data.title + data.max_total_mb + data.deadline + data.is_open} capstone={data} onSaved={change} />
      ) : null}
      <section className="panel-card">
        <div className="apex-admin-head">
          <h2>Team submissions</h2>
          <button type="button" className="btn btn-muted btn-icon" onClick={handleExport} disabled={!data.teams.length}>
            <Download size={16} aria-hidden="true" /> Download CSV
          </button>
        </div>
        <p className="meta-note">
          {data.is_open ? "Open to teams" : "Closed: teams do not see it"}
          {data.deadline ? `, deadline ${dateTime(data.deadline)}` : ", no deadline"}. {submittedCount} of{" "}
          {data.teams.length} teams submitted. Limit {data.max_total_mb} MB per team.
        </p>
        <StorageLine storage={data.storage} />
        {data.teams.length ? (
          <ul className="apex-admin-list">
            {data.teams.map((team) => (
              <TeamRow
                key={team.id}
                team={team}
                isAdmin={isAdmin}
                switching={switching}
                onUnlock={handleUnlock}
                onSubmitter={handleSubmitter(team)}
              />
            ))}
          </ul>
        ) : (
          <p className="meta-note">No teams yet. Form them in the Teams tab first.</p>
        )}
      </section>
    </>
  );
}
