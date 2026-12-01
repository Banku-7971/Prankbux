import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AdminPanel from "@/components/AdminPanel";
import { adminSession, clientIp } from "@/lib/server/access";
import { getAccessConfig, getActiveDevices, getRecentEvents, getVisitorPasswords, recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Access control | Owner" };

export default async function AdminPage() {
  const session = await adminSession();
  const requestHeaders = await headers();
  if (session?.state === "setup") redirect("/admin/setup");
  if (session?.state !== "ready") {
    await recordEvent("admin_open", "locked", clientIp(requestHeaders), "/admin", undefined, requestHeaders);
    redirect("/admin/login");
  }
  await recordEvent("admin_open", "allowed", clientIp(requestHeaders), "/admin", undefined, requestHeaders);
  const config = await getAccessConfig();
  const [passwords, devices, events] = await Promise.all([
    getVisitorPasswords(), getActiveDevices(config.site_version), getRecentEvents(),
  ]);
  // The client gets only labels, limits and IDs. Password hashes stay server-side.
  return <AdminPanel passwords={passwords} maxDevices={config.max_devices}
    devices={devices} events={events} />;
}
