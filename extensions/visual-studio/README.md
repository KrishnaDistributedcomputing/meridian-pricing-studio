# Meridian Azure Planner for Visual Studio

Open **Tools → Meridian Azure Planner** to create an Azure estimate, design and proposed deployment plan without leaving Visual Studio. The command is available without an open solution. This preview targets x64 Visual Studio 2022 version 17.14 and Visual Studio 2026 for Windows.

## Install

1. Download [Meridian-VisualStudio-1.1.0.zip](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/releases/download/visual-studio-v1.1.0/Meridian-VisualStudio-1.1.0.zip) from [release 1.1.0](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/releases/tag/visual-studio-v1.1.0) and extract it. Run `Get-FileHash .\Meridian.vsix` and compare the SHA-256 with the [Windows build log](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/actions/workflows/visual-studio.yml) for that commit.
2. Close Visual Studio, open the VSIX and choose the target installation in VSIX Installer. The preview is unsigned. Follow your organization's extension policy.
3. Restart Visual Studio and choose **Tools → Meridian Azure Planner**. To remove it, go to **Extensions → Manage Extensions → Installed**, select the extension and choose **Uninstall**. Close Visual Studio to finish.

## Try a guided comparison

1. In **Try an example**, pick **ExpressRoute** and select **Load example**. The planner fills in East US, USD and two circuits. It clears the old report. Picking a name only previews the choice. Loading the inputs sends no request.
2. Review the sizing and recovery goals. Select **Generate plan** to request public pricing. In **Costs**, find the provider lines. A missing carrier quote makes the displayed amount a subtotal. Check **Readiness** for unresolved decisions.
3. Select **Copy report** and paste the Markdown into your notes. Set **Circuits** to **1**, then generate again. Compare Azure circuit, gateway and transfer lines. Obtain separate carrier quotes. Two circuits alone do not cover a second region or guarantee independent sites.
4. In **Architecture**, trace the primary and backup paths. In **Deployment plan**, identify who verifies routing, how to test failover and when to roll back. Meridian proposes the steps. Your operations team controls execution.

### Six examples in Visual Studio and the [portal](https://pricing.azuretools.wiki/agents)

| Design | Inputs | Recovery goals in minutes, RTO / RPO | Review task |
| --- | --- | --- | --- |
| ExpressRoute | East US, USD, 2 circuits | 120 / 15 | Compare with one circuit and check provider quotes. |
| Azure Virtual Desktop | Canada Central, CAD, 20 session hosts, 2,000 GB profiles | 240 / 30 | Try 12 hosts. Verify user concurrency, licensing and profile storage. |
| Serverless API | East US, USD, 5 million calls per month | 60 / 15 | Try 12 million. Check event volume, peak throughput and logging. |
| Production AKS | West Europe, EUR, 6 application nodes, 2,000 GB egress | 60 / 15 | Try 8 nodes. Separate the system pool, persistent volumes and upgrade capacity. |
| Enterprise RAG | Canada Central and East US, CAD, 3 orchestration VMs, 4 TB documents | 120 / 30 | Check the actual region of each storage, orchestration and inference line. |
| Warm standby | Canada Central and Canada East, CAD, 4 primary servers, 2 standby servers, 1,000 GB replication | 60 / 15 | Try 4 standby servers and review failover and failback tests. |

RTO is the target time to restore service. RPO is the maximum acceptable period of data loss. Verify both in a recovery exercise. Check the priced regions and any excluded recovery capacity before using an estimate.

The last input changes with the design. **Calls (M)** uses millions of monthly requests. Changing the size or currency keeps the displayed example assumptions. **Clear example** removes those assumptions and returns to manual sizing. Changing architecture or region also removes the recovery targets and extra example quantities. Review the visible controls before generating again. For more fields, choose **Ask Meridian** and confirm the values in the portal.

## Review a plan

- Select a reference design, Azure region and currency. Region choices include restricted and preview locations. Check subscription access and SKU availability. The initial example uses East US and USD. ExpressRoute lets you select one or two circuits.
- Select **Generate plan**. Review the monthly line items, source identifiers, time, missing prices and template defaults. A subtotal excludes unpriced items. Carrier quotes and a second regional deployment need separate confirmation.
- Review the **Architecture**, **Deployment plan** and **Readiness** tabs. Check the owner, acceptance criteria, recovery dependencies and rollback for each phase. **View architecture** opens the public reference diagram. **Ask Meridian** opens a prefilled request in the signed-in portal for detailed changes.
- **Copy report** puts Markdown on the clipboard. The extension never writes to your solution. Validate the customer baseline in Azure Pricing Calculator and upload a fresh workbook to Meridian.

## Optional GitHub Copilot connection

Select **Copy MCP setup** and merge the `meridian` entry into the `servers` object in your solution's `.mcp.json`. Keep any existing servers. Review the server and tools before enabling them in Copilot. The planner runs independently of Copilot. See [Microsoft's Visual Studio MCP instructions](https://learn.microsoft.com/en-us/visualstudio/ide/mcp-servers) and [Meridian's connection check](https://pricing.azuretools.wiki/agents).

Try “Use Meridian to price two ExpressRoute circuits in East US in USD. Explain any exclusions, write the design and prepare a deployment plan with acceptance tests and rollback.”

## Privacy

The planner connects to `https://pricing.azuretools.wiki/mcp/public` over HTTPS to list public designs and request a plan. Requests include public design IDs, region, currency, selected sizing, example recovery targets, protocol fields and paging information. It does not read project files, transmit code, attach sign-in credentials, save customer data, order capacity or provision resources. Portal links use your default browser. Configure any separate Copilot client according to your organization's data policy.

## Build and test

Use a Visual Studio 2022 17.14 Developer PowerShell with the Visual Studio extension development workload and .NET Framework 4.7.2 targeting pack. Run `.\build.ps1` in this directory. It builds `bin\Release\Meridian.vsix`, runs offline HTTP contract and WPF tests for all six examples and verifies the VSIX contents. Add `-Live` to test one public ExpressRoute circuit against the published server.

For IDE acceptance, open `Meridian.csproj` in Visual Studio and debug in the experimental instance. Check the Tools command with and without a solution, keyboard navigation, resizing and display scaling. Switch currencies and confirm the old report disappears. Test cancellation, unavailable rates and loss of connectivity. Check that copying a report or setup only changes the clipboard. Verify the two-circuit case shows two unpriced carrier charges and no complete total. Confirm uninstall removes the command.
