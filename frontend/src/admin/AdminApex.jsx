import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, Plus, Trash2, Upload } from "lucide-react";

import { apiMessage, formatBytes, formatClock, plural, todayInIndia } from "../apex/apexUtils";
import ConfirmModal from "../components/ConfirmModal";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import AdminLayout from "../layouts/AdminLayout";
import { apexService } from "../services/apexService";
import { downloadCsv } from "../utils/export";
import { dateTime, exportRows, shortDate, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";
import { ChallengesTab, ExploresTab } from "./ApexContent";
import { CapstoneTab } from "./ApexCapstone";
import { ResearchIdeasTab } from "./ApexResearchIdeas";
import { parseQuestionsCsv } from "./apexCsv";
import OverviewTab from "./ApexOverview";
import { PerformanceTab, RegistrationsTab } from "./ApexPeople";
import TeamsTab from "./ApexTeams";
import "./admin.css";
import "./AdminApex.css";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "program", label: "Program" },
  { id: "registrations", label: "Registrations" },
  { id: "teams", label: "Teams" },
  { id: "quizzes", label: "Quizzes" },
  { id: "activities", label: "Activities" },
  { id: "explore", label: "Explore" },
  { id: "challenges", label: "Challenges" },
  { id: "capstone", label: "Capstone" },
  { id: "research", label: "Research ideas" },
  { id: "performance", label: "Performance" },
];
// The program tab is only a form, so there is nothing in it for a monitor.
const MONITOR_TABS = TABS.filter(({ id }) => id !== "program");
const KINDS = {
  ppt: { label: "PPT", accept: ".ppt,.pptx" },
  pdf: { label: "PDF", accept: ".pdf" },
  colab: { label: "Colab notebook", accept: ".ipynb" },
};
const CSV_TEMPLATE_HEADERS = ["question", "option_1", "option_2", "option_3", "option_4", "correct_option"].map(
  (key) => ({ key, label: key }),
);
const CSV_TEMPLATE_ROW = {
  question: "What is the basic unit of quantum information?",
  option_1: "Bit",
  option_2: "Qubit",
  option_3: "Byte",
  option_4: "Pixel",
  correct_option: 2,
};

const blankQuestion = () => ({ key: crypto.randomUUID(), text: "", options: ["", "", "", ""], correct: 0 });

function ProgramTab() {
  const { addToast } = useToast();
  const [program, reload, setProgram, error] = useList(apexService.getProgram, "Could not load the program.");
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(false);
  const form = program && {
    title: program.title,
    tagline: program.tagline,
    venue: program.venue,
    start_date: program.start_date || "",
    end_date: program.end_date || "",
    ...edits,
  };

  const update = (field) => (event) => {
    const { value } = event.target;
    setEdits((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await apexService.updateProgram({
        ...form,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
      });
      setProgram(data);
      setEdits({});
      addToast({ type: "success", message: "Program saved." });
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the program.") });
    } finally {
      setSaving(false);
    }
  };

  if (!form) return <ApexLoading shape="form" panel error={error} onRetry={reload} />;
  return (
    <form className="panel-card apex-admin-form" onSubmit={handleSubmit}>
      <div className="apex-admin-row">
        <label>
          Program name
          <input value={form.title} onChange={update("title")} maxLength={160} required />
        </label>
        <label>
          Venue (optional)
          <input value={form.venue} onChange={update("venue")} maxLength={200} />
        </label>
      </div>
      <label>
        Short description (optional)
        <input value={form.tagline} onChange={update("tagline")} maxLength={300} />
      </label>
      <div className="apex-admin-row">
        <label>
          Start date
          <input type="date" value={form.start_date} onChange={update("start_date")} />
        </label>
        <label>
          End date
          <input type="date" value={form.end_date} min={form.start_date} onChange={update("end_date")} />
        </label>
      </div>
      <div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save program"}
        </button>
      </div>
    </form>
  );
}

function QuizEditor({ quiz, onSaved, onCancel }) {
  const { addToast } = useToast();
  const [form, setForm] = useState(() => ({
    title: quiz?.title || "",
    date: quiz?.date || todayInIndia(),
    duration_minutes: quiz?.duration_minutes || 10,
    is_published: quiz?.is_published || false,
    jumbled: quiz?.jumbled ?? true,
  }));
  const [questions, setQuestions] = useState(() =>
    quiz?.questions.length
      ? quiz.questions.map((item) => ({
          ...item,
          key: crypto.randomUUID(),
          options: [...item.options, "", "", "", ""].slice(0, Math.max(4, item.options.length)),
        }))
      : [blankQuestion()],
  );
  const [saving, setSaving] = useState(false);

  const updateQuestion = (key, change) =>
    setQuestions((prev) => prev.map((item) => (item.key === key ? { ...item, ...change } : item)));

  const handleImport = async (event) => {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    const { questions: imported, issues } = parseQuestionsCsv(await file.text());
    if (issues.length) {
      addToast({ type: "error", message: issues.slice(0, 3).join(" "), duration: 8000 });
      return;
    }
    setQuestions((prev) => [
      ...prev.filter((item) => item.text.trim() || item.options.some((option) => option.trim())),
      ...imported.map((item) => ({ ...item, key: crypto.randomUUID() })),
    ]);
    addToast({ type: "success", message: `${plural(imported.length, "question")} added. Save the quiz to keep them.` });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const payload = [];
    for (const [index, item] of questions.entries()) {
      const filled = item.options.map((text, option) => ({ text: text.trim(), option })).filter(({ text }) => text);
      if (!item.text.trim() && !filled.length) continue;
      const correct = filled.findIndex(({ option }) => option === item.correct);
      if (!item.text.trim() || filled.length < 2 || correct < 0) {
        addToast({
          type: "error",
          message: `Question ${index + 1} needs its text, at least two options, and a correct answer marked.`,
        });
        return;
      }
      payload.push({ text: item.text.trim(), options: filled.map(({ text }) => text), correct });
    }

    setSaving(true);
    try {
      await apexService.saveQuiz(quiz?.id, {
        ...form,
        duration_minutes: Number(form.duration_minutes),
        questions: payload,
      });
      addToast({
        type: "success",
        message: form.is_published ? "Quiz saved and published." : "Quiz saved as a draft.",
      });
      onSaved();
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the quiz.") });
      setSaving(false);
    }
  };

  return (
    <form className="panel-card apex-admin-form" onSubmit={handleSubmit}>
      <h2>{quiz ? "Edit quiz" : "New quiz"}</h2>
      <div className="apex-admin-row is-quiz">
        <label>
          Quiz name
          <input
            value={form.title}
            onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
            maxLength={200}
            required
          />
        </label>
        <label>
          Date
          <input
            type="date"
            value={form.date}
            onChange={(event) => setForm((prev) => ({ ...prev, date: event.target.value }))}
            required
          />
        </label>
        <label>
          Total time (minutes)
          <input
            type="number"
            min="1"
            max="180"
            value={form.duration_minutes}
            onChange={(event) => setForm((prev) => ({ ...prev, duration_minutes: event.target.value }))}
            required
          />
        </label>
      </div>

      <div className="apex-admin-head">
        <h3>{plural(questions.length, "question")}</h3>
        <div className="apex-admin-actions">
          <button
            type="button"
            className="btn btn-muted btn-icon"
            onClick={() =>
              downloadCsv({ filename: "quiz-template.csv", headers: CSV_TEMPLATE_HEADERS, rows: [CSV_TEMPLATE_ROW] })
            }
          >
            <Download size={16} /> CSV template
          </button>
          <label className="btn btn-muted btn-icon apex-admin-upload">
            <Upload size={16} /> Upload CSV
            <input type="file" accept=".csv,text/csv" onChange={handleImport} className="sr-only" />
          </label>
        </div>
      </div>

      {questions.map((item, index) => (
        <fieldset key={item.key} className="apex-admin-question">
          <legend>Question {index + 1}</legend>
          <div className="apex-admin-question-text">
            <textarea
              aria-label={`Question ${index + 1} text`}
              value={item.text}
              maxLength={2000}
              onChange={(event) => updateQuestion(item.key, { text: event.target.value })}
            />
            <button
              type="button"
              className="btn btn-muted btn-icon"
              aria-label={`Remove question ${index + 1}`}
              onClick={() => setQuestions((prev) => prev.filter(({ key }) => key !== item.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <div className="apex-admin-options">
            {item.options.map((option, optionIndex) => (
              <div key={optionIndex} className={item.correct === optionIndex ? "is-correct" : ""}>
                <input
                  type="radio"
                  name={`correct-${item.key}`}
                  checked={item.correct === optionIndex}
                  onChange={() => updateQuestion(item.key, { correct: optionIndex })}
                  aria-label={`Option ${optionIndex + 1} is correct`}
                />
                <input
                  value={option}
                  maxLength={500}
                  placeholder={`Option ${optionIndex + 1}`}
                  aria-label={`Question ${index + 1} option ${optionIndex + 1}`}
                  onChange={(event) =>
                    updateQuestion(item.key, {
                      options: item.options.map((text, position) =>
                        position === optionIndex ? event.target.value : text,
                      ),
                    })
                  }
                />
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      <p className="meta-note">Select the circle beside the correct option. Options 3 and 4 can stay empty.</p>
      <div>
        <button
          type="button"
          className="btn btn-outline-accent btn-icon"
          onClick={() => setQuestions((prev) => [...prev, blankQuestion()])}
        >
          <Plus size={16} /> Add question
        </button>
      </div>

      <label className="toggle-row">
        <input
          type="checkbox"
          checked={form.jumbled}
          onChange={(event) => setForm((prev) => ({ ...prev, jumbled: event.target.checked }))}
        />
        Jumbled: each participant gets the questions and options in their own order
      </label>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={form.is_published}
          onChange={(event) => setForm((prev) => ({ ...prev, is_published: event.target.checked }))}
        />
        Publish: participants can take this quiz on {form.date ? shortDate(form.date) : "its date"}
      </label>
      <div className="apex-admin-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? "Saving..." : "Save quiz"}
        </button>
        <button type="button" className="btn btn-muted" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function QuizResults({ quiz, askConfirm, onClose }) {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const request = useCallback(() => apexService.getQuizResults(quiz.id), [quiz.id]);
  const [rows, reload, , error] = useList(request, "Could not load the results.", `quiz-results-${quiz.id}`);

  const handleExport = () =>
    exportRows(
      `${quiz.date}-quiz-results.csv`,
      [
        { key: "full_name", label: "Full name" },
        { key: "organization", label: "Organization" },
        { key: "designation", label: "Designation" },
        { key: "score", label: "Score" },
        { key: "total", label: "Out of" },
        { key: "time", label: "Time taken" },
        { key: "leave_count", label: "Times left the quiz" },
        { key: "auto", label: "Submitted automatically for leaving" },
        { key: "submitted", label: "Submitted" },
      ],
      rows.map((row) => ({
        ...row,
        score: row.submitted_at ? row.score : "",
        time: row.submitted_at ? formatClock(row.time_taken_seconds) : "",
        auto: row.auto_submitted ? "Yes" : "No",
        submitted: row.submitted_at ? dateTime(row.submitted_at) : "In progress",
      })),
    );

  const handleReset = (row) =>
    askConfirm({
      title: `Let ${row.full_name} retake the quiz?`,
      message: "Their current answers and score will be deleted.",
      confirmText: "Delete and allow retake",
      action: async () => {
        await apexService.resetAttempt(row.id);
        addToast({ type: "success", message: "Attempt deleted. They can take the quiz again." });
        reload();
      },
    });

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <h2>Results: {quiz.title}</h2>
        <div className="apex-admin-actions">
          <button type="button" className="btn btn-muted btn-icon" onClick={handleExport} disabled={!rows?.length}>
            <Download size={16} /> Export CSV
          </button>
          <button type="button" className="btn btn-muted" onClick={onClose}>
            Back to quizzes
          </button>
        </div>
      </div>
      {!rows ? (
        <ApexLoading shape="table" error={error} onRetry={reload} />
      ) : rows.length ? (
        <div className="apex-admin-table">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Organization</th>
                <th>Score</th>
                <th>Time taken</th>
                <th>Left the quiz</th>
                <th>Submitted</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.full_name}</td>
                  <td>{row.organization}</td>
                  <td>
                    <strong>{row.submitted_at ? `${row.score} / ${row.total}` : ""}</strong>
                  </td>
                  <td>{row.submitted_at ? formatClock(row.time_taken_seconds) : ""}</td>
                  <td>
                    {row.auto_submitted ? (
                      <strong className="apex-left">{row.leave_count} times, auto-submitted</strong>
                    ) : row.leave_count ? (
                      "Once, warned"
                    ) : (
                      "No"
                    )}
                  </td>
                  <td>{row.submitted_at ? dateTime(row.submitted_at) : "In progress"}</td>
                  <td>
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
      ) : (
        <p className="meta-note">No one has taken this quiz yet.</p>
      )}
    </section>
  );
}

function QuizzesTab({ askConfirm }) {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [quizzes, reload, , error] = useList(apexService.getAdminQuizzes, "Could not load the quizzes.");
  const [view, setView] = useState({ name: "list" });
  const [switching, setSwitching] = useState(null);
  const showList = () => setView({ name: "list" });

  if (view.name === "edit") {
    return (
      <QuizEditor
        quiz={view.quiz}
        onCancel={showList}
        onSaved={() => {
          showList();
          reload();
        }}
      />
    );
  }
  if (view.name === "results") {
    return <QuizResults quiz={view.quiz} askConfirm={askConfirm} onClose={showList} />;
  }

  const handleSwitch = async (quiz, change, message) => {
    setSwitching(quiz.id);
    try {
      await apexService.saveQuiz(quiz.id, change);
      addToast({ type: "success", message });
      await reload();
    } catch (requestError) {
      addToast({ type: "error", message: apiMessage(requestError, "Could not change the quiz.") });
    } finally {
      setSwitching(null);
    }
  };

  const handleDelete = (quiz) =>
    askConfirm({
      title: `Delete "${quiz.title}"?`,
      message: quiz.attempt_count
        ? `This also deletes ${plural(quiz.attempt_count, "participant attempt")} and their scores.`
        : "The quiz and its questions will be deleted.",
      confirmText: "Delete quiz",
      action: async () => {
        await apexService.deleteQuiz(quiz.id);
        addToast({ type: "success", message: "Quiz deleted." });
        reload();
      },
    });

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <h2>Daily quizzes</h2>
        {isAdmin ? (
          <button type="button" className="btn btn-primary btn-icon" onClick={() => setView({ name: "edit" })}>
            <Plus size={16} /> New quiz
          </button>
        ) : null}
      </div>
      {!quizzes ? (
        <ApexLoading error={error} onRetry={reload} />
      ) : quizzes.length ? (
        <ul className="apex-admin-list">
          {quizzes.map((quiz) => (
            <li key={quiz.id}>
              <div>
                <strong>{quiz.title}</strong>
                <span className={`apex-admin-state ${quiz.is_published ? "is-live" : ""}`.trim()}>
                  {quiz.is_published ? "Published" : "Draft"}
                </span>
                <p className="meta-note">
                  {shortDate(quiz.date)}, {quiz.duration_minutes} min, {plural(quiz.question_count, "question")},{" "}
                  {plural(quiz.attempt_count, "attempt")}
                </p>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={quiz.show_answers}
                    disabled={!isAdmin || switching === quiz.id}
                    onChange={(event) =>
                      handleSwitch(
                        quiz,
                        { show_answers: event.target.checked },
                        event.target.checked
                          ? "Participants can see the answers."
                          : "The answers are hidden from participants.",
                      )
                    }
                  />
                  Show answers to participants who finished
                </label>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={quiz.jumbled}
                    disabled={!isAdmin || switching === quiz.id}
                    onChange={(event) =>
                      handleSwitch(
                        quiz,
                        { jumbled: event.target.checked },
                        event.target.checked
                          ? "Each new participant gets the quiz jumbled."
                          : "New participants get the quiz in its saved order.",
                      )
                    }
                  />
                  Jumbled: questions and options in a random order for each participant
                </label>
              </div>
              <div className="apex-admin-actions">
                <button type="button" className="btn btn-muted" onClick={() => setView({ name: "results", quiz })}>
                  Results
                </button>
                {isAdmin ? (
                  <>
                    {quiz.question_count ? (
                      <Link className="btn btn-muted" to={`/apex-quantum/quiz/${quiz.id}/try`}>
                        Try it
                      </Link>
                    ) : null}
                    <button type="button" className="btn btn-muted" onClick={() => setView({ name: "edit", quiz })}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-danger" onClick={() => handleDelete(quiz)}>
                      Delete
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta-note">No quizzes yet. Create one and choose the day it should appear.</p>
      )}
    </section>
  );
}

function ActivityForm({ activity, onSaved, onCancel }) {
  const { addToast } = useToast();
  const [form, setForm] = useState(() => ({
    title: activity?.title || "",
    description: activity?.description || "",
    date: activity?.date || todayInIndia(),
    kind: "ppt",
    source: "file",
    link: "",
  }));
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const [saving, setSaving] = useState(false);
  const update = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    const { title, description, date, kind, source, link } = form;
    setSaving(true);
    try {
      if (activity) {
        await apexService.updateActivity(activity.id, { title, description, date });
      } else {
        const payload = new FormData();
        Object.entries({ title, description, date, kind }).forEach(([key, value]) => payload.append(key, value));
        if (source === "file") payload.append("file", file);
        else payload.append("link", link.trim());
        await apexService.createActivity(payload, ({ loaded, total }) =>
          setProgress(total ? Math.round((loaded / total) * 100) : null),
        );
      }
      addToast({ type: "success", message: activity ? "Activity updated." : "Activity added." });
      onSaved();
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "Could not save the activity."), duration: 6000 });
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <form className="panel-card apex-admin-form" onSubmit={handleSubmit}>
      <h2>{activity ? "Edit activity" : "New activity"}</h2>
      <div className="apex-admin-row">
        <label>
          Title
          <input value={form.title} onChange={update("title")} maxLength={200} required />
        </label>
        <label>
          Date (participants see it from this day)
          <input type="date" value={form.date} onChange={update("date")} required />
        </label>
      </div>
      <label>
        Description (optional)
        <input value={form.description} onChange={update("description")} maxLength={500} />
      </label>
      {activity ? null : (
        <>
          <div className="apex-admin-row">
            <label>
              Type
              <select
                value={form.kind}
                onChange={(event) => {
                  update("kind")(event);
                  setFile(null);
                }}
              >
                {Object.entries(KINDS).map(([value, { label }]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Add as
              <select value={form.source} onChange={update("source")}>
                <option value="file">File upload</option>
                <option value="link">Link (Google Drive, Colab)</option>
              </select>
            </label>
          </div>
          {form.source === "file" ? (
            <label>
              File (up to 25 MB)
              <input
                key={form.kind}
                type="file"
                accept={KINDS[form.kind].accept}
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
        </>
      )}
      <div className="apex-admin-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving
            ? progress === null
              ? "Saving..."
              : progress < 100
                ? `Uploading ${progress}%`
                : "Saving..."
            : "Save activity"}
        </button>
        <button type="button" className="btn btn-muted" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ActivitiesTab({ askConfirm }) {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [activities, reload, , error] = useList(apexService.getAdminActivities, "Could not load the activities.");
  const [editing, setEditing] = useState(null);

  if (editing) {
    return (
      <ActivityForm
        activity={editing.activity}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
    );
  }

  const handleDelete = (activity) =>
    askConfirm({
      title: `Delete "${activity.title}"?`,
      message: "Participants will no longer be able to open it.",
      confirmText: "Delete activity",
      action: async () => {
        await apexService.deleteActivity(activity.id);
        addToast({ type: "success", message: "Activity deleted." });
        reload();
      },
    });

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <h2>Daily activities</h2>
        {isAdmin ? (
          <button type="button" className="btn btn-primary btn-icon" onClick={() => setEditing({})}>
            <Plus size={16} /> New activity
          </button>
        ) : null}
      </div>
      {!activities ? (
        <ApexLoading error={error} onRetry={reload} />
      ) : activities.length ? (
        <ul className="apex-admin-list">
          {activities.map((activity) => (
            <li key={activity.id}>
              <div>
                <strong>{activity.title}</strong>
                <span className="apex-admin-state">{KINDS[activity.kind].label}</span>
                <p className="meta-note">
                  {shortDate(activity.date)},{" "}
                  {activity.file_name ? `${activity.file_name} (${formatBytes(activity.file_size)})` : activity.link}
                </p>
              </div>
              {isAdmin ? (
                <div className="apex-admin-actions">
                  <button type="button" className="btn btn-muted" onClick={() => setEditing({ activity })}>
                    Edit
                  </button>
                  <button type="button" className="btn btn-danger" onClick={() => handleDelete(activity)}>
                    Delete
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta-note">No activities yet. Add a PPT, PDF or Colab notebook for any day.</p>
      )}
    </section>
  );
}

export default function AdminApex() {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = isAdmin ? TABS : MONITOR_TABS;
  const tab = tabs.find(({ id }) => id === searchParams.get("tab"))?.id || "overview";
  const tabRef = useRef(null);
  useEffect(() => {
    // On a phone the tabs scroll sideways; keep the open one in view.
    const button = tabRef.current;
    const bar = button.parentElement;
    bar.scrollLeft = button.offsetLeft - bar.offsetLeft - (bar.clientWidth - button.offsetWidth) / 2;
  }, [tab]);
  const openTab = (id) => setSearchParams({ tab: id });
  const [confirm, setConfirm] = useState(null);
  const closeConfirm = useCallback(() => setConfirm(null), []);

  const runConfirmed = async () => {
    const { action } = confirm;
    closeConfirm();
    try {
      await action();
    } catch (error) {
      addToast({ type: "error", message: apiMessage(error, "That did not work. Please try again.") });
    }
  };

  return (
    <AdminLayout>
      <div className="apex-admin">
        <div className="page-top apex-admin-head">
          <div>
            <h1>Apex Quantum</h1>
            <p className="meta-note">
              {isAdmin
                ? "Run the program: people, teams, daily content and results."
                : "You are a monitor: you can view this page, but only an admin can make changes."}
            </p>
          </div>
          {isAdmin ? (
            <div className="apex-admin-actions">
              <Link to="/apex-quantum?preview=1" className="btn btn-outline-accent">
                Preview public page
              </Link>
              <Link to="/apex-quantum/portal" className="btn btn-outline-accent">
                Preview participant page
              </Link>
            </div>
          ) : null}
        </div>
        <div className="apex-admin-tabs" role="group" aria-label="Sections">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              ref={tab === item.id ? tabRef : null}
              aria-pressed={tab === item.id}
              onClick={() => openTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {tab === "overview" ? <OverviewTab onOpen={openTab} /> : null}
        {tab === "program" ? <ProgramTab /> : null}
        {tab === "teams" ? <TeamsTab askConfirm={setConfirm} /> : null}
        {tab === "explore" ? <ExploresTab askConfirm={setConfirm} /> : null}
        {tab === "challenges" ? <ChallengesTab askConfirm={setConfirm} /> : null}
        {tab === "capstone" ? <CapstoneTab /> : null}
        {tab === "research" ? <ResearchIdeasTab askConfirm={setConfirm} /> : null}
        {tab === "performance" ? <PerformanceTab /> : null}
        {tab === "quizzes" ? <QuizzesTab askConfirm={setConfirm} /> : null}
        {tab === "activities" ? <ActivitiesTab askConfirm={setConfirm} /> : null}
        {tab === "registrations" ? <RegistrationsTab askConfirm={setConfirm} /> : null}
      </div>
      <ConfirmModal
        open={Boolean(confirm)}
        title={confirm?.title}
        message={confirm?.message}
        confirmText={confirm?.confirmText}
        onConfirm={runConfirmed}
        onCancel={closeConfirm}
      />
    </AdminLayout>
  );
}
