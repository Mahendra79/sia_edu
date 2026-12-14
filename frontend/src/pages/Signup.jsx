import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AtSign, Circle, CircleCheck, Mail, Phone, UserRound } from "lucide-react";

import AuthShell, { PasswordInput, SubmitButton, TextInput } from "../components/AuthShell";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import { authService } from "../services/authService";
import { getNextPath, withNext } from "../utils/nextPath";
import "./Signup.css";

const INITIAL_FORM = {
  name: "",
  username: "",
  email: "",
  phone: "",
  password: "",
  confirm_password: "",
};

const PASSWORD_RULES = [
  { label: "8 or more characters", test: (value) => value.length >= 8 },
  { label: "Upper and lower case", test: (value) => /[A-Z]/.test(value) && /[a-z]/.test(value) },
  { label: "A number", test: (value) => /\d/.test(value) },
  { label: "A symbol", test: (value) => /[^A-Za-z0-9]/.test(value) },
];

const CHECK_DELAY_MS = 400;

const isValidEmail = (value) => /\S+@\S+\.\S+/.test(value);
const isValidPhone = (value) => /^\d{10}$/.test(value);
const isValidName = (value) => /^[A-Za-z ]+$/.test(value);
const isStrongPassword = (value) => PASSWORD_RULES.every((rule) => rule.test(value));

// Asks the server whether nobody uses this value yet, shortly after typing stops. Gives null
// while waiting, or if the server cannot be reached: the signup itself checks again.
function useAvailability(field, value) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!value) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      authService
        .checkAvailable(field, value, controller.signal)
        .then(({ data }) => setResult({ value, ...data }))
        .catch(() => {});
    }, CHECK_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [field, value]);
  return result?.value === value ? result : null;
}

export default function Signup() {
  useDocumentMeta({
    title: "Sign Up | SIA Software Innovations Education",
    description: "Create a free account to enroll in courses and track your learning progress.",
    path: "/signup",
  });
  const navigate = useNavigate();
  const next = getNextPath(useLocation().search);
  const { signup } = useAuth();
  const { addToast } = useToast();
  const [form, setForm] = useState(INITIAL_FORM);
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState({});
  // Values the server refused at signup, such as an email that is already registered.
  const [refused, setRefused] = useState({});
  const email = form.email.trim();
  const phone = form.phone.trim();
  const checks = {
    username: useAvailability("username", form.username.trim()),
    email: useAvailability("email", isValidEmail(email) ? email : ""),
    phone: useAvailability("phone", isValidPhone(phone) ? phone : ""),
  };

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const isFieldValid = {
    name: isValidName(form.name.trim()),
    username: Boolean(checks.username?.available),
    email: isValidEmail(email),
    phone: isValidPhone(phone),
    password: isStrongPassword(form.password),
    confirm_password: Boolean(form.confirm_password) && form.password === form.confirm_password,
  };

  // Errors wait until the person has left the field, then update live as they fix it.
  // A value someone already uses is shown at once.
  const fieldStatus = (field, message) => {
    const refusal = refused[field]?.value === form[field].trim() ? refused[field].message : "";
    const used = refusal || checks[field]?.detail || "";
    const checked = !(field in checks) || Boolean(checks[field]?.available);
    return {
      valid: isFieldValid[field] && checked && !used,
      error: used || (touched[field] && form[field] && !isFieldValid[field] ? message : ""),
      onBlur: () => setTouched((prev) => ({ ...prev, [field]: true })),
    };
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const trimmed = {
      name: form.name.trim(),
      username: form.username.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      password: form.password,
      confirm_password: form.confirm_password,
    };

    if (!trimmed.name || !trimmed.username || !trimmed.email || !trimmed.phone || !trimmed.password || !trimmed.confirm_password) {
      addToast({ type: "error", message: "All fields are required. Please fill in the missing information." });
      return;
    }
    if (!isValidName(trimmed.name)) {
      addToast({ type: "error", message: "Full name can contain letters and spaces only." });
      return;
    }
    if (!isValidEmail(trimmed.email)) {
      addToast({ type: "error", message: "Please enter a valid email address." });
      return;
    }
    if (!isValidPhone(trimmed.phone)) {
      addToast({ type: "error", message: "Please enter a valid phone number (e.g.,9874563210)." });
      return;
    }
    if (!isStrongPassword(trimmed.password)) {
      addToast({
        type: "error",
        message: "Password must be at least 8 characters with uppercase, lowercase, number, and special character.",
      });
      return;
    }
    if (trimmed.password !== trimmed.confirm_password) {
      addToast({ type: "error", message: "Passwords do not match. Please confirm your password." });
      return;
    }

    const used = Object.values(checks).find((check) => check?.detail);
    if (used) {
      addToast({ type: "error", message: used.detail });
      return;
    }

    setLoading(true);

    try {
      const response = await signup(trimmed);
      const successMessage = response?.requires_email_verification
        ? "Account created! Please check your email for a verification code to complete setup."
        : "Welcome to SIA! Your account has been created successfully. You're now logged in.";
      addToast({
        type: "success",
        message: successMessage,
      });
      if (response?.access && response?.refresh && response?.user) {
        navigate(next || (response.user?.is_admin ? "/admin/dashboard" : "/user/dashboard"));
      } else {
        navigate(withNext("/login", next));
      }
    } catch (error) {
      if (!error?.response) {
        addToast({
          type: "error",
          message: "Unable to create account right now. Please try again later or contact support.",
        });
        return;
      }

      const status = error.response.status;
      if (status === 429) {
        addToast({
          type: "error",
          message: "Too many signup attempts. Please wait 5 minutes before trying again.",
        });
        return;
      }
      if (status >= 500) {
        addToast({
          type: "error",
          message: "Unable to create account right now. Please try again later or contact support.",
        });
        return;
      }

      const responseData = error.response?.data || {};
      if (responseData.field) {
        const refusal = { value: trimmed[responseData.field], message: responseData.detail };
        setRefused((prev) => ({ ...prev, [responseData.field]: refusal }));
      }
      if (responseData.detail) {
        addToast({ type: "error", message: responseData.detail });
        return;
      }
      if (responseData.name) {
        addToast({ type: "error", message: "Full name can contain letters and spaces only." });
        return;
      }
      if (responseData.email) {
        const emailMessage = String(responseData.email[0] || "");
        addToast({
          type: "error",
          message: emailMessage.toLowerCase().includes("valid")
            ? "Please enter a valid email address."
            : "This email is already registered.",
        });
        return;
      }
      if (responseData.username) {
        addToast({ type: "error", message: "Username is unavailable. Please choose a different one." });
        return;
      }
      if (responseData.phone) {
        addToast({ type: "error", message: "Please enter a valid phone number (e.g.,9874563210)." });
        return;
      }
      if (responseData.password) {
        addToast({
          type: "error",
          message: "Password must be at least 8 characters with uppercase, lowercase, number, and special character.",
        });
        return;
      }
      if (responseData.confirm_password) {
        addToast({ type: "error", message: "Passwords do not match. Please confirm your password." });
        return;
      }

      addToast({
        type: "error",
        message: "Signup failed due to invalid inputs. Please review and try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="All fields are required"
      active="/signup"
      next={next}
      wide
    >
      <form className="authx-form is-grid" onSubmit={handleSubmit}>
        <div>
          <label htmlFor="name">Full name</label>
          <TextInput
            icon={UserRound}
            id="name"
            value={form.name}
            onChange={(event) => handleChange("name", event.target.value)}
            {...fieldStatus("name", "Use letters and spaces only.")}
            autoComplete="name"
            required
          />
        </div>
        <div>
          <label htmlFor="username">Username</label>
          <TextInput
            icon={AtSign}
            id="username"
            value={form.username}
            onChange={(event) => handleChange("username", event.target.value)}
            {...fieldStatus("username", "")}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </div>
        <div>
          <label htmlFor="email">Email address</label>
          <TextInput
            icon={Mail}
            id="email"
            value={form.email}
            onChange={(event) => handleChange("email", event.target.value)}
            {...fieldStatus("email", "Enter a valid email address.")}
            type="email"
            autoComplete="email"
            required
          />
        </div>
        <div>
          <label htmlFor="phone">Phone number</label>
          <TextInput
            icon={Phone}
            id="phone"
            value={form.phone}
            onChange={(event) => handleChange("phone", event.target.value)}
            {...fieldStatus("phone", "Enter a 10-digit phone number.")}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="10 digits"
            required
          />
        </div>
        <div>
          <label htmlFor="password">Password</label>
          <PasswordInput
            id="password"
            value={form.password}
            onChange={(event) => handleChange("password", event.target.value)}
            {...fieldStatus("password", "Complete the requirements below.")}
            autoComplete="new-password"
            describedBy="password-rules"
            required
          />
        </div>
        <div>
          <label htmlFor="confirm_password">Confirm password</label>
          <PasswordInput
            id="confirm_password"
            value={form.confirm_password}
            onChange={(event) => handleChange("confirm_password", event.target.value)}
            {...fieldStatus("confirm_password", "Passwords do not match.")}
            autoComplete="new-password"
            required
          />
        </div>

        <ul className="authx-span signup-rules" id="password-rules" aria-label="Password requirements">
          {PASSWORD_RULES.map(({ label, test }) => {
            const met = test(form.password);
            return (
              <li key={label} className={met ? "is-met" : ""}>
                {met ? <CircleCheck aria-label="Met:" /> : <Circle aria-hidden="true" />}
                {label}
              </li>
            );
          })}
        </ul>

        <SubmitButton loading={loading} loadingText="Creating account...">
          Create account
        </SubmitButton>

        <p className="authx-terms authx-span">
          By creating an account, you agree to the <Link to="/terms">Terms of Use</Link> and{" "}
          <Link to="/privacy">Privacy Policy</Link>.
        </p>
      </form>
    </AuthShell>
  );
}
