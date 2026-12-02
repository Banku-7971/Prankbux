import { NextRequest } from "next/server";
import { adminSession, clientIp, constantTimeMatch, jsonBody, jsonResult, newSessionToken, sameOrigin, setSessionCookie, tokenHash, verifyPassword } from "@/lib/server/access";
import { getAccessConfig, recordEvent, rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  const ip = clientIp(request.headers);
  try {
    if (await adminSession(request)) {
      await recordEvent("admin_login", "already_signed_in", ip, "/admin/login", undefined, request.headers);
      return jsonResult({ error: "You are already signed in as the owner. Log out before signing in again." }, 409);
    }
    const allowed = await rpc<boolean>("api_rate_limit", { p_kind: "admin", p_ip: ip });
    if (!allowed) {
      await recordEvent("admin_login", "rate_limited", ip, "/admin/login", undefined, request.headers);
      return jsonResult({ error: "Too many attempts. Wait 15 minutes before trying again." }, 429);
    }
    const body = await jsonBody(request);
    const password = body?.password;
    const config = await getAccessConfig();
    const bootstrap = process.env.ADMIN_BOOTSTRAP_PASSWORD;
    if (!config.admin_password_hash && !bootstrap) {
      return jsonResult({ error: "Owner setup is unavailable." }, 503);
    }
    const valid = typeof password === "string" && password.length <= 128 &&
      (config.admin_password_hash
        ? await verifyPassword(password, config.admin_password_hash)
        : constantTimeMatch(password, bootstrap || ""));
    if (!valid) {
      await recordEvent("admin_login", "denied", ip, "/admin/login", undefined, request.headers);
      return jsonResult({ error: "Invalid password." }, 403);
    }
    const token = newSessionToken();
    const state = await rpc<string>("api_create_admin_session", { p_token_hash: tokenHash(token), p_ip: ip });
    if (state === "setup_in_use") {
      return jsonResult({ error: "Setup is in progress in another browser. Try again in 30 minutes." }, 423);
    }
    if (state !== "setup" && state !== "ready") throw new Error("Admin session unavailable");
    const response = jsonResult({ ok: true, next: state === "setup" ? "/admin/setup" : "/admin" });
    setSessionCookie(response, "admin", token);
    return response;
  } catch (error) {
    console.error("Owner access unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable. Try again later." }, 503);
  }
}
