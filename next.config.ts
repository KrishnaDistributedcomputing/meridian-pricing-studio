import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Azure App Service runs a self-contained server bundle (see infra/azure). Vercel builds are unchanged.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  serverExternalPackages: ["@electric-sql/pglite", "pg", "nodemailer"],
  poweredByHeader: false,
  async headers() {
    const vary = [{ key: "Vary", value: "Accept" }];
    return [
      { source: "/", headers: vary },
      { source: "/about", headers: vary },
      { source: "/contact", headers: vary },
      { source: "/privacy", headers: vary },
      { source: "/login", headers: vary },
      { source: "/index.md", headers: vary },
      { source: "/:path*", headers: vary },
    ];
  },
};

export default nextConfig;
