# Code map

Every module, grouped by what it does. Tests sit next to the code as `*.test.ts`.

## App shell and pages — `src/app`, `src/components`

| Area | Pages | Main components |
| --- | --- | --- |
| Public site | `(marketing)/`, `about`, `contact`, `privacy`, `reset-password`, `login`, `welcome`, `join/[token]`, `shared/[token]` | `landing`, `marketing-shell`, `public-chrome`, `auth-panel`, `auth-layout`, `join-panel`, `welcome-panel`, `reset-password`, `site-footer`, `json-ld` |
| Workspace shell | `(studio)/layout.tsx` | `shell` (sidebar, top bar), `org-switcher`, `more-menu`, `sign-in-gate`, `page-extras`, `page-activity` |
| Overview | `overview` | `overview-dashboard`, `lifecycle-flow`, `cost-snapshot` |
| Calculator estimates | `estimates`, `estimates/[id]` | `estimates-page`, `estimate-detail`, `estimate-lines`, `estimate-comments`, `upload-costing`, `line-mapper` |
| What-if sheets | `studio`, `sheets`, `s/[id]`, `s/[id]/quote` | `home`, `sheets-page`, `editor`, `editor/bom-table`, `editor/bom-row`, `editor/sheet-totals`, `editor/*-dialog`, `sheet-mail-dialog`, `sheet-price-dialog`, `configurators`, `finops-panels`, `cost-diagram`, `growth-projection`, `roi-calculator`, `quote`, `sheet-teams`, `tag-fields`, `architecture-demo` |
| Capacity | `capacity` | `capacity-page`, `vm-sku-select` |
| AI and engines | `(workspace)/ai`, `(workspace)/engines` | `ai-costs` |
| Reference | `catalog`, `guide`, `vm/[sku]`, `compare/[pair]` | `catalog`, `service-costing`, `vm-page`, `compare-page`, `shared-sizes` |
| People and settings | `customers`, `organization`, `teams`, `settings`, `feedback`, `audit`, `activity`, `admin` | `customers-page`, `organization-page`, `teams-page`, `settings`, `appearance-settings`, `feedback-page`, `admin-console`, `platform-orgs`, `pricing-context-admin`, `saved-prices-admin`, `credential-hints` |
| Shared UI | — | `ui` (Field, Dialog, Tip, Money…), `data-table` (sorting, paging, CSV), `charts`, `confirm-dialog`, `print-button`, `api` (fetch helper) |

`src/proxy.ts` decides which paths are public and serves Markdown to agents; `src/instrumentation*.ts` adjusts response headers.

## Domain — `src/lib`

### Pricing and Azure prices
| Module | Purpose |
| --- | --- |
| `pricing/types.ts` | Sheet document, lines, price books, plan and ROI types |
| `pricing/engine.ts` | Costs a sheet: tiers, pricing model, discounts, support |
| `azure/client.ts` | Retail Prices API client with cache and scheduled refresh |
| `azure/url.ts` | Builds and checks Retail Prices API URLs; OData escaping |
| `azure/resolve.ts` | Matches lines to meters; VMs, disks, AKS, Site Recovery; catalog prewarm |
| `azure/reservations.ts` | Which services publish reservations, and their terms |
| `azure/catalog.ts`, `catalog-rows.ts`, `service-match.ts` | Service catalog sweep, one row per meter, retired services |
| `azure/regions.ts`, `zones.json` | Regions and availability zones |
| `azure/vm-view.ts` | Price view for one VM size across regions and models |
| `vm/decode.ts`, `vm/specs.ts`, `vm/sku-regions.ts`, `vm/*.json` | VM size names decoded, specs, where each size is sold |
| `vm-capacity.ts` | Capacity design advice for VM lines |
| `disks.ts`, `describe.ts`, `discover.ts` | Disk series, line descriptions, site-wide discovery |
| `catalog-labels.ts` | Meter labels and rate layout |
| `pricing-context/*` | Per-service cost models and written guides, in their own database (`PRICING_DATABASE_URL`) |
| `retail-limit.ts`, `rate-limit-sql.ts` | Rate limits for price lookups and sign-in |

### Engines
| Module | Purpose |
| --- | --- |
| `finops/forecast.ts`, `finops/plan.ts` | Monthly forecast with waves, growth, budget; plan sanitising |
| `finops/showback.ts` | Cost by customer, unit, environment, team |
| `finops/optimize.ts`, `finops/readiness.ts`, `finops/governance-kit.ts` | Savings in Microsoft's order, FinOps lifecycle checks, Bicep guardrails |
| `growth.ts` | 1, 3 and 5-year growth |
| `roi.ts` | Return on investment — [roi-engine.md](roi-engine.md) |
| `ai/cost.ts` | AI token costs — [ai-costs.md](ai-costs.md) |
| `commitment-plan.ts` | Cheapest commitment per approved VM size |
| `price-watch.ts` | List-price changes since a sheet was priced |

### Estimates, sheets and work
| Module | Purpose |
| --- | --- |
| `estimates/parser.ts`, `ooxml.ts`, `money.ts` | Read the Azure calculator export (xlsx) and its amounts |
| `estimates/store.ts`, `app-db.ts`, `url-validator.ts`, `line-display.ts`, `audit-labels.ts` | Store versions, grants, comments, audit |
| `sheets.ts`, `export-bom.ts`, `templates.ts`, `template-categories.ts`, `demo/architectures.ts` | What-if sheets, CSV export, sample architectures |
| `capacity.ts`, `capacity-core.ts` | Capacity requests, quotas and approvals |
| `customers.ts`, `customer-terms.ts` | Central customer records and their terms on a sheet |
| `teams.ts` | Teams and shared work |
| `feedback.ts`, `feedback-core.ts` | Feedback and triage |
| `activity.ts`, `activity-core.ts` | Page audit trail |
| `weekly-report.ts`, `weekly-report-core.ts`, `email.ts` | Monday report and email |

### Accounts and organizations
| Module | Purpose |
| --- | --- |
| `auth.ts`, `password.ts`, `admin-login.ts` | Sessions, password hashing, the admin secret |
| `oauth.ts`, `oauth-flow.ts` | Google and Microsoft sign-in |
| `signup.ts`, `invite-link.ts`, `account-policy.ts` | Sign-up, invites, name rules |
| `tenant.ts`, `orgs.ts`, `org-terms.ts` | Tenancy and organization kind |
| `rbac.ts`, `rbac-catalog.ts` | Roles and permissions |
| `session-client.ts`, `recent.ts`, `nav.ts` | Browser session, recent work, navigation |

### Site, content and helpers
| Module | Purpose |
| --- | --- |
| `agent/site.ts`, `agent/negotiate.ts`, `agent/copy.ts` | Site metadata, agent and Markdown responses, page copy |
| `learn-links.ts` | Microsoft Learn links in one place |
| `azure-news.ts`, `news-feed.ts` | Azure updates feed |
| `reference.ts`, `reference-core.ts`, `reference-client.ts` | Reference data from the database |
| `db.ts` | `sql()` and transactions on pg or PGlite |
| `format.ts`, `safe-next.ts`, `origin.ts`, `appearance.ts`, `release.ts` | Money formatting, safe redirects, link origin, appearance, version |
