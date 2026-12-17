import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
