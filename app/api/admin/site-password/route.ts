import { NextRequest } from "next/server";
import { adminSession, clientIp, hashPassword, jsonBody, jsonResult, sameOrigin, validNewPassword, verifyPassword } from "@/lib/server/access";
import { getAccessConfig, rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const session = await adminSession(request);
    if (session?.state !== "ready") return jsonResult({ error: "Owner sign-in required." }, 401);
    const password = (await jsonBody(request))?.newPassword;
    if (!validNewPassword(password)) return jsonResult({ error: "Choose 12–128 characters." }, 400);
    const config = await getAccessConfig();
    if (await verifyPassword(password, config.admin_password_hash)) {
      return jsonResult({ error: "Use a different password from the admin password." }, 400);
    }
    const updated = await rpc<boolean>("api_set_site_password", {
      p_admin_hash: session.tokenHash, p_hash: await hashPassword(password), p_ip: clientIp(request.headers),
    });
    if (!updated) return jsonResult({ error: "Sign in as the owner again." }, 401);
    return jsonResult({ ok: true });
  } catch (error) {
    console.error("Site password change unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
