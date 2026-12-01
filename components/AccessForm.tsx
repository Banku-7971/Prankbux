"use client";

import { FormEvent, useState } from "react";
import { ArrowRight, LockKeyhole, ShieldCheck } from "lucide-react";

type Mode = "site" | "admin" | "setup";

const COPY = {
  site: {
    eyebrow: "PRIVATE ACCESS",
    title: "This page is locked.",
    description: "Enter a visitor password provided by the owner. Your browser keeps its slot until the owner revokes that browser, even if the password is disabled for new visitors.",
    button: "Unlock site",
  },
  admin: {
    eyebrow: "OWNER ACCESS",
    title: "Owner sign in.",
    description: "Manage visitor passwords, browser limits, and recent IP activity. The first sign-in uses the one-time setup code.",
    button: "Continue to admin",
  },
  setup: {
    eyebrow: "ONE-TIME SETUP",
    title: "Secure your admin access.",
    description: "Replace the temporary setup code with a unique admin password of at least 12 characters. The main site remains locked until you create a separate visitor password.",
    button: "Save admin password",
  },
} as const;

export default function AccessForm({ mode }: { mode: Mode }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const copy = COPY[mode];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (mode === "setup" && password !== confirmation) {
      setError("The two passwords do not match."); return;
    }
    if (mode === "setup" && password.length < 12) {
      setError("Use at least 12 characters for your new admin password."); return;
    }
    setPending(true);
    try {
      const endpoint = mode === "site" ? "/api/auth/site" : mode === "admin" ? "/api/auth/admin" : "/api/admin/password";
      const payload = mode === "setup" ? { newPassword: password } : { password };
      const response = await fetch(endpoint, {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await response.json() as { error?: string; next?: string };
      if (!response.ok) { setError(result.error || "Access is unavailable right now."); return; }
      // The server only returns one of these destinations; never redirect to
      // an arbitrary URL supplied by a caller.
      window.location.replace(mode === "site" ? "/" : result.next === "/admin/setup" ? "/admin/setup" : "/admin");
    } catch { setError("Couldn't connect. Please try again."); }
    finally { setPending(false); }
  }

  return <main className="access-page">
    <div className="access-ambient" aria-hidden="true" />
    <div className="access-card">
      <div className="access-mark"><LockKeyhole size={25} strokeWidth={2.15} aria-hidden="true" /></div>
      <span className="access-eyebrow">{copy.eyebrow}</span>
      <h1>{copy.title}</h1>
      <p className="access-description">{copy.description}</p>
      <form onSubmit={submit} className="access-form">
        <label htmlFor="access-password">{mode === "setup" ? "New admin password" : "Password"}</label>
        <input id="access-password" type="password" required autoFocus autoComplete={mode === "setup" ? "new-password" : "current-password"}
          minLength={mode === "setup" ? 12 : undefined} maxLength={128} value={password}
          onChange={event => setPassword(event.target.value)} placeholder={mode === "setup" ? "At least 12 characters" : "Enter password"} />
        {mode === "setup" && <><label htmlFor="access-confirm">Confirm new password</label>
          <input id="access-confirm" type="password" required autoComplete="new-password" maxLength={128}
            value={confirmation} onChange={event => setConfirmation(event.target.value)} placeholder="Repeat password" /></>}
        {error && <p className="access-error" role="alert">{error}</p>}
        <button type="submit" disabled={pending} className="access-primary">
          {pending ? "Checking…" : copy.button} {!pending && <ArrowRight size={17} aria-hidden="true" />}
        </button>
      </form>
      <div className="access-footnote"><ShieldCheck size={16} aria-hidden="true" />
        <span>Private, device-based access. No Roblox credentials are requested.</span></div>
    </div>
    {mode === "admin" && <a className="access-back" href="/login">← Visitor sign in</a>}
  </main>;
}
