import { NextRequest } from "next/server";
import { clientIp, jsonBody, jsonResult, sameOrigin, siteSession } from "@/lib/server/access";
import { recordEvent } from "@/lib/server/access-db";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    const deviceId = await siteSession(request);
    if (!deviceId) return jsonResult({ error: "Visitor sign-in required." }, 401);
    const body = await jsonBody(request);
    if (!body?.browserInfo || typeof body.browserInfo !== "object" || Array.isArray(body.browserInfo)) {
      return jsonResult({ error: "Invalid browser details." }, 400);
    }
    await recordEvent("site_open", "browser_details", clientIp(request.headers), "/", deviceId, request.headers, body.browserInfo);
    return jsonResult({ ok: true });
  } catch (error) {
    console.error("Visit details unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Visit details are temporarily unavailable." }, 503);
  }
}
