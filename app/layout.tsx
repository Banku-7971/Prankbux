import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";
import "./studio.css";

export const metadata: Metadata = {
  title: "PrankBux — Make a little surprise",
  description: "Make a playful, shareable Roblox-inspired gift reveal for a friend. No real Robux, just good laughs.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
