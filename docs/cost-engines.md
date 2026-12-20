# Cost engines

Each engine answers one question. The in-app page is `/engines`.

| Engine | Answers | Starts from | Code |
| --- | --- | --- | --- |
| Calculator estimates | What will this cost, officially? | Azure Pricing Calculator export, stored as exported and versioned | `src/lib/estimates/` |
| What-if sheets | What would this design cost, and which option is cheaper? | Retail Prices API meters | `src/lib/pricing/engine.ts`, `src/lib/azure/resolve.ts` |
| Price watch | Have list prices moved since the sheet was priced? | Retail Prices API, today against the sheet | `src/lib/price-watch.ts` |
| Commitment planner | Pay as you go, reservation or savings plan for approved capacity? | Retail terms per VM size and region | `src/lib/commitment-plan.ts` |
| Budget and forecast | Month-by-month spend while workloads move | Sheet cost, migration waves, budget | `src/lib/finops/forecast.ts`, `src/lib/finops/plan.ts` |
| Growth over 1, 3 and 5 years | What today's monthly cost becomes as usage grows | Monthly and upfront cost | `src/lib/growth.ts` |
| Return on investment | Is moving the workload to Azure worth it? | Today's running cost against the Azure estimate | `src/lib/roi.ts` — see [roi-engine.md](roi-engine.md) |
| AI token costs | What an AI workload costs a month, by model | Retail token meters (Global Standard) | `src/lib/ai/cost.ts` — see [ai-costs.md](ai-costs.md) |
| Showback | Who each part of the cost is for | Sheet lines and tags, team splits | `src/lib/finops/showback.ts` |

## What-if sheet pricing, in order

1. Each line is matched to its retail meter in the chosen region.
2. Hourly meters × 730 hours a month × quantity; usage meters × monthly usage.
3. The pricing model is applied: pay as you go, 1- or 3-year reservation or savings plan, Spot or low priority.
4. Azure Hybrid Benefit and Dev/Test rates, where chosen.
5. The customer's agreement discount, then support.

Retail prices are cached for a day; a nightly job refreshes and prewarms the common ones.
