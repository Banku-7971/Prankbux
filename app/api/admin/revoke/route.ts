import { NextRequest } from "next/server";
import { adminSession, clientIp, jsonBody, jsonResult, sameOrigin, uuid } from "@/lib/server/access";
import { rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const session = await adminSession(request);
    if (session?.state !== "ready") return jsonResult({ error: "Owner sign-in required." }, 401);
    const id = (await jsonBody(request))?.id;
    if (!uuid(id)) return jsonResult({ error: "Invalid browser slot." }, 400);
    const revoked = await rpc<boolean>("api_revoke_device", {
      p_admin_hash: session.tokenHash, p_device: id, p_ip: clientIp(request.headers),
    });
    if (!revoked) return jsonResult({ error: "Slot not found or session expired." }, 404);
    return jsonResult({ ok: true });
  } catch (error) {
    console.error("Device revocation unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
