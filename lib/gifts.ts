export type GiftAmount = "unlimited" | `${number}`;

export type Gift = {
  username: string;
  displayName: string;
  amount: GiftAmount;
  note: string;
  avatarUrl: string | null;
  userId: number | null;
};

export type SavedGift = Gift & {
  createdAt: number;
  url: string;
};

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@/, "");
}

export function isGiftAmount(value: unknown): value is GiftAmount {
  return value === "unlimited" || (
    typeof value === "string" && /^[1-9]\d{0,8}$/.test(value) && Number(value) <= 999_999_999
  );
}

export function amountLabel(amount: GiftAmount): string {
  return amount === "unlimited" ? "Unlimited" : Number(amount).toLocaleString("en-US");
}

export function safeAvatarUrl(value: string | null | undefined): string | null {
  if (!value || value.length > 500) return null;

  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (
      url.protocol === "https:" &&
      (host === "rbxcdn.com" || host.endsWith(".rbxcdn.com") || host === "roblox.com" || host.endsWith(".roblox.com"))
    ) {
      return url.toString();
    }
  } catch {
    // Invalid URLs simply use the local avatar illustration.
  }

  return null;
}

export function createGiftUrl(gift: Gift, origin: string): string {
  const url = new URL("/gift", origin);
  url.searchParams.set("to", gift.username);
  url.searchParams.set("name", gift.displayName);
  url.searchParams.set("amount", gift.amount);
  if (gift.note) url.searchParams.set("note", gift.note);
  if (gift.avatarUrl) url.searchParams.set("avatar", gift.avatarUrl);
  if (gift.userId) url.searchParams.set("id", String(gift.userId));
  return url.toString();
}

export function parseGiftParams(params: Record<string, string | string[] | undefined>): Gift | null {
  const read = (key: string): string => {
    const value = params[key];
    return typeof value === "string" ? value : "";
  };

  const username = normalizeUsername(read("to"));
  const amount = read("amount");
  if (!USERNAME_PATTERN.test(username) || !isGiftAmount(amount)) return null;

  const rawId = read("id");
  const userId = /^\d{1,15}$/.test(rawId) && Number.isSafeInteger(Number(rawId)) ? Number(rawId) : null;

  return {
    username,
    displayName: read("name").trim().slice(0, 40) || username,
    amount,
    note: read("note").trim().slice(0, 90),
    avatarUrl: safeAvatarUrl(read("avatar")),
    userId,
  };
}
