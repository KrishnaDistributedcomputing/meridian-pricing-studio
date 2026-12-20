# Model Azure costs

Trace a request through a 3D Azure design, link your own estimate to each service, and compare purchasing options before you export a costing sheet.

## Try the guided demo

[Open the guided demo](/studio/calculator?demo=1) or sign in and choose **Cost modeling → Guided demo**. Use **Next step** to move through all seven steps without a workbook. The budget uses fictional Canadian dollar amounts. Keep them out of customer quotes.

1. **Connect a branch office** opens the **Hub and spoke** design. Follow **Site to app** from the on-premises site through the VPN gateway and firewall to the application VM.
2. **Inspect traffic in both directions** shows the **Return path**. Select **Azure Firewall** and look for deployment, data processing and public IP charges.
3. **Protect database access** shows **App to SQL**. Use **Boundaries** to see the virtual networks and subnets. The private endpoint sits in the data spoke. The database appears outside the virtual network.
4. **Follow a file request** traces **App to Blob**. Compare the endpoint charge with storage capacity and operations.
5. **Link costs to the design** gives you two lines to practice with. Select **Azure Firewall**. Link **Firewall deployment** and **Firewall data** one at a time. Check that the subtotal reaches CAD 1,230 per month.
6. **Price a successful outcome** lets you change the success rate and see how it affects cost per completed order.
7. **Decide whether to expand** asks you to approve, defer or reject private invoice storage. The practice decision stays in the demo.

Choose **Finish demo**. Before importing an estimate, open **Web application** to explore a browser request through the gateway to the application, its data services and monitoring. Select a traffic path to inspect both ends. The dashed amber path shows telemetry.

In **Hub and spoke**, choose **Orbit** or **Pan**, then drag or press the arrow keys. On a phone, pan across the diagram to see additional resources. Use **Pause flow** to stop movement and **Reset view** to restore the camera. You can also tab to a resource and press Enter.

The models illustrate design intent. Meridian does not deploy resources or verify security controls. Check actual routes, private DNS, identities and access rules in Azure. See Microsoft's [hub and spoke architecture](https://learn.microsoft.com/en-us/azure/architecture/networking/architecture/hub-spoke) and [private endpoint overview](https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-overview).

## Set currency, date and time formats

Open [Settings → Formats](/settings#formats). Choose currency codes or symbols, number separators and decimal places. Automatic precision follows the currency. For example, **USD 5,571.12** displays the original **5571.12034** rounded to cents. Use five decimals to see the exact amount. Unit prices may show extra decimals for small charges.

Choose the date format, a 12-hour or 24-hour clock and a time zone. Select **America/Toronto** to follow Eastern daylight saving changes, or use the device time zone. Check the live preview. Preferences apply immediately in this browser. **Reset to defaults** restores the original display settings.

These choices never convert currencies or change the source numbers. For a CAD quote, import a CAD estimate or choose CAD when requesting retail prices. Keep USD and CAD in separate comparisons.

## Load an estimate

Open [Cost modeling](/studio/calculator), select **Model → Design** and choose the source that matches your task.

| Source | When to use it | What sets the cost |
| --- | --- | --- |
| Calculator exports | Review a customer estimate | The uploaded or saved itemized workbook |
| Explore retail prices | Estimate a new design | Azure retail meters for the configuration you enter |

For **Calculator exports**, start with a pay-as-you-go (PAYG) estimate. Give each resource a unique name in [Azure Pricing Calculator](https://azure.microsoft.com/en-us/pricing/calculator/) and use **Export** to download Excel. Choose **Upload PAYG workbook** or **Use saved estimate** in Meridian. If prompted, confirm the currency printed in the export. This step does not convert amounts.

For **Explore retail prices**, add a service and choose its region, SKU, usage, licensing and quantity. Retail lookups stay separate from workbook amounts. Download your work before switching sources or leaving the tab.

## Link costs to the architecture

1. After loading the PAYG workbook, choose **Add all services**. You can also drag individual cards onto the design canvas. One copy repeats the entire exported line, including its original quantity.
2. Open **Hub and spoke** and select a billable resource. Under **Link a cost to**, use the **Link cost line** dropdown to assign a charge. For example, link VM compute and its managed OS disk to **App VM**.
3. Link shared peering and private DNS charges to **Hub VNet**. Link the private endpoint charges separately from SQL Database or Blob Storage. A zero subnet base fee can coexist with charges for services inside the subnet.
4. Review **Cost by service** and any unlinked lines. Use **Unlink** before moving a charge. The mapped subtotal includes only priced groups. Linking keeps the original estimate and reference network configuration intact.
5. Use **Purchase option** to compare available monthly equivalents in the diagram. Check the source shown above the model.

For a custom diagram, choose **Design canvas**. Use **Connect** on a service and choose its destination. Set the traffic source, entry service and logical zones under **Traffic source & security boundaries**. Open **3D view** to check the path. Add any billable network traffic explicitly.

## Compare costs and discounts

For workbook comparisons, export the same workload separately for each one-year or three-year reservation or savings plan you want to test. Load each file in its matching slot. Keep the resource names, regions, SKUs, quantities, licensing, usage and currency consistent. Verify the actual term and billing frequency in each source.

Keep **As exported** when prices already include the agreement discount. Otherwise select a customer or **Custom discount** and explicitly enable the extra discount for imported prices. Extend discounts to commitments only when the agreement allows it.

Choose **Compare costs** and select a purchasing option. Inspect **Cost mix** to see each service's share. For an upfront payment, the monthly equivalent spreads that payment across 12 or 36 months and adds the monthly charge. A 1,200 upfront payment over 12 months adds 100 per month to the comparison. Check the actual payment schedule separately.

## Estimate cost per outcome

Open **Outcomes** and check the full-scale PAYG cost. Before you load an estimate, the forecast uses the fictional hub budget. After you add services, it uses all priced canvas lines, including any outside your diagram. Resolve missing prices first. Choose a unit such as a completed order, then set monthly attempts, success rate and contribution per success before cloud costs. At 10,000 attempts and 90% success, the model expects 9,000 successful orders at full demand.

Enter the fixed cost share, starting demand, month of full demand and one-time setup cost. Both scenarios serve the same demand. The phased scenario scales only the variable cost. Switch between **Monthly** and **Cumulative**, then select a month. Compare year-one spend, cost per success, net contribution and break-even. Use your own adoption and value assumptions for a decision.

Select **Include this outcome model in Excel and proposed changes** to carry your assumptions into the next step. Choose **Return to model** to export, or **Propose a change** to use the projection in a review.

## Export the costing sheet

After comparing costs, choose **Create costing sheet** to open **Guide & export**. Review each service. Select **Download Excel** before closing the tab. Use **Configuration** to recreate the settings manually in Azure Pricing Calculator. Reconcile **Comparison** and **By service** against the original estimates.

Enter the confirmed monthly and upfront charges for each entire line in **Costing**. Enter zero only for a confirmed zero charge. Check support and other summary charges separately. Save Microsoft's own export in [Calculator estimates](/estimates) for version history.

## Request a change

Choose **Change requests** within the cost model to bring along the proposed costs. With complete prices and matching currencies, the form uses the full-scale net PAYG amount. Including an outcome model also brings in its one-time setup cost. Review the monthly figure carefully if your proposal uses a commitment or a phased rollout.

To start a separate review, open [Change requests](/studio/changes). In either case, choose a saved [what-if sheet](/sheets) as the baseline. A direct link follows the pattern `/studio/changes?sheetId=YOUR_SHEET_ID`. The sheet's access permissions still apply.

1. As an editor, choose **New change request**. Describe the proposal, expected outcome, impact, alternatives, stakeholders and contract implications. Flag scope or critical path effects. Use positive days for delays and negative days for an earlier finish.
2. Enter the proposed **full monthly and upfront costs** in the baseline currency. For example, an increase from 1,000 to 1,200 per month requires entering 1,200. Check the first-year variance, including the upfront payment. Choose **Submit request**. Share the sheet link with the owner separately. Submission sends no email.
3. The sheet owner opens the request, reviews the evidence, chooses approval, rejection or deferral, gives a reason and selects **Record decision**. People with sheet access can read the decision history. Approval leaves the baseline unchanged. Apply any authorized edits separately.

For review criteria, see [How to evaluate project change requests](https://support.microsoft.com/en-us/project/how-to-evaluate-project-change-requests) from Microsoft Support.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| A term is unavailable | Check the export slot, currency and unique line names. For retail comparisons, inspect each meter. Some charges remain PAYG. |
| The mapped subtotal looks low | Check unlinked lines and unpriced groups. Confirm that all intended workbook services are on the canvas. |
| A cost is higher than expected | Check for duplicate copies, repeated disk charges and mismatched quantities or billing periods. |
| A cost is lower than expected | Check whether the source already included the customer discount. Verify stale or missing retail rates before quoting. |
| Costing totals are blank | Complete both amount columns on every row, including confirmed zeroes. |
| Approval is unavailable | Check sheet ownership and resolve unpriced lines. If the saved baseline changed, refresh and submit a new request. |
