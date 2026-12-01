export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@/, "");
}

/** Only public Roblox thumbnail hosts may be used as an avatar image source. */
export function safeAvatarUrl(value: string | null | undefined): string | null {
  if (!value || value.length > 500) return null;

  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (
      url.protocol === "https:" &&
      (host === "rbxcdn.com" || host.endsWith(".rbxcdn.com") ||
        host === "roblox.com" || host.endsWith(".roblox.com"))
    ) {
      return url.toString();
    }
  } catch {
    // Invalid URLs use the illustrated fallback instead.
  }

  return null;
}
