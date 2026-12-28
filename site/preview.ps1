$ErrorActionPreference = 'Stop'
$PSStyle.OutputRendering = 'PlainText'
[void][Reflection.Assembly]::LoadFrom('/goo/HexaGen.Runtime.dll')
[void][Reflection.Assembly]::LoadFrom('/goo/Hexa.NET.SDL3.dll')
[void][Reflection.Assembly]::LoadFrom('/goo/Goo.dll')
$source = [IO.File]::ReadAllText('/source')
$script = [scriptblock]::Create($source)
$root = $script.Ast.Find({
    param($node)
    $node -is [System.Management.Automation.Language.TypeDefinitionAst] -and
        $node.IsClass -and $node.BaseTypes.TypeName.FullName -match '^(Goo\.)?Cell$'
}, $false)
if (!$root) { throw 'Define a class that inherits Goo.Cell.' }
$cell = [scriptblock]::Create($source + "`n[$($root.Name)]::new()").InvokeReturnAsIs()
$window = [Goo.Window]@{ Size = [Goo.LayoutSize]::new(600, 460); Root = $cell }
[void]$window.Open()
try {
    [void]$window.Pump(0)
    while ($true) {
        [void]$window.Pump(0.016)
        $task = $window.CaptureAsync()
        while (!$task.IsCompleted) { [void]$window.Pump(0.016) }
        if (!$task.Result.IsSuccess) { throw $task.Result.Error }
        [Console]::WriteLine([Convert]::ToBase64String($task.Result.Capture.EncodePng()))
        $point = [Console]::ReadLine()
        if (!$point) { break }
        $x, $y = $point.Split(' ')
        $modifiers = [Goo.KeyModifiers]::new()
        $window.PlatformInput.PointerPress(1, 'Mouse', [double]$x, [double]$y, 'Primary', $modifiers, 1)
        $window.PlatformInput.PointerRelease(1, 'Mouse', [double]$x, [double]$y, 'Primary', $modifiers, 0)
        [void]$window.Pump(0.016)
    }
} finally {
    $window.RequestClose()
}
