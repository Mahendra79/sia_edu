import { useState } from "react";
import { Download } from "lucide-react";

import { formatBytes } from "../apex/apexUtils";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apexService } from "../services/apexService";
import { dateTime, exportRows, useList } from "./apexAdminUtils";
import ApexLoading from "./ApexLoading";

const FILTERS = [
  { id: "all", label: "Everyone" },
  { id: "student", label: "Student researchers" },
  { id: "faculty", label: "Faculty researchers" },
];

export function ResearchIdeasTab({ askConfirm }) {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const [ideas, reload, change, error] = useList(apexService.getAdminResearchIdeas, "Could not load the research ideas.");
  const [filter, setFilter] = useState("all");

  if (!ideas) return <ApexLoading panel error={error} onRetry={reload} />;
  const shown = filter === "all" ? ideas : ideas.filter((idea) => idea.researcher_type === filter);
  const count = (type) => ideas.filter((idea) => idea.researcher_type === type).length;

  const handleExport = () =>
    exportRows(
      "rising-researcher-ideas.csv",
      [
        { key: "name", label: "Name" },
        { key: "organization", label: "Organization" },
        { key: "designation", label: "Designation" },
        { key: "email", label: "Email" },
        { key: "researcher_type_label", label: "Type" },
        { key: "title", label: "Title" },
        { key: "abstract", label: "Abstract" },
        { key: "file_name", label: "Supporting document" },
        { key: "submitted", label: "Submitted" },
        { key: "changed", label: "Last changed" },
      ],
      shown.map((idea) => ({ ...idea, submitted: dateTime(idea.created_at), changed: dateTime(idea.updated_at) })),
    );

  const handleDelete = (idea) =>
    askConfirm({
      title: `Delete "${idea.title}"?`,
      message: `${idea.name}'s idea and its supporting document will be deleted. They can submit a new one.`,
      confirmText: "Delete idea",
      action: async () => {
        await apexService.deleteResearchIdea(idea.id);
        change((prev) => prev.filter((item) => item.id !== idea.id));
        addToast({ type: "success", message: "Research idea deleted." });
      },
    });

  return (
    <section className="panel-card">
      <div className="apex-admin-head">
        <div>
          <h2>Rising Researcher ideas</h2>
          <p className="meta-note">
            {ideas.length} submitted: {count("student")} student, {count("faculty")} faculty. Submitting is optional
            for participants.
          </p>
        </div>
        <button type="button" className="btn btn-muted btn-icon" onClick={handleExport} disabled={!shown.length}>
          <Download size={16} aria-hidden="true" /> Download CSV
        </button>
      </div>
      <div className="apex-admin-actions apex-research-filters" role="group" aria-label="Show">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`btn ${filter === item.id ? "btn-primary" : "btn-muted"}`}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="apex-admin-list">
          {shown.map((idea) => (
            <li key={idea.id} className="apex-research-idea">
              <div className="apex-capstone-team-head">
                <strong>{idea.title}</strong>
                <span className={`apex-admin-state ${idea.researcher_type === "faculty" ? "is-live" : ""}`.trim()}>
                  {idea.researcher_type_label}
                </span>
              </div>
              <p className="meta-note">
                {[idea.name, idea.designation, idea.organization].filter(Boolean).join(", ")}
                {idea.email ? ` (${idea.email})` : ""}. Submitted {dateTime(idea.created_at)}.
              </p>
              <p className="apex-research-abstract">{idea.abstract}</p>
              <div className="apex-admin-actions">
                {idea.file_url ? (
                  <a className="btn btn-muted btn-icon" href={idea.file_url}>
                    <Download size={16} aria-hidden="true" /> {idea.file_name} ({formatBytes(idea.file_size)})
                  </a>
                ) : (
                  <span className="meta-note">No supporting document.</span>
                )}
                {isAdmin ? (
                  <button type="button" className="btn btn-danger" onClick={() => handleDelete(idea)}>
                    Delete
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta-note">{ideas.length ? "No ideas of this type yet." : "No research ideas submitted yet."}</p>
      )}
    </section>
  );
}
