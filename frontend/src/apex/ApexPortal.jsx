import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Download, Lightbulb } from "lucide-react";

import crest from "../assets/ksv-logo.webp";
import { useAuth } from "../context/AuthContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import MainLayout from "../layouts/MainLayout";
import { apexService } from "../services/apexService";
import { clearApexCache, readApexCache, saveApexCache } from "../utils/apexCache";
import { withNext } from "../utils/nextPath";
import { apiMessage, daysBetween, formatBytes, formatDateTime, formatDay, plural, programStatus } from "./apexUtils";
import { PortalSkeleton } from "./ApexSkeletons";
import EmptyState from "./EmptyState";
import NotebookActivity from "./NotebookActivity";
import RayField from "./RayField";
import { CAPSTONE_STATUS, CapstoneSection } from "./CapstoneSection";
import { ChallengesSection, ExploreSection, TeamSection } from "./PortalSections";
import ScoreRing from "./ScoreRing";
import "./apex.css";

// New quizzes and files show up on their own, without the participant reloading. Every
// refresh reads the database, so it is kept rare; a hidden tab does not refresh at all.
const REFRESH_MS = 3 * 60 * 1000;
// Coming back to the tab refreshes only if the page is older than this.
const STALE_MS = 60 * 1000;
// Spreads the refreshes, so a class that logged in together does not ask all at once.
const REFRESH_SPREAD_MS = 20 * 1000;
const KIND_LABEL = { ppt: "PPT", pdf: "PDF", colab: "Colab" };

function QuizCard({ quiz }) {
  const { attempt } = quiz;
  const path = `/apex-quantum/quiz/${quiz.id}`;
  return (
    <article className="ax-quiz-card">
      <div>
        <h3>{quiz.title}</h3>
        <p className="ax-quiz-facts">
          <strong>{quiz.duration_minutes}</strong> min
          <i aria-hidden="true" />
          <strong>{quiz.question_count}</strong> {quiz.question_count === 1 ? "question" : "questions"}
        </p>
        {attempt?.submitted ? (
          <>
            <p className="ax-muted">You have completed this quiz.</p>
            {quiz.show_answers ? (
              <Link className="ax-btn ax-btn-ink" to={path}>
                View answers
              </Link>
            ) : null}
          </>
        ) : attempt ? (
          <Link className="ax-btn ax-btn-flame ax-btn-lg" to={path}>
            Resume quiz
          </Link>
        ) : quiz.can_start ? (
          <Link className="ax-btn ax-btn-flame ax-btn-lg" to={path}>
            Open quiz
          </Link>
        ) : (
          <p className="ax-muted">This quiz has closed.</p>
        )}
      </div>
      {attempt?.submitted ? <ScoreRing score={attempt.score} total={attempt.total} /> : null}
    </article>
  );
}

function ActivityRow({ activity }) {
  // A PPT link outside Google (for example a storage link) is a file: it downloads in place,
  // without an empty new tab. Google Drive and Slides links open to view in a new tab.
  const isFileLink = activity.kind === "ppt" && !activity.file_name && !/\.google\.com\//.test(activity.url);
  const downloads = (activity.file_name && activity.kind !== "pdf") || isFileLink;
  const Icon = downloads ? Download : ArrowUpRight;
  const tab = isFileLink ? {} : { target: "_blank", rel: "noopener noreferrer" };
  return (
    <li>
      <a className="ax-activity" href={activity.url} {...tab}>
        <span className={`ax-kind is-${activity.kind}`}>{KIND_LABEL[activity.kind]}</span>
        <span className="ax-activity-text">
          <strong>{activity.title}</strong>
          {activity.description ? <span>{activity.description}</span> : null}
          {activity.file_name ? (
            <small>
              {activity.file_name}, {formatBytes(activity.file_size)}
            </small>
          ) : null}
        </span>
        <span className="ax-activity-go">
          {downloads ? "Download" : "Open"} <Icon size={18} aria-hidden="true" />
        </span>
      </a>
    </li>
  );
}

// The optional Rising Researcher entry above the day's work. Hidden while the organisers have it switched off.
function ResearchCard({ research }) {
  const { accepting, closes_at: closesAt, submitted } = research;
  // Once closed, only people who sent an idea still need the way in, to read it.
  if (!accepting && !submitted) return null;
  let text = "Optional: share a quantum research idea you would like to work on.";
  if (!accepting) text = "Submissions are closed. You can still view your idea.";
  else if (submitted) text = "Your research idea is submitted. You can view or change it.";
  return (
    <div className="ax-research-wrap">
      <Link className="ax-research-card" to="/apex-quantum/research-idea">
        <Lightbulb size={30} aria-hidden="true" />
        <span>
          <strong>Rising Researcher</strong>
          <span>{text}</span>
          {accepting && closesAt ? (
            <span className="ax-research-deadline">Open until {formatDateTime(closesAt)}</span>
          ) : null}
        </span>
        <span className="ax-btn ax-btn-ink">
          {submitted ? "View my idea" : "Submit an idea"} <ArrowRight size={18} aria-hidden="true" />
        </span>
      </Link>
    </div>
  );
}

export default function ApexPortal() {
  useDocumentMeta({ title: "My program | Apex Quantum", path: "/apex-quantum/portal" });
  const { isAuthenticated, isAdmin, isApexMonitor, loading: authLoading, user } = useAuth();
  const userId = user?.id;
  const [portal, setPortal] = useState(() => readApexCache("portal", userId));
  const [error, setError] = useState("");
  const [notRegistered, setNotRegistered] = useState(false);
  const [pickedDate, setPickedDate] = useState(null);
  const [tab, setTab] = useState("quiz");
  const [searchParams] = useSearchParams();
  const [section, setSection] = useState(() =>
    ["challenges", "capstone"].includes(searchParams.get("section")) ? searchParams.get("section") : "program",
  );
  const crestRef = useRef(null);
  const selectedRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const response = await apexService.getPortal();
      setPortal(response.data);
      saveApexCache("portal", userId, response.data);
      setError("");
    } catch (requestError) {
      if (requestError.response?.status === 403) {
        clearApexCache();
        setNotRegistered(true);
      } else setError(apiMessage(requestError, "Your program could not be loaded."));
    }
  }, [userId]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let loadedAt = 0;
    const loadNow = () => {
      loadedAt = Date.now();
      load();
    };
    const refresh = () => {
      if (document.visibilityState === "visible" && Date.now() - loadedAt >= STALE_MS) loadNow();
    };
    const first = window.setTimeout(loadNow, 0);
    const timer = window.setInterval(refresh, REFRESH_MS + Math.random() * REFRESH_SPREAD_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isAuthenticated, load]);

  const days = portal?.days || [];
  const today = portal?.today;
  // Today when it is a program day, otherwise the nearest day that has passed, otherwise the first.
  const defaultDay = days.findLast((day) => day.date <= today) || days[0];
  const selected = days.find((day) => day.date === pickedDate) || defaultDay;
  const selectedDate = selected?.date;

  useEffect(() => {
    const button = selectedRef.current;
    if (!button) return;
    const rail = button.closest("ol");
    rail.scrollLeft = button.offsetLeft - (rail.clientWidth - button.offsetWidth) / 2;
  }, [selectedDate, section]);

  if (!authLoading && !isAuthenticated) {
    return <Navigate to={withNext("/login", "/apex-quantum/portal")} replace />;
  }
  if (notRegistered) {
    return <Navigate to="/apex-quantum?register=1" replace />;
  }
  if (!portal) {
    return (
      <MainLayout contentClassName="apex-page" showFooter={false}>
        {error ? (
          <div className="ax ax-portal-loading">
            <div className="ax-load-error" role="alert">
              <p>{error}</p>
              <button type="button" className="ax-btn ax-btn-ink" onClick={load}>
                Try again
              </button>
            </div>
          </div>
        ) : (
          <PortalSkeleton />
        )}
      </MainLayout>
    );
  }

  const { program } = portal;
  const isToday = selectedDate === today;
  const isFuture = selectedDate > today;
  const lastDate = program.end_date || program.start_date;
  const dayLabel = (date) =>
    program.start_date && date >= program.start_date && date <= lastDate
      ? `Day ${daysBetween(program.start_date, date) + 1}`
      : "Extra day";
  const opensOn = `Opens on ${formatDay(selectedDate, { weekday: "long", day: "numeric", month: "long" })}.`;
  const tabs = [
    { id: "quiz", label: isToday ? "Today's quiz" : "Quiz", count: selected.quizzes.length },
    { id: "activity", label: "Activity", count: selected.activities.length },
  ];

  const { team, role } = portal;
  // Explore pages and challenges with a date belong to that day; those without one show on every day.
  const onSelectedDay = (item) => !item.date || item.date === selectedDate;
  const explores = portal.explores.filter(onSelectedDay);
  const challengeItems = portal.challenges.items.filter(onSelectedDay);
  const challenges = { items: challengeItems, unlocked: challengeItems.some((item) => item.available) };
  const emptyDay = (what) =>
    isFuture
      ? { title: "This day has not started", text: opensOn }
      : isToday
        ? { title: `No ${what} yet`, text: "They will appear here as soon as they open." }
        : { title: `No ${what} on this day`, text: `Pick another day to see its ${what}.` };
  const openedCount = explores.filter((explore) => explore.opened).length;
  const sections = [
    { id: "program", label: "Daily program", note: plural(days.length, "day") },
    {
      id: "explore",
      label: "Explore",
      note: explores.length ? `${openedCount} of ${explores.length} read` : "Nothing yet",
      done: explores.length > 0 && openedCount === explores.length,
    },
    {
      id: "challenges",
      label: "Challenges",
      note: challenges.items.length ? (challenges.unlocked ? "Unlocked" : "Locked") : "Nothing yet",
    },
    { id: "team", label: "My team", note: team ? team.name : "Not formed yet" },
  ];
  // Shown only while the admin keeps the capstone open (admins always see it, to check it).
  if (portal.capstone) {
    const { status } = portal.capstone;
    sections.push({
      id: "capstone",
      label: "Capstone",
      note: status ? CAPSTONE_STATUS[status] : portal.capstone.is_open ? "Open" : "Closed",
      done: status === "submitted" || status === "late",
    });
  }

  const handleTabKey = (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const next = tab === "quiz" ? "activity" : "quiz";
    setTab(next);
    document.getElementById(`ax-tab-${next}`).focus();
  };

  return (
    <MainLayout contentClassName="apex-page" showFooter={false}>
      <div className="ax ax-portal">
        <header className="ax-banner">
          <RayField anchorRef={crestRef} />
          <div className="ax-banner-copy">
            <p className="ax-brand">{program.title}</p>
            <h1>Welcome, {portal.participant_name}</h1>
            <p className="ax-meta">
              <strong>{formatDay(today, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</strong>
              <span>{programStatus({ ...program, today })}</span>
            </p>
            {role === "leader" ? <p className="ax-role">Team leader, {team.name}</p> : null}
            {isAdmin || isApexMonitor ? (
              <Link className="ax-btn ax-btn-line ax-banner-admin" to="/admin/apex">
                {isAdmin ? "Back to admin panel" : "Open monitor page"}
              </Link>
            ) : null}
          </div>
          <div className="ax-crest is-small" ref={crestRef}>
            <img src={crest} alt="Kadi Sarva Vishwavidyalaya crest" width="222" height="228" />
          </div>
        </header>

        <nav className="ax-sections" aria-label="Program sections">
          {sections.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.done ? "is-done" : ""}
              aria-current={section === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}
            >
              <strong>{item.label}</strong>
              <span>{item.note}</span>
            </button>
          ))}
        </nav>

        {section !== "team" && section !== "capstone" ? (
          <nav aria-label="Program days">
            <ol className="ax-days">
              {days.map((day) => (
                <li key={day.date}>
                  <button
                    type="button"
                    ref={day.date === selectedDate ? selectedRef : null}
                    className={`ax-day ${day.date === today ? "is-today" : ""} ${day.date > today ? "is-future" : ""}`.trim()}
                    aria-current={day.date === selectedDate ? "date" : undefined}
                    onClick={() => setPickedDate(day.date)}
                  >
                    <span>{day.date === today ? "Today" : formatDay(day.date, { weekday: "short" })}</span>
                    <strong>{formatDay(day.date, { day: "numeric" })}</strong>
                    <span>{formatDay(day.date, { month: "short" })}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}

        {section === "explore" ? (
          <ExploreSection
            explores={explores}
            hasTeam={Boolean(team)}
            onOpened={load}
            empty={emptyDay("explore pages")}
          />
        ) : null}
        {section === "challenges" ? (
          <ChallengesSection challenges={challenges} empty={emptyDay("challenges")} />
        ) : null}
        {section === "team" ? <TeamSection team={team} /> : null}
        {section === "capstone" && portal.capstone ? <CapstoneSection onChanged={load} /> : null}

        {section === "program" ? (
          <>
            {portal.research_idea ? <ResearchCard research={portal.research_idea} /> : null}
            <section className="ax-day-panel">
              <div className="ax-day-head">
                <h2>{dayLabel(selectedDate)}</h2>
                <div
                  className="ax-tabs"
                  role="tablist"
                  aria-label="Day content"
                  data-active={tab}
                  onKeyDown={handleTabKey}
                >
                  {tabs.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      id={`ax-tab-${item.id}`}
                      aria-selected={tab === item.id}
                      aria-controls="ax-tabpanel"
                      tabIndex={tab === item.id ? 0 : -1}
                      onClick={() => setTab(item.id)}
                    >
                      {item.label}
                      {item.count ? <span aria-label={plural(item.count, "item")}>{item.count}</span> : null}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="ax-tabpanel"
                role="tabpanel"
                id="ax-tabpanel"
                aria-labelledby={`ax-tab-${tab}`}
                key={`${selectedDate}-${tab}`}
              >
                {tab === "quiz" ? (
                  selected.quizzes.length ? (
                    selected.quizzes.map((quiz) => <QuizCard key={quiz.id} quiz={quiz} />)
                  ) : (
                    <EmptyState
                      title={
                        isToday ? "No quiz yet today" : isFuture ? "This day has not started" : "No quiz on this day"
                      }
                      text={
                        isToday
                          ? "It will appear here as soon as it is published."
                          : isFuture
                            ? opensOn
                            : "Pick another day to see its quiz."
                      }
                    />
                  )
                ) : selected.activities.length ? (
                  <ul className="ax-activities">
                    {selected.activities.map((activity) => {
                      const Row = activity.kind === "colab" && activity.file_name ? NotebookActivity : ActivityRow;
                      return <Row key={activity.id} activity={activity} />;
                    })}
                  </ul>
                ) : (
                  <EmptyState
                    title={
                      isToday
                        ? "No activities yet today"
                        : isFuture
                          ? "This day has not started"
                          : "No activities on this day"
                    }
                    text={
                      isToday
                        ? "Slides, PDFs and Colab notebooks will appear here once they are shared."
                        : isFuture
                          ? opensOn
                          : "Pick another day to see its files."
                    }
                  />
                )}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </MainLayout>
  );
}
