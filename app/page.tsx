import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Studio from "@/components/Studio";
import VisitorDiagnostics from "@/components/VisitorDiagnostics";
import { clientIp, siteSession } from "@/lib/server/access";
import { recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Robux | Dashboard" };

export default async function HomePage() {
  // Fail closed if the access database or the audit log is unavailable.
  const deviceId = await siteSession();
  const requestHeaders = await headers();
  await recordEvent("site_open", deviceId ? "allowed" : "locked", clientIp(requestHeaders), "/", deviceId || undefined, requestHeaders);
  if (!deviceId) redirect("/login");
  return <><Studio /><VisitorDiagnostics /></>;
}
