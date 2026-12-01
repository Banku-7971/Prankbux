import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AdminPanel from "@/components/AdminPanel";
import { adminSession, clientIp } from "@/lib/server/access";
import { getAccessConfig, getActiveDevices, getRecentEvents, recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Access control | Owner" };

export default async function AdminPage() {
  const session = await adminSession();
  if (session?.state === "setup") redirect("/admin/setup");
  if (session?.state !== "ready") {
    await recordEvent("admin_open", "locked", clientIp(await headers()), "/admin");
    redirect("/admin/login");
  }
  await recordEvent("admin_open", "allowed", clientIp(await headers()), "/admin");
  const config = await getAccessConfig();
  const [devices, events] = await Promise.all([getActiveDevices(config.site_version), getRecentEvents()]);
  return <AdminPanel configured={Boolean(config.site_password_hash)} maxDevices={config.max_devices}
    devices={devices} events={events} />;
}
