# Model Azure costs

Build a quote from an Azure workload, link an estimate to an animated design or review updated retail prices before saving.

## Customize and share a cost model

1. Open the [Azure cost models](/#cost-models) and select a workload. You can preview all 55 models without signing in. Check the regions, purchase terms and exclusions before changing quantities.
2. Under **Customize workload**, adjust the quantities. For example, change the number of session hosts in the [Azure Virtual Desktop model](/?model=avd#cost-models). Check the monthly change against the starting estimate. Profile storage and log ingestion have their own controls.
3. Check the unit rates and usage in **Monthly breakdown**. Review the monthly and annual totals and any upfront charges in USD. Meridian can reuse rates from Microsoft’s Azure Retail Prices API for up to six hours. Choose **Refresh prices** for a new lookup. If a rate is unavailable, retry before quoting.
4. Name the quote and select **Save quote**. Sign in if prompted. Meridian checks the rates again. If a cost changes, review the new amount before saving. Find the result under [What-if sheets](/sheets). Your organization’s sheet access rules apply. Saving alone creates no public link.
5. To give someone access, select **Share quote**, confirm **Create read-only link** and choose **Copy link**. Anyone with the link can view the sheet’s current amounts and download the line items, including later edits. The link expires after 90 days. Revoke it sooner from the sheet’s sharing controls.

The homepage diagram and [architecture library](/architectures) start with a Dec 20–21, 2026 snapshot of Azure retail prices in USD covering 376 lines across 55 designs. The interactive pages request current rates. If a price lookup fails, check the source label and retry before relying on the estimate. Markdown retains the dated snapshot.

### How do I estimate an ExpressRoute connection?

Open the [ExpressRoute connection diagram](/architectures/expressroute#expressroute-connection). Switch between the storage request, the response and the BGP exchange. Simulate a single link failure, then a peering site outage. Both links of the first circuit terminate at one site. To test losing that site, [compare two circuits](/architectures/expressroute#scenario), apply the proposal and run the simulation again.

- Select the VNet region for the gateway and storage. Ask your carrier for the peering location’s billing zone. Check [Standard circuit reach](https://learn.microsoft.com/en-us/azure/expressroute/expressroute-locations-providers) before pairing the two locations.
- Enter total monthly reads and writes across the links. Reads count toward ExpressRoute outbound traffic and Private Link ingress. Writes count toward Private Link egress. The second circuit adds a monthly fee while traffic and the shared regional gateway stay constant.
- Add [carrier fees](/architectures/expressroute#provider-costs) for each circuit. The combined CSV includes monthly service, one-time setup and the first-year total. The carrier fields stay in the current tab. Saving an Azure quote retains only the Microsoft charges.
- A second circuit protects against loss of a peering site only when provisioned at a different site with independent access paths. A second region, backup VPN, routers and DNS services require separate estimates.

### Which serverless profile should I use?

Open the [serverless API walkthrough](/architectures/serverless-api#serverless-guide). The featured diagram uses Growth so that all six components have billable usage after allowances. Starter remains available for lighter workloads. A line covered by an allowance contributes no additional charge. The model uses one HTTP invocation and 0.12 GB-seconds per call in East US. Each profile includes 5 GB of Hot LRS host blob capacity. Price transactions, any file share, downstream processing and regional recovery separately.

| Profile | Monthly calls | Monthly events | Throughput units | Cosmos DB RU/s | Data | Logs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Starter](/?model=serverless-api&profile=starter#cost-models) | 1 million | 1 million | 1 | 400 | 10 GB | 5 GB |
| [Growth](/?model=serverless-api&profile=growth#cost-models) | 10 million | 30 million | 1 | 800 | 25 GB | 15 GB |
| [High traffic](/?model=serverless-api&profile=high#cost-models) | 50 million | 500 million | 2 | 2,000 | 100 GB | 50 GB |

Choose the closest traffic profile and adjust the quantities. Check peak event counts and bytes per second, database request units and any shared free allowances. All three profiles use one region. Review security, storage, high availability and disaster recovery for the selected workload before setting service targets.

## Refresh Azure pricing

Open the latest version in [Calculator estimates](/estimates) and choose **Refresh Azure pricing**. Meridian compares the saved charges with current public rates from the [Azure Retail Prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices). Opening the preview leaves the estimate unchanged.

1. Check that you have edit access to an active, itemized estimate. A summary total alone cannot identify a billable Azure meter.
2. Compare the monthly, annual and upfront costs. Review the line details to see which rates Meridian could verify. An unmatched line keeps its saved amount, so the new total can contain a mix of current and earlier prices.
3. Close the preview to keep the estimate as it is, or save the updated prices as a new version. Go to **Versions** to compare the two and reopen the original file. The original Azure link stays with the source version.

For example, suppose a verified compute line drops from USD 100 to USD 90 per month. A second charge of USD 20 lacks the usage details needed for a match. The preview shows USD 120 before and USD 110 after. Only the compute line has a verified current rate.

### Which imported charges can Meridian verify?

Meridian can match supported configurations for these services when the region, quantity, purchase terms and usage are clear. Keep separate charges on separate lines.

| Service | Details to include in the export |
| --- | --- |
| Virtual Machines or App Service | One size, operating system, licence and monthly hours per instance |
| Managed Disks | Full-month disk SKU and redundancy |
| Blob Storage | Standard block blob tier, redundancy and GB stored per account for the month |
| Other PAYG meters | Meter ID, service, product name, meter name, SKU, billing unit, region, quantity and usage per resource |

A review checks up to 60 distinct Azure rate queries for an import. Repeated SKUs share a lookup. Unverified services, bundled charges and ambiguous configurations retain their earlier amounts. Upload a new itemized export to update those charges.

For [AI quotes saved directly in Meridian](ai-costs.md#how-do-i-save-an-ai-quote), a refresh uses the original model, region, workload and Batch assumptions. Meridian keeps the saved quote if any required token rate is unavailable.

### Can I refresh a negotiated estimate?

An editor with access to negotiated figures can preview public retail rates for comparison. Saving a retail refresh of a negotiated estimate is disabled.

To update agreement prices, sign in to the [Azure Pricing Calculator](https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/pricing-calculator), select the relevant agreement and export the new estimate. Upload it under **Versions**. Meridian keeps the negotiated figures separate from public retail prices.

### Does a refresh create a new what-if sheet?

No. In [What-if sheets](/sheets), **Refresh Azure pricing** previews the changes. Confirming updates the same sheet. To keep an independent baseline, clone the sheet first and refresh the copy.

## Share the calculator

Open [the calculator](/calculator) and select **Copy calculator link**. To share an example, choose **Architectures** and select **Copy design link**, or use **Copy demo link** in the guided demo. After signing in, the recipient opens the example in their own workspace. The link omits customer identifiers, private sheets, rates and workbook edits. To send actual sheet values, use the sheet’s separate sharing controls.

## Link an architecture to its costs

Open a design and start with **Full architecture**. The numbered blue path follows a request. A response can return to a caller before it makes another request. That repeat visit adds no second charge. Dashed lines identify supporting components. Green arrows show who requests access, which control applies and where it is enforced.

- Select **Data flow** to follow the handoffs and identify where the workload keeps durable records. In the serverless design, Azure Functions writes the record and pending event to Cosmos DB before publishing to Event Hubs.
- Select **Security flow** and open an access check for a test that should deny unauthorized access. Use **Audit trail** to identify the records needed to investigate it. **Governance** identifies owners and **HA and DR** covers the failure exercise, recovery order and extra costs.
- Select a priced component for its region, quantity, rate and monthly charge. A missing price needs a fresh lookup. A zero charge can reflect a free allowance at the modeled volume. The diagram describes a proposed design. It cannot confirm deployed security or availability settings.

### How do I check the estimate against an invoice?

Review **Scope and exclusions** before quoting. Confirm OS disk coverage for each VM and check SQL licensing, storage and backup charges. Price additional controls and recovery resources separately if absent from the bill. Use your actual benefit eligibility and contract terms.

Meridian models a full month as 730 hours. A savings plan commits an hourly amount throughout that month. Scheduling a VM for fewer hours reduces metered runtime charges such as Windows software. A one-year reservation paid upfront renews twice in a three-year projection at the modeled price. A three-year reservation is paid once.

Shared allowances use the matching meters in the estimate. Standard SSD transaction caps assume even use across the month. Hourly demand, other resources consuming allowances, tax and negotiated rates can change the invoice. Saved quotes keep their previous prices until you review and save a refresh.

### How do I work with the template library?

[Open the architecture library](/architectures) from the main navigation. Search by service, region or design. **Component dependencies** shows everything in the budget, including monitoring and management. **Traffic flow** follows a representative transaction from its source through the relevant services. Each step identifies the boundary and the work performed there. Select a service to inspect its charges. The monthly total still includes the whole design. Use **Pause flow** to stop the animation. Reduced motion is respected.

- The public library starts with a dated retail snapshot. A complete Azure retail quote replaces it when available. Choose **Edit budget** to change a monthly amount. The first edit holds the other rates steady until you **Reset amounts**. Use **Done editing** to return to formatted amounts, then **Tagged CSV** to keep your changes.
- Choose **Open workbook** for one itemized Azure Calculator PAYG export or a Meridian budget workbook, up to 15 MB. Check the currency and confirm. Files are read locally. Assign each PAYG line to one component and download **Assigned CSV** per design. The 3D hub uses independent assignments. Replacing or closing a workbook clears your local work.
- Switch to **Hub and spoke · 3D** to trace an on-premises connection and inspect security boundaries. **Web application · 3D** shows routing. The other examples compare illustrative purchase plans. **Compare retail estimates** uses the default design quantities independently of edits and uploaded files.
- **Sizing & security** opens the detailed public design. **Open template** opens the original template in the [signed-in calculator](/calculator/private-app). Local workbook data, edits and assignments stay in the library tab.

### Work in the signed-in calculator

1. **Explore a budget.** The calculator starts with the Dec 20, 2026 USD retail snapshot unless you load a workbook. Edit a charge to recalculate its component and the annual run rate. Totals use unrounded monthly charges and assume 12 identical months. Review upfront purchases, support, taxes, agreement discounts and excluded services separately.
2. **Review the decision.** Under **WAF & CAF**, compare cost by primary pillar or by adoption focus. The two breakdowns allocate the same lines. Keep them separate. The checks, thresholds and mappings are Meridian examples. They do not certify a workload.
3. **Create a priced sheet.** Open **Tags & pricing**, set the owner, environment and cost centre, and choose **Create priced sheet**. The sheet uses the template configuration with its own purchase assumptions and Azure price lookups. Workbook overrides and manual budget edits stay separate. Verify any reference prices, unpriced lines, licensing and regional availability before sharing.
4. **Trace a real estimate.** Open the sheet and select **View architecture**. The original template role keeps a charge attached to its component if you rename a line. Review additional lines shown outside the design. Per-line tags remain editable in the bill of materials. These tags apply in Meridian and exports only.
5. **Use an Azure export.** For a PAYG workbook, import through **Model** first and then select **Architectures**. Assign each original monthly charge to one component. Reassigning a line moves it between designs. Check the unassigned balance, then save **Assigned CSV** for each design. This view uses the original workbook charges independently of canvas copies, discounts and the 3D hub.

### Microsoft guidance

The [Well-Architected Framework](https://learn.microsoft.com/en-us/azure/well-architected/) guides workload decisions across reliability, security, cost optimization, operational excellence and performance efficiency. Use [CO:02](https://learn.microsoft.com/en-us/azure/well-architected/cost-optimization/cost-model) to assess ongoing spend, initial costs, scenarios and contingency. On an Application Gateway SKU, WAF means Web Application Firewall.

The [Cloud Adoption Framework](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/overview) covers strategy, planning, architecture, governance, security and management. Its adoption scenarios build on those foundations. Start with [landing zone responsibilities](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/ready/landing-zone/) and [cost allocation tags](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/ready/azure-best-practices/resource-tagging). Keep shared platform spend separate from individual workload charges until the team agrees on an allocation basis.

## Try the guided demo

[Open the guided demo](/calculator/demo) or sign in and choose **Cost modeling → Guided demo**. Use **Next step** to move through all seven steps without a workbook. The budget uses fictional Canadian dollar amounts. Keep them out of customer quotes.

1. **Connect a branch office** opens the **Hub and spoke** design. Follow **Site to app** from the on-premises site through the VPN gateway and firewall to the application VM.
2. **Inspect traffic in both directions** shows the **Return path**. Select **Azure Firewall** and look for deployment, data processing and public IP charges.
3. **Protect database access** shows **App to SQL**. Use **Boundaries** to see the virtual networks and subnets. The private endpoint sits in the data spoke. The database appears outside the virtual network.
4. **Follow a file request** traces **App to Blob**. Compare the endpoint charge with storage capacity and operations.
5. **Link costs to the design** gives you two lines to practice with. Select **Azure Firewall**. Link **Firewall deployment** and **Firewall data** one at a time. Check that the subtotal reaches CAD 1,230 per month.
6. **Price a successful outcome** lets you change the success rate and see how it affects cost per completed order.
7. **Decide whether to expand** asks you to approve, defer or reject private invoice storage. The practice decision stays in the demo.

Choose **Finish demo**. Before importing an estimate, open **Web application** to explore a browser request through the gateway to the application, its data services and monitoring. Select a traffic path to inspect both ends. The dashed amber path shows telemetry.

Select **Sample workloads** to follow the paths in a web app, AKS cluster, AI workload or analytics platform. **Optimize & share** compares purchasing models for the selected workload using illustrative USD amounts.

Moving dots show the direction of a connection. Their speed and spacing are illustrative. **Pause flow** freezes them, and **Play flow** resumes them. The same setting applies when you switch diagrams or demo steps. If your device requests reduced motion, diagrams start paused.

In **Hub and spoke**, choose **Orbit** or **Pan**, then drag or press the arrow keys. On a phone, pan across the diagram to see additional resources. Use **Pause flow** to stop movement and **Reset view** to restore the camera. You can also tab to a resource and press Enter.

The models illustrate design intent. Meridian does not deploy resources or verify security controls. Check actual routes, private DNS, identities and access rules in Azure. See Microsoft's [hub and spoke architecture](https://learn.microsoft.com/en-us/azure/architecture/networking/architecture/hub-spoke) and [private endpoint overview](https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-overview).

## Set currency, date and time formats

Open [Settings → Formats](/settings#formats). Choose currency codes or symbols, number separators and decimal places. Automatic precision follows the currency. For example, **USD 5,571.12** displays the original **5571.12034** rounded to cents. Use five decimals to see the exact amount. Unit prices may show extra decimals for small charges.

Sign in and choose a date format, a 12-hour or 24-hour clock and a time zone. If you previously saved formats on this browser, choose **Import browser formats** before making changes to transfer them to your profile. Only import them if they are yours.

Choose **America/Toronto** to see Eastern time on every device, including daylight saving changes. The first save uses your current device’s time zone unless you select a different one. **Follow each device** intentionally shows local time wherever you sign in. Dates without times keep their original calendar day.

Check the live preview and wait for **Saved to your profile**. The same account uses these formats across organizations, tabs and devices. Return to a tab or reload it to pick up a change from another device. **Reset to defaults** restores the standard formats and saves your current device’s zone to your profile. Other users keep their own preferences.

These choices never convert currencies or change the source numbers. For a CAD quote, import a CAD estimate or choose CAD when requesting retail prices. Keep USD and CAD in separate comparisons.

## Load an estimate

Open [Cost modeling](/calculator), select **Model → Design** and choose the source that matches your task.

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

### How do I add a VNet, subnet and connections?

1. Open **Design canvas**. Choose **Virtual network (VNet)**, enter its name, region and IPv4 range, then choose **Add VNet**.
2. Choose **+ Subnet** on the VNet. Check the suggested range or enter a range inside that VNet. Each subnet inherits its parent’s region. A dashed green line marks membership.
3. Choose **Link boxes**, select the source and then select the destination. Alternatively, choose **Connect** on a card and select the target. Use **Esc** to cancel. Remove a link with the named arrow below the canvas.
4. Drag a box by its heading or use the arrow keys. **Arrange** resets the layout. **Traffic source & security boundaries** identifies the entry service and logical security zones.

The network boxes describe your design. Price peering, gateways, private endpoints and data transfer separately. Drawing a connection changes neither the Azure deployment nor the bill.

### How do I save and reopen an editable design?

Select **Save** above the canvas. Enter a name and choose **Save canvas** for a private workspace copy, or **Download file** for a portable Meridian JSON file. Use **Open canvas** at the top of the calculator or **Open** on the canvas toolbar. Select a saved design or **Open file**. **Save as copy** keeps your previous version separate.

The design stores placements, network ranges, links and service sizing. Retail rates refresh on open. Reapply customer discounts and check the new price. For a workbook design, load the matching PAYG workbook before opening the design. Workbooks, customer terms and uploaded rates stay out of the design file. Use **Guide & export** for an Excel costing report with a Network diagram worksheet.

On a what-if sheet, **Diagram** uses arrows to show how service costs add up to each group subtotal. These arrows represent cost allocation.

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
| A shared model opens with its starting quantities | A public model URL opens the workload defaults. Use **Share quote** to send the saved quantities and costs. |
| A line kept its earlier price | Read the reason in the preview. Check the service, region, SKU, quantity, usage and purchase term in the source export. |
| Someone saved a newer version | Open the latest version and refresh again to review the new comparison. |
| A term is unavailable | Check the export slot, currency and unique line names. For retail comparisons, inspect each meter. Some charges remain PAYG. |
| The mapped subtotal looks low | Check unlinked lines and unpriced groups. Confirm that all intended workbook services are on the canvas. |
| A cost is higher than expected | Check for duplicate copies, repeated disk charges and mismatched quantities or billing periods. |
| A cost is lower than expected | Check whether the source already included the customer discount. Verify stale or missing retail rates before quoting. |
| Costing totals are blank | Complete both amount columns on every row, including confirmed zeroes. |
| Approval is unavailable | Check sheet ownership and resolve unpriced lines. If the saved baseline changed, refresh and submit a new request. |
