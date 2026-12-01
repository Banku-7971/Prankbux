import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AccessForm from "@/components/AccessForm";
import { clientIp, siteSession } from "@/lib/server/access";
import { recordEvent } from "@/lib/server/access-db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Private access" };

export default async function SiteLoginPage() {
  let authenticated = false;
  try {
    authenticated = Boolean(await siteSession());
    if (!authenticated) {
      const requestHeaders = await headers();
      await recordEvent("site_open", "login_page", clientIp(requestHeaders), "/login", undefined, requestHeaders);
    }
  } catch {
    // A down access store must not render the protected dashboard. A public
    // login form may still appear; its POST handler will fail closed.
  }
  if (authenticated) redirect("/");
  return <AccessForm mode="site" />;
}
