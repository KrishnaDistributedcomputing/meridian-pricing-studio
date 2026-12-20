# Meridian developer docs

These documents were drafted by Google Gemini (`gemini-3.8-flash`) from the source code in this repository, then spot-checked against the code. Treat them as a starting point: when code and docs disagree, the code wins, and please fix the doc in the same pull request.

| Document | What it covers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Route groups, `src/lib` module map, pricing data flow, persistence, background jobs, tenancy and RBAC |
| [DATA-MODEL.md](DATA-MODEL.md) | Tables by domain, relationships, how migrations run |
| [API.md](API.md) | HTTP endpoints, who can call them, what they do |
| [CONFIGURATION.md](CONFIGURATION.md) | Every environment variable the code reads |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Local setup, scripts, tests, sync jobs, deployment |
