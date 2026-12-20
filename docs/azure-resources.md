# Azure resources

Meridian platform administrators can open `/azure-resources` to check the App Service, its hosting plan and the PostgreSQL flexible server. Azure Monitor supplies hourly metrics for the last 24 hours or 7 days. Both windows end at the start of the current UTC hour, so the chart excludes the partial hour. Results are cached for five minutes.

| Resource | Metrics | Summary over reported hours |
| --- | --- | --- |
| App Service | Requests, HTTP 5xx responses | Sum of hourly counts |
| App Service plan | CPU and memory usage across the plan | Mean of hourly averages |
| PostgreSQL flexible server | CPU, memory, storage used and active connections | Mean of hourly averages |

Missing hours are excluded from these figures. A partial total can therefore understate requests or errors. The plan and server metrics cover all workloads on those resources.

The server uses the App Service's [system-assigned managed identity](https://learn.microsoft.com/en-us/azure/app-service/overview-managed-identity). No new client secret, API key, database credential or GitHub secret is required. Grant the identity [Monitoring Reader](https://learn.microsoft.com/en-us/azure/role-based-access-control/built-in-roles/monitor#monitoring-reader) separately on each of the three resources. Keep the grants off the resource group and subscription. The role also permits other monitoring and control-plane reads within its scope, so check whether the plan hosts other applications.

## Enable on an existing deployment

Deploy a version of Meridian that includes this page. A code-only deployment leaves identity, permissions and app settings unchanged.

1. Open the web app in the Azure portal. Under **Settings → Identity → System assigned**, switch **Status** to **On** and save if needed. Record the identity's object ID.
2. Open each resource listed below. Copy its full **Resource ID** from **Overview → JSON View**. At each resource, open **Access control (IAM) → Add → Add role assignment**. Choose **Monitoring Reader**, then **Managed identity → Select members → App Service**. Select the Meridian web app, verify its object ID and choose **Review + assign**. The operator needs `Microsoft.Authorization/roleAssignments/write` at each scope. [Azure role assignment guide](https://learn.microsoft.com/en-us/azure/role-based-access-control/role-assignments-portal)
3. On the web app, open **Settings → Environment variables → App settings**. Add or verify the three values below and apply changes together. [App setting changes restart the app](https://learn.microsoft.com/en-us/azure/app-service/configure-common).

| App setting | Resource to copy from | Expected resource ID ending |
| --- | --- | --- |
| `MERIDIAN_AZURE_SITE_ID` | Meridian web app | `/providers/Microsoft.Web/sites/<site>` |
| `MERIDIAN_AZURE_PLAN_ID` | App Service plan hosting that app | `/providers/Microsoft.Web/serverfarms/<plan>` |
| `MERIDIAN_AZURE_POSTGRES_ID` | PostgreSQL flexible server | `/providers/Microsoft.DBforPostgreSQL/flexibleServers/<server>` |

Each value starts with `/subscriptions/<subscription-id>/resourceGroups/<resource-group>`. Use the server ID for PostgreSQL. Stop before any `/databases/...` suffix.

## Enable through Bicep

[The template](../infra/azure/main.bicep) enables the system identity and sets all three IDs. The default `assignMonitoringReader=false` keeps `infra/azure/provision.sh` usable without permission to create role assignments. After running the script, use step 2 above to grant access.

For infrastructure deployments managed directly through Bicep, add `assignMonitoringReader=true` to the existing parameter set. The deployment principal needs the role assignment permission at all three scopes. Keep the normal secure parameters in your deployment workflow. Use one method to manage each grant to avoid duplicate assignments.

## Check the deployment

1. Sign in as a Meridian platform administrator and open `/azure-resources`. Verify the three resource names and switch between both time ranges.
2. Compare an hour on each chart with [Azure Monitor Metrics](https://learn.microsoft.com/en-us/azure/azure-monitor/essentials/analyze-metrics) for the same resource, UTC interval, one-hour granularity and aggregation. A new resource may have no completed samples yet.
3. Confirm a regular member and a signed-out browser cannot view metrics. Check that opening and saving a pricing sheet still works.

For missing data, check the IDs, the app's identity and the role assignment on the affected resource. Allow time for Azure RBAC changes to propagate and the five-minute cache to expire before rechecking.

## Roll back

Remove only the Monitoring Reader grants created for this feature in each resource's **Access control (IAM) → Role assignments**. Set `assignMonitoringReader=false` in future deployments. [Incremental deployments](https://learn.microsoft.com/en-us/azure/azure-resource-manager/templates/deployment-modes) leave existing assignments in place when the parameter changes to false.

To clear the configuration, remove the three app settings and apply the change. The current Bicep template restores them on redeployment. Leave the identity enabled if any other feature uses it. To remove the page entirely, redeploy the prior application package.
