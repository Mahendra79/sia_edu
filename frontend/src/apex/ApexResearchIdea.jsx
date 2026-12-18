import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, Check, Clock, Download, FileText, Lightbulb, Lock } from "lucide-react";

import { useAuth } from "../context/AuthContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import MainLayout from "../layouts/MainLayout";
import { apexService } from "../services/apexService";
import { withNext } from "../utils/nextPath";
import { apiMessage, formatBytes, formatDateTime } from "./apexUtils";
import "./apex.css";

const PORTAL_PATH = "/apex-quantum/portal";
const PAGE_PATH = "/apex-quantum/research-idea";
const TITLE_MAX = 200;
const EXTENSIONS = [".pdf", ".docx"];

// Created and updated differ by a moment even on the first save; only a real later edit counts.
const wasChanged = (idea) => new Date(idea.updated_at) - new Date(idea.created_at) > 60 * 1000;
const extensionOf = (name) => (name.match(/\.[^.]+$/)?.[0] || "").toLowerCase();

function formFrom(idea) {
  return {
    title: idea?.title || "",
    researcher_type: idea?.researcher_type || "",
    abstract: idea?.abstract || "",
  };
}

export default function ApexResearchIdea() {
  useDocumentMeta({ title: "Rising Researcher | Apex Quantum", path: PAGE_PATH });
  const { isAuthenticated, loading: authLoading } = useAuth();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [notRegistered, setNotRegistered] = useState(false);
  // The organisers have switched Rising Researcher off.
  const [unavailable, setUnavailable] = useState(false);
  const [form, setForm] = useState(formFrom(null));
  const [file, setFile] = useState(null);
  const [removeFile, setRemoveFile] = useState(false);
  // Changing it empties the file box after a save.
  const [fileInputKey, setFileInputKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  // "" until a save in this visit, then "submitted" or "updated".
  const [saved, setSaved] = useState("");

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let active = true;
    apexService
      .getResearchIdea()
      .then((response) => {
        if (!active) return;
        setData(response.data);
        setForm(formFrom(response.data.idea));
      })
      .catch((requestError) => {
        if (!active) return;
        const status = requestError.response?.status;
        if (status === 403) setNotRegistered(true);
        else if (status === 404) setUnavailable(true);
        else setLoadError(apiMessage(requestError, "The page could not be loaded."));
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (!authLoading && !isAuthenticated) return <Navigate to={withNext("/login", PAGE_PATH)} replace />;
  if (notRegistered) return <Navigate to="/apex-quantum?register=1" replace />;

  const idea = data?.idea;
  // Closed by the organisers or past the closing time: the idea can be read but not changed.
  const closed = data ? !data.accepting : false;
  const typeLabel = (value) => data?.types.find((type) => type.value === value)?.label || value;
  const update = (key) => (event) => {
    setSaved("");
    setForm((prev) => ({ ...prev, [key]: event.target.value }));
  };

  const pickFile = (event) => {
    const [picked] = event.target.files;
    setSaved("");
    setError("");
    if (!picked) {
      setFile(null);
      return;
    }
    if (!EXTENSIONS.includes(extensionOf(picked.name))) {
      setError("Choose a PDF or DOCX file.");
      event.target.value = "";
      return;
    }
    if (picked.size > data.file_max_bytes) {
      setError(`${picked.name} is ${formatBytes(picked.size)}. The document must be 1 MB or smaller.`);
      event.target.value = "";
      return;
    }
    setFile(picked);
    setRemoveFile(false);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.researcher_type) {
      setError("Choose Student researcher or Faculty researcher.");
      return;
    }
    const payload = new FormData();
    payload.append("title", form.title.trim());
    payload.append("researcher_type", form.researcher_type);
    payload.append("abstract", form.abstract.trim());
    if (file) payload.append("file", file);
    else if (removeFile) payload.append("remove_file", "true");
    setSaving(true);
    setError("");
    try {
      const response = await apexService.saveResearchIdea(payload, (progressEvent) =>
        setProgress(progressEvent.total ? Math.round((progressEvent.loaded / progressEvent.total) * 100) : 0),
      );
      setData((prev) => ({ ...prev, idea: response.data.idea }));
      setForm(formFrom(response.data.idea));
      setFile(null);
      setFileInputKey((key) => key + 1);
      setRemoveFile(false);
      setSaved(idea ? "updated" : "submitted");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (requestError) {
      setError(apiMessage(requestError, "Your idea could not be saved. Please try again."));
    } finally {
      setSaving(false);
      setProgress(0);
    }
  };

  return (
    <MainLayout contentClassName="apex-page" showFooter={false}>
      <div className="ax ax-research">
        <header className="ax-research-head">
          <Link to={PORTAL_PATH} className="ax-research-back">
            <ArrowLeft size={18} aria-hidden="true" /> Back to my program
          </Link>
          <p className="ax-brand">
            <Lightbulb size={20} aria-hidden="true" /> Rising Researcher
          </p>
          <h1>Share your research idea</h1>
          <p>
            Optional: tell us about a quantum computing research idea you would like to work on. You can come back and
            change it until submissions close.
          </p>
        </header>

        {unavailable ? (
          <section className="ax-section ax-research-off">
            <Lock size={28} aria-hidden="true" />
            <h2>Rising Researcher is not open right now</h2>
            <p className="ax-muted">The organisers will let you know when ideas can be shared.</p>
            <Link to={PORTAL_PATH} className="ax-btn ax-btn-line">
              Back to my program
            </Link>
          </section>
        ) : !data ? (
          <section className="ax-section">
            {loadError ? (
              <p className="ax-error" role="alert">
                {loadError}
              </p>
            ) : (
              <p className="ax-muted">Loading...</p>
            )}
          </section>
        ) : closed ? (
          <section className="ax-section">
            <p className="ax-research-banner is-closed" role="status">
              <Lock size={18} aria-hidden="true" />
              <span>
                Submissions are closed
                {data.closes_at && data.is_active ? ` since ${formatDateTime(data.closes_at)}` : ""}.{" "}
                {idea ? "Your idea is saved and shown below." : "New ideas can no longer be submitted."}
              </span>
            </p>
            {idea ? (
              <article className="ax-research-view">
                <p className="ax-research-view-type">{typeLabel(idea.researcher_type)}</p>
                <h2>{idea.title}</h2>
                <p className="ax-research-view-date">Submitted on {formatDateTime(idea.created_at)}</p>
                <p className="ax-research-view-abstract">{idea.abstract}</p>
                {idea.file_name ? (
                  <div className="ax-research-current">
                    <FileText size={22} aria-hidden="true" />
                    <span>
                      {idea.file_name}, {formatBytes(idea.file_size)}
                    </span>
                    <a className="ax-btn ax-btn-line" href={idea.file_url}>
                      <Download size={16} aria-hidden="true" /> Download
                    </a>
                  </div>
                ) : null}
              </article>
            ) : null}
            <div className="ax-actions">
              <Link to={PORTAL_PATH} className="ax-btn ax-btn-line ax-btn-lg">
                Back to my program
              </Link>
            </div>
          </section>
        ) : (
          <section className="ax-section">
            {data.closes_at ? (
              <p className="ax-research-banner">
                <Clock size={18} aria-hidden="true" />
                <span>
                  Open until <strong>{formatDateTime(data.closes_at)}</strong>. After that, ideas can no longer be
                  submitted or changed.
                </span>
              </p>
            ) : null}
            {saved ? (
              <p className="ax-capstone-status is-done" role="status">
                <Check size={18} aria-hidden="true" />
                Thank you! Your idea is {saved}.
              </p>
            ) : idea ? (
              <p className="ax-capstone-status is-done">
                <Check size={18} aria-hidden="true" />
                Submitted on {formatDateTime(idea.created_at)}
                {wasChanged(idea) ? `, last changed ${formatDateTime(idea.updated_at)}` : ""}. You
                can change it below.
              </p>
            ) : null}

            <form className="ax-research-form" onSubmit={handleSubmit}>
              <div className="ax-field">
                <label htmlFor="ax-research-title">
                  Title <span>(required)</span>
                </label>
                <input
                  id="ax-research-title"
                  value={form.title}
                  onChange={update("title")}
                  maxLength={TITLE_MAX}
                  required
                />
              </div>
              <div className="ax-field">
                <label htmlFor="ax-research-type">
                  Type <span>(required)</span>
                </label>
                <select id="ax-research-type" value={form.researcher_type} onChange={update("researcher_type")} required>
                  <option value="" disabled>
                    Choose one
                  </option>
                  {data.types.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ax-field">
                <label htmlFor="ax-research-abstract">
                  Abstract <span>(required, describe the problem, your idea and how you would test it)</span>
                </label>
                <textarea
                  id="ax-research-abstract"
                  rows={10}
                  value={form.abstract}
                  onChange={update("abstract")}
                  maxLength={data.abstract_max}
                  required
                />
                <small className="ax-research-count">
                  {form.abstract.length} of {data.abstract_max} characters
                </small>
              </div>

              <div className="ax-field">
                <label htmlFor="ax-research-file">
                  Supporting document <span>(optional, PDF or DOCX, up to 1 MB)</span>
                </label>
                {idea?.file_name && !removeFile && !file ? (
                  <div className="ax-research-current">
                    <FileText size={22} aria-hidden="true" />
                    <span>
                      {idea.file_name}, {formatBytes(idea.file_size)}
                    </span>
                    <a className="ax-btn ax-btn-line" href={idea.file_url}>
                      <Download size={16} aria-hidden="true" /> Download
                    </a>
                    <button type="button" className="ax-btn ax-btn-line" onClick={() => setRemoveFile(true)}>
                      Remove
                    </button>
                  </div>
                ) : null}
                {removeFile ? (
                  <p className="ax-muted">
                    The document will be removed when you save.{" "}
                    <button type="button" className="ax-link-button" onClick={() => setRemoveFile(false)}>
                      Keep it
                    </button>
                  </p>
                ) : null}
                <input key={fileInputKey} id="ax-research-file" type="file" accept=".pdf,.docx" onChange={pickFile} />
                {file ? (
                  <small className="ax-muted">
                    {file.name}, {formatBytes(file.size)} will be uploaded when you save
                    {idea?.file_name ? `, replacing ${idea.file_name}` : ""}.
                  </small>
                ) : null}
              </div>

              {error ? (
                <p className="ax-error" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="ax-actions">
                <button type="submit" className="ax-btn ax-btn-flame ax-btn-lg" disabled={saving}>
                  {saving
                    ? progress && progress < 100
                      ? `Uploading... ${progress}%`
                      : "Saving..."
                    : idea
                      ? "Save changes"
                      : "Submit idea"}
                </button>
                <Link to={PORTAL_PATH} className="ax-btn ax-btn-line ax-btn-lg">
                  Cancel
                </Link>
              </div>
            </form>
          </section>
        )}
      </div>
    </MainLayout>
  );
}
