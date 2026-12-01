import "server-only";
import type { BrowserInfo } from "@/lib/browser-info";

// The service-role key must exist ONLY in Vercel's server-side environment.
// PostgREST RPCs enforce slot limits atomically inside Postgres transactions.
const TIMEOUT_MS = 7000;

export type AccessConfig = {
  admin_password_hash: string | null;
  site_password_hash: string | null;
  site_version: string;
  max_devices: number;
};

export type AccessDevice = {
  id: string;
  password_id: string | null;
  created_at: string;
  last_seen_at: string;
};

export type AccessPassword = {
  id: string;
  label: string;
  max_devices: number | null; // null = unlimited, still subject to the site-wide cap.
  created_at: string;
  disabled_at: string | null;
};

// Never pass this server-only hash to a Client Component.
export type VisitorCredential = {
  id: string;
  password_hash: string;
};

export type AccessEvent = {
  id: number;
  occurred_at: string;
  kind: string;
  outcome: string;
  ip: string | null;
  path: string;
  device_id: string | null;
  user_agent: string | null;
  accept_language: string | null;
  referrer_origin: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  geo_timezone: string | null;
  client_info: Partial<BrowserInfo> | null;
};

const EVENT_FIELDS = "id,occurred_at,kind,outcome,ip,path,device_id,user_agent,accept_language,referrer_origin,country,region,city,geo_timezone,client_info";

type EventKind = "site_open" | "admin_open" | "site_login" | "admin_login" |
  "site_password" | "admin_password" | "limit" | "revoke";

async function requestDatabase<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Access store is not configured");
  const parsed = new URL(base);
  const localTest = !process.env.VERCEL && parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !localTest) throw new Error("Access store must use HTTPS");
  const response = await fetch(`${base.replace(/\/$/, "")}/rest/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    // Never log a URL containing a token, a request body, or the service key.
    throw new Error(`Access store request failed (${response.status})`);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

export function rpc<T>(name: string, params: Record<string, unknown>): Promise<T> {
  if (!/^api_[a-z0-9_]+$/.test(name)) throw new Error("Invalid access operation");
  return requestDatabase<T>(`rpc/${name}`, params);
}

export async function getAccessConfig(): Promise<AccessConfig> {
  const rows = await requestDatabase<AccessConfig[]>(
    "access_config?select=admin_password_hash,site_password_hash,site_version,max_devices&id=eq.1",
  );
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Access settings unavailable");
  return rows[0];
}

export function getActiveDevices(version: string): Promise<AccessDevice[]> {
  const params = new URLSearchParams({
    select: "id,password_id,created_at,last_seen_at", site_version: `eq.${version}`,
    revoked_at: "is.null", order: "created_at.asc", limit: "1000",
  });
  return requestDatabase<AccessDevice[]>(`access_devices?${params}`);
}

export function getVisitorPasswords(): Promise<AccessPassword[]> {
  const params = new URLSearchParams({
    select: "id,label,max_devices,created_at,disabled_at", order: "created_at.asc", limit: "1000",
  });
  return requestDatabase<AccessPassword[]>(`visitor_passwords?${params}`);
}

export function getVisitorCredentials(includeDisabled = false): Promise<VisitorCredential[]> {
  const params = new URLSearchParams({
    select: "id,password_hash", order: "created_at.asc", limit: "1000",
  });
  if (!includeDisabled) params.set("disabled_at", "is.null");
  return requestDatabase<VisitorCredential[]>(`visitor_passwords?${params}`);
}

export function getRecentEvents(): Promise<AccessEvent[]> {
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const params = new URLSearchParams({
    select: EVENT_FIELDS, occurred_at: `gte.${cutoff}`, order: "occurred_at.desc", limit: "100",
  });
  return requestDatabase<AccessEvent[]>(`access_events?${params}`);
}

export function getDeviceEvents(id: string): Promise<AccessEvent[]> {
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const params = new URLSearchParams({
    select: EVENT_FIELDS, device_id: `eq.${id}`, occurred_at: `gte.${cutoff}`,
    order: "occurred_at.desc", limit: "30",
  });
  return requestDatabase<AccessEvent[]>(`access_events?${params}`);
}

// Only persist a bounded set of normal browser properties. Never accept an
// arbitrary fingerprint, request body, password, cookie or full referrer URL.
function cleanBrowserInfo(info: unknown): Partial<BrowserInfo> | null {
  if (!info || typeof info !== "object" || Array.isArray(info)) return null;
  const source = info as Record<string, unknown>;
  const cleaned: Record<string, string | number> = {};
  for (const key of ["screenWidth", "screenHeight", "viewportWidth", "viewportHeight", "touchPoints"] as const) {
    const value = source[key];
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 16384) cleaned[key] = value;
  }
  if (typeof source.pixelRatio === "number" && Number.isFinite(source.pixelRatio) &&
    source.pixelRatio > 0 && source.pixelRatio <= 16) cleaned.pixelRatio = source.pixelRatio;
  for (const key of ["timezone", "language", "platform"] as const) {
    const value = source[key];
    if (typeof value === "string" && value.length <= 80) cleaned[key] = value.replace(/[\u0000-\u001f\u007f]/g, " ");
  }
  if (source.colorScheme === "light" || source.colorScheme === "dark") cleaned.colorScheme = source.colorScheme;
  return Object.keys(cleaned).length ? cleaned : null;
}

function requestDetails(headers?: Headers, browserInfo?: unknown) {
  const read = (name: string, max: number) => headers?.get(name)?.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) || null;
  let origin: string | null = null;
  try {
    const referer = read("referer", 2048);
    if (referer) {
      const parsed = new URL(referer);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") origin = parsed.origin.slice(0, 255);
    }
  } catch { /* Unparseable referrers are not stored. */ }
  let city = read("x-vercel-ip-city", 100);
  if (city) { try { city = decodeURIComponent(city).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 100); }
    catch { /* Keep the raw city. */ } }
  const country = read("x-vercel-ip-country", 2)?.toUpperCase() || null;
  return {
    user_agent: read("user-agent", 512), accept_language: read("accept-language", 128),
    referrer_origin: origin, country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    region: read("x-vercel-ip-country-region", 100), city,
    geo_timezone: read("x-vercel-ip-timezone", 64), client_info: cleanBrowserInfo(browserInfo),
  };
}

export function recordEvent(kind: EventKind, outcome: string, ip: string, path: string,
  deviceId?: string, headers?: Headers, browserInfo?: unknown): Promise<void> {
  return rpc<void>("api_log_request", {
    p_kind: kind, p_outcome: outcome, p_ip: ip, p_path: path, p_device: deviceId || null,
    p_details: requestDetails(headers, browserInfo),
  });
}
