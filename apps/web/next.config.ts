import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Shared TypeScript logic (Velora Brain, Coach, Stock Check, Safety Net),
  // published as raw .ts in the monorepo's packages/core.
  transpilePackages: ["@income/core"],
};

export default nextConfig;
