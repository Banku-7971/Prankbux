"use client";

import { useEffect } from "react";
import { collectBrowserInfo } from "@/lib/browser-info";

// The server logs the visit even without JS. After sign-in, add normal browser
// display/timezone hints to the owner-only 90-day activity log. No persistent
// fingerprint, precise GPS or new tracking cookie is created.
export default function VisitorDiagnostics() {
  // Studio handles the single revocation check on focus and every 30 seconds.
  // This component only adds optional browser hints to the protected visit log.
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
