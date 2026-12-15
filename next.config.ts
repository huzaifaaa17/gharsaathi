import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image runs the self-contained `.next/standalone` server. Only the
  // Dockerfile turns this on (Vercel and local Windows builds don't need it).
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  experimental: {
    agentFeedback: true,
  },
  // Dev logs print Server Function arguments; ours include passwords, CNIC
  // numbers and addresses, so keep them out of the terminal.
  logging: {
    serverFunctions: false,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
