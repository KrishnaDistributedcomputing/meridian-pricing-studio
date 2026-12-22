# Meridian documentation

Also in the app at `/docs`, built from this folder. Start with the overview, then the code map.

| Document | What it covers |
| --- | --- |
| [Overview](overview.md) | How the app fits together: layers, tenancy, pricing data flow, testing |
| [Model Azure costs](cost-modeling.md) | Link services to a design and [review pricing changes before saving](cost-modeling.md#refresh-azure-pricing) |
| [Code map](code-map.md) | Every page, component and library module, grouped by what it does |
| [Build, deploy and run](operations.md) | Local setup, commands, Vercel and Azure deploys, scheduled jobs, configuration |
| [API routes](api-routes.md) | Every API route at a glance, and the scheduled jobs |
| [Database](database.md) | Postgres and PGlite, migrations, every table at a glance |
| [Cost engines](cost-engines.md) | Every engine that produces a figure, what it starts from and where its code lives |
| [ROI engine](roi-engine.md) | The return-on-investment method, inputs, typical defaults and formulas |
| [AI cost engine](ai-costs.md) | Token-based pricing for Azure OpenAI workloads, and the practices built in |

Meridian stores each Excel export as a snapshot. For current prices, export a new workbook from Azure Pricing Calculator with the correct agreement. Choose **Upload new version** in [Calculator estimates](/estimates) to compare costs before saving. See `/guide#refresh` and `/engines` in the app.

## Developer docs

These were drafted by Google Gemini (`gemini-3.8-flash`) from the source code, then spot-checked against the code. When code and docs disagree, the code wins, and please fix the doc in the same pull request.

| Document | What it covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Route groups, `src/lib` module map, pricing data flow, persistence, background jobs, tenancy and RBAC |
| [DATA-MODEL.md](DATA-MODEL.md) | Tables by domain, relationships, how migrations run |
| [API.md](API.md) | HTTP endpoints, who can call them, what they do |
| [CONFIGURATION.md](CONFIGURATION.md) | Every environment variable the code reads |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Local setup, scripts, tests, sync jobs, deployment |
