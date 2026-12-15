import { CircleCheck, CircleDashed } from "lucide-react";

import { plural } from "../apex/apexUtils";
import { useAuth } from "../context/AuthContext";
import { apexService } from "../services/apexService";
import { setCached } from "../utils/sessionCache";
import { shortDate, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";

const PARTS = {
  program: apexService.getProgram,
  people: apexService.getRegistrations,
  teams: apexService.getTeams,
  quizzes: apexService.getAdminQuizzes,
  activities: apexService.getAdminActivities,
  explores: apexService.getExplores,
  challenges: apexService.getChallenges,
};

// Each answer is also kept for its own tab, so the tabs open at once afterwards.
const loadAll = async () => {
  const parts = await Promise.all(
    Object.entries(PARTS).map(async ([name, request]) => [name, setCached(request, (await request()).data)]),
  );
  return { data: Object.fromEntries(parts) };
};

export default function OverviewTab({ onOpen }) {
  const { isAdmin } = useAuth();
  const [data, reload, , error] = useList(loadAll, "Could not load the overview.");
  if (!data) return <ApexLoading panel error={error} onRetry={reload} />;

  const { program, people, teams, quizzes, activities, explores, challenges } = data;
  const teamless = people.filter((person) => !person.team).length;
  const led = new Set(people.filter((person) => person.is_leader).map((person) => person.team));
  const leaderless = teams.filter((team) => !led.has(team.id)).length;
  const published = quizzes.filter((quiz) => quiz.is_published).length;

  const steps = [
    {
      tab: "program",
      title: "Set the program dates",
      done: Boolean(program.start_date),
      text: program.start_date
        ? `${shortDate(program.start_date)}${program.end_date ? ` to ${shortDate(program.end_date)}` : ""}`
        : "No dates yet",
      action: "Program",
    },
    {
      tab: "registrations",
      title: "Collect registrations",
      done: people.length > 0,
      text: `${plural(people.length, "person").replace("persons", "people")} registered, registration is ${
        program.registration_open ? "open" : "closed"
      }`,
      action: "Registrations",
    },
    {
      tab: "teams",
      title: "Form teams",
      done: people.length > 0 && teamless === 0,
      text: teamless
        ? `${teamless} without a team, ${plural(teams.length, "team")} so far`
        : plural(teams.length, "team"),
      action: "Teams",
    },
    {
      tab: "teams",
      title: "Assign team leaders",
      done: teams.length > 0 && leaderless === 0,
      text: leaderless
        ? `${plural(leaderless, "team")} without a leader`
        : teams.length
          ? "Every team has one"
          : "No teams yet",
      action: "Teams",
    },
    {
      tab: "quizzes",
      title: "Publish daily quizzes",
      done: published > 0,
      text: `${published} published, ${quizzes.length - published} in draft`,
      action: "Quizzes",
    },
    {
      tab: "activities",
      title: "Add daily activities",
      done: activities.length > 0,
      text: `${activities.length} added`,
      action: "Activities",
    },
    {
      tab: "explore",
      title: "Add explore pages",
      done: explores.length > 0,
      text: `${explores.length} added`,
      action: "Explore",
    },
    {
      tab: "challenges",
      title: "Add challenges",
      done: challenges.length > 0,
      text: `${challenges.length} added`,
      action: "Challenges",
    },
  ];
  const finished = steps.filter((step) => step.done).length;

  return (
    <section className="panel-card">
      <h2>
        {finished} of {steps.length} steps ready
      </h2>
      <ul className="apex-admin-list apex-admin-steps">
        {steps.map((step) => {
          const Icon = step.done ? CircleCheck : CircleDashed;
          return (
            <li key={step.title}>
              <Icon
                size={26}
                className={`apex-admin-check ${step.done ? "is-done" : ""}`.trim()}
                role="img"
                aria-label={step.done ? "Ready" : "Not ready"}
              />
              <div>
                <strong>{step.title}</strong>
                <p className="meta-note">{step.text}</p>
              </div>
              {isAdmin || step.tab !== "program" ? (
                <button
                  type="button"
                  className={`btn ${step.done ? "btn-muted" : "btn-primary"}`}
                  onClick={() => onOpen(step.tab)}
                >
                  {step.action}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
