$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$results = Join-Path $root ("results-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Path $results | Out-Null
$executable = Join-Path $root "Goo.PackageSmoke.exe"
if (-not (Test-Path $executable)) {
    throw "Goo.PackageSmoke.exe is missing"
}

$video = Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion, AdapterRAM, VideoProcessor
$processor = Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors
$computer = Get-CimInstance Win32_ComputerSystem | Select-Object TotalPhysicalMemory, Manufacturer, Model
$system = [ordered]@{
    schema = 1
    capturedUtc = (Get-Date).ToUniversalTime().ToString("o")
    os = [System.Environment]::OSVersion.VersionString
    processArchitecture = [System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture.ToString()
    executableSha256 = (Get-FileHash $executable -Algorithm SHA256).Hash.ToLowerInvariant()
    processor = $processor
    computer = $computer
    video = $video
}
$system | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 (Join-Path $results "system.json")

$stdout = Join-Path $results "desktop.stdout.txt"
$stderr = Join-Path $results "desktop.stderr.txt"
$started = [System.Diagnostics.Stopwatch]::StartNew()
$process = Start-Process -FilePath $executable -ArgumentList @("--case", "desktop") -NoNewWindow -Wait -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
$exitCode = $process.ExitCode
$started.Stop()
$summary = @(
    [ordered]@{
        name = "desktop"
        exitCode = $exitCode
        elapsedMilliseconds = $started.ElapsedMilliseconds
        stdout = [System.IO.Path]::GetFileName($stdout)
        stderr = [System.IO.Path]::GetFileName($stderr)
    }
)
$summary | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 (Join-Path $results "summary.json")
Write-Host ("Results: " + $results)
if ($exitCode -ne 0) {
    Get-Content $stdout -ErrorAction SilentlyContinue
    Get-Content $stderr -ErrorAction SilentlyContinue
    exit 1
}
