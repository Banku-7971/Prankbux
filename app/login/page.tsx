import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AccessCheck from "@/components/AccessCheck";
import AccessForm from "@/components/AccessForm";
import { clientIp, siteSession } from "@/lib/server/access";
import { recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Private access" };

export default async function SiteLoginPage() {
  let authenticated = false;
  let unavailable = false;
  try {
    authenticated = Boolean(await siteSession());
    if (!authenticated) {
      const requestHeaders = await headers();
      await recordEvent("site_open", "login_page", clientIp(requestHeaders), "/login", undefined, requestHeaders);
    }
  } catch {
    // An outage is not a logout: don't ask someone with a saved cookie for a
    // password merely because we couldn't verify that cookie right now.
    unavailable = true;
  }
  if (authenticated) redirect("/");
  if (unavailable) return <AccessCheck checking={false} retryHref="/login" />;
  return <AccessForm mode="site" />;
}
