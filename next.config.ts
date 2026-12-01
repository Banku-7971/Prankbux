import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Public avatar images are loaded by the browser; no remote image optimizer is needed.
};

export default nextConfig;
