import { useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Eye, EyeOff, LockKeyhole } from "lucide-react";

import PageTransition from "./PageTransition";
import MainLayout from "../layouts/MainLayout";
import { withNext } from "../utils/nextPath";
import companyLogo from "../assets/image.webp";
import "./AuthShell.css";

/* `valid` shows a green tick; `error` is shown under the field. */
export function TextInput({ icon, id, valid = false, error = "", ...inputProps }) {
  const Icon = icon;
  return (
    <>
      <div className={`authx-field ${valid ? "is-valid" : ""}`.trim()}>
        <Icon className="authx-field-icon" aria-hidden="true" />
        <input id={id} aria-invalid={Boolean(error)} aria-describedby={`${id}-error`} {...inputProps} />
        {valid ? <CircleCheck className="authx-field-tick" aria-hidden="true" /> : null}
      </div>
      <p className="authx-error" id={`${id}-error`} role="status">
        {error}
      </p>
    </>
  );
}

export function PasswordInput({ id, valid = false, error = "", describedBy = "", onBlur, ...inputProps }) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const readCapsLock = (event) => setCapsLock(Boolean(event.getModifierState?.("CapsLock")));
  return (
    <>
      <div className={`authx-field authx-password ${valid ? "is-valid" : ""}`.trim()}>
        <LockKeyhole className="authx-field-icon" aria-hidden="true" />
        <input
          id={id}
          type={visible ? "text" : "password"}
          aria-invalid={Boolean(error)}
          aria-describedby={`${describedBy} ${id}-error`.trim()}
          onKeyDown={readCapsLock}
          onKeyUp={readCapsLock}
          onBlur={(event) => {
            setCapsLock(false);
            onBlur?.(event);
          }}
          {...inputProps}
        />
        {valid ? <CircleCheck className="authx-field-tick" aria-hidden="true" /> : null}
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={id}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      <p className={`authx-error ${error ? "" : "is-warning"}`.trim()} id={`${id}-error`} role="status">
        {error || (capsLock ? "Caps Lock is on." : "")}
      </p>
    </>
  );
}

// Pressing a button blurs the current field, which can show or hide its message and move
// the button before the click lands. Keeping focus where it is keeps the layout still.
const keepFocus = (event) => event.preventDefault();

export function SubmitButton({ loading, loadingText, children }) {
  return (
    <button type="submit" className="authx-submit authx-span" onMouseDown={keepFocus} disabled={loading}>
      {loading ? <span className="authx-spinner" aria-hidden="true" /> : null}
      {loading ? loadingText : children}
    </button>
  );
}

const TABS = [
  { path: "/login", label: "Log in" },
  { path: "/signup", label: "Sign up" },
];

/* `active` is the path of the page being shown; `next` is kept when switching pages. */
export default function AuthShell({ active, next, title, subtitle, notice, children, wide = false }) {
  return (
    <MainLayout contentClassName="authx-page" showFooter={false}>
      <PageTransition>
        <section className="authx">
          <div className={`authx-card ${wide ? "is-wide" : ""}`.trim()}>
            <header className="authx-heading">
              <img src={companyLogo} alt="" width="52" height="52" />
              <div>
                <h1>{title}</h1>
                <p>{subtitle}</p>
              </div>
            </header>
            <nav className="authx-tabs" aria-label="Account">
              {TABS.map((tab) => (
                <Link
                  key={tab.path}
                  to={withNext(tab.path, next)}
                  aria-current={tab.path === active ? "page" : undefined}
                  onMouseDown={keepFocus}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
            {notice}
            {children}
          </div>
        </section>
      </PageTransition>
    </MainLayout>
  );
}
