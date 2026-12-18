import { useCallback, useState } from "react";
import { Download, ExternalLink, Plus } from "lucide-react";

import { apiMessage, formatClock, formatDay } from "../apex/apexUtils";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { dateTime, exportRows, fromIndiaInput, toIndiaInput, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";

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
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [explores, reload, , exploresError] = useList(apexService.getExplores, "Could not load the explore pages.");
  const [teams, reloadTeams, , teamsError] = useList(apexService.getTeams, "Could not load the teams.");
  const [editing, setEditing] = useState(null);
  if (!explores || !teams) {
    const retry = () => Promise.all([reload(), reloadTeams()]);
    return <ApexLoading panel error={exploresError || teamsError} onRetry={retry} />;
  }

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
        {isAdmin ? (
          <button type="button" className="btn btn-primary btn-icon" onClick={() => setEditing({})}>
            <Plus size={16} /> New explore page
          </button>
        ) : null}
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
              {isAdmin ? (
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
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta-note">None yet. Add an HTML file or a link.</p>
      )}
    </section>
  );
}

// Same values as ApexChallenge.KIND_CHOICES on the server. Results list the tasks by
// difficulty, since everyone plays them in a different order.
const PLAYABLE = "qubit_target";
const GAMES = {
  [PLAYABLE]: {
    label: "Target the qubit state (7 targets, timed)",
    unit: "targets",
    columns: ["Easy 1", "Easy 2", "Easy 3", "Hard 1", "Hard 2", "Hard 3", "Hard 4"],
  },
  hidden_qubit: {
    label: "The hidden qubit (10 cases, timed)",
    unit: "cases",
    columns: ["Poles", "Sign", "Quarter turn", "Four suspects", "Tilt", "Mixture", "Phase flips", "Angles", "Noise", "BB84"],
  },
  phase_run: {
    label: "Phase Run: the quantum maze (15 rooms, timed)",
    unit: "rooms",
    columns: Array.from({ length: 15 }, (_, index) => `Room ${index + 1}`),
  },
  quantum_core: {
    label: "Quantum Core duel (2 players, win 50)",
    unit: "games",
    duel: true,
    columns: ["Opponent", "Result", "Moves", "Game time", "Played at"],
  },
};

// One duel row's cells, in the order of GAMES.quantum_core.columns.
const duelCells = (row) => {
  const duel = row.duel || {};
  const opponent = duel.vs_cpu ? "Computer" : duel.opponent ? `${duel.opponent} (${duel.opponent_team || "no team"})` : "-";
  return [
    opponent,
    `${duel.result || "not paired"}${duel.status === "waiting" ? (duel.online ? " (on the page)" : " (left the page)") : ""}`,
    duel.total_moves ? `${duel.moves} of ${duel.total_moves}${duel.moved_first ? " (moved first)" : ""}` : "-",
    duel.game_seconds ? formatClock(duel.game_seconds) : "-",
    duel.played_at ? new Date(duel.played_at).toLocaleString() : "-",
  ];
};
const CHALLENGE_KINDS = [...Object.entries(GAMES).map(([id, game]) => ({ id, label: game.label })), { id: "text", label: "Text only" }];
const isPlayable = (kind) => kind in GAMES;

// Partly solved tasks keep their points, such as 0.5 for a right second try.
const taskCell = (task) =>
  task.solved ? `${formatClock(task.seconds)}${task.points < 1 ? ` (${task.points} point)` : ""}` : "Not complete";

function ChallengeForm({ challenge, onSaved, onCancel }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({
    title: challenge?.title || "",
    description: challenge?.description || "",
    kind: challenge?.kind || PLAYABLE,
    duration_minutes: challenge?.duration_minutes || 15,
    is_active: challenge?.is_active || false,
    unlimited_tries: challenge?.unlimited_tries || false,
    date: challenge?.date || "",
  });
  const [saving, setSaving] = useState(false);
  const update = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await apexService.saveChallenge(challenge?.id, { ...form, date: form.date || null });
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
        <label>
          Day (optional: locked before this date)
          <input type="date" value={form.date} onChange={update("date")} />
        </label>
        {isPlayable(form.kind) ? (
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
      {isPlayable(form.kind) ? (
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={form.unlimited_tries}
            onChange={(event) => setForm((prev) => ({ ...prev, unlimited_tries: event.target.checked }))}
          />
          Unlimited tries: after the first run, participants can play again, but only the first score is saved
        </label>
      ) : null}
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
  const { columns, duel } = GAMES[challenge.kind];
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const request = useCallback(() => apexService.getChallengeResults(challenge.id), [challenge.id]);
  const [rows, reload, , error] = useList(request, "Could not load the results.", `challenge-results-${challenge.id}`);

  const handleExport = () =>
    exportRows(
      "challenge-results.csv",
      [
        { key: "rank", label: "Rank" },
        { key: "full_name", label: "Full name" },
        { key: "team", label: "Team" },
        { key: "organization", label: "Organization" },
        { key: "solved", label: "Score" },
        { key: "total", label: "Out of" },
        { key: "time", label: "Time on solved tasks" },
        ...columns.map((label) => ({ key: label, label })),
        { key: "status", label: "Status" },
      ],
      rows.map((row, index) => ({
        ...row,
        rank: index + 1,
        time: formatClock(row.time_seconds),
        status: row.finished ? "Finished" : "Playing now",
        ...Object.fromEntries(
          duel
            ? duelCells(row).map((cell, position) => [columns[position], cell])
            : row.tasks.map((task, position) => [columns[position], taskCell(task)]),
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

  const handleComputer = (row) =>
    askConfirm({
      title: `Let ${row.full_name} play the computer?`,
      message: "Use this when no one from another team is left to play. A win counts 50.",
      confirmText: "Play vs computer",
      action: async () => {
        await apexService.duelComputer(row.id);
        addToast({ type: "success", message: "Done. Their page starts the game against the computer." });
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
        <ApexLoading shape="table" error={error} onRetry={reload} />
      ) : rows.length ? (
        <>
          <p className="meta-note">
            Ranked by score, then by less time. The time adds up solved {GAMES[challenge.kind].unit} only.
          </p>
          <div className="apex-admin-table">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Name</th>
                  <th>Score</th>
                  <th>Time</th>
                  {columns.map((label) => (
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
                    {duel
                      ? duelCells(row).map((cell, position) => <td key={position}>{cell}</td>)
                      : row.tasks.map((task, position) => (
                      <td key={position}>
                        {task.solved ? (
                          <span className="apex-solved">{taskCell(task)}</span>
                        ) : (
                          <span className="meta-note">Not complete</span>
                        )}
                      </td>
                    ))}
                    <td>
                      {isAdmin && duel && !row.finished && ["waiting", "not paired"].includes(row.duel?.result) ? (
                        <button type="button" className="btn btn-muted" onClick={() => handleComputer(row)}>
                          Play vs computer
                        </button>
                      ) : null}
                      {isAdmin ? (
                        <button type="button" className="btn btn-muted" onClick={() => handleReset(row)}>
                          Allow retake
                        </button>
                      ) : null}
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
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [challenges, reload, , error] = useList(apexService.getChallenges, "Could not load the challenges.");
  const [editing, setEditing] = useState(null);
  const [resultsFor, setResultsFor] = useState(null);
  const [switching, setSwitching] = useState(null);
  if (!challenges) return <ApexLoading panel error={error} onRetry={reload} />;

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

  const handleSwitch = async (challenge, change, message) => {
    setSwitching(challenge.id);
    try {
      await apexService.saveChallenge(challenge.id, change);
      addToast({ type: "success", message });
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
        isPlayable(challenge.kind)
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
        {isAdmin ? (
          <button type="button" className="btn btn-primary btn-icon" onClick={() => setEditing({})}>
            <Plus size={16} /> New challenge
          </button>
        ) : null}
      </div>
      {challenges.length ? (
        <ul className="apex-admin-list">
          {challenges.map((challenge) => (
            <li key={challenge.id}>
              <div>
                <strong>{challenge.title}</strong>
                {isPlayable(challenge.kind) ? (
                  <span className="apex-admin-state">
                    {GAMES[challenge.kind].duel ? "2-player duel" : `${GAMES[challenge.kind].columns.length} ${GAMES[challenge.kind].unit}, ${challenge.duration_minutes} min`}
                  </span>
                ) : null}
                {challenge.date ? (
                  <span className="apex-admin-state">{formatDay(challenge.date, { day: "numeric", month: "long" })}</span>
                ) : null}
                {challenge.description ? <p className="meta-note">{challenge.description}</p> : null}
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={challenge.is_active}
                    disabled={!isAdmin || switching === challenge.id}
                    onChange={(event) =>
                      handleSwitch(
                        challenge,
                        { is_active: event.target.checked },
                        event.target.checked ? "Challenge unlocked." : "Challenge locked.",
                      )
                    }
                  />
                  Active ({challenge.is_active ? "unlocked for everyone" : "locked"})
                </label>
                {challenge.kind === "quantum_core" ? (
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={Boolean(challenge.vs_computer)}
                      disabled={!isAdmin || switching === challenge.id}
                      onChange={(event) =>
                        handleSwitch(
                          challenge,
                          { vs_computer: event.target.checked },
                          event.target.checked
                            ? "Computer mode on. Start game now plays the computer."
                            : "Computer mode off. Players are paired online again.",
                        )
                      }
                    />
                    Play vs computer ({challenge.vs_computer ? "everyone plays the computer" : "paired with a player from another team"})
                  </label>
                ) : null}
                {isPlayable(challenge.kind) ? (
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={challenge.unlimited_tries}
                      disabled={!isAdmin || switching === challenge.id}
                      onChange={(event) =>
                        handleSwitch(
                          challenge,
                          { unlimited_tries: event.target.checked },
                          event.target.checked
                            ? "Unlimited tries on. Saved scores are kept."
                            : "Unlimited tries off. Saved scores are kept.",
                        )
                      }
                    />
                    Unlimited tries (
                    {challenge.unlimited_tries ? "play again as often as they like; only the first score is saved" : "one try"})
                  </label>
                ) : null}
              </div>
              <div className="apex-admin-actions">
                {isPlayable(challenge.kind) ? (
                  <>
                    <button type="button" className="btn btn-muted" onClick={() => setResultsFor(challenge)}>
                      Results
                    </button>
                    {isAdmin ? (
                      <a
                        className="btn btn-muted btn-icon"
                        href={`/apex-quantum/challenge/${challenge.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink size={16} /> Try it
                      </a>
                    ) : null}
                  </>
                ) : null}
                {isAdmin ? (
                  <>
                    <button type="button" className="btn btn-muted" onClick={() => setEditing({ challenge })}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-danger" onClick={() => handleDelete(challenge)}>
                      Delete
                    </button>
                  </>
                ) : null}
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
