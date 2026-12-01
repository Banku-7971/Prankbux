import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Studio from "@/components/Studio";
import { clientIp, siteSession } from "@/lib/server/access";
import { recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Robux | Dashboard" };

export default async function HomePage() {
  // Fail closed if the access database or the audit log is unavailable.
  const deviceId = await siteSession();
  await recordEvent("site_open", deviceId ? "allowed" : "locked", clientIp(await headers()), "/", deviceId || undefined);
  if (!deviceId) redirect("/login");
  return <Studio />;
}
