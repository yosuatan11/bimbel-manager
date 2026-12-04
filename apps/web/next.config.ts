import type { NextConfig } from "next";
import { config as loadEnv } from "dotenv";
loadEnv({ path: "../../.env" });
const config: NextConfig = {
  transpilePackages: ["@bimbel/db", "@bimbel/domain"],
  serverExternalPackages: ["pg", "@prisma/adapter-pg"],
  allowedDevOrigins: ["bimbel-agape.biz.id"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        source: "/p/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};
export default config;
