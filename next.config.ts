import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Public avatar images are loaded by the browser; no remote image optimizer is needed.
  async headers() {
    const privateResponse = [{ key: "Cache-Control", value: "private, no-store, max-age=0" }];
    return [
      { source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      ] },
      { source: "/", headers: privateResponse },
      { source: "/login", headers: privateResponse },
      { source: "/admin/:path*", headers: privateResponse },
      { source: "/api/:path*", headers: privateResponse },
    ];
  },
};

export default nextConfig;
