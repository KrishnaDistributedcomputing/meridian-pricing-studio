# Try the six public planning examples

Visit [the example gallery](https://pricing.azuretools.wiki/agents#examples) or open **Tools → Meridian Azure Planner** in Visual Studio. Load a preset and check the assumptions before you request a plan. For a guided comparison, sign in to Ask Meridian and try the follow-up from `plans.json`.

| Design ID | Start with | Check before using the result |
| --- | --- | --- |
| expressroute | Two East US circuits, USD | Get a carrier quote for each circuit. Examine primary failure and return routing. |
| avd | 20 Canada Central hosts, 2,000 GB profiles, CAD | Confirm concurrency, licensing and FSLogix performance. |
| serverless-api | Five million monthly East US calls, USD | Test bursts, events per request and log retention. |
| aks-prod | Six West Europe application nodes, 2,000 GB outbound, EUR | Check system nodes, disk requirements and upgrade headroom. |
| ai-rag | Three Canada Central orchestration VMs, 4 TB of documents, CAD | The example includes East US. Confirm data residency before any cross-border processing. |
| canada-dr | Four primary servers and two standby servers, CAD | Test failover from Canada Central to Canada East. Measure the one-hour recovery and 15-minute data loss targets. |

## Command line

Use Node.js 22 or later. In the extracted ZIP, open a terminal in the examples folder. Listing reads only the local file. Other commands send the selected public sizing inputs to Meridian over HTTPS. Use sample quantities only.

```shell
node run.mjs --list
node run.mjs expressroute
node run.mjs canada-dr
node run.mjs --all
```

Run a single design to inspect individual SKUs, phases, assumptions and missing prices. The batch check prints summaries. The service allows up to 12 pricing requests per minute per client. If rate limited, wait a minute and try again.

## Connect an agent

For Visual Studio Copilot, merge the server entry from `visual-studio.mcp.json` into your solution's `.mcp.json`. Preserve existing settings. Review the tools before enabling them. In any compatible agent, try the prompt in `plans.json` or use its `name` and `arguments` as MCP `tools/call` parameters. The sample script requests a summary. For a detailed agent response use `section` set to `all` in a single tool call so all sections share the same rates.

A partial subtotal excludes missing items. Review SKUs and assumptions in [Azure Pricing Calculator](https://azure.microsoft.com/en-us/pricing/calculator/). Upload a fresh Excel export to [Calculator estimates](https://pricing.azuretools.wiki/estimates) for a new baseline. Public calls never provision infrastructure or save work.
