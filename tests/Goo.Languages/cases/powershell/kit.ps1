using namespace System
using namespace System.Collections.Generic
using namespace System.Management.Automation
using namespace System.Threading
using namespace System.Threading.Tasks
using namespace Goo
using namespace Goo.Embedding

# A Cell that builds what a case passes and lets the case call the protected members.
class Page : Goo.Cell {
    [Func[Blob]] $Content
    [int] $Builds
    [Action] $OnMounted
    [Action] $OnUnmounting
    [Func[Exception, Blob]] $OnFailed

    Page() { }
    Page([Func[Blob]] $content) { $this.Content = $content }

    [Blob] Build() {
        $this.Builds++
        if ($this.Content) { return $this.Content.Invoke() }
        return [Container]::new()
    }

    [void] Mounted() { if ($this.OnMounted) { $this.OnMounted.Invoke() } else { $this.SkipRebuild() } }
    [void] Unmounting() { if ($this.OnUnmounting) { $this.OnUnmounting.Invoke() } }
    [Blob] OnError([Exception] $failure, [Goo.Cell] $source) {
        if ($this.OnFailed) { return $this.OnFailed.Invoke((Unwrap $failure)) }
        return $null
    }

    # PowerShell turns an error of a property into null. The get methods keep it.
    [Window] Window() { return $this.get_Host() }
    [CancellationToken] Life() { return $this.get_Lifetime() }
    [void] Redraw() { $this.Rebuild() }
    [void] Skip() { $this.SkipRebuild() }
    [void] TryAgain() { $this.Retry() }
    [bool] Later([Action] $action) { return $this.Post($action) }
    [WindowTimer] Once([double] $milliseconds, [Action] $action) { return $this.After([TimeSpan]::FromMilliseconds($milliseconds), $action) }
    [WindowTimer] Repeat([double] $milliseconds, [Action] $action) { return $this.Every([TimeSpan]::FromMilliseconds($milliseconds), $action) }
    [void] Work([Func[CancellationToken, Task]] $work) { $this.Run($work) }
    [void] Work([Func[CancellationToken, Task]] $work, [string] $latest) { $this.Run($work, $latest) }
    [void] Background([Action[CancellationToken]] $work) { $this.RunBackground($work) }
    [CancellationToken] Newest([string] $name) { return $this.Latest($name) }
    [void] Call([Action] $callback) { $this.Dispatch($callback) }
    [object] Move($initial) { return $this.Animate($initial, $null, $null) }
    [object] Move($initial, $onChange) { return $this.Animate($initial, $onChange, $null) }
}

# A script block sees the variables of the functions that call it, so the parameters below have names that no case uses.

$red, $green, $blue = [Color]::Rgb(255, 0, 0), [Color]::Rgb(0, 255, 0), [Color]::Rgb(0, 0, 255)
$shownWindows = [List[IDisposable]]::new()

function Show($shownCell, $wide = 400, $high = 300, $dpiScale = 1) {
    if ($shownCell -is [scriptblock]) { $shownCell = [Page]::new($shownCell) }
    $shownWindow = [HeadlessWindowHost]::new($shownCell, $wide, $high, $dpiScale)
    $shownWindows.Add($shownWindow)
    $shownWindow
}

function CloseAll {
    foreach ($shownWindow in $shownWindows) { $shownWindow.Dispose() }
    $shownWindows.Clear()
}

# An element with children is a collection, which a script block takes apart. The comma keeps it in one piece.
function Nest($parentElement) {
    foreach ($childElement in $args) { $parentElement.Children.Add($childElement) }
    , $parentElement
}

function Handles($handleCount) { for ($i = 0; $i -lt $handleCount; $i++) { [ElementHandle]::new() } }

function N { foreach ($number in $args) { ([Math]::Round([double] $number, 2) + 0).ToString([cultureinfo]::InvariantCulture) } }

function Join { [string]::Join(' ', $args) }

# The place and size of each element: "x,y,width,height".
function Box { foreach ($boxOwner in $args) { $box = $boxOwner.BorderBox; (N $box.X $box.Y $box.Width $box.Height) -join ',' } }

function Boxes($boxContent) {
    $null = Show $boxContent
    Box @args
}

function Pixel($pixelPicture, $atX, $atY) {
    $at = $atY * $pixelPicture.RowBytes + $atX * 4
    [Convert]::ToHexStringLower($pixelPicture.Pixels, $at, 3)
}

# The colors at points of the picture that a case draws on white.
function Colors($colorContent) {
    $paper = Show { Nest ([Container]@{ Width = 400; Height = 300; BackgroundColor = [Color]::White }) (& $colorContent) }
    $pixelPicture = $paper.Capture()
    for ($i = 0; $i -lt $args.Count; $i += 2) { Pixel $pixelPicture $args[$i] $args[$i + 1] }
}

function Shown($shownWindow) { $shownWindow.Find('Text')?.Value ?? 'nothing' }

# A picture of one color.
function Fill($fillColor, $wide = 4, $high = 4) {
    [ImageSource]::new($wide, $high, [byte[]](($fillColor.R, $fillColor.G, $fillColor.B, $fillColor.A) * ($wide * $high)))
}

# PowerShell wraps every error that passes through a script block or a method call.
function Unwrap($wrapped) {
    while ($wrapped -is [IContainsErrorRecord] -and $wrapped.InnerException) { $wrapped = $wrapped.InnerException }
    $wrapped
}

function Error($attempt) {
    try {
        $null = & $attempt
        'None'
    }
    catch { (Unwrap $_.Exception).GetType().Name }
}

function Press($inputWindow, [Key] $pressedKey, $heldKeys = [KeyModifiers]::None) {
    $inputWindow.Input.KeyPress($pressedKey, $heldKeys)
    $inputWindow.Input.KeyRelease($pressedKey, $heldKeys)
    $inputWindow.RenderFrame()
}

function MoveTo($inputWindow, $atX, $atY, $device = 'Mouse') {
    $inputWindow.Input.PointerMove(1, $device, $atX, $atY, [KeyModifiers]::None, 1)
    $inputWindow.RenderFrame()
}

function Down($inputWindow, $atX, $atY, $device = 'Mouse', $button = 'Primary') {
    $inputWindow.Input.PointerPress(1, $device, $atX, $atY, $button, [KeyModifiers]::None, 1)
    $inputWindow.RenderFrame()
}

function Up($inputWindow, $atX, $atY, $device = 'Mouse', $button = 'Primary') {
    $inputWindow.Input.PointerRelease(1, $device, $atX, $atY, $button, [KeyModifiers]::None, 0)
    $inputWindow.RenderFrame()
}

function Click($inputWindow, $atX, $atY, $device = 'Mouse') {
    MoveTo $inputWindow $atX $atY $device
    Down $inputWindow $atX $atY $device
    Up $inputWindow $atX $atY $device
}

function Wheel($inputWindow, $atX, $atY, $deltaX, $deltaY) {
    $inputWindow.Input.PointerWheel($atX, $atY, $deltaX, $deltaY, [KeyModifiers]::None)
    Frames $inputWindow 60
}

function Frames($inputWindow, $frameCount) { for ($i = 0; $i -lt $frameCount; $i++) { $inputWindow.RenderFrame() } }

# Runs frames until work on other threads or timers is done.
function Wait($inputWindow, $isDone) {
    $limit = [DateTime]::UtcNow.AddSeconds(5)
    do {
        $inputWindow.RenderFrame()
        if (& $isDone) { return $true }
        [Thread]::Sleep(1)
    } while ([DateTime]::UtcNow -lt $limit)
    $false
}
