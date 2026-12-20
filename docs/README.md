# Meridian documentation

Start with the architecture, then the code map; the rest go deeper.

| Document | What it covers |
| --- | --- |
| [Architecture](architecture.md) | How the app fits together: layers, tenancy, pricing data flow, testing |
| [Code map](code-map.md) | Every page, component and library module, grouped by what it does |
| [API](api.md) | Every API route, public and signed in, and the scheduled jobs |
| [Database](database.md) | Postgres and PGlite, migrations, every table |
| [Build, deploy and run](operations.md) | Local setup, commands, Vercel and Azure deploys, scheduled jobs, configuration |
| [Cost engines](cost-engines.md) | Every engine that produces a figure, what it starts from and where its code lives |
| [ROI engine](roi-engine.md) | The return-on-investment method, inputs, typical defaults and formulas |
| [AI cost engine](ai-costs.md) | Token-based pricing for Azure OpenAI workloads, and the practices built in |

The Azure Pricing Calculator export is the official figure for any estimate. Every other engine starts from
Microsoft's public Retail Prices API to compare, plan and make the case. See `/guide#primary` and `/engines` in the app.
