# Meridian Azure Planner for Visual Studio

Open **Tools → Meridian Azure Planner** to create an Azure estimate, design and proposed deployment plan without leaving Visual Studio. The command is available without an open solution. This preview targets x64 Visual Studio 2022 version 17.14 and Visual Studio 2026 for Windows.

## Install

1. Download the **Meridian-VisualStudio** artifact from the [Windows build](https://github.com/KrishnaDistributedcomputing/meridian-pricing-studio/actions/workflows/visual-studio.yml) for the reviewed commit. Extract the ZIP. Compare the SHA-256 of `Meridian.vsix` with the build log using `Get-FileHash .\Meridian.vsix`.
2. Close Visual Studio, open the VSIX and choose the target installation in VSIX Installer. The preview is unsigned. Follow your organization's extension policy.
3. Restart Visual Studio and choose **Tools → Meridian Azure Planner**. To remove it, go to **Extensions → Manage Extensions → Installed**, select the extension and choose **Uninstall**. Close Visual Studio to finish.

## Review a plan

- Select a reference design, Azure region and currency. Region choices include restricted and preview locations. Check subscription access and SKU availability. The initial example uses East US and USD. ExpressRoute lets you select one or two circuits.
- Select **Generate plan**. Review the monthly line items, source identifiers, time, missing prices and template defaults. A subtotal excludes unpriced items. Carrier quotes and a second regional deployment need separate confirmation.
- Review the **Architecture**, **Deployment plan** and **Readiness** tabs. Check the owner, acceptance criteria, recovery dependencies and rollback for each phase. **View architecture** opens the public reference diagram. **Ask Meridian** opens a prefilled request in the signed-in portal for detailed changes.
- **Copy report** puts Markdown on the clipboard. The extension never writes to your solution. Validate the customer baseline in Azure Pricing Calculator and upload a fresh workbook to Meridian.

## Optional GitHub Copilot connection

Select **Copy MCP setup** and merge the `meridian` entry into the `servers` object in your solution's `.mcp.json`. Keep any existing servers. Review the server and tools before enabling them in Copilot. The planner runs independently of Copilot. See [Microsoft's Visual Studio MCP instructions](https://learn.microsoft.com/en-us/visualstudio/ide/mcp-servers) and [Meridian's connection check](https://pricing.azuretools.wiki/agents).

Try “Use Meridian to price two ExpressRoute circuits in East US in USD. Explain any exclusions, write the design and prepare a deployment plan with acceptance tests and rollback.”

## Privacy

The planner connects to `https://pricing.azuretools.wiki/mcp/public` over HTTPS to list public designs and request a plan. Only public design IDs, location, currency, circuit count, protocol fields and paging information are sent. It does not read project files, transmit code, attach sign-in credentials, save customer data, order capacity or provision resources. Portal links use your default browser. Configure any separate Copilot client according to your organization's data policy.

## Build and test

Use a Visual Studio 2022 17.14 Developer PowerShell with the Visual Studio extension development workload and .NET Framework 4.7.2 targeting pack. Run `.\build.ps1` in this directory. It builds `bin\Release\Meridian.vsix`, runs the offline HTTP contract tests and verifies the VSIX contents. Add `-Live` to test one public ExpressRoute circuit against the published server.

For IDE acceptance, open `Meridian.csproj` in Visual Studio and debug in the experimental instance. Check the Tools command with and without a solution, keyboard navigation, resizing and display scaling. Switch currencies and confirm the old report disappears. Test cancellation, unavailable rates and loss of connectivity. Check that copying a report or setup only changes the clipboard. Verify the two-circuit case shows two unpriced carrier charges and no complete total. Confirm uninstall removes the command.
