import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";
import "./studio.css";

export const metadata: Metadata = {
  title: "Robux Send — Unofficial Visual Demo",
  description: "An independent visual-only Robux send interface demo. No account, payment, or actual Robux transfer.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
