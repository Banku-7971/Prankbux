import { NextRequest } from "next/server";
import { adminSession, clientIp, jsonBody, jsonResult, sameOrigin, uuid } from "@/lib/server/access";
import { rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const session = await adminSession(request);
    if (session?.state !== "ready") return jsonResult({ error: "Owner sign-in required." }, 401);
    const body = await jsonBody(request);
    const id = body?.id;
    const limit = body?.limit;
    if (!uuid(id) || (limit !== null && (!Number.isInteger(limit) || (limit as number) < 0 || (limit as number) > 1000))) {
      return jsonResult({ error: "Choose 0–1000 browser slots or unlimited." }, 400);
    }
    const updated = await rpc<boolean>("api_set_password_limit", {
      p_admin_hash: session.tokenHash, p_password: id, p_limit: limit, p_ip: clientIp(request.headers),
    });
    if (!updated) return jsonResult({ error: "Password not found or no longer active." }, 404);
    return jsonResult({ ok: true });
  } catch (error) {
    console.error("Password limit update unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
