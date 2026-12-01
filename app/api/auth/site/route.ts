import { NextRequest } from "next/server";
import { clientIp, jsonBody, jsonResult, newSessionToken, sameOrigin, setSessionCookie, siteSession, tokenHash, verifyPassword } from "@/lib/server/access";
import { getAccessConfig, getVisitorCredentials, recordEvent, rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const DENIED = "Access denied. Check the password or ask the owner about available slots.";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  const ip = clientIp(request.headers);
  try {
    const existing = await siteSession(request);
    if (existing) {
      await recordEvent("site_login", "returning", ip, "/login", existing);
      return jsonResult({ ok: true });
    }
    const allowed = await rpc<boolean>("api_rate_limit", { p_kind: "site", p_ip: ip });
    if (!allowed) {
      await recordEvent("site_login", "rate_limited", ip, "/login");
      return jsonResult({ error: "Too many attempts. Wait 15 minutes before trying again." }, 429);
    }
    const body = await jsonBody(request);
    const password = body?.password;
    const [config, credentials] = await Promise.all([getAccessConfig(), getVisitorCredentials()]);
    if (!credentials.length) {
      await recordEvent("site_login", "unconfigured", ip, "/login");
      return jsonResult({ error: "This site is not accepting new visitors right now." }, 403);
    }
    if (typeof password !== "string" || password.length > 128) {
      await recordEvent("site_login", "denied", ip, "/login");
      return jsonResult({ error: DENIED }, 403);
    }
    // Passwords never reach the browser as a list. Verify salted hashes only
    // on the server, then atomically recheck this exact entry inside Postgres.
    let matched: (typeof credentials)[number] | undefined;
    for (const entry of credentials) {
      if (await verifyPassword(password, entry.password_hash)) { matched = entry; break; }
    }
    if (!matched) {
      await recordEvent("site_login", "denied", ip, "/login");
      return jsonResult({ error: DENIED }, 403);
    }
    const token = newSessionToken();
    const result = await rpc<{ status: string }>("api_claim_device_v2", {
      p_token_hash: tokenHash(token), p_version: config.site_version,
      p_password: matched.id, p_password_hash: matched.password_hash, p_ip: ip,
    });
    if (result?.status !== "allowed") return jsonResult({ error: DENIED }, 403);
    const response = jsonResult({ ok: true });
    setSessionCookie(response, "site", token);
    return response;
  } catch (error) {
    console.error("Site access unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable. Try again later." }, 503);
  }
}
