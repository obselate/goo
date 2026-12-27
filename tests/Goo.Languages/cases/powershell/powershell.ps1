# pwsh -NoProfile -File powershell.ps1 <folder with Goo.dll> [--after <id> | performance <id> <count>]
$ErrorActionPreference = 'Stop'
$folder, $mode, $id, $count = $args
[cultureinfo]::CurrentCulture = [cultureinfo]::InvariantCulture

# Goo comes first, because PowerShell needs its types to read the classes in the other files.
Add-Type -Path $folder/Goo.dll
. $PSScriptRoot/kit.ps1
[Goo.Application]::Renderer = 'Software'
$null = [Goo.FontSource]::FromPath('Test', "$PSScriptRoot/../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf").Register()

if ($mode -eq 'performance') {
    $work = . (. $PSScriptRoot/performance.ps1)[$id]
    for ($round = 0; $round -lt 3; $round++) { $null = . $work }
    $allocated = [GC]::GetTotalAllocatedBytes($true)
    $started = [Diagnostics.Stopwatch]::GetTimestamp()
    for ($round = 0; $round -lt [int] $count; $round++) { $null = . $work }
    $elapsed = [Diagnostics.Stopwatch]::GetElapsedTime($started)
    [Console]::WriteLine("$([GC]::GetTotalAllocatedBytes($true) - $allocated)`t$($elapsed.Ticks)")
    exit
}

function Result($case) {
    try {
        $parts = @(& $case)
        Join @parts
    }
    catch {
        $failure = Unwrap $_.Exception
        "$($failure.GetType().Name): $($failure.Message.ReplaceLineEndings(' '))"
    }
    finally { CloseAll }
}

# The second run shows what the case costs when everything is warm.
function Bytes($case) {
    $before = [GC]::GetAllocatedBytesForCurrentThread()
    $null = Result $case
    [GC]::GetAllocatedBytesForCurrentThread() - $before
}

$areas = 'values', 'cells', 'styles', 'layouts', 'elements', 'painting', 'inputs', 'texts', 'motions', 'access', 'windows', 'members', 'details', 'trees', 'editing', 'formats', 'pixels', 'ways', 'limits'
$cases = foreach ($area in $areas) { (. $PSScriptRoot/$area.ps1).GetEnumerator() }
foreach ($test in $cases | Select-Object -Skip ([array]::IndexOf($cases.Key, $id) + 1)) {
    # The name comes first, so that a report can tell which case ended the program.
    [Console]::Write("$($test.Key)`t")
    [Console]::WriteLine("$(Result $test.Value)`t$(Bytes $test.Value)")
}
