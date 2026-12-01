import { NextRequest } from "next/server";
import { adminSession, jsonResult, uuid } from "@/lib/server/access";
import { getAccessConfig, getActiveDevices, getDeviceEvents } from "@/lib/server/access-db";

export const runtime = "nodejs";

// Only the authenticated owner can request an active browser's recent visits.
// No cookie token or password hash is included. Browser/IP data is not cached.
export async function GET(request: NextRequest) {
  try {
    const session = await adminSession(request);
    if (session?.state !== "ready") return jsonResult({ error: "Owner sign-in required." }, 401);
    const id = request.nextUrl.searchParams.get("id");
    if (!uuid(id)) return jsonResult({ error: "Invalid browser ID." }, 400);
    const config = await getAccessConfig();
    const active = await getActiveDevices(config.site_version);
    if (!active.some(device => device.id === id)) return jsonResult({ error: "Browser slot not found." }, 404);
    return jsonResult({ events: await getDeviceEvents(id) });
  } catch (error) {
    console.error("Browser details unavailable:", error instanceof Error ? error.message : "unknown error");
    return jsonResult({ error: "Browser details are temporarily unavailable." }, 503);
  }
}
