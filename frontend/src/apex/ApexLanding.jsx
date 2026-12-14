import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, CalendarX2, MapPin, X } from "lucide-react";

import crest from "../assets/ksv-logo.webp";
import { useAuth } from "../context/AuthContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import MainLayout from "../layouts/MainLayout";
import { apexService } from "../services/apexService";
import { clearApexCache, readApexCache, saveApexCache } from "../utils/apexCache";
import { withNext } from "../utils/nextPath";
import { apiMessage, formatDay, programStatus } from "./apexUtils";
import { LandingSkeleton } from "./ApexSkeletons";
import RayField from "./RayField";
import "./apex.css";

const REGISTER_PATH = "/apex-quantum?register=1";
const PORTAL_PATH = "/apex-quantum/portal";
const FIELDS = [
  { name: "full_name", label: "Full name", required: true, autoComplete: "name", maxLength: 150 },
  { name: "designation", label: "Designation", required: true, autoComplete: "organization-title", maxLength: 150 },
  { name: "qualification", label: "Qualification", required: true, maxLength: 150 },
  { name: "organization", label: "Organization", required: true, options: ["KSV", "Others"] },
  {
    name: "other_organization",
    label: "Organization name",
    required: true,
    autoComplete: "organization",
    maxLength: 200,
    showIf: (form) => form.organization === "Others",
  },
  { name: "email", label: "Email", type: "email", autoComplete: "email", maxLength: 254 },
  { name: "mobile", label: "Mobile number", type: "tel", autoComplete: "tel", maxLength: 20 },
];

function RegisterForm({ defaultName, onClose }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(() => ({
    full_name: defaultName,
    designation: "",
    qualification: "",
    organization: "",
    other_organization: "",
    email: "",
    mobile: "",
  }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const formRef = useRef(null);
  const fields = FIELDS.filter((field) => !field.showIf || field.showIf(form));

  useEffect(() => {
    formRef.current.scrollIntoView({ block: "nearest" });
    formRef.current.querySelector("input").focus({ preventScroll: true });
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const missing = {};
    fields.forEach((field) => {
      if (field.required && !form[field.name].trim()) {
        missing[field.name] = `${field.options ? "Choose" : "Enter"} your ${field.label.toLowerCase()}.`;
      }
    });
    setErrors(missing);
    const firstMissing = Object.keys(missing)[0];
    if (firstMissing) {
      formRef.current.elements[firstMissing].focus();
      return;
    }

    setSaving(true);
    try {
      const { other_organization: otherOrganization, ...details } = form;
      if (details.organization === "Others") details.organization = otherOrganization;
      await apexService.register(details);
      clearApexCache();
      navigate(PORTAL_PATH, { replace: true });
    } catch (error) {
      if (error.response?.status === 409) {
        clearApexCache();
        navigate(PORTAL_PATH, { replace: true });
        return;
      }
      const data = error.response?.status === 400 ? error.response.data : {};
      const fieldErrors = Object.fromEntries(
        FIELDS.filter((field) => data[field.name]).map((field) => [field.name, String(data[field.name][0])]),
      );
      setErrors(
        Object.keys(fieldErrors).length
          ? fieldErrors
          : { form: apiMessage(error, "Registration did not go through. Please try again.") },
      );
      setSaving(false);
    }
  };

  return (
    <form className="ax-form" onSubmit={handleSubmit} ref={formRef} noValidate>
      <div className="ax-form-head">
        <h2>Register</h2>
        <button type="button" className="ax-icon-btn" onClick={onClose} aria-label="Close registration form">
          <X size={20} />
        </button>
      </div>
      {fields.map((field) => {
        const control = {
          id: `ax-${field.name}`,
          name: field.name,
          value: form[field.name],
          onChange: (event) => {
            setForm((prev) => ({ ...prev, [field.name]: event.target.value }));
            setErrors((prev) => ({ ...prev, [field.name]: undefined }));
          },
          "aria-required": field.required,
          "aria-invalid": Boolean(errors[field.name]),
          "aria-describedby": errors[field.name] ? `ax-${field.name}-error` : undefined,
        };
        return (
          <div className="ax-field" key={field.name}>
            <label htmlFor={`ax-${field.name}`}>
              {field.label}
              {field.required ? null : <span> (optional)</span>}
            </label>
            {field.options ? (
              <select {...control}>
                <option value="">Select</option>
                {field.options.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            ) : (
              <input
                {...control}
                type={field.type || "text"}
                autoComplete={field.autoComplete}
                maxLength={field.maxLength}
              />
            )}
            {errors[field.name] ? (
              <p className="ax-error" id={`ax-${field.name}-error`}>
                {errors[field.name]}
              </p>
            ) : null}
          </div>
        );
      })}
      {errors.form ? (
        <p className="ax-error" role="alert">
          {errors.form}
        </p>
      ) : null}
      <button type="submit" className="ax-btn ax-btn-flame" disabled={saving}>
        {saving ? "Registering..." : "Complete registration"}
      </button>
    </form>
  );
}

function DateBlock({ label, value }) {
  return (
    <div className="ax-date">
      <span>{label}</span>
      <strong>{formatDay(value, { day: "numeric" })}</strong>
      <span>{formatDay(value, { month: "long", year: "numeric" })}</span>
      <span className="ax-date-weekday">{formatDay(value, { weekday: "long" })}</span>
    </div>
  );
}

export default function ApexLanding() {
  useDocumentMeta({
    title: "Apex Quantum | FDP | Kadi Sarva Vishwavidyalaya",
    description:
      "Register for the Apex Quantum FDP with Kadi Sarva Vishwavidyalaya: daily quizzes, slides and Colab notebooks.",
    path: "/apex-quantum",
  });
  const { isAuthenticated, isAdmin, loading: authLoading, user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = user?.id;
  const [program, setProgram] = useState(() => readApexCache("program", userId));
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const crestRef = useRef(null);
  const wantsForm = searchParams.get("register") === "1";
  const isPreview = searchParams.get("preview") === "1";

  useEffect(() => {
    let active = true;
    apexService
      .getProgram()
      .then((response) => {
        if (!active) return;
        setProgram(response.data);
        saveApexCache("program", userId, response.data);
        setError("");
        // Most people go there next.
        import("./ApexPortal").catch(() => {});
      })
      .catch((requestError) => active && setError(apiMessage(requestError, "The program could not be loaded.")));
    return () => {
      active = false;
    };
  }, [userId, attempt]);

  // Admins work in the admin panel; they reach this page only through its preview button.
  if (!authLoading && isAdmin && !isPreview) {
    return <Navigate to="/admin/apex" replace />;
  }
  // A saved portal means this person is registered; the portal itself checks that again.
  if (isAuthenticated && !isAdmin && (program?.is_registered || readApexCache("portal", userId))) {
    return <Navigate to={PORTAL_PATH} replace />;
  }
  if (!authLoading && !isAuthenticated && wantsForm && program?.registration_open) {
    return <Navigate to={withNext("/login", REGISTER_PATH)} replace />;
  }

  const showForm = wantsForm && isAuthenticated && program?.registration_open;
  const status = program ? programStatus(program) : "";

  return (
    <MainLayout contentClassName="apex-page" showFooter={false}>
      <section className={`ax ax-hero ${showForm ? "has-form" : ""}`.trim()}>
        <RayField anchorRef={crestRef} />
        <div className="ax-hero-side">
          <div className="ax-crest" ref={crestRef}>
            <img src={crest} alt="Kadi Sarva Vishwavidyalaya crest" width="222" height="228" />
          </div>
        </div>

        <div className="ax-hero-copy">
          <p className="ax-brand">Apex Quantum</p>
          {program ? (
            <>
              <h1>{program.title}</h1>
              <p className="ax-lead">
                {program.tagline || "Daily quizzes, slides and Colab notebooks, released one day at a time."}
              </p>
              {program.start_date ? (
                <div className="ax-dates">
                  <DateBlock label="From" value={program.start_date} />
                  {program.end_date && program.end_date !== program.start_date ? (
                    <>
                      <span className="ax-dates-line" aria-hidden="true" />
                      <DateBlock label="To" value={program.end_date} />
                    </>
                  ) : null}
                </div>
              ) : (
                <p className="ax-dates-pending">Dates will be announced soon</p>
              )}
              {status || program.venue ? (
                <p className="ax-meta">
                  {status ? <strong>{status}</strong> : null}
                  {program.venue ? (
                    <span>
                      <MapPin size={18} aria-hidden="true" /> {program.venue}
                    </span>
                  ) : null}
                </p>
              ) : null}
              {showForm ? null : (
                <div className="ax-actions">
                  {isAdmin ? null : program.registration_open ? (
                    <button
                      type="button"
                      className="ax-btn ax-btn-flame ax-btn-lg"
                      onClick={() => navigate(isAuthenticated ? REGISTER_PATH : withNext("/login", REGISTER_PATH))}
                    >
                      Register here <ArrowRight size={20} aria-hidden="true" />
                    </button>
                  ) : (
                    <div className="ax-closed" role="status">
                      <CalendarX2 size={30} aria-hidden="true" />
                      <div>
                        <strong>Registrations are closed right now</strong>
                        <p>
                          Thank you for your interest in Apex Quantum. Please check back later.
                          {isAuthenticated ? null : " Already registered? Log in to continue."}
                        </p>
                      </div>
                    </div>
                  )}
                  {!isAuthenticated ? (
                    <Link className="ax-btn ax-btn-line ax-btn-lg" to={withNext("/login", "/apex-quantum")}>
                      Log in
                    </Link>
                  ) : null}
                  {isAdmin ? (
                    <Link className="ax-btn ax-btn-flame ax-btn-lg" to="/admin/apex">
                      Back to admin panel
                    </Link>
                  ) : null}
                </div>
              )}
            </>
          ) : error ? (
            <div className="ax-load-error" role="alert">
              <p>{error}</p>
              <button type="button" className="ax-btn ax-btn-ink" onClick={() => setAttempt((count) => count + 1)}>
                Try again
              </button>
            </div>
          ) : (
            <LandingSkeleton />
          )}
        </div>

        {showForm ? (
          <RegisterForm defaultName={user?.name || ""} onClose={() => setSearchParams({}, { replace: true })} />
        ) : null}
      </section>
    </MainLayout>
  );
}
