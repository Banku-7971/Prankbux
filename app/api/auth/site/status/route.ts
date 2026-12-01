import { NextRequest } from "next/server";
import { jsonResult, setSessionCookie, SITE_COOKIE, siteSession } from "@/lib/server/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    if (!await siteSession(request)) return jsonResult({ error: "Access expired or revoked." }, 401);
    const token = request.cookies.get(SITE_COOKIE)?.value;
    if (!token) return jsonResult({ error: "Access expired or revoked." }, 401);
    const response = jsonResult({ ok: true });
    // Sliding one-year cookie: returning to the same browser keeps its slot.
    setSessionCookie(response, "site", token);
    return response;
  } catch {
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}
