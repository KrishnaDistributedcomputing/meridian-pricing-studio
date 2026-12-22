# Ask Meridian and connect an MCP agent

## Use the portal

1. Sign in and open [Ask Meridian](https://pricing.azuretools.wiki/assistant). Choose a customer or **Personal draft**. From a design in the architecture library, the sidebar entry prefills a request. Review it before you run it.
2. Ask “Design ExpressRoute in East US with two circuits, RTO 120 minutes, RPO 15 minutes in USD.” Select **Run agent**. Resolve ambiguous choices and check template defaults. Only the structured fields control the price.
3. Review line items, coverage, the numbered design, readiness, implementation steps and rollback. Ask “What costs the most?” or “What's missing?” to inspect the result. Try “Use one circuit” to regenerate with new sizing.
4. Switch to **Enter manually** to edit individual fields or choose a comparison baseline. Download temporary drafts before leaving. If storage is enabled, review a package in Meridian before saving it privately.

The portal uses a domain-specific, rules-based planner. It matches requests to 55 designs and calls the signed-in `/api/assistant` tools. No external model receives the conversation. Templates fill unspecified inputs. Verify sizing and locations before relying on a result. To use your own model, connect an MCP client.

## Try a complete example

Open [the public gallery](https://pricing.azuretools.wiki/agents#examples). Choose a preset and select **Run sample plan** to see a fresh cost breakdown and the proposed steps. **Open in Ask Meridian** brings that preset into the portal for editing. Signing in preserves the preset ID. Review the request and choose **Run agent** when ready. Ask a follow-up and compare the revised scope with the original.

| Editable starting point | Change to try | Review |
| --- | --- | --- |
| [ExpressRoute](https://pricing.azuretools.wiki/assistant?example=expressroute) | Reduce two circuits to one. | Check carrier quotes and the loss of site diversity. |
| [Virtual desktop](https://pricing.azuretools.wiki/assistant?example=avd) | Change 20 hosts to 12. | Check available sessions and profile capacity at peak load. |
| [Serverless API](https://pricing.azuretools.wiki/assistant?example=serverless-api) | Change monthly calls from 5 million to 12 million. | Identify the meters that increase with requests. |
| [AKS](https://pricing.azuretools.wiki/assistant?example=aks-prod) | Increase the application pool from six to eight nodes. | Check disk counts, egress and upgrade capacity. |
| [Enterprise retrieval](https://pricing.azuretools.wiki/assistant?example=ai-rag) | Increase document storage from 4 TB to 6 TB. | Confirm whether inference in East US is acceptable for Canadian data. |
| [Canadian recovery](https://pricing.azuretools.wiki/assistant?example=canada-dr) | Increase standby capacity from two servers to four. | Test recovery in Canada East and failback to Canada Central. |

The [Windows extension](https://pricing.azuretools.wiki/agents#visual-studio) offers the same examples under **Tools → Meridian Azure Planner**. The [sample client](../extensions/visual-studio/examples/README.md) can also run them from a terminal without Visual Studio. From a source checkout, use Node 24 at the repository root to generate a local copy of the sample pack.

```shell
node extensions/visual-studio/package-examples.mjs
node staging/examples/run.mjs --list
node staging/examples/run.mjs canada-dr
```

The example catalog is generated from the portal presets during the Windows build. Pull requests run tests without publishing. A successful build on main can publish a versioned GitHub preview and SHA-256 checksum. Existing releases remain unchanged.

## Connect an agent for public pricing and design

Open [Connect an agent](https://pricing.azuretools.wiki/agents) for client configuration and a connection check. Use Streamable HTTP at `https://pricing.azuretools.wiki/mcp/public` without credentials. The test negotiates the protocol, lists tools and reads an ExpressRoute architecture. After the connection succeeds, select **Run sample plan** for two East US ExpressRoute circuits in USD. Inspect the priced subtotal, individual lines, excluded carrier quotes and proposed steps. This tests the portal connection. Also try a request in your own client. To add Meridian in Codex, run `codex mcp add meridian --url https://pricing.azuretools.wiki/mcp/public`.

| Public tool | Example arguments | Use |
|---|---|---|
| `architecture_search` | `{"query":"ExpressRoute"}` | Find design IDs and available regions. Follow nextCursor to paginate. |
| `architecture_get` | `{"architectureId":"expressroute"}` | Inspect components, assumptions, defaults and valid quantities. |
| `engine_inputs` | `{"engine":"fabric"}` | Get required inputs for services, AI, AVD or Fabric. |
| `rates_lookup` | `{"service":"Virtual Machines","sku":"Standard_D4s_v5","region":"eastus","currency":"USD"}` | Look for a public retail meter. An empty match needs investigation. |
| `estimate_calculate` | `{"engine":"architecture","architectureId":"expressroute","region":"eastus","currency":"USD","quantities":{"circuits":2}}` | Prepare a provisional estimate. Up to five lines per standalone services request. |
| `plan_workload` | `{"architectureId":"expressroute","region":"eastus","currency":"USD","quantities":{"circuits":2},"rtoMinutes":120,"rpoMinutes":15,"section":"summary"}` | Combine pricing with design, readiness and a proposed implementation plan. |

Use `section` to request `summary`, `estimate`, `design`, `plan`, `readiness` or `all` (default). Each call recalculates. Use one full response when all sections must share a price basis. Read defaults, coverage and warnings. Missing carrier quotes can block a full ExpressRoute budget. Preserve missing amounts in downstream tools.

Only use public workload details. Omit names, credentials, workbooks and private IDs. The public endpoint cannot access a workspace, persist drafts, grant approval or make Azure changes. Browser cookies confer no access. The endpoint rejects Authorization headers. It requires the standard portal rate-limit store. No private planning tables or OAuth settings are required. Send one JSON-RPC request per POST, up to 32 KiB. Limits per client are 100 requests per minute including up to 12 calls to rate, estimate and plan tools combined. On HTTP 429, respect Retry-After. Set `MERIDIAN_PUBLIC_MCP_DISABLED=true` to disable just this endpoint.

## Portal and private access

The authenticated `/mcp` endpoint is separate. A connection to the public endpoint grants no private access.

| Mode | Requirements | Expected result |
|---|---|---|
| Temporary portal | Existing signed-in member with estimate creation rights. Private planning tables or grants are missing. | Preview and download text before leaving. No review, private save or delegated tools. |
| Private portal | Install the planning module and runtime grants. | Prepare private review, open the review link, confirm the package and approve or reject. Save once and reopen from Activity & saved drafts. |
| Delegated client | Private storage plus an approved authorization server and explicit bindings. | Authorized subset of 18 tools. The same human reviews in Meridian. Only the requesting client can submit the approved T16 save. |

Planning is advisory. Never interpret a completed job or a private save as authority to deploy, buy capacity, order circuits or change a workbook. Build the customer baseline in Azure Pricing Calculator, then import a new export under Calculator estimates. Amounts from the retail engines are for planning. Missing rates, provider evidence or licence assumptions can suppress final totals. Unmatched rows require manual reconciliation.

## Enable private storage

1. Use the reviewed release on the isolated migration runner described in [Azure deployment](azure-deployment.md). Confirm a restorable backup, staging target and restricted application login. Run `npm ci` before injecting credentials. Run `node infra/azure/migrate.mjs "$POSTGRES_FQDN"` using the existing vault-backed procedure and clear the credentials. The release workflow for the web app has no database administrator password.
2. The runner applies `db/planning-migrations/20261222_agent_planning.sql` and the matching `infra/azure/runtime.sql`. Inspect all five tables as the restricted role. Expect reads and inserts on all, limited workflow updates on jobs, artifact expiry and review decisions, and cleanup deletes on jobs and artifacts. Do not grant table-wide updates or schema creation to the web app.
3. Reopen the page. A temporary draft banner indicates missing tables or grants. Existing previews must be regenerated to request review. Test a two-circuit ExpressRoute plan without quotes. Check for incomplete pricing and blocked readiness. Approve only the private save. Reopen version 1, verify the design and runbook, then confirm another user cannot retrieve it.
4. Before a production pilot, establish retention, deletion and backup policies for saved content, approval records and audit data. Uncommitted artifacts and jobs expire after 24 hours. A workspace-context read removes expired rows. Review windows last 30 minutes. A private planning estimate older than six hours requires regeneration for approval. Source permissions and stamps are checked again. Changing an underlying workbook can prevent opening an older derived document.

## Enable a delegated pilot

Leave `MERIDIAN_MCP_ENABLED` unset until staging passes. Use an HTTPS authorization server or broker that supports delegated authorization with PKCE, the resource indicator and [OAuth token introspection](https://www.rfc-editor.org/rfc/rfc7662.html). Configure the provider to issue only delegated user grants for this resource. The application does not issue tokens, provision an identity provider, or validate an arbitrary Entra token locally.

| Application setting | Value |
|---|---|
| `APP_ORIGIN` | Canonical HTTPS origin only, e.g. `https://pricing.azuretools.wiki`. The audience and resource are that origin plus `/mcp`. |
| `MCP_ISSUER` | Exact HTTPS issuer as returned in `iss`. |
| `MCP_INTROSPECTION_ENDPOINT` | Fixed HTTPS URL accepting form-encoded token introspection with client secret Basic authentication. No redirects. |
| `MCP_INTROSPECTION_CLIENT` and `MCP_INTROSPECTION_SECRET` | The server's introspection client and vault-managed secret. Never send these to the agent. |
| `MCP_BINDINGS` | JSON array with one unique mapping per subject and requesting client. Use existing member and workspace IDs. |
| `MERIDIAN_MCP_ENABLED` | Set to `true` only for a configured pilot. |
| `MERIDIAN_PLANNING_DISABLED` | Set to `true` to stop portal planning requests and remote calls together. |

Example read-only binding with placeholder identifiers

```json
[{"subject":"subject-from-issuer","clientId":"approved-client","userId":"member-id","workspaceId":"workspace-id","scopes":["workspace.read","catalog.read"]}]
```

Require an active token, numeric future `exp`, matching `iss`, `aud` containing the resource, bound `sub` and `client_id`, and a space-delimited `scope`. Honor `nbf`. The service rejects explicit client-credentials grants. Enforce user-only grant issuance at the provider even if it omits `grant_type`. Access intersects token grants, server bindings and application rights. Remove the binding to revoke delegated access. Test revocation before onboarding a second client.

## Test the integration

- Without configuration, POST `/mcp` returns 503 and GET `/.well-known/oauth-protected-resource/mcp` returns 404. With configuration, verify the advertised resource and issuer. Missing credentials must produce a 401 challenge. Reject an unexpected Origin, wrong audience, expired token and an unbound user.
- Use a compatible MCP host with a delegated bearer token and the HTTPS endpoint. Send one JSON-RPC POST at a time. The 2026-07-28 dialect uses `server/discover` with matching protocol, method, client metadata and tool-name headers. Older `initialize` clients support 2025-11-25, 2025-06-18 or 2025-03-26. Test the intended client directly before approval. JSON results are returned without a persistent stream.
- Call `tools/list`, `workspace_context`, `architecture_search` and `architecture_get` for `expressroute`. With the sample binding, only those three workspace and catalog tools should appear. A call to `revision_commit` must fail. The full [schema catalog](../src/lib/mcp/tools.json) and [scope map](../src/lib/mcp/contract.ts) describe the available operations.
- Add only approved scopes. Use exact returned references for estimate → comparison if needed → design → plan → readiness. T13 returns document sections by cursor. T07, T10 and T11 accept `defer: true` with `jobs.read`. T17 polling drives execution. A running job may finish underlying work after cancellation, but cannot commit.
- T14 requires one destination and an expected version (zero for a new record). Open only the returned portal path on the configured origin. The signed-in owner reviews and decides. Check T15. Only after approval send T16 with the same expected version and a fresh idempotency key. Reuse that key for an uncertain response. A stale review requires regeneration or another review.
- Run `npm run typecheck`, `npm test` and `npm run test:browser` with Chromium installed. The ordinary browser suite uses isolated data and offline pricing. Verify actual rate evidence and real identity-provider behavior separately.

## Stop or recover

Disable delegated access via `MERIDIAN_MCP_ENABLED=false` or remove an affected binding. For a full stop use `MERIDIAN_PLANNING_DISABLED=true` and restart the host. Keep the additive tables, restore the reviewed application release if needed and allow outstanding approvals to expire before resuming. Recheck access, data integrity and an idempotent save in staging. Do not restore or replay human decisions as a deployment authorization.
