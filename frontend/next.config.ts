import type { NextConfig } from "next";
// The server-only config reader loads the root .env seam and provider secrets.

const nextConfig: NextConfig = {
  transpilePackages: ["paydrop-offchain"],
  webpack(config) {
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      net: false,
      tls: false,
    };
    return config;
  },
};
export default nextConfig;
