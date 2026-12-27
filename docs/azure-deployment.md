# Restricted Azure deployment

This runbook covers the dedicated Meridian PostgreSQL Flexible Server and Linux App Service in [main.bicep](../infra/azure/main.bicep). It assumes one Meridian database for application and pricing data. An installation with a shared database, an independent pricing database, alternate login, custom DNS or user-assigned identities needs its own reviewed deployment plan. The template manages the site's identity and settings. Back up custom settings before reapplying it.

**A web package deployment alone leaves the existing Azure firewall, identity and application settings unchanged.** Use an isolated staging deployment to verify the cutover before touching production. Run CLI commands in a trusted terminal without tracing or debug output. Keep credentials, SQL text with values, account identifiers, connection URLs and CLI output out of tickets and build artifacts.

## New environment

1. Sign in with Azure CLI. Verify the subscription, resource group and locations. Prepare a dedicated deployment runner with a stable public IPv4 address, Bicep, Node.js 22 and zip. Use a separate secret store to inject `MERIDIAN_DB_ADMIN_PASSWORD` and `MERIDIAN_DB_RUNTIME_PASSWORD` into this job only. Choose distinct generated secrets that meet server password policy, with at least 24 characters for runtime. Retain the same pair on subsequent runs. The script passes secure ARM parameters using a temporary file restricted to the current user. Use a private ephemeral workspace.
2. Review the target [App Service outbound addresses](https://learn.microsoft.com/azure/app-service/overview-inbound-outbound-ips). With a new app, run the command below with only the approved runner address first. Provisioning creates billable resources and pauses before code deployment if any app address is missing. Inspect the app's `outboundIpAddresses` in Azure. Approve the complete list, then repeat with one `--postgres-ip` per approved application and runner address. Include any explicitly approved backup client. No network access is granted by default. The firewall provides IP-level reachability, not identity. App Service egress addresses may be shared.
3. Verify `/api/health`, sign-in, a private quote, feedback, refresh and the scheduled jobs. Confirm the site's `DATABASE_URL` names only `meridian_runtime`, uses `sslmode=verify-full`, and `MERIDIAN_SCHEMA_MODE` is `external`. Check that no app setting contains administrator or migration credentials. Retrieve the initial Meridian sign-in secret from the site's protected configuration.
4. Retire temporary runner rules after the job through the approved infrastructure process. Azure incremental deployments do **not** remove old firewall rules. Compare actual address pairs against the intended list after each rollout. Provisioning stops on extra or missing rules. Recheck egress before changing plan tiers, region, networking or slots. Update approved rules before moving traffic.

```bash
az login
infra/azure/provision.sh --location canadaeast --db-location canadacentral \
  --postgres-ip "$RUNNER_IPV4" --postgres-ip "$APP_IPV4_1" --postgres-ip "$APP_IPV4_2"
```

The default plan is B1 with a Burstable B1ms database. Include separate staging, backup storage, cross-region traffic and any reserved egress or private network resources in the budget. Scale and address changes can require a maintenance window. Dedicated NAT or private endpoints with private DNS and VNet integration require an adapted network template and may incur ongoing costs.

## Database boundary and release sequence

The isolated runner connects as the schema owner through verified TLS. It applies both ordered migration sets, reconciles [the explicit access policy](../infra/azure/runtime.sql), sets the runtime credential and reconnects as the application login to verify reads. The login cannot inherit elevated memberships, create roles or databases, create objects, write migration history or set the refresh sequence. The policy removes schema creation and temporary-object rights inherited from PUBLIC **for this dedicated database**. It resets grants to the dedicated application role. Review any other users before applying it.

| Runtime operations | Access |
| --- | --- |
| Migration readiness and reference snapshots | SELECT only. Reference imports run separately as maintenance jobs. |
| User, team, estimate and sheet changes | Table-specific reads and writes, with deletes only for removable resources and expired receipts |
| Feedback, refresh state, catalog and rate limits | Reads, inserts and updates for workflow state. USAGE on the refresh run ID sequence. |
| Event and audit records | Event insertion and reads, with only audit actor references reassignable during user removal |
| Pricing context | Build, meter, service and guide updates with cleanup of retired builds |

New objects receive no application grant automatically. Classify new tables and sequences in `runtime.sql` alongside the migration. Apply it on every release from the exact reviewed revision. The default test checks the inventory. Before deploying code with pending migrations, run the following in a clean checkout on the authorized runner. Install dependencies before injecting credentials. Use additive schema changes compatible with the preceding version.

```bash
npm ci
# Inject both credentials from the deployment vault, then run on the approved path.
node infra/azure/migrate.mjs "$POSTGRES_FQDN"
unset MERIDIAN_DB_ADMIN_PASSWORD MERIDIAN_DB_RUNTIME_PASSWORD
```

Apply migrations before promoting a release to main. The Azure workflow publishes code only. It never receives a database secret. External-mode startup reads the migration ledgers and stops on pending migrations. Leave `DATABASE_URL_UNPOOLED` and `PRICING_DATABASE_URL` out of this web app. The Azure package has no compatibility path. A site still using an administrator URL or startup migrations will fail readiness. The release probe accepts only a successful response from the packaged Git revision and its restricted database session. Other hosting targets have independent build and migration configuration.

## Isolated staging and promotion

Use a separate empty resource group, app plan, server, secrets and single-tenant application registration for staging. Verify the target subscription and record only resources created during this exercise. Never repurpose a second server based on its name. Use synthetic data. Run a reviewed clean Git checkout at the candidate SHA on a trusted runner. For a first run provide only the runner IP, then rerun with all confirmed app egress addresses as described above.

```bash
infra/azure/provision.sh --staging --name meridian-staging --resource-group rg-meridian-staging \
  --location canadaeast --db-location canadacentral --postgres-ip "$RUNNER_IPV4" \
  --postgres-ip "$APP_IPV4_1" --postgres-ip "$APP_IPV4_2"
```

Run the full inventory check on the operator host before release and again after removing temporary rules. Set TARGET to azure-staging or azure, SITE_GROUP, SITE_NAME, SITE_URL to the default HTTPS site URL, and POSTGRES_EGRESS to the approved comma-separated address list. Run `node infra/azure/release-check.mjs`. This requires app configuration and database resource read access. Never enable debug logging. CI uses only the site-scoped check. It cannot inspect the sibling PostgreSQL server. Confirm that the actual app uses the intended database through a local masked check before editing any existing server.

Record successful startup, synthetic reads and writes, blocked privileged operations, background refresh, backup recovery, approved identity login and rejected branch and tag checks before production approval. Stop if any result is missing. For temporary staging, remove its access first, then remove only newly created resources, the dedicated registration, grants and GitHub staging settings. Check for unrelated resources before removing an empty group and verify removal. Keep protected production settings separate.

## Existing installations, recovery and rotation

1. Inventory the active firewall and egress paths, current roles and grants, custom app settings, previous package and dependencies. Verify managed backup retention and perform a point-in-time restore to a separate staging server. Validate that the restored database and backup or export client work. Retain encrypted recovery material in the vault.
2. Add exact app, runner and required backup addresses alongside existing rules. Check migration connectivity from the runner. Run the isolated migration script against staging, keeping the administrator credential outside the app. Verify the grants, then set the staging site's `DATABASE_URL` to the restricted URL with a percent-encoded password, `sslmode=verify-full` and `MERIDIAN_SCHEMA_MODE=external` together. Remove privileged URLs and secrets. Restart the current package and verify normal reads and writes, price refresh and report jobs.
3. Existing broad rules can mask a missing IP. Test with only the restricted rules on staging, including the backup and recovery path. Confirm an unapproved test source is denied. After the equivalent connectivity checks on production, remove the old [Azure-services exception](https://learn.microsoft.com/azure/postgresql/security/security-firewall-rules) and other obsolete rules under change control. Recheck startup, reads, writes and backups. Keep only redacted pass/fail results, timestamps and release identifiers.
4. For recovery, restore the last verified individual egress addresses and the previous compatible package with the isolated startup path. Keep the additive schema and restricted login. For incompatible schema changes use the tested restore procedure on a separate server, verify it and switch traffic under change control. Record and reconcile writes since the restore point. Avoid restoring broad trust.
5. Rotate the administrator credential in the server and deployment vault after removing all old app copies. For runtime rotation use a maintenance window, update the vault, run the isolated migration step with the new runtime password, and update the app's restricted URL immediately. Recycle connections and verify access. If needed, restore the previous runtime secret in the vault, rerun and restore the corresponding URL. Never place the administrator URL back into the app. Review historical app configuration snapshots and remove old privileged access paths.

## GitHub deployment federation

Use a dedicated Entra app for this repository. Configure each GitHub environment, **azure** for production and **azure-staging** for staging, to allow only the **main** branch under selected deployment branches and tags. Keep tags out of the rule. Protect main and require independent approval for staging and production as appropriate. Verify the [repository OIDC subject format](https://docs.github.com/actions/reference/security/oidc) and the repository selected by GitHub CLI. The setup checks the environment policy, the standard repository/context template and the name-based or immutable ID format. If GitHub omits the format flag, supply the verified `--oidc-subject names` or `--oidc-subject ids` explicitly. Never log a raw token.

Use the repository KrishnaDistributedcomputing/meridian-pricing-studio. Set the environment variable `MERIDIAN_POSTGRES_EGRESS` in GitHub environment settings to the reviewed comma-separated address list **after** confirming the actual firewall. Do not set it or `MERIDIAN_RESOURCE_GROUP` at repository level. Require production approval for the first rollout. A manual dispatch from main targets staging only. A push to main targets production. Neither job builds the package with identity privileges. Both verify its checksum, app configuration and deployed revision. Do not merge while the external checks are pending.

Append `--github` to the provisioning command. The staging switch selects only the separate `azure-staging` environment, the three `AZURE_STAGING_` identity secrets (CLIENT_ID, TENANT_ID, SUBSCRIPTION_ID), and its own APP_URL and WEBAPP_NAME variables with the same prefix. Production uses `AZURE_DEPLOY_` identity secrets, repository variables AZURE_APP_URL and AZURE_WEBAPP_NAME and the existing repository CRON_SECRET. Both configure MERIDIAN_RESOURCE_GROUP within the environment. After validating new environment secrets, retire any superseded repository-level deployment credentials. Setup reconciles one environment credential and one Website Contributor assignment at the web app scope, verifies both and updates the deployment secrets and variables. The Azure account must have permission to manage that app registration and assign this site role. CLI failures stop the process. Resolve missing permissions or propagation and rerun. Setup rejects unexpected credentials and ambiguous app names.

For an existing installation that still has the recognized branch or prior environment subject, review the old trust first. Only during a controlled transition, use `--stage-legacy-trust` to preserve known prior credentials temporarily. Confirm a staging deployment logs in from main using only azure-staging. Validate production federation separately through the protected azure environment before removing prior trust. Confirm a nonapproved branch and a tag cannot use that environment. Remove old credentials by verified object ID under separate change control, then repeat the checks without the transition flag. No legacy credential is automatically removed. Monitor access is configured independently in [Azure resources](azure-resources.md).

## Local checks

```bash
node --test infra/azure/*.test.mjs
npm test -- src/test/azure-runtime.test.ts src/test/azure-health.test.ts
TEST_PG_VERSION=16 node infra/azure/postgres-stage.mjs
TEST_PG_VERSION=18 node infra/azure/postgres-stage.mjs
```

The first command uses a local Bicep compiler on PATH or `BICEP_PATH`. It checks the compiled ARM, invalid egress rejection and mocked deployment identity setup. The second runs the real SQL migrations and runtime access tests against isolated PostgreSQL via PGlite. The last two commands require an unprivileged Linux runner with the corresponding PostgreSQL binaries, OpenSSL and npm dependencies. They create and tear down disposable loopback databases. PostgreSQL 16 also models Azure schema ownership. Staging login, network paths, backup restore and cloud role grants need separate verification in the target subscription.

## Private Design canvas storage

The isolated runner also applies the additive SQL in `db/canvas-migrations` using the application migration ledger and lock. Apply it before enabling private workspace saves. No database administration privileges are granted to the web process. The runtime role can read and insert designs and update their contents and revision. Organization and owner cannot be changed by an update.

Core services and portable JSON files remain usable while a restricted host awaits installation of this optional storage module. The private list and save operations require the table and the scoped grants. Confirm that a signed-in user can save and reopen a design, another user cannot retrieve it and an outdated edit returns HTTP 409. The standard application and pricing migration checks remain mandatory.

## Optional planning storage

The isolated migration runner also installs the five tables under `db/planning-migrations`. Deploy the migration and `infra/azure/runtime.sql` from the same reviewed revision. Until both are present the signed-in planning page can generate a temporary package and download text. It cannot start reviews, save, reopen or run delegated MCP calls. Existing core startup checks stay in effect. Test all grants in staging before enabling delegated access. See [the planning runbook](meridian-planning.md).
