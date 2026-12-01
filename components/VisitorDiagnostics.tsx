"use client";

import { useEffect } from "react";
import { collectBrowserInfo } from "@/lib/browser-info";

// The server logs the visit even without JS. After sign-in, add normal browser
// display/timezone hints to the owner-only 90-day activity log. No persistent
// fingerprint, precise GPS or new tracking cookie is created.
export default function VisitorDiagnostics() {
  useEffect(() => {
    // Revoking a device immediately invalidates its server-side session. Check
    // on focus and periodically so an already open tab also leaves the page.
    let checking = false;
    const verify = async () => {
      if (document.visibilityState === "hidden" || checking) return;
      checking = true;
      try {
        const response = await fetch("/api/auth/site/status", { credentials: "same-origin", cache: "no-store" });
        if (response.status === 401) window.location.replace("/login");
      } catch { /* A network outage cannot grant access to server routes. */ }
      finally { checking = false; }
    };
    const timer = window.setInterval(() => void verify(), 30_000);
    window.addEventListener("focus", verify);
    document.addEventListener("visibilitychange", verify);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", verify);
      document.removeEventListener("visibilitychange", verify);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    try {
      const key = "pb-last-visit-details";
      const last = Number(sessionStorage.getItem(key) || "0");
      if (Date.now() - last < 5 * 60 * 1000) return;
      void fetch("/api/visits", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ browserInfo: collectBrowserInfo() }), signal: controller.signal,
      }).then(response => {
        if (response.ok) sessionStorage.setItem(key, String(Date.now()));
      }).catch(() => { /* The protected page remains usable if diagnostics fail. */ });
    } catch { /* Browsers that disable storage still get the server-side visit log. */ }
    return () => controller.abort();
  }, []);
  return null;
}
