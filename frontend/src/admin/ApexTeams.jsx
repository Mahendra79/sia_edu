import { useState } from "react";
import { Check, Crown, Pencil, Plus, Trash2, Users } from "lucide-react";

import { apiMessage, plural } from "../apex/apexUtils";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { percentOf, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";

const METHODS = [
  { id: "balanced", label: "Balanced: mix strong and weak scores" },
  { id: "similar", label: "Similar: group people with close scores" },
  { id: "random", label: "Random" },
];

function AutoTeams({ waiting, onFormed }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({ team_size: 5, method: "balanced", pick_leaders: true });
  const [saving, setSaving] = useState(false);
  const size = Number(form.team_size);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await apexService.autoFormTeams({ ...form, team_size: size });
      addToast({
        type: "success",
        message: `${plural(data.teams_created, "team")} formed with ${data.people_assigned} people.`,
      });
      await onFormed();
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not form the teams.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel-card apex-admin-form" onSubmit={handleSubmit}>
      <div>
        <h2>Form teams automatically</h2>
        <p className="meta-note">
          {waiting
            ? `Places the ${waiting === 1 ? "1 person" : `${waiting} people`} without a team. Existing teams stay as they are.`
            : "Everyone is in a team. To form them again, delete the teams you want to redo."}
        </p>
      </div>
      <div className="apex-admin-row">
        <label>
          People per team (up to)
          <input
            type="number"
            min="2"
            max="50"
            value={form.team_size}
            onChange={(event) => setForm((prev) => ({ ...prev, team_size: event.target.value }))}
            required
          />
        </label>
        <label>
          Group by
          <select
            value={form.method}
            onChange={(event) => setForm((prev) => ({ ...prev, method: event.target.value }))}
          >
            {METHODS.map((method) => (
              <option key={method.id} value={method.id}>
                {method.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={form.pick_leaders}
          onChange={(event) => setForm((prev) => ({ ...prev, pick_leaders: event.target.checked }))}
        />
        Make the top scorer of each team its leader
      </label>
      <div>
        <button type="submit" className="btn btn-primary btn-icon" disabled={saving || !waiting}>
          <Users size={16} />
          {saving
            ? "Forming..."
            : waiting && size >= 2
              ? `Form ${plural(Math.ceil(waiting / size), "team")}`
              : "Form teams"}
        </button>
      </div>
    </form>
  );
}

function PersonCard({ person, teams, onMove, onLeader }) {
  const { isAdmin } = useAuth();
  return (
    <li
      className="apex-person"
      draggable={isAdmin}
      onDragStart={(event) => {
        event.dataTransfer.setData("text/plain", String(person.id));
        event.dataTransfer.effectAllowed = "move";
      }}
    >
      <div>
        <strong>{person.full_name}</strong>
        <p className="meta-note">
          {person.designation}, {person.organization}
          {person.quizzes_taken ? `, ${Math.round(percentOf(person.score, person.possible))}%` : ""}
        </p>
      </div>
      {person.team && isAdmin ? (
        <button
          type="button"
          className="apex-icon"
          aria-pressed={person.is_leader}
          aria-label={person.is_leader ? `Remove ${person.full_name} as leader` : `Make ${person.full_name} the leader`}
          title={person.is_leader ? "Team leader" : "Make team leader"}
          onClick={() => onLeader(person)}
        >
          <Crown size={19} />
        </button>
      ) : person.is_leader ? (
        <span className="apex-admin-state is-live">Leader</span>
      ) : null}
      {isAdmin ? (
        <select
          aria-label={`Move ${person.full_name}`}
          value={person.team || ""}
          onChange={(event) => onMove(person, event.target.value ? Number(event.target.value) : null)}
        >
          <option value="">Not in a team</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
        </select>
      ) : null}
    </li>
  );
}

function TeamColumn({ team, people, total, teams, onMove, onLeader, onDropPerson, onRename, onDelete }) {
  const { isAdmin } = useAuth();
  const [over, setOver] = useState(false);
  const [name, setName] = useState(null);

  return (
    <section
      className={`apex-team ${team ? "" : "is-unassigned"} ${over ? "is-over" : ""}`.trim()}
      aria-label={team ? team.name : "Not in a team"}
      onDragOver={(event) => {
        if (!isAdmin) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (isAdmin) onDropPerson(Number(event.dataTransfer.getData("text/plain")), team?.id ?? null);
      }}
    >
      <div className="apex-team-head">
        {name === null ? (
          <div>
            <h3>{team ? team.name : "Not in a team"}</h3>
            <p className="meta-note">
              {total === 1 ? "1 person" : `${total} people`}
              {team && total && !people.some((person) => person.is_leader) && people.length === total
                ? ", no leader yet"
                : ""}
            </p>
          </div>
        ) : (
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (await onRename(team, name.trim())) setName(null);
            }}
          >
            <input
              aria-label="Team name"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => event.key === "Escape" && setName(null)}
              autoFocus
              required
            />
            <button type="submit" className="apex-icon" aria-label="Save team name">
              <Check size={18} />
            </button>
          </form>
        )}
        {team && name === null && isAdmin ? (
          <div className="apex-admin-actions">
            <button
              type="button"
              className="apex-icon"
              aria-label={`Rename ${team.name}`}
              onClick={() => setName(team.name)}
            >
              <Pencil size={17} />
            </button>
            <button
              type="button"
              className="apex-icon"
              aria-label={`Delete ${team.name}`}
              onClick={() => onDelete(team, total)}
            >
              <Trash2 size={17} />
            </button>
          </div>
        ) : null}
      </div>
      {people.length ? (
        <ul className="apex-people">
          {people.map((person) => (
            <PersonCard key={person.id} person={person} teams={teams} onMove={onMove} onLeader={onLeader} />
          ))}
        </ul>
      ) : (
        <p className="apex-drop-hint">
          {total ? "No match in this team" : isAdmin ? "Drop people here" : "No one yet"}
        </p>
      )}
    </section>
  );
}

export default function TeamsTab({ askConfirm }) {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [people, reloadPeople, setPeople, peopleError] = useList(
    apexService.getRegistrations,
    "Could not load the participants.",
  );
  const [teams, reloadTeams, , teamsError] = useList(apexService.getTeams, "Could not load the teams.");
  const [newName, setNewName] = useState("");
  const [search, setSearch] = useState("");
  const reload = () => Promise.all([reloadPeople(), reloadTeams()]);
  if (!people || !teams) return <ApexLoading shape="board" error={peopleError || teamsError} onRetry={reload} />;

  // The board changes at once; if the server refuses, reloading puts everything back.
  const save = async (person, payload, apply) => {
    setPeople((prev) => prev.map(apply));
    try {
      await apexService.updateRegistration(person.id, payload);
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the change.") });
      reloadPeople();
    }
  };

  const handleMove = (person, team) => {
    if (person.team === team) return;
    save(person, { team }, (item) => (item.id === person.id ? { ...item, team, is_leader: false } : item));
  };

  const handleLeader = (person) => {
    const isLeader = !person.is_leader;
    save(person, { is_leader: isLeader }, (item) => {
      if (item.id === person.id) return { ...item, is_leader: isLeader };
      return isLeader && item.team === person.team ? { ...item, is_leader: false } : item;
    });
  };

  const handleSaveName = async (team, name) => {
    try {
      await apexService.saveTeam(team?.id, { name });
      await reloadTeams();
      return true;
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the team.") });
      return false;
    }
  };

  const handleDelete = (team, total) =>
    askConfirm({
      title: `Delete ${team.name}?`,
      message: total
        ? `Its ${total === 1 ? "1 member goes" : `${total} members go`} back to "Not in a team".`
        : "This team has no members.",
      confirmText: "Delete team",
      action: async () => {
        await apexService.deleteTeam(team.id);
        addToast({ type: "success", message: "Team deleted." });
        await reload();
      },
    });

  const term = search.trim().toLowerCase();
  const columns = [null, ...teams].map((team) => {
    const members = people
      .filter((person) => person.team === (team?.id ?? null))
      .sort((a, b) => b.is_leader - a.is_leader || a.full_name.localeCompare(b.full_name));
    return {
      team,
      total: members.length,
      people: term ? members.filter((person) => person.full_name.toLowerCase().includes(term)) : members,
    };
  });

  return (
    <>
      {isAdmin ? <AutoTeams waiting={columns[0].total} onFormed={reload} /> : null}
      <div className="apex-admin-head">
        {isAdmin ? (
          <form
            className="apex-add-team"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await handleSaveName(null, newName.trim())) setNewName("");
            }}
          >
            <input
              aria-label="New team name"
              placeholder="New team name"
              value={newName}
              maxLength={80}
              onChange={(event) => setNewName(event.target.value)}
              required
            />
            <button type="submit" className="btn btn-outline-accent btn-icon">
              <Plus size={16} /> Add team
            </button>
          </form>
        ) : null}
        <div>
          <input
            type="search"
            placeholder="Find a person"
            aria-label="Find a person"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      {isAdmin ? (
        <p className="meta-note">
          Drag people between teams, or use the list on each card. The crown marks the team leader.
        </p>
      ) : null}
      <div className="apex-board">
        {columns.map((column) => (
          <TeamColumn
            key={column.team?.id || "none"}
            {...column}
            teams={teams}
            onMove={handleMove}
            onLeader={handleLeader}
            onDropPerson={(id, team) => {
              const person = people.find((item) => item.id === id);
              if (person) handleMove(person, team);
            }}
            onRename={handleSaveName}
            onDelete={handleDelete}
          />
        ))}
      </div>
    </>
  );
}
