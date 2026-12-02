import { NextRequest } from "next/server";
import { clientIp, jsonBody, jsonResult, newSessionToken, sameOrigin, setSessionCookie, siteSession, tokenHash, verifyPassword } from "@/lib/server/access";
import { getAccessConfig, getActiveDevices, getVisitorCredentials, recordEvent, rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const DENIED = "Sign-in unavailable. The password may be incorrect, revoked, or out of browser slots. Ask the owner to check it.";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  const ip = clientIp(request.headers);
  try {
    const existing = await siteSession(request);
    if (existing) {
      // A valid cookie already grants access. Never report a login as successful
      // without checking the submitted password, even for a returning browser.
      await recordEvent("site_login", "already_signed_in", ip, "/login", existing, request.headers);
      return jsonResult({ error: "You are already signed in. Log out before signing in again." }, 409);
    }
    const allowed = await rpc<boolean>("api_rate_limit", { p_kind: "site", p_ip: ip });
    if (!allowed) {
      await recordEvent("site_login", "rate_limited", ip, "/login", undefined, request.headers);
      return jsonResult({ error: "Too many attempts. Wait 15 minutes before trying again." }, 429);
    }
    const body = await jsonBody(request);
    const password = body?.password;
    const browserInfo = body?.browserInfo;
    const [config, credentials] = await Promise.all([getAccessConfig(), getVisitorCredentials()]);
    if (!credentials.length) {
      await recordEvent("site_login", "unconfigured", ip, "/login", undefined, request.headers, browserInfo);
      return jsonResult({ error: "No visitor passwords are enabled. Ask the owner to create one." }, 403);
    }
    if (typeof password !== "string" || !password.trim() || password.length > 128) {
      await recordEvent("site_login", "denied", ip, "/login", undefined, request.headers, browserInfo);
      return jsonResult({ error: DENIED }, 403);
    }
    // Check the shared cap BEFORE comparing hashes. All passwords get the same
    // helpful message when the whole site is full; this does not disclose
    // whether a guessed password is valid. The database still enforces both
    // caps atomically below, so concurrent sign-ins cannot overbook them.
    if ((await getActiveDevices(config.site_version)).length >= config.max_devices) {
      await recordEvent("site_login", "site_full", ip, "/login", undefined, request.headers, browserInfo);
      const explanation = config.max_devices === 0
        ? "New browser sign-ins are paused (site-wide cap is 0). Ask the owner to raise the cap."
        : `All ${config.max_devices} site-wide browser slots are in use. Ask the owner to raise the site cap or revoke a device. A new password alone does not add slots.`;
      return jsonResult({ error: explanation }, 403);
    }
    let matched: (typeof credentials)[number] | undefined;
    for (const entry of credentials) {
      if (await verifyPassword(password, entry.password_hash)) { matched = entry; break; }
    }
    if (!matched) {
      await recordEvent("site_login", "denied", ip, "/login", undefined, request.headers, browserInfo);
      return jsonResult({ error: DENIED }, 403);
    }
    const token = newSessionToken();
    const result = await rpc<{ status: string; id?: string }>("api_claim_device_v2", {
      p_token_hash: tokenHash(token), p_version: config.site_version,
      p_password: matched.id, p_password_hash: matched.password_hash, p_ip: ip,
    });
    if (result?.status !== "allowed" || !result.id) {
      // The atomic SQL claim logs the exact full/disabled outcome. Its result
      // is intentionally generic to avoid turning a full slot into a password
      // guessing oracle when short passwords are allowed.
      if (result?.status === "full") {
        await recordEvent("site_open", "login_full", ip, "/login", undefined, request.headers, browserInfo);
        return jsonResult({ error: DENIED }, 403);
      }
      return jsonResult({ error: DENIED }, 403);
    }
    // SQL has already logged the successful claim. Browser hints are extra:
    // a temporary diagnostics failure must not consume a slot without giving
    // its new browser the cookie.
    try { await recordEvent("site_open", "login_success", ip, "/login", result.id, request.headers, browserInfo); }
    catch { console.warn("Optional visitor diagnostics unavailable after sign-in"); }
    const response = jsonResult({ ok: true });
    setSessionCookie(response, "site", token);
    return response;
  } catch (error) {
    console.error("Site access unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable. Try again later." }, 503);
  }
}
