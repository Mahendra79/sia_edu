import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { HiOutlineUser } from "react-icons/hi2";

import AuthShell, { PasswordInput, SubmitButton, TextInput } from "../components/AuthShell";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import { getNextPath, withNext } from "../utils/nextPath";
import ksvCrest from "../assets/ksv-logo.webp";
import "./Login.css";

const INITIAL_LOGIN = { username: "", password: "" };

export default function Login() {
  useDocumentMeta({
    title: "Login | SIA Software Innovations Education",
    description: "Log in to your SIA Software Innovations Education account to continue your courses.",
    path: "/login",
  });
  const navigate = useNavigate();
  const next = getNextPath(useLocation().search);
  const { login } = useAuth();
  const { addToast } = useToast();
  const [form, setForm] = useState(INITIAL_LOGIN);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState("");

  const getLoginErrorMessage = (error) => {
    if (!error?.response) {
      return "Unable to connect to the server. Check your internet or try again later.";
    }

    const status = error.response.status;
    if (status === 429) {
      return "Too many login attempts. Please wait 5 minutes or use 'Forgot Password'.";
    }
    if (status >= 500) {
      return "Server is currently unavailable. Please contact support if this persists.";
    }

    const detail = error.response.data?.detail || error.response.data?.non_field_errors?.[0];
    if (detail) {
      const lowered = String(detail).toLowerCase();
      if (lowered.includes("invalid") || lowered.includes("no active account")) {
        return "Invalid username/email or password.";
      }
      if (lowered.includes("verification")) {
        return "Your account requires email verification. Please check your email for the OTP.";
      }
    }

    return "Login failed. Please verify your credentials and try again.";
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");
    setLoading(true);
    try {
      const user = await login(form);
      if (!user?.is_email_verified) {
        addToast({
          type: "info",
          message: "Login successful! Please verify your email from your profile.",
        });
      } else {
        addToast({ type: "success", message: "Login successful! Welcome back" });
      }
      navigate(next || (user?.is_admin ? "/admin/dashboard" : "/user/dashboard"));
    } catch (error) {
      setFormError(getLoginErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const apexNotice = next.startsWith("/apex-quantum") ? (
    <div className="login-apex-note">
      <img src={ksvCrest} alt="Kadi Sarva Vishwavidyalaya crest" width="222" height="228" />
      <p>
        <strong>Apex Quantum</strong>
        Log in to register for the program and open your quizzes and files.
      </p>
    </div>
  ) : null;

  return (
    <AuthShell
      notice={apexNotice}
      title="Welcome back"
      subtitle="Log in to your SIA account"
      switchText="New to SIA?"
      switchLabel="Create an account"
      switchTo={withNext("/signup", next)}
    >
      <form className="authx-form" onSubmit={handleSubmit}>
        {formError ? (
          <p className="authx-alert" role="alert">
            {formError}
          </p>
        ) : null}
        <div>
          <label htmlFor="username">Username or email</label>
          <TextInput
            icon={HiOutlineUser}
            id="username"
            value={form.username}
            onChange={(event) => setForm((prev) => ({ ...prev, username: event.target.value }))}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </div>

        <div>
          <div className="authx-label-row">
            <label htmlFor="password">Password</label>
            <Link to="/forgot-password">Forgot password?</Link>
          </div>
          <PasswordInput
            id="password"
            value={form.password}
            onChange={(event) => setForm((prev) => ({ ...prev, password: event.target.value }))}
            autoComplete="current-password"
            required
          />
        </div>

        <SubmitButton loading={loading} loadingText="Logging in...">
          Log in
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
