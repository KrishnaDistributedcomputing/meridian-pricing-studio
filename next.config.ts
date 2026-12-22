import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Azure App Service runs a self-contained server bundle (see infra/azure). Vercel builds are unchanged.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // Let Node load ExcelJS. Its ZIP reader optionally loads an S3 client only for remote buckets.
  serverExternalPackages: ["exceljs", "@electric-sql/pglite", "pg", "nodemailer"],
  outputFileTracingIncludes: {
    "/mcp/public": ["./.retail-cache/**/*"],
    "/api/assistant": ["./.retail-cache/**/*"],
    "/api/cost-models": ["./.retail-cache/**/*"],
    "/api/cost-models/**": ["./.retail-cache/**/*"],
  },
  poweredByHeader: false,
  async redirects() {
    return [
      { source: "/examples", destination: "/agents#examples", permanent: false },
      { source: "/visual-studio", destination: "/agents#visual-studio", permanent: false },
      { source: "/architectures/fabric", destination: "/fabric", permanent: false },
      { source: "/sheets/:path*", destination: "/estimates", permanent: false },
    ];
  },
  async headers() {
    const vary = [{ key: "Vary", value: "Accept" }];
    return [
      { source: "/", headers: vary },
      { source: "/agents", headers: vary },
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
