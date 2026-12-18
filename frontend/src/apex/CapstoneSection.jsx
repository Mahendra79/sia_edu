import { useCallback, useEffect, useState } from "react";
import { Check, Download, FileArchive, FileText, Presentation, Upload } from "lucide-react";

import { apexService } from "../services/apexService";
import { apiMessage, formatBytes, formatDateTime } from "./apexUtils";
import EmptyState from "./EmptyState";

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 5000;
export const CAPSTONE_SLOTS = [
  { kind: "zip", label: "Project files (ZIP)", accept: ".zip", extensions: [".zip"], Icon: FileArchive },
  { kind: "ppt", label: "Presentation (PPT)", accept: ".pptx,.ppt", extensions: [".pptx", ".ppt"], Icon: Presentation },
  { kind: "doc", label: "Report (DOCX)", accept: ".docx,.doc", extensions: [".docx", ".doc"], Icon: FileText },
];
export const CAPSTONE_STATUS = {
  not_started: "Not started",
  draft: "Not submitted yet",
  submitted: "Submitted",
  late: "Submitted late",
};

// The limit is a whole number of megabytes, so it reads "25 MB", not "25.0 MB".
export const formatLimit = (bytes) => `${Math.round(bytes / (1024 * 1024))} MB`;
const extensionOf = (name) => (name.match(/\.[^.]+$/)?.[0] || "").toLowerCase();

function StatusLine({ submission, capstone }) {
  const { status } = submission;
  if (status === "submitted" || status === "late") {
    return (
      <p className={`ax-capstone-status ${status === "late" ? "is-late" : "is-done"}`}>
        <Check size={18} aria-hidden="true" />
        {CAPSTONE_STATUS[status]} on {formatDateTime(submission.submitted_at)}
        {submission.submitted_by ? ` by ${submission.submitted_by}` : ""}.
      </p>
    );
  }
  return (
    <p className="ax-capstone-status">
      {status === "draft"
        ? "Saved but not submitted yet. Press Submit capstone when everything is ready."
        : "Nothing uploaded yet."}
      {submission.unlocked ? " The organizers have allowed your team to upload again." : ""}
      {capstone.deadline ? ` Deadline: ${formatDateTime(capstone.deadline)}.` : ""}
    </p>
  );
}

function FileSlot({ slot, file, editable, busy, progress, onUpload, onRemove }) {
  const { Icon } = slot;
  const inputId = `ax-capstone-${slot.kind}`;
  return (
    <li className={`ax-capstone-file ${file ? "has-file" : ""}`.trim()}>
      <Icon size={26} aria-hidden="true" />
      <div>
        <strong>{slot.label}</strong>
        {file ? (
          <small>
            {file.file_name}, {formatBytes(file.file_size)}
            {file.uploaded_by ? `, uploaded by ${file.uploaded_by}` : ""}
          </small>
        ) : (
          <small>Not uploaded</small>
        )}
        {busy === slot.kind ? (
          <small role="status">{progress < 100 ? `Uploading... ${progress}%` : "Saving..."}</small>
        ) : null}
      </div>
      <div className="ax-capstone-file-actions">
        {file?.url ? (
          <a className="ax-btn ax-btn-line" href={file.url}>
            <Download size={16} aria-hidden="true" /> Download
          </a>
        ) : null}
        {editable ? (
          <>
            <input
              id={inputId}
              type="file"
              accept={slot.accept}
              className="ax-visually-hidden"
              disabled={Boolean(busy)}
              onChange={(event) => {
                const [picked] = event.target.files;
                event.target.value = "";
                if (picked) onUpload(slot, picked);
              }}
            />
            <label htmlFor={inputId} className={`ax-btn ax-btn-ink ${busy ? "is-disabled" : ""}`.trim()}>
              <Upload size={16} aria-hidden="true" /> {file ? "Replace" : "Upload"}
            </label>
            {file ? (
              <button
                type="button"
                className="ax-btn ax-btn-line"
                disabled={Boolean(busy)}
                onClick={() => onRemove(slot)}
              >
                Remove
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </li>
  );
}

export function CapstoneSection({ onChanged }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ title: "", description: "" });
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const show = useCallback((next) => {
    setData(next);
    setForm({ title: next.submission?.title || "", description: next.submission?.description || "" });
  }, []);

  const load = useCallback(async () => {
    try {
      const response = await apexService.getCapstone();
      show(response.data);
      setLoadError("");
    } catch (requestError) {
      setLoadError(apiMessage(requestError, "The capstone could not be loaded."));
    }
  }, [show]);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (!data) {
    return (
      <section className="ax-section">
        <h2>Capstone project</h2>
        {loadError ? (
          <div className="ax-load-error" role="alert">
            <p>{loadError}</p>
            <button type="button" className="ax-btn ax-btn-ink" onClick={load}>
              Try again
            </button>
          </div>
        ) : (
          <p className="ax-muted">Loading...</p>
        )}
      </section>
    );
  }

  const { capstone, team, submission } = data;
  const editable = data.can_edit && data.accepting;
  const files = Object.fromEntries((submission?.files || []).map((file) => [file.kind, file]));
  const left = capstone.max_total_bytes - (submission?.used_bytes || 0);
  const changed =
    submission && (form.title.trim() !== submission.title || form.description.trim() !== submission.description);

  const run = async (key, action, success) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const response = await action();
      show(response.data);
      setNotice(success);
      onChanged?.();
    } catch (requestError) {
      setError(apiMessage(requestError, "That did not work. Please try again."));
    } finally {
      setBusy("");
      setProgress(0);
    }
  };

  const handleUpload = (slot, file) => {
    if (!slot.extensions.includes(extensionOf(file.name))) {
      setError(`${slot.label}: choose a ${slot.extensions.join(" or ")} file.`);
      return;
    }
    const room = left + (files[slot.kind]?.file_size || 0);
    if (file.size > room) {
      setError(
        `${file.name} is ${formatBytes(file.size)}, but only ${formatBytes(Math.max(0, room))} is left of the ` +
          `${formatLimit(capstone.max_total_bytes)} your team can upload. Make it smaller and try again.`,
      );
      return;
    }
    run(
      slot.kind,
      () =>
        apexService.uploadCapstoneFile(slot.kind, file, (event) =>
          setProgress(event.total ? Math.round((event.loaded / event.total) * 100) : 0),
        ),
      `${slot.label} uploaded. Press Submit capstone when everything is ready.`,
    );
  };

  const handleRemove = (slot) => {
    if (!window.confirm(`Remove the ${slot.label.toLowerCase()}?`)) return;
    run(slot.kind, () => apexService.deleteCapstoneFile(slot.kind), `${slot.label} removed.`);
  };

  const handleSave = (event) => {
    event.preventDefault();
    run("save", () => apexService.saveCapstone(form), "Saved. Press Submit capstone when everything is ready.");
  };

  const handleSubmit = () => {
    if (!form.title.trim()) {
      setError("Add a title before submitting.");
      return;
    }
    if (!submission.files.length) {
      setError("Upload at least one file (ZIP, PPT or DOCX) before submitting.");
      return;
    }
    const sure = window.confirm(
      "Submit the capstone? After submitting, your team cannot change it unless the organizers allow a re-upload.",
    );
    if (!sure) return;
    run(
      "submit",
      async () => {
        if (changed) await apexService.saveCapstone(form);
        return apexService.submitCapstone();
      },
      "Your capstone is submitted. To change it now, ask the organizers to allow a re-upload.",
    );
  };

  return (
    <section className="ax-section ax-capstone">
      <h2>{capstone.title}</h2>
      <p className="ax-muted">
        {capstone.deadline ? `Deadline: ${formatDateTime(capstone.deadline)}. ` : ""}
        Upload at least one of the three files, up to {formatLimit(capstone.max_total_bytes)} for the whole team.
      </p>
      {capstone.instructions ? <p className="ax-capstone-brief">{capstone.instructions}</p> : null}
      {!capstone.is_open ? (
        <p className="ax-warning">Preview: the capstone is closed, so participants do not see it yet.</p>
      ) : null}

      {!team ? (
        <EmptyState
          title="You are not in a team yet"
          text="The capstone is submitted by teams. You will see your team's capstone here once you are in a team."
        />
      ) : (
        <>
          <StatusLine submission={submission} capstone={capstone} />
          {!data.accepting ? (
            ["submitted", "late"].includes(submission.status) ? (
              <p className="ax-muted">
                Your capstone is submitted and final. To change it, ask the organizers to allow a re-upload.
              </p>
            ) : (
              <p className="ax-warning">The deadline has passed, so the capstone can no longer be changed.</p>
            )
          ) : submission.unlocked && data.can_edit ? (
            <p className="ax-warning">
              The organizers have allowed your team to re-upload. Change what you need, then press Submit capstone
              again; after that it is final again.
            </p>
          ) : !data.can_edit ? (
            <p className="ax-muted">
              Only your team leader, or a member the organizers allow, can upload, download and submit. You can see
              what your team has uploaded here.
            </p>
          ) : null}

          <form className="ax-capstone-form" onSubmit={handleSave}>
            <div className="ax-field">
              <label htmlFor="ax-capstone-title">
                Project title <span>(required)</span>
              </label>
              <input
                id="ax-capstone-title"
                value={form.title}
                maxLength={TITLE_MAX}
                readOnly={!editable}
                onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
              />
            </div>
            <div className="ax-field">
              <label htmlFor="ax-capstone-description">
                Description <span>(optional)</span>
              </label>
              <textarea
                id="ax-capstone-description"
                rows={5}
                value={form.description}
                maxLength={DESCRIPTION_MAX}
                readOnly={!editable}
                onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
              />
            </div>
            {editable ? (
              <div>
                <button type="submit" className="ax-btn ax-btn-line" disabled={!changed || Boolean(busy)}>
                  {busy === "save" ? "Saving..." : "Save title and description"}
                </button>
              </div>
            ) : null}
          </form>

          <ul className="ax-capstone-files">
            {CAPSTONE_SLOTS.map((slot) => (
              <FileSlot
                key={slot.kind}
                slot={slot}
                file={files[slot.kind]}
                editable={editable}
                busy={busy}
                progress={progress}
                onUpload={handleUpload}
                onRemove={handleRemove}
              />
            ))}
          </ul>
          <div className="ax-capstone-meter">
            <span
              style={{ "--used": Math.min(1, (submission.used_bytes || 0) / capstone.max_total_bytes) }}
              aria-hidden="true"
            />
            <small>
              {formatBytes(submission.used_bytes || 0)} of {formatLimit(capstone.max_total_bytes)} used
            </small>
          </div>

          {error ? (
            <p className="ax-error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="ax-capstone-notice" role="status">
              {notice}
            </p>
          ) : null}

          {editable ? (
            <div>
              <button
                type="button"
                className="ax-btn ax-btn-flame ax-btn-lg"
                disabled={Boolean(busy)}
                onClick={handleSubmit}
              >
                {busy === "submit" ? "Submitting..." : "Submit capstone"}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
