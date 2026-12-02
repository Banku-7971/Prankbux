"use client";

import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, LockKeyhole, ShieldCheck } from "lucide-react";
import AccessCheck from "@/components/AccessCheck";
import PasswordInput from "@/components/PasswordInput";
import { collectBrowserInfo } from "@/lib/browser-info";

type Mode = "site" | "admin" | "setup";

const COPY = {
  site: {
    eyebrow: "PRIVATE ACCESS",
    title: "This page is locked.",
    description: "Enter a visitor password from the owner. Each browser needs a free slot. If the site is full, ask the owner to raise the cap or revoke a device.",
    button: "Unlock site",
  },
  admin: {
    eyebrow: "OWNER ACCESS",
    title: "Owner sign in.",
    description: "Create visitor passwords, manage browser slots, and see recent visits. The first owner sign-in uses the one-time setup code.",
    button: "Continue to admin",
  },
  setup: {
    eyebrow: "ONE-TIME SETUP",
    title: "Secure your admin access.",
    description: "Choose a separate owner password. You only have to enter it once. Longer passwords are safer, but there is no required length. Then create a visitor password in the owner panel.",
    button: "Save admin password",
  },
} as const;

export default function AccessForm({ mode }: { mode: Mode }) {
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sessionCheck, setSessionCheck] = useState<"checking" | "signed-out" | "unavailable">(
    mode === "site" ? "checking" : "signed-out",
  );
  const [checkAttempt, setCheckAttempt] = useState(0);
  const copy = COPY[mode];

  useEffect(() => {
    if (mode !== "site") return;
    // A Strict cookie from an earlier release can be hidden on the initial
    // cross-site navigation. Once /login loads, a same-origin fetch can see it,
    // renew it as Lax and return to the dashboard without another password.
    let active = true;
    const checkSavedAccess = async () => {
      try {
        const response = await fetch("/api/auth/site/status", { credentials: "same-origin", cache: "no-store" });
        if (!active) return;
        if (response.status === 200 && (await response.json() as { ok?: boolean }).ok === true) {
          window.location.replace("/");
          return;
        }
        setSessionCheck(response.status === 401 ? "signed-out" : "unavailable");
      } catch {
        if (active) setSessionCheck("unavailable");
      }
    };
    void checkSavedAccess();
    return () => { active = false; };
  }, [mode, checkAttempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!password.trim()) { setError("Enter a password first."); return; }
    setPending(true);
    try {
      const endpoint = mode === "site" ? "/api/auth/site" : mode === "admin" ? "/api/auth/admin" : "/api/admin/password";
      // Browser hints are optional; older or restricted browsers must still
      // be able to sign in even if a diagnostic API is unavailable.
      let browserInfo = null;
      if (mode === "site") { try { browserInfo = collectBrowserInfo(); } catch { /* No browser hints. */ } }
      const payload = mode === "setup" ? { newPassword: password }
        : mode === "site" ? { password, browserInfo } : { password };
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

  if (mode === "site" && sessionCheck !== "signed-out") {
    return <AccessCheck checking={sessionCheck === "checking"} onRetry={() => {
      setSessionCheck("checking");
      setCheckAttempt(attempt => attempt + 1);
    }} />;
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
        <PasswordInput id="access-password" required autoFocus autoComplete={mode === "setup" ? "new-password" : "current-password"}
          maxLength={128} value={password} onChange={event => setPassword(event.target.value)}
          placeholder={mode === "setup" ? "Choose an owner password" : "Enter password"} />
        {error && <p className="access-error" role="alert">{error}</p>}
        <button type="submit" disabled={pending} className="access-primary">
          {pending ? "Checking…" : copy.button} {!pending && <ArrowRight size={17} aria-hidden="true" />}
        </button>
      </form>
      <div className="access-footnote"><ShieldCheck size={16} aria-hidden="true" />
        <span>Private, browser-based access. The owner can see visit IP, browser and approximate location details for up to 90 days. No Roblox credentials or precise GPS location are requested.</span></div>
    </div>
    {mode === "admin" && <a className="access-back" href="/login">← Visitor sign in</a>}
  </main>;
}
