# Instantiate the actual WPF dialog in an STA process. Do not open a solution,
# invoke the Loaded handler or send data over the network.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Add-Type -AssemblyName PresentationFramework
$dll = (Resolve-Path (Join-Path $PSScriptRoot '..\bin\Release\Meridian.dll')).Path
$assembly = [Reflection.Assembly]::LoadFrom($dll)
$type = $assembly.GetType('Meridian.VisualStudio.PlannerWindow', $true)
$planner = [Activator]::CreateInstance($type, $true)
function Get-PlannerField([string]$Name) {
    $field = $type.GetField($Name, [Reflection.BindingFlags]'NonPublic,Instance')
    return $field.GetValue($planner)
}
function Get-PlannerPrompt {
    return $type.GetMethod('Prompt', [Reflection.BindingFlags]'NonPublic,Instance').Invoke($planner,$null)
}
function Invoke-PlannerButton($Button) {
    $Button.RaiseEvent([System.Windows.RoutedEventArgs]::new([System.Windows.Controls.Button]::ClickEvent,$Button))
}
try {
    $tabs = Get-PlannerField 'tabs'
    $regions = Get-PlannerField 'location'
    $currency = Get-PlannerField 'currency'
    $run = Get-PlannerField 'run'
    if ($tabs.Items.Count -ne 4 -or $regions.Items.Count -lt 55 -or $currency.Items.Count -ne 13) {
        throw "Missing planning controls."
    }
    $examples = Get-PlannerField 'examples'
    $load = Get-PlannerField 'loadExample'
    $reset = Get-PlannerField 'resetExample'
    $size = Get-PlannerField 'quantity'
    $status = Get-PlannerField 'status'
    $cost = Get-PlannerField 'cost'
    if ($run.IsEnabled -or $load.IsEnabled) { throw "A design must be selected before requesting a plan." }
    if ($examples.Items.Count -ne 6) { throw "Expected six examples." }
    $model = [Activator]::CreateInstance($assembly.GetType('Meridian.VisualStudio.Architecture', $true))
    foreach ($item in @{ Id='expressroute'; Title='ExpressRoute'; Purpose='Check public connectivity' }.GetEnumerator()) {
        $model.GetType().GetProperty($item.Key).SetValue($model,[string]$item.Value)
    }
    $design = Get-PlannerField 'design'
    [void]$design.Items.Add($model)
    $design.SelectedIndex = 0
    $circuits = Get-PlannerField 'circuitField'
    if (!$run.IsEnabled -or $circuits.Visibility -ne 'Visible') { throw "Cannot configure ExpressRoute." }
    $currency.SelectedItem = 'CAD'
    $regions.SelectedItem = 'Canada Central'
    $prompt = Get-PlannerPrompt
    if ($prompt -ne 'Plan expressroute in canadacentral in CAD with 2 circuits') { throw "Unexpected planner selections" }
    $examples.SelectedIndex = 1
    Invoke-PlannerButton $load
    if ($status.Text -notlike 'Example unavailable*' -or (Get-PlannerPrompt) -ne $prompt) {
        throw "Missing architecture should preserve all inputs."
    }
    foreach ($id in @('avd','serverless-api','aks-prod','ai-rag','canada-dr','three-tier')) {
        $row = [Activator]::CreateInstance($model.GetType())
        $row.GetType().GetProperty('Id').SetValue($row,$id)
        $row.GetType().GetProperty('Title').SetValue($row,$id)
        [void]$design.Items.Add($row)
    }
    $expected = @(
        'Plan expressroute in eastus in USD with 2 circuits. RTO 120 minutes and RPO 15 minutes.',
        'Plan avd in canadacentral in CAD with 20 session hosts. 2000 GB of profile storage. RTO 240 minutes and RPO 30 minutes.',
        'Plan serverless-api in eastus in USD with 5 million API calls. RTO 60 minutes and RPO 15 minutes.',
        'Plan aks-prod in westeurope in EUR with 6 application nodes. 2000 GB of egress. RTO 60 minutes and RPO 15 minutes.',
        'Plan ai-rag in canadacentral in CAD with 3 orchestration VMs. Secondary in East US. 4 TB of document storage. RTO 120 minutes and RPO 30 minutes.',
        'Plan canada-dr in canadacentral in CAD with 2 standby servers. Secondary in Canada East. 4 primary servers and 1000 GB of replication traffic. RTO 60 minutes and RPO 15 minutes.'
    )
    for ($i=0; $i -lt $expected.Count; $i++) {
        $prior = Get-PlannerPrompt
        $cost.Text = 'Prior report'
        $examples.SelectedIndex = $i
        if ((Get-PlannerPrompt) -ne $prior -or $cost.Text -ne 'Prior report') { throw "Picking an example changed inputs." }
        Invoke-PlannerButton $load
        if ((Get-PlannerPrompt) -ne ($expected[$i]+' Production deployment plan.')) { throw "Wrong values in example $i." }
        if ($status.Text -notlike 'Example loaded*' -or $cost.Text -eq 'Prior report' -or !$run.IsEnabled -or
            (Get-PlannerField 'copy').IsEnabled -or $null -ne (Get-PlannerField 'active')) { throw "Unexpected request or stale report." }
        if (($circuits.Visibility -eq 'Visible') -ne ($i -eq 0)) { throw "Circuit field leaked into another design." }
    }
    # Measure the content directly, without showing a Window or firing Loaded.
    $small = [System.Windows.Size]::new(700,500)
    $planner.Content.Measure($small)
    $planner.Content.Arrange([System.Windows.Rect]::new($small))
    if ($examples.ActualWidth -lt 150 -or $load.ActualHeight -lt 25) { throw "Example picker clipped at minimum size." }
    $size.SelectedItem = 4
    if ((Get-PlannerPrompt) -notlike '*4 standby servers*1000 GB*') { throw "Cannot customize the loaded example." }
    Invoke-PlannerButton $reset
    if ((Get-PlannerPrompt) -ne 'Plan canada-dr in canadacentral in CAD') { throw "Example assumptions were not cleared." }
    Invoke-PlannerButton $load
    $regions.SelectedItem = 'East US'
    if ((Get-PlannerPrompt) -like '*RTO*') { throw "Recovery assumptions leaked into a different region." }
    $design.SelectedIndex = 6
    if ((Get-PlannerPrompt) -ne 'Plan three-tier in eastus in CAD') { throw "Sizing leaked into another design." }
    $examples.SelectedIndex = 0
    Invoke-PlannerButton $load
    (Get-PlannerField 'circuits').SelectedItem = 1
    if ((Get-PlannerPrompt) -notlike '*with 1 circuit.*') { throw "Circuit comparison unavailable." }
    Write-Host "WPF smoke test passed. Six examples, minimum size, local loading, sizing and manual selection verified."
} finally { $planner.Close() }
