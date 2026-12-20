# ROI engine

Code: `src/lib/roi.ts` (engine), `src/components/roi-calculator.tsx` (screen). Tests: `src/lib/roi.test.ts`.
Shown on a sheet's *Budget & forecast* tab (choices saved in the sheet's plan as `finops.roi`) and on every calculator estimate.

## Method

It follows the usual shape of a cloud migration business case:

- **Two scenarios over the same period** (1, 3 and 5 years): *stay as you are* (full running cost, plus any hardware refresh that would come due) against *move to Azure* (Azure spend, the staff to run it, upfront reservations and the one-time move cost).
- **Overlap:** for the chosen months both estates are paid for while Azure ramps up evenly.
- **Hard savings and soft benefits are kept apart.** Soft benefits (productivity, revenue) count only at the chosen confidence.
- **Results:** net gain, ROI (net gain ÷ investment), payback month, net present value at the cost of capital, and the 5-year NPV if Azure costs 20% less or more.
- Both scenarios grow by the sheet's yearly growth rate, compounded monthly.

**Investment** = one-time move cost + upfront reservations + today's running cost during the overlap.

## Inputs

One figure is typed: what the workload costs a month today. Everything else is a dropdown with a default.

| Choice | Default | Effect |
| --- | --- | --- |
| Where it runs now | Own datacenter | Splits today's cost into hardware, datacenter, licences and staff |
| How you will move it | Rehost | Sets the typical one-time cost |
| One-time move cost | Typical figure | Can be overridden |
| Running both side by side | 3 months | Overlap and ramp length |
| Staff time saved | 20% | Share of today's staff cost not needed in Azure |
| Hardware refresh due | None | Own datacenter and colocation only; counted mid-year |
| Other benefits | None | 5%, 10% or 20% of today's cost |
| Count them at | 50% | Confidence for soft benefits |
| Cost of capital | 8% | Discount rate for NPV |

### Typical figures (working assumptions, replaceable)

| Hosting | Hardware | Datacenter | Licences | Staff |
| --- | --- | --- | --- | --- |
| Own datacenter | 40% | 15% | 20% | 25% |
| Colocation | 40% | 20% | 20% | 20% |
| Hosting provider | 65% | 0% | 15% | 20% |
| Another cloud | 65% | 0% | 15% | 20% |

| Approach | One-time cost as a share of a year of today's cost |
| --- | --- |
| Rehost | 15% |
| Replatform | 35% |
| Refactor | 75% |

A refresh defaults to about three years of the hardware share of today's cost.
These are starting points for a first pass, not published benchmarks; the screen says so.
