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
try {
    $tabs = Get-PlannerField 'tabs'
    $regions = Get-PlannerField 'location'
    $currency = Get-PlannerField 'currency'
    $run = Get-PlannerField 'run'
    if ($tabs.Items.Count -ne 4 -or $regions.Items.Count -lt 55 -or $currency.Items.Count -ne 13) {
        throw "Missing planning controls."
    }
    if ($run.IsEnabled) { throw "A design must be selected before requesting a plan." }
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
    $prompt = $type.GetMethod('Prompt', [Reflection.BindingFlags]'NonPublic,Instance').Invoke($planner,$null)
    if ($prompt -ne 'Plan expressroute in canadacentral in CAD with 2 circuits') { throw "Unexpected planner selections" }
    Write-Host "WPF dialog smoke test passed. Four tabs, location, currency, circuit selection and prompt verified."
} finally { $planner.Close() }
