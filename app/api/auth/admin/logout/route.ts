import { NextRequest } from "next/server";
import { adminSession, clearAdminCookie, jsonResult, sameOrigin } from "@/lib/server/access";
import { rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const session = await adminSession(request);
    if (session) await rpc<void>("api_end_admin_session", { p_token_hash: session.tokenHash });
    const response = jsonResult({ ok: true });
    clearAdminCookie(response);
    return response;
  } catch {
    return jsonResult({ error: "Could not end the owner session. Please try again." }, 503);
  }
}
