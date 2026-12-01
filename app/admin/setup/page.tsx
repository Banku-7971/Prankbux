import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AccessForm from "@/components/AccessForm";
import { adminSession, clientIp } from "@/lib/server/access";
import { recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Secure owner account" };

export default async function AdminSetupPage() {
  const session = await adminSession();
  if (session?.state === "ready") redirect("/admin");
  if (session?.state !== "setup") redirect("/admin/login");
  const requestHeaders = await headers();
  await recordEvent("admin_open", "setup", clientIp(requestHeaders), "/admin/setup", undefined, requestHeaders);
  return <AccessForm mode="setup" />;
}
