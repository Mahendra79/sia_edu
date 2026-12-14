import { useCallback, useState } from "react";
import { Download, ExternalLink, Plus } from "lucide-react";

import { apiMessage, formatClock } from "../apex/apexUtils";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { dateTime, exportRows, fromIndiaInput, toIndiaInput, useList } from "./apexAdminUtils";

function ExploreForm({ explore, teams, onSaved, onCancel }) {
  const { addToast } = useToast();
  const [form, setForm] = useState(() => ({
    title: explore?.title || "",
    description: explore?.description || "",
    source: "file",
    link: "",
    opening: explore?.opens_at ? "time" : "leader",
    opens_at: toIndiaInput(explore?.opens_at),
    audience: explore?.teams.length ? "teams" : "all",
    teams: explore?.teams || [],
  }));
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const update = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    const { title, description } = form;
    const opensAt = form.opening === "time" ? fromIndiaInput(form.opens_at) : null;
    const teamIds = form.audience === "teams" ? form.teams : [];
    if (form.audience === "teams" && !teamIds.length) {
      addToast({ type: "error", message: "Pick at least one team, or choose everyone." });
      return;
    }
    setSaving(true);
    try {
      if (explore) {
        await apexService.updateExplore(explore.id, { title, description, opens_at: opensAt, teams: teamIds });
      } else {
        const payload = new FormData();
        payload.append("title", title);
        payload.append("description", description);
        if (opensAt) payload.append("opens_at", opensAt);
        teamIds.forEach((id) => payload.append("teams", id));
        if (form.source === "file") payload.append("file", file);
        else payload.append("link", form.link.trim());
        await apexService.createExplore(payload);
      }
      addToast({ type: "success", message: explore ? "Explore page updated." : "Explore page added." });
      onSaved();
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the explore page."), duration: 6000 });
      setSaving(false);
    }
  };

  return (
    <form className="panel-card apex-admin-form" onSubmit={handleSubmit}>
      <h2>{explore ? "Edit explore page" : "New explore page"}</h2>
      <label>
        Title
        <input value={form.title} onChange={update("title")} maxLength={200} required />
      </label>
      <label>
        Description (optional)
        <input value={form.description} onChange={update("description")} maxLength={500} />
      </label>
      {explore ? null : (
        <div className="apex-admin-row">
          <label>
            Add as
            <select value={form.source} onChange={update("source")}>
              <option value="file">HTML file</option>
              <option value="link">Link to a page</option>
            </select>
          </label>
          {form.source === "file" ? (
            <label>
              HTML file (one self-contained file, up to 5 MB)
              <input
                type="file"
                accept=".html,.htm,text/html"
                onChange={(event) => setFile(event.target.files[0] || null)}
                required
              />
            </label>
          ) : (
            <label>
              Link
              <input type="url" value={form.link} onChange={update("link")} placeholder="https://" required />
            </label>
          )}
        </div>
      )}
      <div className="apex-admin-row">
        <label>
          Opens
          <select value={form.opening} onChange={update("opening")}>
            <option value="leader">When the team has a leader</option>
            <option value="time">At a scheduled time</option>
          </select>
        </label>
        {form.opening === "time" ? (
          <label>
            Date and time (India)
            <input type="datetime-local" value={form.opens_at} onChange={update("opens_at")} required />
          </label>
        ) : null}
        <label>
          For
          <select value={form.audience} onChange={update("audience")}>
            <option value="all">Everyone</option>
            <option value="teams">Only some teams</option>
          </select>
        </label>
      </div>
      {form.audience === "teams" ? (
        <fieldset className="apex-team-picks">
          <legend>Teams</legend>
          {teams.length
            ? teams.map((team) => (
                <label key={team.id} className="toggle-row">
                  <input
                    type="checkbox"
                    checked={form.teams.includes(team.id)}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        teams: event.target.checked
                          ? [...prev.teams, team.id]
                          : prev.teams.filter((id) => id !== team.id),
                      }))
                    }
                  />
                  {team.name}
                </label>
              ))
            : "No teams yet. Form them in the Teams tab first."}
        </fieldset>
      ) : null}
      <div className="apex-admin-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save explore page"}
        </button>
        <button type="button" className="btn btn-muted" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ExploresTab({ askConfirm }) {
  const { addToast } = useToast();
  const [explores, reload] = useList(apexService.getExplores, "Could not load the explore pages.");
  const [teams] = useList(apexService.getTeams, "Could not load the teams.");
  const [editing, setEditing] = useState(null);
  if (!explores || !teams) return <p className="meta-note">Loading...</p>;

  if (editing) {
    return (
      <ExploreForm
        explore={editing.explore}
        teams={teams}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
    );
  }

  const audience = (explore) =>
    explore.teams.length
      ? teams
          .filter((team) => explore.teams.includes(team.id))
          .map((team) => team.name)
          .join(", ")
      : "Everyone";

  const handleDelete = (explore) =>
    askConfirm({
      title: `Delete "${explore.title}"?`,
      message: "Participants will no longer see it, and the record of who opened it is deleted.",
      confirmText: "Delete explore page",
      action: async () => {
        await apexService.deleteExplore(explore.id);
        addToast({ type: "success", message: "Explore page deleted." });
        reload();
      },
    });

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <h2>Explore pages</h2>
        <button type="button" className="btn btn-primary btn-icon" onClick={() => setEditing({})}>
          <Plus size={16} /> New explore page
        </button>
      </div>
      {explores.length ? (
        <ul className="apex-admin-list">
          {explores.map((explore) => (
            <li key={explore.id}>
              <div>
                <strong>{explore.title}</strong>
                <p className="meta-note">
                  {audience(explore)}.{" "}
                  {explore.opens_at ? `Opens ${dateTime(explore.opens_at)}` : "Opens when the team has a leader"}.{" "}
                  {explore.file_name || explore.link}
                </p>
              </div>
              <div className="apex-admin-actions">
                <a className="btn btn-muted btn-icon" href={explore.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink size={16} /> View
                </a>
                <button type="button" className="btn btn-muted" onClick={() => setEditing({ explore })}>
                  Edit
                </button>
                <button type="button" className="btn btn-danger" onClick={() => handleDelete(explore)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta-note">None yet. Add an HTML file or a link.</p>
      )}
    </section>
  );
}

// Same values as ApexChallenge.KIND_CHOICES on the server.
const PLAYABLE = "qubit_target";
const CHALLENGE_KINDS = [
  { id: PLAYABLE, label: "Target the qubit state (7 targets, timed)" },
  { id: "text", label: "Text only" },
];
// Results list the targets by difficulty, since everyone plays them in a different order.
const TARGET_LABELS = ["Easy 1", "Easy 2", "Easy 3", "Hard 1", "Hard 2", "Hard 3", "Hard 4"];

function ChallengeForm({ challenge, onSaved, onCancel }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({
    title: challenge?.title || "",
    description: challenge?.description || "",
    kind: challenge?.kind || PLAYABLE,
    duration_minutes: challenge?.duration_minutes || 15,
    is_active: challenge?.is_active || false,
  });
  const [saving, setSaving] = useState(false);
  const update = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await apexService.saveChallenge(challenge?.id, form);
      addToast({ type: "success", message: challenge ? "Challenge updated." : "Challenge added." });
      onSaved();
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the challenge.") });
      setSaving(false);
    }
  };

  return (
    <form className="panel-card apex-admin-form" onSubmit={handleSubmit}>
      <h2>{challenge ? "Edit challenge" : "New challenge"}</h2>
      <div className="apex-admin-row">
        {challenge ? null : (
          <label>
            Type
            <select value={form.kind} onChange={update("kind")}>
              {CHALLENGE_KINDS.map((kind) => (
                <option key={kind.id} value={kind.id}>
                  {kind.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {form.kind === PLAYABLE ? (
          <label>
            Total time (minutes)
            <input
              type="number"
              min="1"
              max="180"
              value={form.duration_minutes}
              onChange={update("duration_minutes")}
              required
            />
          </label>
        ) : null}
      </div>
      <label>
        Title
        <input value={form.title} onChange={update("title")} maxLength={200} required />
      </label>
      <label>
        Description (optional)
        <textarea value={form.description} onChange={update("description")} maxLength={5000} rows={6} />
      </label>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={form.is_active}
          onChange={(event) => setForm((prev) => ({ ...prev, is_active: event.target.checked }))}
        />
        Active: unlocked for everyone
      </label>
      <div className="apex-admin-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save challenge"}
        </button>
        <button type="button" className="btn btn-muted" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ChallengeResults({ challenge, askConfirm, onClose }) {
  const { addToast } = useToast();
  const request = useCallback(() => apexService.getChallengeResults(challenge.id), [challenge.id]);
  const [rows, reload] = useList(request, "Could not load the results.");

  const handleExport = () =>
    exportRows(
      "challenge-results.csv",
      [
        { key: "rank", label: "Rank" },
        { key: "full_name", label: "Full name" },
        { key: "team", label: "Team" },
        { key: "organization", label: "Organization" },
        { key: "solved", label: "Solved" },
        { key: "total", label: "Out of" },
        { key: "time", label: "Time on solved targets" },
        ...TARGET_LABELS.map((label) => ({ key: label, label })),
        { key: "status", label: "Status" },
      ],
      rows.map((row, index) => ({
        ...row,
        rank: index + 1,
        time: formatClock(row.time_seconds),
        status: row.finished ? "Finished" : "Playing now",
        ...Object.fromEntries(
          row.tasks.map((task, position) => [
            TARGET_LABELS[position],
            task.solved ? formatClock(task.seconds) : "Not complete",
          ]),
        ),
      })),
    );

  const handleReset = (row) =>
    askConfirm({
      title: `Let ${row.full_name} play again?`,
      message: "Their current score and times will be deleted.",
      confirmText: "Delete and allow retake",
      action: async () => {
        await apexService.resetChallengeAttempt(row.id);
        addToast({ type: "success", message: "Attempt deleted. They can play again." });
        reload();
      },
    });

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <h2>Results: {challenge.title}</h2>
        <div className="apex-admin-actions">
          <button type="button" className="btn btn-muted" onClick={reload}>
            Refresh
          </button>
          <button type="button" className="btn btn-muted btn-icon" onClick={handleExport} disabled={!rows?.length}>
            <Download size={16} /> Export CSV
          </button>
          <button type="button" className="btn btn-muted" onClick={onClose}>
            Back to challenges
          </button>
        </div>
      </div>
      {!rows ? (
        <p className="meta-note">Loading...</p>
      ) : rows.length ? (
        <>
          <p className="meta-note">
            Ranked by targets solved, then by less time. The time adds up solved targets only.
          </p>
          <div className="apex-admin-table">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Name</th>
                  <th>Score</th>
                  <th>Time</th>
                  {TARGET_LABELS.map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.id}>
                    <td>{index + 1}</td>
                    <td>
                      <strong>{row.full_name}</strong>
                      {row.finished ? null : <span className="apex-admin-state is-live">Playing now</span>}
                      <p className="meta-note">{row.team || "Not in a team"}</p>
                    </td>
                    <td>
                      <strong>
                        {row.solved} / {row.total}
                      </strong>
                    </td>
                    <td>{formatClock(row.time_seconds)}</td>
                    {row.tasks.map((task, position) => (
                      <td key={position}>
                        {task.solved ? (
                          <span className="apex-solved">{formatClock(task.seconds)}</span>
                        ) : (
                          <span className="meta-note">Not complete</span>
                        )}
                      </td>
                    ))}
                    <td>
                      <button type="button" className="btn btn-muted" onClick={() => handleReset(row)}>
                        Allow retake
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="meta-note">No one has played this challenge yet.</p>
      )}
    </section>
  );
}

export function ChallengesTab({ askConfirm }) {
  const { addToast } = useToast();
  const [challenges, reload] = useList(apexService.getChallenges, "Could not load the challenges.");
  const [editing, setEditing] = useState(null);
  const [resultsFor, setResultsFor] = useState(null);
  const [switching, setSwitching] = useState(null);
  if (!challenges) return <p className="meta-note">Loading...</p>;

  if (resultsFor) {
    return <ChallengeResults challenge={resultsFor} askConfirm={askConfirm} onClose={() => setResultsFor(null)} />;
  }

  if (editing) {
    return (
      <ChallengeForm
        challenge={editing.challenge}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
    );
  }

  const handleActive = async (challenge, isActive) => {
    setSwitching(challenge.id);
    try {
      await apexService.saveChallenge(challenge.id, { is_active: isActive });
      addToast({ type: "success", message: isActive ? "Challenge unlocked." : "Challenge locked." });
      await reload();
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not change the challenge.") });
    } finally {
      setSwitching(null);
    }
  };

  const handleDelete = (challenge) =>
    askConfirm({
      title: `Delete "${challenge.title}"?`,
      message:
        challenge.kind === PLAYABLE
          ? "Participants will no longer see it, and all its results are deleted."
          : "Participants will no longer see it.",
      confirmText: "Delete challenge",
      action: async () => {
        await apexService.deleteChallenge(challenge.id);
        addToast({ type: "success", message: "Challenge deleted." });
        reload();
      },
    });

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <h2>Challenges</h2>
        <button type="button" className="btn btn-primary btn-icon" onClick={() => setEditing({})}>
          <Plus size={16} /> New challenge
        </button>
      </div>
      {challenges.length ? (
        <ul className="apex-admin-list">
          {challenges.map((challenge) => (
            <li key={challenge.id}>
              <div>
                <strong>{challenge.title}</strong>
                {challenge.kind === PLAYABLE ? (
                  <span className="apex-admin-state">7 targets, {challenge.duration_minutes} min</span>
                ) : null}
                {challenge.description ? <p className="meta-note">{challenge.description}</p> : null}
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={challenge.is_active}
                    disabled={switching === challenge.id}
                    onChange={(event) => handleActive(challenge, event.target.checked)}
                  />
                  Active ({challenge.is_active ? "unlocked for everyone" : "locked"})
                </label>
              </div>
              <div className="apex-admin-actions">
                {challenge.kind === PLAYABLE ? (
                  <>
                    <button type="button" className="btn btn-muted" onClick={() => setResultsFor(challenge)}>
                      Results
                    </button>
                    <a
                      className="btn btn-muted btn-icon"
                      href={`/apex-quantum/challenge/${challenge.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={16} /> Try it
                    </a>
                  </>
                ) : null}
                <button type="button" className="btn btn-muted" onClick={() => setEditing({ challenge })}>
                  Edit
                </button>
                <button type="button" className="btn btn-danger" onClick={() => handleDelete(challenge)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta-note">None yet. Add one, and tick Active when participants may start it.</p>
      )}
    </section>
  );
}
