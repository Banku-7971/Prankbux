import { NextRequest, NextResponse } from "next/server";
import { normalizeUsername, safeAvatarUrl, USERNAME_PATTERN } from "@/lib/players";
import { jsonBody, jsonResult, sameOrigin, siteSession } from "@/lib/server/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RobloxUser = {
  id: number;
  name: string;
  displayName: string;
};
type RobloxLookupResponse = { data?: RobloxUser[] };
type RobloxThumbnailResponse = { data?: { imageUrl?: string | null }[] };

async function lookupPlayer(rawUsername: string) {
  const username = normalizeUsername(rawUsername);
  if (!USERNAME_PATTERN.test(username)) {
    return NextResponse.json(
      { error: "Usernames must be 3–20 characters and contain only letters, numbers, or underscores." },
      { status: 400 },
    );
  }

  try {
    // This only reads Roblox's public profile and thumbnail APIs. It never logs in.
    const lookupResponse = await fetch("https://users.roblox.com/v1/usernames/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!lookupResponse.ok) throw new Error(`Roblox lookup returned ${lookupResponse.status}`);
    const lookup = (await lookupResponse.json()) as RobloxLookupResponse;
    const player = lookup.data?.[0];
    if (!player || !Number.isSafeInteger(player.id)) {
      return NextResponse.json({ error: "We couldn't find that Roblox username. Check the spelling." }, { status: 404 });
    }

    let avatarUrl: string | null = null;
    try {
      const thumbnailResponse = await fetch(
        `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${player.id}&size=420x420&format=Png&isCircular=false`,
        { cache: "no-store", signal: AbortSignal.timeout(4000) },
      );
      if (thumbnailResponse.ok) {
        const thumbnail = (await thumbnailResponse.json()) as RobloxThumbnailResponse;
        avatarUrl = safeAvatarUrl(thumbnail.data?.[0]?.imageUrl);
      }
    } catch {
      // A real player can still be shown when thumbnails are temporarily unavailable.
    }

    return NextResponse.json({
      username: player.name,
      displayName: player.displayName || player.name,
      userId: player.id,
      avatarUrl,
    });
  } catch {
    return NextResponse.json(
      { error: "Live player lookup is unavailable right now. An illustrated demo preview is still available." },
      { status: 503 },
    );
  }
}

async function checkAccess(request: NextRequest) {
  try {
    if (await siteSession(request)) return null;
    return jsonResult({ error: "Sign in to use the private site." }, 401);
  } catch {
    return jsonResult({ error: "Access is temporarily unavailable." }, 503);
  }
}

export async function GET(request: NextRequest) {
  const denied = await checkAccess(request);
  if (denied) return denied;
  return lookupPlayer(request.nextUrl.searchParams.get("username") || "");
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return jsonResult({ error: "Invalid request." }, 403);
  const denied = await checkAccess(request);
  if (denied) return denied;
  const body = await jsonBody(request);
  if (!body || typeof body.username !== "string") return jsonResult({ error: "Enter a valid Roblox username." }, 400);
  return lookupPlayer(body.username);
}
