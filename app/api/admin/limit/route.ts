import { NextRequest } from "next/server";
import { adminSession, clientIp, jsonBody, jsonResult, sameOrigin } from "@/lib/server/access";
import { rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const session = await adminSession(request);
    if (session?.state !== "ready") return jsonResult({ error: "Owner sign-in required." }, 401);
    const limit = (await jsonBody(request))?.limit;
    if (!Number.isInteger(limit) || (limit as number) < 0 || (limit as number) > 1000) {
      return jsonResult({ error: "Choose a whole number from 0 to 1000." }, 400);
    }
    const updated = await rpc<boolean>("api_set_limit", {
      p_admin_hash: session.tokenHash, p_limit: limit, p_ip: clientIp(request.headers),
    });
    if (!updated) return jsonResult({ error: "Sign in as the owner again." }, 401);
    return jsonResult({ ok: true });
  } catch (error) {
    console.error("Device limit change unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
