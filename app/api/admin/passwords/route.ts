import { NextRequest } from "next/server";
import { adminSession, clientIp, constantTimeMatch, hashPassword, jsonBody, jsonResult, sameOrigin, validNewPassword, verifyPassword } from "@/lib/server/access";
import { getAccessConfig, getVisitorCredentials, getVisitorPasswords, rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const session = await adminSession(request);
    if (session?.state !== "ready") return jsonResult({ error: "Owner sign-in required." }, 401);
    const body = await jsonBody(request);
    const requestedLabel = typeof body?.label === "string" ? body.label.trim() : "";
    const password = body?.password;
    const limit = body?.limit === undefined ? null : body.limit;
    if (requestedLabel.length > 40 || /[\u0000-\u001f\u007f]/.test(requestedLabel)) {
      return jsonResult({ error: "Use a short name of up to 40 characters." }, 400);
    }
    if (!validNewPassword(password)) return jsonResult({ error: "Enter a nonblank password of up to 128 characters." }, 400);
    if (limit !== null && (!Number.isInteger(limit) || (limit as number) < 0 || (limit as number) > 1000)) {
      return jsonResult({ error: "Choose 0–1000 browser slots or unlimited." }, 400);
    }
    const [config, existing, saved] = await Promise.all([getAccessConfig(), getVisitorCredentials(true), getVisitorPasswords()]);
    // A name is optional. Use friendly numbered names, without storing or
    // displaying the password text after creation.
    let label = requestedLabel;
    if (!label) {
      const taken = new Set(saved.map(entry => entry.label.toLowerCase()));
      let next = saved.length + 1;
      while (taken.has(`password ${next}`)) next++;
      label = `Password ${next}`;
    }
    if (await verifyPassword(password, config.admin_password_hash) ||
      (process.env.ADMIN_BOOTSTRAP_PASSWORD && constantTimeMatch(password, process.env.ADMIN_BOOTSTRAP_PASSWORD))) {
      return jsonResult({ error: "Use a different password from the owner password." }, 400);
    }
    for (const entry of existing) {
      if (await verifyPassword(password, entry.password_hash)) {
        return jsonResult({ error: "That visitor password has already been used. Choose a new one." }, 409);
      }
    }
    const result = await rpc<{ status: string }>("api_add_site_password", {
      p_admin_hash: session.tokenHash, p_label: label, p_hash: await hashPassword(password),
      p_limit: limit, p_ip: clientIp(request.headers),
    });
    if (result?.status === "duplicate_label") return jsonResult({ error: "Use a different label for this password." }, 409);
    if (result?.status === "too_many") return jsonResult({ error: "At most 50 active passwords are supported." }, 409);
    if (result?.status === "unauthorized") return jsonResult({ error: "Sign in as the owner again." }, 401);
    if (result?.status !== "created") return jsonResult({ error: "Could not add that password." }, 400);
    return jsonResult({ ok: true, label });
  } catch (error) {
    console.error("Adding visitor password unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
