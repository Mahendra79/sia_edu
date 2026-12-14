import { CircleCheck, CircleDashed } from "lucide-react";

import { plural } from "../apex/apexUtils";
import { apexService } from "../services/apexService";
import { shortDate, useList } from "./apexAdminUtils";

const loadAll = async () => {
  const [program, people, teams, quizzes, activities, explores, challenges] = await Promise.all([
    apexService.getProgram(),
    apexService.getRegistrations(),
    apexService.getTeams(),
    apexService.getAdminQuizzes(),
    apexService.getAdminActivities(),
    apexService.getExplores(),
    apexService.getChallenges(),
  ]);
  return {
    data: {
      program: program.data,
      people: people.data,
      teams: teams.data,
      quizzes: quizzes.data,
      activities: activities.data,
      explores: explores.data,
      challenges: challenges.data,
    },
  };
};

export default function OverviewTab({ onOpen }) {
  const [data] = useList(loadAll, "Could not load the overview.");
  if (!data) return <p className="meta-note">Loading...</p>;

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
              <button
                type="button"
                className={`btn ${step.done ? "btn-muted" : "btn-primary"}`}
                onClick={() => onOpen(step.tab)}
              >
                {step.action}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
