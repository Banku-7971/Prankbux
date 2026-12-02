import { NextRequest } from "next/server";
import { clearSiteCookie, clientIp, jsonResult, sameOrigin, SITE_COOKIE, siteSession, tokenHash } from "@/lib/server/access";
import { rpc } from "@/lib/server/access-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  try {
    // Invalidate only this browser's admitted slot. Clearing the cookie alone
    // would leave the slot in use and a copied cookie able to access the site.
    const token = request.cookies.get(SITE_COOKIE)?.value;
    if (token && await siteSession(request)) {
      const ended = await rpc<boolean>("api_end_device_session", { p_token_hash: tokenHash(token), p_ip: clientIp(request.headers) });
      if (!ended && await siteSession(request)) throw new Error("Visitor session remains active");
    }
    const response = jsonResult({ ok: true });
    clearSiteCookie(response);
    return response;
  } catch (error) {
    console.error("Visitor logout unavailable:", error instanceof Error ? error.message : "unknown error");
    // Don't claim logout succeeded if the server couldn't revoke the slot.
    return jsonResult({ error: "Could not log out. Please try again." }, 503);
  }
}
