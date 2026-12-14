import { useState } from "react";
import { Link } from "react-router-dom";
import { HiCheckCircle, HiOutlineEye, HiOutlineEyeSlash, HiOutlineLockClosed } from "react-icons/hi2";

import PageTransition from "./PageTransition";
import MainLayout from "../layouts/MainLayout";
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
        {valid ? <HiCheckCircle className="authx-field-tick" aria-hidden="true" /> : null}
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
        <HiOutlineLockClosed className="authx-field-icon" aria-hidden="true" />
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
        {valid ? <HiCheckCircle className="authx-field-tick" aria-hidden="true" /> : null}
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-controls={id}
        >
          {visible ? <HiOutlineEyeSlash /> : <HiOutlineEye />}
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

export default function AuthShell({ title, subtitle, notice, children, switchText, switchLabel, switchTo, wide = false }) {
  return (
    <MainLayout>
      <PageTransition>
        <section className="authx">
          <div className={`authx-card ${wide ? "is-wide" : ""}`.trim()}>
            <header className="authx-heading">
              <img src={companyLogo} alt="SIA Software Innovations" width="56" height="56" />
              <h1>{title}</h1>
              <p>{subtitle}</p>
            </header>
            {notice}
            {children}
            <p className="authx-divider">{switchText}</p>
            <Link to={switchTo} className="authx-switch" onMouseDown={keepFocus}>
              {switchLabel}
            </Link>
          </div>
        </section>
      </PageTransition>
    </MainLayout>
  );
}
