import type { NextConfig } from "next";
import { config } from "dotenv";
import { resolve } from "node:path";

// Reuse the root connection seam. Secrets remain server-only.
config({ path: resolve(process.cwd(), "../.env.local"), override: false });
config({ path: resolve(process.cwd(), "../.env"), override: false });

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
