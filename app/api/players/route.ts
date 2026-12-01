import { NextResponse } from "next/server";
import { normalizeUsername, safeAvatarUrl, USERNAME_PATTERN } from "@/lib/gifts";

export const runtime = "nodejs";

type RobloxUser = {
  id: number;
  name: string;
  displayName: string;
};

type RobloxLookupResponse = {
  data?: RobloxUser[];
};

type RobloxThumbnailResponse = {
  data?: { imageUrl?: string | null }[];
};

export async function POST(request: Request) {
  let username: string;

  try {
    const body: unknown = await request.json();
    username = normalizeUsername(
      typeof body === "object" && body !== null && "username" in body && typeof body.username === "string"
        ? body.username
        : "",
    );
  } catch {
    return NextResponse.json({ error: "Enter a valid Roblox username." }, { status: 400 });
  }

  if (!USERNAME_PATTERN.test(username)) {
    return NextResponse.json(
      { error: "Usernames must be 3–20 characters and contain only letters, numbers, or underscores." },
      { status: 400 },
    );
  }

  try {
    // Only public usernames and avatar thumbnails are requested. No login or private data.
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
      // A real player can still be shown if the separate thumbnail service is unavailable.
    }

    return NextResponse.json({
      username: player.name,
      displayName: player.displayName || player.name,
      userId: player.id,
      avatarUrl,
    });
  } catch {
    return NextResponse.json(
      { error: "Live player lookup is unavailable right now. You can still make a preview gift." },
      { status: 503 },
    );
  }
}
