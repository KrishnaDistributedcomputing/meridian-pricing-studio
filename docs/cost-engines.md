# Cost engines

## Start with Azure Pricing Calculator

[Review a billing estimate](/demo#calculator) or [choose a cost engine](/engines). The complete [Azure Pricing Calculator](https://azure.microsoft.com/pricing/calculator/) Excel export is the primary source for a billing estimate. To include agreement pricing, sign in to Microsoft and select your billing account before exporting. Actual usage charges appear on your Azure invoice.

1. Choose **Export** in Microsoft’s calculator. Select one itemized .xlsx workbook up to 2 MB with monthly and upfront totals.
2. Select **Choose Excel export** in Meridian. Confirm the original currency if prompted. Check the service and support charges, then select **Use Calculator estimate**. Meridian adds no sample services, markups or retail rates.
3. To update costs, export the revised estimate from Microsoft and select **Compare new export**. Review the monthly and upfront changes in the same currency before applying. A rejected file leaves the active estimate unchanged.
4. **Download billing CSV** includes the service charges, currency and source. The workbook stays in the tab and is cleared on reload. Keep the CSV private. To keep a history in your workspace, open [Calculator estimates](/estimates). Choose **Upload new version** for an existing workbook and compare the changes before saving. Revisit the two exports under **Versions**.

## Try the interactive product demo

Select **Try retail example** to follow a ten-step support centre example. Microsoft retail rates cover Canada Central and East US GPT-5 mini. Licences, allowances, reserve and setup use sample assumptions. Check the oldest price date or select a dated snapshot during an outage.

The example has an optional USD pay-as-you-go comparison for application VMs and disks in Canada Central. Applying this partial export replaces only the application subtotal. It leaves AI, Fabric and desktops in the example. Remove the workbook before sharing a link. Shared examples reopen with current rates.

## Choosing values and comparing currencies

- Use a dropdown for a typical quantity or **Custom value** for your own usage. Read the example to check the unit and billing period. For instance, 8 hours on each of 22 workdays means 176 monthly hours.
- Choose **Preferred currency** in [Settings → Formats](/settings#formats). Guests can set a browser default in the home page footer. New estimates start in USD by default. Explicit selections, customer agreements, imported and saved amounts keep their currencies.
- Meridian requests Microsoft retail prices in the selected currency when supported. Use **Compare in** to view a second currency and download a comparison CSV alongside original amounts. This estimates a planning rate from East US D2s v5 Linux pay-as-you-go prices in the two currencies via USD. Prices may be cached for up to 24 hours. The comparison shows the oldest retrieval time and withholds the conversion if a rate is missing or stale. The original export remains unchanged.
- AVD settings links include sizing and custom allowances. Share them only with people who should see these assumptions. Opening one requests current rates. For a point-in-time record use the exported CSV.
- Fabric excludes unpriced Power BI Pro seats from partial estimates. Enter the seat price or confirm existing coverage before saving, sharing or exporting.
- In the calculator, choose a purchase option and select **Guide & export** to download a quote. A saved design retains quantities and topology. Review the purchase option again when reopening it. In quotes use **Save now** to confirm edits before leaving.

| Engine | Answers | Starts from | Code |
| --- | --- | --- | --- |
| Calculator estimates | What costs did we save? | Azure Pricing Calculator export and version history | `src/lib/estimates/` |
| [Refresh Azure pricing](cost-modeling.md#refresh-azure-pricing) | Which charges would change at current retail rates? | Eligible Meridian quotes or structured JSON estimates and the Azure Retail Prices API | `src/lib/estimates/`, `src/lib/sheets.ts` |
| Commitment planner | Pay as you go, reservation or savings plan for approved capacity? | Retail terms per VM size and region | `src/lib/commitment-plan.ts` |
| Budget and forecast | Month-by-month spend while workloads move | Sheet cost, migration waves, budget | `src/lib/finops/forecast.ts`, `src/lib/finops/plan.ts` |
| Growth over 1, 3 and 5 years | What today's monthly cost becomes as usage grows | Monthly and upfront cost | `src/lib/growth.ts` |
| Return on investment | Is moving the workload to Azure worth it? | Today's running cost against the Azure estimate | `src/lib/roi.ts` — see [roi-engine.md](roi-engine.md) |
| AI token costs | What an AI workload costs a month, by model | Retail token meters (Global Standard) | `src/lib/ai/cost.ts` — see [ai-costs.md](ai-costs.md) |
| Showback | Who each part of the cost is for | Sheet lines and tags, team splits | `src/lib/finops/showback.ts` |

## Model Azure costs

Choose **New estimate → Model Azure costs** or [open the guided demo](/calculator/demo). The hub and spoke example uses a fictional CAD budget. The web application example shows browser, data and monitoring paths. See the [cost modeling guide](cost-modeling.md) to link your own charges, explore outcomes and request changes to a saved quote.

### From estimate to costing sheet

1. In [Azure Pricing Calculator](https://azure.microsoft.com/en-us/pricing/calculator/), give each service a unique custom name. Configure the region, SKU, licensing and usage. Confirm the currency and agreement, select pay as you go (PAYG) and export the estimate to Excel.
2. Choose **Upload PAYG workbook** or **Use saved estimate** for a current itemized estimate. A draft upload uses the existing estimate preview parser. It does not create a saved estimate. The workbook determines the currency. Confirm it when prompted.
3. To compare a reservation or savings plan, export another copy of the same workload for each one-year or three-year option. Choose its matching slot. Check the actual term, billing frequency and description in each source. Meridian matches service, custom name, region and available structured fields, including SKU, quantity, usage and licensing. It cannot infer every setting from free text. Ambiguous matches and mixed currencies are rejected.
4. Choose **Add all services**, or drag selected cards into the canvas. One copy repeats the entire exported line, including its original quantity. Use **Connect** in the direction of traffic. Under **Traffic source & security boundaries**, choose the source, entry service and logical security zone for each service. Rotate the **3D view** to follow the path. Zones express design intent only. Verify actual network and access controls separately. Model any chargeable transfer or gateway explicitly.
5. Keep **As exported** when the price already includes customer terms. Choosing a customer or a custom percentage makes an extra discount available. Applying it to exported prices and extending it to commitments are separate opt-ins. Neither changes the saved customer.
6. Choose **Compare costs**. Select a scenario to inspect the monthly breakdown, cost mix and cumulative cost at constant usage. A commitment’s monthly equivalent equals its recurring monthly charge plus its upfront charge divided by 12 or 36. The projection spreads upfront costs across the term. Actual cash payments may differ. Only itemized services on the canvas count. Check support and summary charges separately. A missing comparison remains unavailable.
7. Choose **Create costing sheet**, follow the guide for each service and select **Download Excel** before leaving this tab. In **Configuration**, check the SKU, region, usage, sources and connections. Use **Comparison** and **By service** to reconcile assumptions. In **Costing**, enter confirmed monthly and upfront charges per entire line separately, including a zero for each confirmed zero. Totals stay blank until all charges are confirmed. Use **Calculator estimates** to save Microsoft's original export for version history.

### Optional retail exploration

**Explore retail prices** starts a separate draft. Switching sources clears the current design after confirmation. Configure retail services manually. The authenticated, same-origin `POST /api/calculator/quote` endpoint prices up to ten configurations per request through the existing Azure retail lookup and cache. Client requests exclude customer names, discount terms, notes and workbook content. Public estimates do not fill gaps in workbook comparisons.

Check the displayed assumptions. In retail comparisons, uncovered meters retain their PAYG charges. Missing service prices prevent full totals. Verify stale rates, currency, availability, quota, agreement eligibility and any omitted charges before quoting.

## Quote pricing, in order

1. Each line is matched to its retail meter in the chosen region.
2. Hourly meters × 730 hours a month × quantity; usage meters × monthly usage.
3. The pricing model is applied: pay as you go, 1- or 3-year reservation or savings plan, Spot or low priority.
4. Azure Hybrid Benefit and Dev/Test rates, where chosen.
5. The customer's agreement discount, then support.

Meridian caches routine retail lookups. On eligible quotes and structured JSON estimates, **Refresh Azure pricing** requests current prices for comparison. Check any charges that kept their saved values before you confirm. Excel exports retain their original prices.

## Choosing a region for an architecture

Start with the location of the application and the users it serves. Confirm data residency, access, available zones, capacity and quota. For a second site, check the transfer cost and failover requirements separately.

The [shared AI gateway](https://pricing.azuretools.wiki/architectures/tenant-gateway?region=northcentralus) needs both [API Management Standard v2](https://learn.microsoft.com/en-us/azure/api-management/api-management-region-availability) and [GPT-5 mini Global Standard](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability?pivots=standard). North Central US is a candidate for Midwest users. Canada East is a candidate for Canadian resources. Global Standard inference may run outside the chosen region. The gateway includes one unit for 730 hours. API operations and model tokens are different units.

The architecture and quote editor filter the published locations against the design’s regional meters. Open the filtered list to see missing services. Shared links keep their selection. Choose a suggested alternative to recalculate with the same quantities. A lookup failure leaves the documented choices available for retry. The complete quote verifies all charges, including optional controls. These retail checks do not alter a customer’s Azure Pricing Calculator export.

Review the published availability lists in `src/lib/cost-models/region-guide.ts` when a model, SKU or deployment option changes. The pricing endpoint accepts a published design ID and never accepts arbitrary Azure queries.

Run `npm run test:live` to check current Microsoft gateway prices in North Central US, East US and Canada East alongside the VM checks. The regular test suite uses deterministic fixtures and can run offline.
