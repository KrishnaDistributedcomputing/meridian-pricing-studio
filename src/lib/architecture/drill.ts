/** Use measured results only. A blank is not a zero-minute restore. */
export function assessDrill(values: string[]) {
  if (values.length !== 4 || values.some(raw => !/^\d{1,7}$/.test(raw))) return;
  const [rto,rpo,elapsed,lost] = values.map(Number);
  return { downtime:elapsed-rto, dataLoss:lost-rpo, passed:elapsed<=rto && lost<=rpo };
}

export const queries = [
  { label: "Changes", table: "AzureActivity",
    setup: "Export the subscription Activity Log. Replace the sample resource group below. Repeat for each region and shared dependency. Match each change to its deployment record.",
    code: `AzureActivity
| where TimeGenerated >= ago(7d)
| where ResourceGroup =~ "replace-with-resource-group"
| where OperationNameValue endswith "/write" or OperationNameValue endswith "/delete"
| project TimeGenerated, Caller, OperationNameValue, ActivityStatusValue, CorrelationId
| order by TimeGenerated desc` },
  { label: "Privileged access", table: "AzureActivity",
    setup: "Review Azure role assignment changes across the exported subscriptions, including inherited scopes. Correlate with entitlement approvals. Entra directory roles require separate directory audit logs.",
    code: `AzureActivity
| where TimeGenerated >= ago(30d)
| where OperationNameValue in~ ("Microsoft.Authorization/roleAssignments/write",
    "Microsoft.Authorization/roleAssignments/delete")
| project TimeGenerated, SubscriptionId, ResourceGroup, Caller,
    OperationNameValue, ActivityStatusValue, CorrelationId
| order by TimeGenerated desc` },
  { label: "Log volume", table: "Usage",
    setup: "Inspect billable ingestion by table for the last 30 complete UTC days. This covers the workspace. Attribute only the relevant Analytics Logs volume to this workload and subtract ingestion already in the bill.",
    code: `Usage
| where TimeGenerated >= startofday(ago(31d))
| where StartTime >= startofday(ago(30d)) and StartTime < startofday(now())
| where IsBillable == true
| summarize BillableGB = sum(Quantity) / 1000.0 by DataType
| order by BillableGB desc` },
] as const;
