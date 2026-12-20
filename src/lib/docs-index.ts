/** The documents in docs/, in reading order, with how the documentation centre presents them. */
export const DOCS = [
  { slug: "overview", file: "overview.md", label: "Overview", group: "Get started", blurb: "How the app fits together: layers, tenancy and how a price flows through it.", hue: "#0078d4", icon: "◇" },
  { slug: "cost-modeling", file: "cost-modeling.md", label: "Model Azure costs", group: "Get started", blurb: "Customize and share a workload quote, link costs to an architecture and review pricing changes before saving.", hue: "#0078d4", icon: "◎" },
  { slug: "code-map", file: "code-map.md", label: "Code map", group: "Get started", blurb: "Every page, component and module, grouped by what it does.", hue: "#0078d4", icon: "▦" },
  { slug: "operations", file: "operations.md", label: "Build, deploy and run", group: "Get started", blurb: "Run it locally, deploy it, schedule its jobs and configure it.", hue: "#0078d4", icon: "▶" },
  { slug: "api-routes", file: "api-routes.md", label: "API routes", group: "Reference", blurb: "Every API route at a glance, public and signed in, and the scheduled jobs.", hue: "#8764b8", icon: "⇄" },
  { slug: "database", file: "database.md", label: "Database", group: "Reference", blurb: "Postgres and PGlite, migrations and every table at a glance.", hue: "#8764b8", icon: "▤" },
  { slug: "cost-engines", file: "cost-engines.md", label: "Cost engines", group: "Cost engines", blurb: "Each engine that produces a figure, and where its code lives.", hue: "#038387", icon: "∑" },
  { slug: "roi-engine", file: "roi-engine.md", label: "ROI engine", group: "Cost engines", blurb: "The return-on-investment method, its defaults and formulas.", hue: "#038387", icon: "↗" },
  { slug: "ai-costs", file: "ai-costs.md", label: "AI cost engine", group: "Cost engines", blurb: "Token-based pricing for Azure OpenAI and the practices built in.", hue: "#038387", icon: "✦" },
  { slug: "architecture", file: "ARCHITECTURE.md", label: "Architecture in depth", group: "Developer guides", blurb: "Route groups, the src/lib module map, pricing data flow, jobs, tenancy and roles.", hue: "#c239b3", icon: "◈" },
  { slug: "data-model", file: "DATA-MODEL.md", label: "Data model", group: "Developer guides", blurb: "Tables by domain, how they relate, and how migrations run.", hue: "#c239b3", icon: "⊞" },
  { slug: "api", file: "API.md", label: "API reference", group: "Developer guides", blurb: "Each HTTP endpoint: who can call it and what it does.", hue: "#c239b3", icon: "⌘" },
  { slug: "configuration", file: "CONFIGURATION.md", label: "Configuration", group: "Developer guides", blurb: "Every environment variable the code reads.", hue: "#c239b3", icon: "⚙" },
  { slug: "development", file: "DEVELOPMENT.md", label: "Development", group: "Developer guides", blurb: "Local setup, scripts, tests, sync jobs and deployment.", hue: "#c239b3", icon: "⌥" },
] as const;
