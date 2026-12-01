import { NextRequest } from "next/server";
import { adminSession, jsonResult, sameOrigin } from "@/lib/server/access";

export const runtime = "nodejs";

// The previous replace-password action revoked every browser. Keep this route
// only to reject old clients safely; named passwords live at /api/admin/passwords.
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const session = await adminSession(request);
    if (session?.state !== "ready") return jsonResult({ error: "Owner sign-in required." }, 401);
    return jsonResult({ error: "Use the named visitor passwords panel instead. No browsers were signed out." }, 410);
  } catch {
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
