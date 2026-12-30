import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static files served by Cloudflare Workers; /api lives in worker/index.ts.
  output: 'export',
};

export default nextConfig;
