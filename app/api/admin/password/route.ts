import { NextRequest } from "next/server";
import { adminSession, clientIp, constantTimeMatch, hashPassword, jsonBody, jsonResult, sameOrigin, validNewPassword, verifyPassword } from "@/lib/server/access";
import { getAccessConfig, getVisitorCredentials, recordEvent, rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  const ip = clientIp(request.headers);
  try {
    const session = await adminSession(request);
    if (!session) return jsonResult({ error: "Sign in as the owner first." }, 401);
    const body = await jsonBody(request);
    const nextPassword = body?.newPassword;
    if (!validNewPassword(nextPassword)) {
      return jsonResult({ error: "Enter a nonblank password of up to 128 characters." }, 400);
    }
    const config = await getAccessConfig();
    if (session.state === "setup" && config.admin_password_hash) return jsonResult({ error: "Sign in again." }, 409);
    if (session.state === "ready") {
      const rateAllowed = await rpc<boolean>("api_rate_limit", { p_kind: "admin", p_ip: ip });
      if (!rateAllowed) return jsonResult({ error: "Too many attempts. Wait 15 minutes." }, 429);
      const current = body?.currentPassword;
      if (typeof current !== "string" || current.length > 128 || !await verifyPassword(current, config.admin_password_hash)) {
        await recordEvent("admin_password", "denied", ip, "/admin", undefined, request.headers);
        return jsonResult({ error: "Current admin password is incorrect." }, 403);
      }
      if (current === nextPassword) return jsonResult({ error: "Choose a different password." }, 400);
    } else if (process.env.ADMIN_BOOTSTRAP_PASSWORD &&
      constantTimeMatch(nextPassword, process.env.ADMIN_BOOTSTRAP_PASSWORD)) {
      return jsonResult({ error: "Replace the temporary code with a different password." }, 400);
    }
    const visitorHashes = await getVisitorCredentials(true);
    // The legacy hash is also checked until every installation has migrated.
    if (config.site_password_hash && await verifyPassword(nextPassword, config.site_password_hash)) {
      return jsonResult({ error: "Use a different password from every visitor password." }, 400);
    }
    for (const entry of visitorHashes) {
      if (await verifyPassword(nextPassword, entry.password_hash)) {
        return jsonResult({ error: "Use a different password from every visitor password." }, 400);
      }
    }
    const updated = await rpc<boolean>("api_set_admin_password", {
      p_session_hash: session.tokenHash, p_previous_hash: config.admin_password_hash,
      p_hash: await hashPassword(nextPassword), p_ip: ip,
    });
    if (!updated) return jsonResult({ error: "Your session changed. Sign in again." }, 409);
    return jsonResult({ ok: true, next: "/admin" });
  } catch (error) {
    console.error("Admin password change unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
