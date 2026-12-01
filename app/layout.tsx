import type { Metadata } from "next";
import "@fontsource-variable/montserrat";
import "./globals.css";
import "./studio.css";
import "./access.css";

export const metadata: Metadata = {
  title: "Private access",
  description: "Private, password-protected site.",
  robots: { index: false, follow: false, noarchive: true },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
