import "server-only";

import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { rpc } from "@/lib/server/access-db";

const scrypt = promisify(scryptCallback);
const TOKEN_PATTERN = /^[\w-]{43}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOSTED = process.env.VERCEL === "1";
export const SITE_COOKIE = HOSTED ? "__Host-pb_site" : "pb_site";
export const ADMIN_COOKIE = HOSTED ? "__Host-pb_admin" : "pb_admin";

export function clientIp(headers: Headers): string {
  // Vercel overwrites proxy IP headers. IPs are used for logs and throttling,
  // never to claim that two browsers belong to the same person.
  for (const name of ["x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"]) {
    const candidate = headers.get(name)?.split(",")[0].trim();
    if (candidate && isIP(candidate)) return candidate;
  }
  return "unknown";
}

export function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const digest = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${digest.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const match = stored?.match(/^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/);
  if (!match) return false;
  const digest = (await scrypt(password, match[1], 64)) as Buffer;
  return timingSafeEqual(digest, Buffer.from(match[2], "hex"));
}

export function constantTimeMatch(candidate: string, expected: string): boolean {
  return timingSafeEqual(
    createHash("sha256").update(candidate).digest(),
    createHash("sha256").update(expected).digest(),
  );
}

export function validNewPassword(password: unknown): password is string {
  // The owner chooses the length. Reject blank/whitespace-only input, but do
  // not impose a minimum length on either owner or visitor passwords.
  return typeof password === "string" && password.length <= 128 && password.trim().length > 0;
}

export async function siteSession(request?: NextRequest): Promise<string | null> {
  const token = request ? request.cookies.get(SITE_COOKIE)?.value : (await cookies()).get(SITE_COOKIE)?.value;
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const id = await rpc<string | null>("api_check_device", { p_token_hash: tokenHash(token) });
  return typeof id === "string" && UUID_PATTERN.test(id) ? id : null;
}

export async function adminSession(request?: NextRequest): Promise<{ state: "ready" | "setup"; tokenHash: string } | null> {
  const token = request ? request.cookies.get(ADMIN_COOKIE)?.value : (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const digest = tokenHash(token);
  const state = await rpc<string | null>("api_check_admin_session", { p_token_hash: digest });
  return state === "ready" || state === "setup" ? { state, tokenHash: digest } : null;
}

export function setSessionCookie(response: NextResponse, kind: "site" | "admin", token: string) {
  response.cookies.set(kind === "site" ? SITE_COOKIE : ADMIN_COOKIE, token, {
    // Lax allows a returning visitor to open the site from an external link.
    // Strict hid an existing cookie on that navigation and appeared to log out
    // the browser. Mutating endpoints still require a same-origin JSON POST.
    httpOnly: true, secure: HOSTED, sameSite: kind === "site" ? "lax" : "strict", path: "/",
    maxAge: kind === "site" ? 365 * 24 * 60 * 60 : 7 * 24 * 60 * 60,
  });
}

export function clearAdminCookie(response: NextResponse) {
  response.cookies.set(ADMIN_COOKIE, "", {
    httpOnly: true, secure: HOSTED, sameSite: "strict", path: "/", maxAge: 0,
  });
}

export function clearSiteCookie(response: NextResponse) {
  response.cookies.set(SITE_COOKIE, "", {
    httpOnly: true, secure: HOSTED, sameSite: "lax", path: "/", maxAge: 0,
  });
}

export function jsonResult(data: object, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function sameOrigin(request: NextRequest): boolean {
  // Next.js may rewrite request.nextUrl to 0.0.0.0 behind a proxy. Compare the
  // browser's Origin to the actual Host instead. Browser JS cannot forge Host.
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || request.headers.get("content-type")?.split(";")[0].toLowerCase() !== "application/json") return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && parsed.host.toLowerCase() === host.toLowerCase() &&
      (HOSTED ? parsed.protocol === "https:" : ["http:", "https:"].includes(parsed.protocol));
  } catch { return false; }
}

export async function jsonBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 1024) return null;
  const text = await request.text();
  if (text.length > 1024) return null;
  try {
    const result: unknown = JSON.parse(text);
    return result && typeof result === "object" && !Array.isArray(result)
      ? result as Record<string, unknown> : null;
  } catch { return null; }
}

export function uuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}
