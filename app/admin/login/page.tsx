import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AccessForm from "@/components/AccessForm";
import { adminSession, clientIp } from "@/lib/server/access";
import { recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Owner sign in" };

export default async function AdminLoginPage() {
  // Only the sign-in form is public. Never render panel data on this route.
  let state: "setup" | "ready" | null = null;
  try {
    state = (await adminSession())?.state || null;
    const requestHeaders = await headers();
    await recordEvent("admin_open", "login_page", clientIp(requestHeaders), "/admin/login", undefined, requestHeaders);
  } catch { /* If storage is down, mutations fail closed. */ }
  if (state === "ready") redirect("/admin");
  if (state === "setup") redirect("/admin/setup");
  return <AccessForm mode="admin" />;
}
