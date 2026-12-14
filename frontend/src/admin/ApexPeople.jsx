import { useState } from "react";
import { Download } from "lucide-react";

import { apiMessage, formatClock } from "../apex/apexUtils";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { dateTime, exportRows, percentOf, rankBy, useList } from "./apexAdminUtils";

const GROUPS = [
  { id: "top", label: "Top: 75% and above", test: (percent) => percent >= 75 },
  { id: "middle", label: "Middle: 50% to 74%", test: (percent) => percent >= 50 && percent < 75 },
  { id: "support", label: "Needs support: below 50%", test: (percent) => percent < 50 },
];
// What the ranking counts. Each entry reads one person's results.
const SOURCES = [
  { id: "all", label: "Quizzes and challenges", quizzes: true, challenges: true },
  { id: "quizzes", label: "Quizzes only", quizzes: true },
  { id: "challenges", label: "Challenges only", challenges: true },
];
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

function RegistrationSwitch() {
  const { addToast } = useToast();
  const [program, , setProgram] = useList(apexService.getProgram, "Could not load the registration status.");
  const [saving, setSaving] = useState(false);
  if (!program) return null;
  const open = program.registration_open;

  const handleToggle = async () => {
    setSaving(true);
    try {
      const { data } = await apexService.updateProgram({ registration_open: !open });
      setProgram(data);
      addToast({
        type: "success",
        message: data.registration_open ? "Registrations are active." : "Registrations are stopped.",
      });
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not change registrations. Please try again.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel-card apex-registration-switch">
      <div>
        <h2 id="apex-registration-label">
          Registrations
          <span className={`apex-admin-state ${open ? "is-live" : ""}`.trim()}>{open ? "Active" : "Inactive"}</span>
        </h2>
        <p className="meta-note">
          {open
            ? "New people can register. Switch off to stop."
            : "No one new can register, and visitors see a message. People already registered keep their access."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        className="toggle-switch"
        aria-checked={open}
        aria-labelledby="apex-registration-label"
        onClick={handleToggle}
        disabled={saving}
      />
    </section>
  );
}

export function RegistrationsTab({ askConfirm }) {
  const { addToast } = useToast();
  const [rows, reload] = useList(apexService.getRegistrations, "Could not load the registrations.");
  const [teams] = useList(apexService.getTeams, "Could not load the teams.");
  const [search, setSearch] = useState("");
  const [organization, setOrganization] = useState("");
  const [team, setTeam] = useState("");
  if (!rows || !teams) return <p className="meta-note">Loading...</p>;

  const teamName = (id) => teams.find((item) => item.id === id)?.name || "";
  const isKsv = (row) => row.organization.trim().toLowerCase() === "ksv";
  const term = search.trim().toLowerCase();
  const shown = rows.filter(
    (row) =>
      (!term ||
        [row.full_name, row.username, row.email, row.mobile, row.designation, row.qualification, row.organization]
          .join(" ")
          .toLowerCase()
          .includes(term)) &&
      (!organization || isKsv(row) === (organization === "ksv")) &&
      (!team || (team === "none" ? !row.team : row.team === Number(team))),
  );

  const handleTeam = async (row, value) => {
    try {
      await apexService.updateRegistration(row.id, { team: value ? Number(value) : null });
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not change the team.") });
    }
    reload();
  };

  const handleExport = () =>
    exportRows(
      "fdp-registrations.csv",
      [
        { key: "full_name", label: "Full name" },
        { key: "designation", label: "Designation" },
        { key: "qualification", label: "Qualification" },
        { key: "organization", label: "Organization" },
        { key: "team", label: "Team" },
        { key: "role", label: "Role" },
        { key: "email", label: "Email" },
        { key: "mobile", label: "Mobile" },
        { key: "username", label: "Username" },
        { key: "registered", label: "Registered" },
      ],
      shown.map((row) => ({
        ...row,
        team: teamName(row.team),
        role: row.is_leader ? "Team leader" : "Participant",
        registered: dateTime(row.created_at),
      })),
    );

  const handleDelete = (row) =>
    askConfirm({
      title: `Remove ${row.full_name}?`,
      message:
        "They will lose access to the program until they register again, and leave their team. Their quiz scores are kept.",
      confirmText: "Remove registration",
      action: async () => {
        await apexService.deleteRegistration(row.id);
        addToast({ type: "success", message: "Registration removed." });
        reload();
      },
    });

  return (
    <>
      <RegistrationSwitch />
      <section className="panel-card">
        <div className="apex-admin-head">
          <h2>
            {shown.length === rows.length ? `${rows.length} registered` : `${shown.length} of ${rows.length} shown`}
          </h2>
          <button type="button" className="btn btn-muted btn-icon" onClick={handleExport} disabled={!shown.length}>
            <Download size={16} /> Export CSV
          </button>
        </div>
        {rows.length ? (
          <>
            <div className="apex-admin-filters">
              <input
                type="search"
                placeholder="Search name, contact, designation"
                aria-label="Search registrations"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <select
                aria-label="Filter by organization"
                value={organization}
                onChange={(event) => setOrganization(event.target.value)}
              >
                <option value="">All organizations</option>
                <option value="ksv">KSV</option>
                <option value="others">Others</option>
              </select>
              <select aria-label="Filter by team" value={team} onChange={(event) => setTeam(event.target.value)}>
                <option value="">All teams</option>
                <option value="none">Not in a team</option>
                {teams.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="apex-admin-table">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Designation</th>
                    <th>Qualification</th>
                    <th>Organization</th>
                    <th>Contact</th>
                    <th>Team</th>
                    <th>Registered</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.full_name}</strong>
                        {row.is_leader ? <span className="apex-admin-state is-live">Leader</span> : null}
                      </td>
                      <td>{row.designation}</td>
                      <td>{row.qualification}</td>
                      <td>{row.organization}</td>
                      <td>
                        {row.email}
                        {row.email && row.mobile ? <br /> : null}
                        {row.mobile}
                      </td>
                      <td>
                        <select
                          aria-label={`Team for ${row.full_name}`}
                          value={row.team || ""}
                          onChange={(event) => handleTeam(row, event.target.value)}
                        >
                          <option value="">Not in a team</option>
                          {teams.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>{dateTime(row.created_at)}</td>
                      <td>
                        <button type="button" className="btn btn-muted" onClick={() => handleDelete(row)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {shown.length ? null : <p className="meta-note">No one matches these filters.</p>}
          </>
        ) : (
          <p className="meta-note">No one has registered yet.</p>
        )}
      </section>
    </>
  );
}

export function PerformanceTab() {
  const [people] = useList(apexService.getRegistrations, "Could not load the results.");
  const [teams] = useList(apexService.getTeams, "Could not load the teams.");
  const [view, setView] = useState("teams");
  const [sourceId, setSourceId] = useState("all");
  if (!people || !teams) return <p className="meta-note">Loading...</p>;

  const teamName = (id) => teams.find((item) => item.id === id)?.name || "";
  const isTeams = view === "teams";
  const source = SOURCES.find((item) => item.id === sourceId);
  const rated = people.map((person) => ({
    ...person,
    points: (source.quizzes ? person.score : 0) + (source.challenges ? person.challenge_solved : 0),
    out_of: (source.quizzes ? person.possible : 0) + (source.challenges ? person.challenge_possible : 0),
    seconds: (source.quizzes ? person.time_seconds : 0) + (source.challenges ? person.challenge_time_seconds : 0),
  }));
  // Nobody's zero seconds should look fast, so people without a result rank last.
  const played = (row) => (source.quizzes && row.quizzes_taken > 0) || (source.challenges && row.challenge_solved > 0);
  const ranked = rankBy(
    isTeams
      ? teams
          .map((team) => ({ team, members: rated.filter((person) => person.team === team.id) }))
          .filter(({ members }) => members.length)
          .map(({ team, members }) => {
            const active = members.filter(played);
            return {
              id: team.id,
              name: team.name,
              note: members.find((person) => person.is_leader)?.full_name || "No leader",
              percent: percentOf(sum(members, "points"), sum(members, "out_of")),
              has_result: active.length > 0,
              quizzes_taken: sum(members, "quizzes_taken"),
              quizzes_total: sum(members, "quizzes_total"),
              // Teams differ in size, so they are compared by average time, not total.
              seconds: active.length ? sum(active, "seconds") / active.length : 0,
              challenge_solved: sum(members, "challenge_solved"),
              challenge_possible: sum(members, "challenge_possible"),
              explores_opened: sum(members, "explores_opened"),
              explores_total: sum(members, "explores_total"),
            };
          })
      : rated.map((person) => ({
          ...person,
          has_result: played(person),
          name: person.full_name,
          note: teamName(person.team) || "Not in a team",
          percent: percentOf(person.points, person.out_of),
        })),
  ).map((row, index) => ({ ...row, rank: index + 1 }));
  const hasResults = rated.some(played);
  const timeLabel = isTeams ? "Average time per person" : "Total time";

  const handleExport = () =>
    exportRows(
      `apex-${view}-performance.csv`,
      [
        { key: "rank", label: "Rank" },
        { key: "name", label: isTeams ? "Team" : "Name" },
        { key: "note", label: isTeams ? "Leader" : "Team" },
        { key: "group", label: "Group" },
        { key: "percentage", label: "Score %" },
        { key: "time", label: timeLabel },
        { key: "quizzes_taken", label: "Quizzes taken" },
        { key: "quizzes_total", label: "Quizzes held" },
        { key: "challenge_solved", label: "Challenge targets solved" },
        { key: "challenge_possible", label: "Challenge targets held" },
        { key: "explores_opened", label: "Explores opened" },
        { key: "explores_total", label: "Explores assigned" },
      ],
      ranked.map((row) => ({
        ...row,
        group: GROUPS.find((group) => group.test(row.percent)).label,
        percentage: Math.round(row.percent),
        time: row.has_result ? formatClock(row.seconds) : "",
      })),
    );

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <div className="apex-admin-tabs" role="group" aria-label="Rank">
          <button type="button" aria-pressed={isTeams} onClick={() => setView("teams")}>
            Teams
          </button>
          <button type="button" aria-pressed={!isTeams} onClick={() => setView("people")}>
            People
          </button>
        </div>
        <button
          type="button"
          className="btn btn-muted btn-icon"
          onClick={handleExport}
          disabled={!hasResults || !ranked.length}
        >
          <Download size={16} /> Export CSV
        </button>
      </div>
      <div className="apex-admin-filters">
        <select aria-label="Count results from" value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
          {SOURCES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      {!hasResults ? (
        <p className="meta-note">Rankings appear here after the first result.</p>
      ) : !ranked.length ? (
        <p className="meta-note">No teams have members yet. Form them in the Teams tab.</p>
      ) : (
        <>
          <p className="meta-note">Ranked by score, then by less time. A missed quiz or challenge counts as zero.</p>
          {GROUPS.map((group) => {
            const rows = ranked.filter((row) => group.test(row.percent));
            if (!rows.length) return null;
            return (
              <div key={group.id} className="apex-admin-table is-ranking">
                <h3>{group.label}</h3>
                <table>
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>{isTeams ? "Team" : "Name"}</th>
                      <th>{isTeams ? "Leader" : "Team"}</th>
                      <th>Score</th>
                      <th>{timeLabel}</th>
                      <th>Quizzes taken</th>
                      <th>Targets solved</th>
                      <th>Explores opened</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td>{row.rank}</td>
                        <td>
                          <strong>{row.name}</strong>
                        </td>
                        <td>{row.note}</td>
                        <td>
                          <div className="apex-score">
                            <span aria-hidden="true">
                              <i style={{ width: `${row.percent}%` }} />
                            </span>
                            <strong>{Math.round(row.percent)}%</strong>
                          </div>
                        </td>
                        <td>{row.has_result ? formatClock(row.seconds) : "No result"}</td>
                        <td>
                          {row.quizzes_taken} of {row.quizzes_total}
                        </td>
                        <td>
                          {row.challenge_solved} of {row.challenge_possible}
                        </td>
                        <td>
                          {row.explores_opened} of {row.explores_total}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
