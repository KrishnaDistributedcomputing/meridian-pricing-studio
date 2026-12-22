# Architecture pricing verification

## Release candidate results

All 55 pages in the [isolated production build](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/actions/runs/50980027298/job/157385640554) passed using real Microsoft prices. The run checked 376 default charges across 55 default quotes and 55 alternate placements. The separate [default rate run](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/actions/runs/50976828762/job/157375236475) and [regional rate run](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/actions/runs/50978548660/job/157380815152) agreed with the browser totals. The runs use the same service definitions. The browser check separately recalculates the extended charges from the published quantities, rates and commitment terms.

The original production site timed out or returned incomplete quotes under load. The candidate requests one design at a time on detail pages, shares simultaneous lookups and avoids refetching every valid price during an ordinary retry. An explicit refresh still checks all prices. A partial Azure page cannot populate the regional availability cache.

## Scope and interpretation

These are public USD estimates observed during the December 2026 release checks. The [Azure Pricing Calculator documentation](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/pricing-calculator) identifies the [Azure Retail Prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices) as the source for unit prices. No customer subscriptions, negotiated price sheets or invoices were used. These tests do not establish parity with 55 independently configured Calculator workbooks. A real Calculator export remains the primary estimate in the billing workflow.

The dropdown count is the number of enabled primary choices at test time. The test checks the displayed options against service restrictions and coverage responses. It changes one primary region per design, retains any separate secondary location, and checks the URL, monthly and annual figures and itemized charges. Verify subscription access, zone support and available quota before deployment. Counts can change as services and prices change. The two included VPN connections in the landing zone add no extra connection charge.

## Guided costing and release checks

Start the [five-step demo](https://pricing.azuretools.wiki/demo#costing) or open the [shared AI gateway in North Central US](https://pricing.azuretools.wiki/demo?model=tenant-gateway&region=northcentralus#costing). Selecting a different architecture resets its input values. Each suggested change is the workload’s own operating scenario. Starting and edited quantities use the same locations. To save, continue to the quote editor, review the recalculated quote and sign in. Use a Calculator export for the primary billing estimate.

The [desktop and mobile check](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/actions/runs/50985997831/job/157405063452) ran the public gateway demo against real prices. A separate isolated run captured Microsoft’s public gateway rates, disabled outbound price calls and exercised the same regional comparison on a new production build. Both runs checked the CSV, region handoff and navigation back to Calculator import.

After installing dependencies and Chromium, use these commands to repeat the checks.

- `npm run test:browser` runs the offline suite, including failed quotes, retry, CSV comparison and editor handoff with fixtures.
- `npm run test:live:costing` uses the public site with Chromium at both widths. It never saves or shares an estimate.
- `npm run test:warm:demo` checks the AI gateway using only newly captured public rates in an isolated build.
- `npm run test:warm:architectures` requires complete preparation for all designs and verifies the isolated build with outbound pricing disabled.
- `npm run test:live:architectures` checks all public pages, region menus, totals and changes in Chromium.

Production builds can prepare public USD queries before deployment. This is best effort. Microsoft throttling can leave a partial set. Missing entries still use the regular price lookup. A release entry must match the exact query, currency and freshness window. The six-hour limit runs from retrieval, including any time spent building and deploying. Manual price reviews bypass this cache. If Microsoft cannot verify all required charges, keep the quote unavailable and retry later.

## Monthly quotes in USD

| Design | Default / second site | Lines | Default USD | Choices | Alternate | Alternate USD |
| --- | --- | ---: | ---: | ---: | --- | ---: |
| [three-tier](https://pricing.azuretools.wiki/architectures/three-tier) | canadacentral | 7 | 2063.16 | 57 | [northcentralus](https://pricing.azuretools.wiki/architectures/three-tier?region=northcentralus) | 1884.47 |
| [avd](https://pricing.azuretools.wiki/architectures/avd) | canadacentral | 4 | 3857.23 | 39 | [northcentralus](https://pricing.azuretools.wiki/architectures/avd?region=northcentralus) | 3659.98 |
| [ai](https://pricing.azuretools.wiki/architectures/ai) | eastus | 4 | 318.22 | 25 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai?region=northcentralus) | 318.22 |
| [backup-archive](https://pricing.azuretools.wiki/architectures/backup-archive) | eastus | 4 | 2928.00 | 42 | [northcentralus](https://pricing.azuretools.wiki/architectures/backup-archive?region=northcentralus) | 2778.00 |
| [private-app](https://pricing.azuretools.wiki/architectures/private-app) | canadacentral | 8 | 1612.52 | 57 | [northcentralus](https://pricing.azuretools.wiki/architectures/private-app?region=northcentralus) | 1569.61 |
| [landing-zone](https://pricing.azuretools.wiki/architectures/landing-zone) | eastus | 9 | 5515.45 | 42 | [northcentralus](https://pricing.azuretools.wiki/architectures/landing-zone?region=northcentralus) | 5651.15 |
| [ai-docs](https://pricing.azuretools.wiki/architectures/ai-docs) | eastus | 9 | 2261.80 | 22 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-docs?region=northcentralus) | 2261.80 |
| [iot-streaming](https://pricing.azuretools.wiki/architectures/iot-streaming) | eastus | 8 | 1178.70 | 50 | [northcentralus](https://pricing.azuretools.wiki/architectures/iot-streaming?region=northcentralus) | 1219.40 |
| [web-postgres](https://pricing.azuretools.wiki/architectures/web-postgres) | canadacentral | 4 | 699.21 | 53 | [northcentralus](https://pricing.azuretools.wiki/architectures/web-postgres?region=northcentralus) | 634.36 |
| [windows-migration](https://pricing.azuretools.wiki/architectures/windows-migration) | eastus | 7 | 3116.23 | 50 | [northcentralus](https://pricing.azuretools.wiki/architectures/windows-migration?region=northcentralus) | 3179.76 |
| [ai-copilot](https://pricing.azuretools.wiki/architectures/ai-copilot) | eastus | 12 | 3015.04 | 15 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-copilot?region=northcentralus) | 3108.38 |
| [data-platform](https://pricing.azuretools.wiki/architectures/data-platform) | canadacentral / canadaeast | 4 | 2586.66 | 48 | [northcentralus](https://pricing.azuretools.wiki/architectures/data-platform?region=northcentralus&secondaryRegion=canadaeast) | 2590.66 |
| [aks-prod](https://pricing.azuretools.wiki/architectures/aks-prod) | canadacentral | 5 | 3423.69 | 49 | [northcentralus](https://pricing.azuretools.wiki/architectures/aks-prod?region=northcentralus) | 3206.18 |
| [dev-test](https://pricing.azuretools.wiki/architectures/dev-test) | eastus | 6 | 1858.80 | 55 | [northcentralus](https://pricing.azuretools.wiki/architectures/dev-test?region=northcentralus) | 1865.70 |
| [ai-gpu-aks](https://pricing.azuretools.wiki/architectures/ai-gpu-aks) | eastus | 7 | 6446.81 | 25 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-gpu-aks?region=northcentralus) | 7563.61 |
| [sql-ag](https://pricing.azuretools.wiki/architectures/sql-ag) | canadacentral | 8 | 2320.01 | 41 | [eastus](https://pricing.azuretools.wiki/architectures/sql-ag?region=eastus) | 2216.74 |
| [serverless-api](https://pricing.azuretools.wiki/architectures/serverless-api) | eastus | 9 | 144.91 | 50 | [northcentralus](https://pricing.azuretools.wiki/architectures/serverless-api?region=northcentralus) | 149.51 |
| [canada-dr](https://pricing.azuretools.wiki/architectures/canada-dr) | canadacentral / canadaeast | 5 | 1778.33 | 58 | [northcentralus](https://pricing.azuretools.wiki/architectures/canada-dr?region=northcentralus&secondaryRegion=canadaeast) | 1649.77 |
| [ai-vision](https://pricing.azuretools.wiki/architectures/ai-vision) | eastus | 6 | 5428.26 | 25 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-vision?region=northcentralus) | 5855.72 |
| [ecommerce](https://pricing.azuretools.wiki/architectures/ecommerce) | eastus | 11 | 3909.81 | 45 | [northcentralus](https://pricing.azuretools.wiki/architectures/ecommerce?region=northcentralus) | 4006.07 |
| [aks](https://pricing.azuretools.wiki/architectures/aks) | canadacentral | 4 | 2372.93 | 53 | [northcentralus](https://pricing.azuretools.wiki/architectures/aks?region=northcentralus) | 2236.31 |
| [hpc-batch](https://pricing.azuretools.wiki/architectures/hpc-batch) | eastus | 5 | 5960.35 | 56 | [northcentralus](https://pricing.azuretools.wiki/architectures/hpc-batch?region=northcentralus) | 5206.53 |
| [ai-rag](https://pricing.azuretools.wiki/architectures/ai-rag) | canadacentral / eastus | 5 | 759.72 | 60 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-rag?region=northcentralus&secondaryRegion=eastus) | 729.20 |
| [redis-cache](https://pricing.azuretools.wiki/architectures/redis-cache) | canadacentral | 4 | 1216.70 | 57 | [northcentralus](https://pricing.azuretools.wiki/architectures/redis-cache?region=northcentralus) | 1138.38 |
| [web-active-active](https://pricing.azuretools.wiki/architectures/web-active-active) | eastus / westus3 | 14 | 3304.61 | 49 | [northcentralus](https://pricing.azuretools.wiki/architectures/web-active-active?region=northcentralus&secondaryRegion=westus3) | 3423.87 |
| [file-services](https://pricing.azuretools.wiki/architectures/file-services) | eastus | 5 | 1401.92 | 50 | [northcentralus](https://pricing.azuretools.wiki/architectures/file-services?region=northcentralus) | 1445.62 |
| [ai-agents](https://pricing.azuretools.wiki/architectures/ai-agents) | eastus | 11 | 3338.90 | 26 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-agents?region=northcentralus) | 3405.60 |
| [event-archive](https://pricing.azuretools.wiki/architectures/event-archive) | eastus | 5 | 936.90 | 62 | [northcentralus](https://pricing.azuretools.wiki/architectures/event-archive?region=northcentralus) | 957.60 |
| [sap-hana](https://pricing.azuretools.wiki/architectures/sap-hana) | eastus | 8 | 6345.85 | 51 | [northcentralus](https://pricing.azuretools.wiki/architectures/sap-hana?region=northcentralus) | 6389.55 |
| [branch-firewall](https://pricing.azuretools.wiki/architectures/branch-firewall) | eastus | 5 | 1627.10 | 55 | [northcentralus](https://pricing.azuretools.wiki/architectures/branch-firewall?region=northcentralus) | 1670.80 |
| [ai-ptu](https://pricing.azuretools.wiki/architectures/ai-ptu) | eastus | 5 | 41618.50 | 23 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-ptu?region=northcentralus) | 41754.20 |
| [blob-delivery](https://pricing.azuretools.wiki/architectures/blob-delivery) | eastus | 3 | 686.40 | 60 | [northcentralus](https://pricing.azuretools.wiki/architectures/blob-delivery?region=northcentralus) | 730.10 |
| [build-runners](https://pricing.azuretools.wiki/architectures/build-runners) | eastus | 3 | 167.78 | 62 | [northcentralus](https://pricing.azuretools.wiki/architectures/build-runners?region=northcentralus) | 174.68 |
| [ai-contact-center](https://pricing.azuretools.wiki/architectures/ai-contact-center) | eastus | 9 | 13994.40 | 16 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-contact-center?region=northcentralus) | 13994.40 |
| [enterprise-bom](https://pricing.azuretools.wiki/architectures/enterprise-bom) | canadacentral / eastasia | 29 | 19164.09 | 37 | [northcentralus](https://pricing.azuretools.wiki/architectures/enterprise-bom?region=northcentralus&secondaryRegion=eastasia) | 18556.99 |
| [ai-training](https://pricing.azuretools.wiki/architectures/ai-training) | eastus | 5 | 59977.68 | 23 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-training?region=northcentralus) | 71796.78 |
| [tenant-gateway](https://pricing.azuretools.wiki/architectures/tenant-gateway) | eastus | 5 | 895.02 | 26 | [northcentralus](https://pricing.azuretools.wiki/architectures/tenant-gateway?region=northcentralus) | 915.72 |
| [ai-mlops](https://pricing.azuretools.wiki/architectures/ai-mlops) | eastus | 7 | 1595.46 | 30 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-mlops?region=northcentralus) | 1629.96 |
| [ai-content](https://pricing.azuretools.wiki/architectures/ai-content) | eastus | 8 | 7669.80 | 15 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-content?region=northcentralus) | 7740.14 |
| [ai-search](https://pricing.azuretools.wiki/architectures/ai-search) | eastus | 9 | 4572.96 | 16 | [northcentralus](https://pricing.azuretools.wiki/architectures/ai-search?region=northcentralus) | 4774.44 |
| [expressroute](https://pricing.azuretools.wiki/architectures/expressroute) | eastus | 8 | 1036.16 | 38 | [westeurope](https://pricing.azuretools.wiki/architectures/expressroute?region=westeurope) | 1044.51 |
| [site-vpn](https://pricing.azuretools.wiki/architectures/site-vpn) | eastus | 8 | 658.83 | 61 | [northcentralus](https://pricing.azuretools.wiki/architectures/site-vpn?region=northcentralus) | 665.73 |
| [private-dns](https://pricing.azuretools.wiki/architectures/private-dns) | eastus | 10 | 429.20 | 62 | [northcentralus](https://pricing.azuretools.wiki/architectures/private-dns?region=northcentralus) | 436.10 |
| [secure-egress](https://pricing.azuretools.wiki/architectures/secure-egress) | eastus | 6 | 391.03 | 60 | [northcentralus](https://pricing.azuretools.wiki/architectures/secure-egress?region=northcentralus) | 397.93 |
| [bastion](https://pricing.azuretools.wiki/architectures/bastion) | eastus | 6 | 675.67 | 46 | [northcentralus](https://pricing.azuretools.wiki/architectures/bastion?region=northcentralus) | 682.57 |
| [container-apps](https://pricing.azuretools.wiki/architectures/container-apps) | eastus | 6 | 90.66 | 56 | [northcentralus](https://pricing.azuretools.wiki/architectures/container-apps?region=northcentralus) | 97.56 |
| [app-service-sql](https://pricing.azuretools.wiki/architectures/app-service-sql) | eastus | 4 | 336.49 | 62 | [northcentralus](https://pricing.azuretools.wiki/architectures/app-service-sql?region=northcentralus) | 393.03 |
| [queue-workers](https://pricing.azuretools.wiki/architectures/queue-workers) | eastus | 6 | 136.63 | 54 | [northcentralus](https://pricing.azuretools.wiki/architectures/queue-workers?region=northcentralus) | 148.13 |
| [sftp-ingestion](https://pricing.azuretools.wiki/architectures/sftp-ingestion) | eastus | 8 | 154.04 | 53 | [northcentralus](https://pricing.azuretools.wiki/architectures/sftp-ingestion?region=northcentralus) | 160.94 |
| [data-factory](https://pricing.azuretools.wiki/architectures/data-factory) | eastus | 5 | 183.00 | 60 | [northcentralus](https://pricing.azuretools.wiki/architectures/data-factory?region=northcentralus) | 189.90 |
| [sql-modernization](https://pricing.azuretools.wiki/architectures/sql-modernization) | eastus | 4 | 500.99 | 58 | [northcentralus](https://pricing.azuretools.wiki/architectures/sql-modernization?region=northcentralus) | 507.89 |
| [data-warehouse](https://pricing.azuretools.wiki/architectures/data-warehouse) | eastus | 5 | 276.00 | 42 | [northcentralus](https://pricing.azuretools.wiki/architectures/data-warehouse?region=northcentralus) | 282.90 |
| [central-monitoring](https://pricing.azuretools.wiki/architectures/central-monitoring) | eastus | 5 | 732.06 | 60 | [northcentralus](https://pricing.azuretools.wiki/architectures/central-monitoring?region=northcentralus) | 872.56 |
| [domain-services](https://pricing.azuretools.wiki/architectures/domain-services) | eastus | 4 | 1045.20 | 62 | [northcentralus](https://pricing.azuretools.wiki/architectures/domain-services?region=northcentralus) | 1065.90 |
| [vm-scale-set](https://pricing.azuretools.wiki/architectures/vm-scale-set) | eastus | 5 | 388.52 | 62 | [northcentralus](https://pricing.azuretools.wiki/architectures/vm-scale-set?region=northcentralus) | 404.62 |

## Repeat the checks

After installing dependencies and Playwright Chromium, use these commands individually to avoid unnecessary concurrent calls to Microsoft.

- `npm test` and `npm run test:browser` run the regular deterministic tests.
- `npm run test:staged:architectures` runs a disposable production server on loopback, uses the real retail service for the 55-page pass, then runs the existing browser scenarios.
- `npm run test:live:architectures` checks the public site in Chromium. It reads anonymous prices and selects an alternative without signing in or saving changes.
- `npm run test:live:retail` verifies a second placement per design and compares public default batches against an isolated price run. Review any difference in quantities, commitment, pricing date and region before accepting a new figure.

The checks fail on incomplete quotes. Retry after any Microsoft rate-limit window and keep partial runs separate from the complete result.
