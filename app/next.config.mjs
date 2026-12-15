import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // @kg/shared is TypeScript source in the monorepo.
  transpilePackages: ["@kg/shared"],
  // Hosted builds: the API routes read a few repo files at runtime. Anchor.toml
  // lets them find the repo root; the others are public data. No keys.
  outputFileTracingRoot: repo,
  outputFileTracingIncludes: {
    "/api/**/*": ["../Anchor.toml", "../deployments/devnet.json", "../study/results/**/*.json"],
  },
};
export default nextConfig;
