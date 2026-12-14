package Goo.CoreBehaviorTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Text
import System.Threading
import System.Threading.Tasks
import Xunit

public class Wave3bContractTests {
  @Fact
  public func InsetsDefaultToFourZeroEdgesAndSubscribeIndependently() {
    using let host = Wave3bEmbeddedHost()
    let safeCell = Wave3bInsetReaderCell(true)
    let keyboardCell = Wave3bInsetReaderCell(false)
    let root = Wave3bTwoChildRoot(safeCell, keyboardCell)
    let window = Window{ Root: root, Size: LayoutSize(320, 200) }
    host.Resize(320, 200, 320, 200)
    window.Attach(host)
    try {
      window.UpdateTree()
      let defaultSafe = window.SafeAreaInsets
      let defaultKeyboard = window.KeyboardInsets
      Assert.True(defaultSafe.HasTop && defaultSafe.HasRight && defaultSafe.HasBottom && defaultSafe.HasLeft)
      Assert.True(defaultKeyboard.HasTop && defaultKeyboard.HasRight && defaultKeyboard.HasBottom && defaultKeyboard.HasLeft)
      Assert.Equal(Edges(0), defaultSafe)
      Assert.Equal(Edges(0), defaultKeyboard)
      Assert.Null(window.TitlebarControlsRect)

      let safeBefore = safeCell.Builds
      let keyboardBefore = keyboardCell.Builds

      host.UpdateSafeAreaInsets(Edges(24, 0, 16, 0))
      window.UpdateTree()
      Assert.Equal(safeBefore + 1, safeCell.Builds)
      Assert.Equal(keyboardBefore, keyboardCell.Builds)
      Assert.Equal(Edges(24, 0, 16, 0), safeCell.LastEdges)

      host.UpdateKeyboardInsets(Edges(0, 0, 280, 0))
      window.UpdateTree()
      Assert.Equal(safeBefore + 1, safeCell.Builds)
      Assert.Equal(keyboardBefore + 1, keyboardCell.Builds)
      Assert.Equal(Edges(0, 0, 280, 0), keyboardCell.LastEdges)

      Assert.Throws[ArgumentOutOfRangeException](() -> host.UpdateSafeAreaInsets(Edges(-1, 0, 0, 0)))
      Assert.Throws[ArgumentOutOfRangeException](() -> host.UpdateKeyboardInsets(Edges(0, 0, -4, 0)))
    } finally {
      window.Close()
    }
  }

  @Fact
  public func TitlebarControlsRectTracksChangesReactively() -> UiTestThread.Run(() -> {
    let reader = Wave3bTitlebarReaderCell()
    let window = Window{ Title: "Wave3b titlebar rect", Root: reader, Size: LayoutSize(240, 120) }
    window.Open()
    try {
      window.UpdateTree()
      Assert.Null(reader.LastRect)
      let buildsBefore = reader.Builds

      let expected = ElementRect(12, 8, 68, 22)
      window.SetTitlebarControlsRectForTest(expected)
      window.UpdateTree()
      Assert.Equal(buildsBefore + 1, reader.Builds)
      Assert.Equal(expected, reader.LastRect)

      window.SetTitlebarControlsRectForTest(expected)
      window.UpdateTree()
      Assert.Equal(buildsBefore + 1, reader.Builds)

      window.SetTitlebarControlsRectForTest(nil)
      window.UpdateTree()
      Assert.Equal(buildsBefore + 2, reader.Builds)
      Assert.Null(reader.LastRect)
    } finally {
      window.Close()
    }
  })

  @Fact
  public func WindowInputPointerPositionAndButtonsAreNonReactiveSnapshots() {
    using let host = Wave3bEmbeddedHost()
    let cell = Wave3bPointerReaderCell()
    let window = Window{ Root: cell, Size: LayoutSize(240, 120) }
    host.Resize(240, 120, 240, 120)
    window.Attach(host)
    try {
      window.UpdateTree()
      let buildsAfterMount = cell.Builds
      Assert.Null(cell.LastPosition)
      Assert.Equal(PointerButtons.None, cell.LastButtons)

      let bridge = PlatformInput.For(window)
      Assert.Same(bridge, host.Input)
      bridge.PointerMove(0, PointerDevice.Mouse, 42.0, 18.0, KeyModifiers.None, 0.0F)
      bridge.PointerPress(0, PointerDevice.Mouse, 42.0, 18.0, PointerButton.Primary, KeyModifiers.None, 1.0F)
      window.UpdateTree()

      // Non-reactive contract: pointer motion and button changes must NOT trigger a Cell rebuild.
      Assert.Equal(buildsAfterMount, cell.Builds)
      Assert.Equal(Point(42.0, 18.0), window.Input.PointerPosition)
      Assert.Equal(PointerButtons.Primary, window.Input.PointerButtons)

      // Manual rebuild observes the live snapshot.
      cell.RequestRebuild()
      window.UpdateTree()
      Assert.Equal(buildsAfterMount + 1, cell.Builds)
      Assert.Equal(Point(42.0, 18.0), cell.LastPosition)
      Assert.Equal(PointerButtons.Primary, cell.LastButtons)
    } finally {
      window.Close()
    }
  }

  @Fact
  public func AsyncClipboardRoundTripsTextFormatsAndTransferIntent() {
    using let host = Wave3bEmbeddedHost()
    let window = Window{ Size: LayoutSize(200, 100) }
    host.Resize(200, 100, 200, 100)
    window.Attach(host)
    try {
      Assert.Null(window.Clipboard.ReadTextAsync().GetAwaiter().GetResult())
      Assert.True(window.Clipboard.WriteTextAsync("hello wave 3b").GetAwaiter().GetResult())
      Assert.Equal("hello wave 3b", window.Clipboard.ReadTextAsync().GetAwaiter().GetResult())

      let files = TransferData.FromFiles([]string{"/tmp/wave3b-sample.txt"})
      Assert.True(window.Clipboard.WriteAsync(files, ClipboardIntent.Cut).GetAwaiter().GetResult())

      let formats = window.Clipboard.GetFormatsAsync().GetAwaiter().GetResult()
      Assert.Contains("text/uri-list", formats)

      let read = window.Clipboard.ReadAsync([]string{"text/uri-list"}).GetAwaiter().GetResult()
      Assert.NotNull(read)
      Assert.Equal(ClipboardIntent.Cut, read!!.Intent)
      Assert.Single(read!!.Uris)
      Assert.Equal(Uri("file:///tmp/wave3b-sample.txt"), read!!.Uris[0])
    } finally {
      window.Close()
    }
  }

  @Fact
  public func TransferDataFromFilesValidatesAndBuildsUriList() {
    let data = TransferData.FromFiles([]string{"/tmp/a.txt", "/tmp/b.txt"})
    Assert.Equal(2, data.Uris.Count)
    Assert.Equal(Uri("file:///tmp/a.txt"), data.Uris[0])
    Assert.Equal(Uri("file:///tmp/b.txt"), data.Uris[1])
    Assert.Equal(ClipboardIntent.Copy, data.Intent)
    Assert.Empty(data.Representations)

    Assert.Throws[ArgumentNullException](() -> TransferData.FromFiles(nil))
    Assert.Throws[ArgumentException](() -> TransferData.FromFiles(Array.Empty[string]()))
    Assert.Throws[ArgumentException](() -> TransferData.FromFiles([]string{"relative/path.txt"}))
  }

  @Fact
  public func NativeDropTargetDeliversPreviewOfferedFormatsUniformTransferDataAndDefersReconfig() {
    let events = List[string]()
    var lastDrop TransferData? = nil
    let root = Reconciler{ Res: Resolver{} }.Mount(
      Container{
        Width: 200,
        Height: 120,
        DropTarget: DropTarget(
          (e DragEvent) -> {
            events.Add("query:" + e.IsPreview.ToString() + ":" + String.Join(",", e.Data.OfferedFormats))
            return DragEffect.Copy
          },
          (e DragEvent) -> {
            let td = e.Data.Value as TransferData?
            let uriCount = td?.Uris.Count ?? 0
            events.Add(e.Kind.ToString() + ":" + e.IsPreview.ToString() + ":" + uriCount.ToString())
            if e.Kind == DragEventKind.Drop {
              lastDrop = td
            }
          }
        ){ AcceptFiles = true, Formats = []string{"application/x-goo-test"} }
      }
    )
    Layout().Calculate(root, 200.0F, 120.0F)

    let state = NativeDropState(() -> root, () -> true, () -> { })
    Assert.True(state.RequestConfiguration(true, []string{"application/x-goo-test"}))
    Assert.True(state.FileEnabled)
    Assert.Single(state.Formats)
    Assert.False(state.HasActiveOffer)

    // Start an active native drop offer and verify preview + deferred configuration.
    state.Receive(SDLEventType.DropBegin, nint(0), 0.0F, 0.0F, KeyModifiers.None)
    Assert.True(state.HasActiveOffer)
    state.Receive(SDLEventType.DropPosition, nint(0), 40.0F, 40.0F, KeyModifiers.None)

    // Reconfiguration during active offer must defer instead of mutating live FileEnabled/Formats.
    Assert.True(state.RequestConfiguration(false, Array.Empty[string]()))
    Assert.True(state.PendingConfigDirty)
    Assert.True(state.FileEnabled)
    Assert.Single(state.Formats)

    let pathBytes = Encoding.UTF8.GetBytes("/tmp/dropped.txt\0")
    let pinned = GCHandle.Alloc(pathBytes, GCHandleType.Pinned)
    try {
      state.Receive(SDLEventType.DropFile, pinned.AddrOfPinnedObject(), 40.0F, 40.0F, KeyModifiers.None)
      state.Receive(SDLEventType.DropComplete, nint(0), 40.0F, 40.0F, KeyModifiers.None)
    } finally {
      pinned.Free()
    }

    // After offer completes, deferred configuration flushes automatically.
    Assert.False(state.HasActiveOffer)
    Assert.False(state.PendingConfigDirty)
    Assert.False(state.FileEnabled)
    Assert.Empty(state.Formats)

    Assert.Contains("query:True:text/uri-list", events)
    Assert.Contains("Enter:True:0", events)
    Assert.Contains("Drop:False:1", events)
    Assert.NotNull(lastDrop)
    Assert.Equal(Uri("file:///tmp/dropped.txt"), lastDrop!!.Uris[0])
  }

  @Fact
  public func EmbeddingHostsExposeAccessibilityAndOffscreenEntryPoints() {
    using let host = Wave3bEmbeddedHost()
    let adapter = Wave3bRecordingAccessibilityAdapter()
    host.AccessibilityAdapter = adapter
    var clicks = 0
    let window = Window{
      Size: LayoutSize(200, 100),
      Root: BuildCell(() -> Button{
        Width: 120,
        Height: 40,
        AccessibilityName: "Run",
        OnClick: () -> { clicks++ },
      })
    }
    Assert.Null(OffscreenRenderSession.Open(window))
    Assert.Null(GpuSurfaceSession.Open(window))

    host.Resize(200, 100, 200, 100)
    window.Attach(host)
    try {
      Assert.Same(adapter, AccessibilityHost.GetAdapter(window))
      Assert.Same(adapter, host.AccessibilityAdapter)
      host.RenderFrame(TimeSpan.Zero)
      Assert.True(adapter.Updates > 0)
      let hit = AccessibilityHost.HitTest(window, 20.0, 20.0)
      Assert.NotNull(hit)
      Assert.Equal(hit, host.AccessibilityHitTest(20.0, 20.0))
      Assert.True(AccessibilityHost.PerformAction(window, hit!!, AccessibilityActionRequest(AccessibilityAction.Activate)))
      Assert.Equal(1, clicks)

      AccessibilityHost.SetAdapter(window, nil)
      Assert.Null(AccessibilityHost.GetAdapter(window))
    } finally {
      window.Close()
    }
  }
}

internal class Wave3bTwoChildRoot : Cell {
  private let first Cell
  private let second Cell
  internal init(first Cell, second Cell) {
    this.first = first
    this.second = second
  }
  protected override func Build() Blob -> Container(){ Cell.Mount(() -> first, "safe"), Cell.Mount(() -> second, "keyboard") }
}

internal class Wave3bInsetReaderCell : Cell {
  private let readSafe bool
  internal var Builds int32
  internal var LastEdges Edges
  internal init(readSafe bool) { this.readSafe = readSafe }
  protected override func Build() Blob {
    Builds++
    LastEdges = if readSafe { Host.SafeAreaInsets } else { Host.KeyboardInsets }
    return Text(LastEdges.ToString())
  }
}

internal class Wave3bTitlebarReaderCell : Cell {
  internal var Builds int32
  internal var LastRect ElementRect?
  protected override func Build() Blob {
    Builds++
    LastRect = Host.TitlebarControlsRect
    return Text(LastRect?.ToString() ?? "none")
  }
}

internal class Wave3bPointerReaderCell : Cell {
  internal var Builds int32
  internal var LastPosition Point?
  internal var LastButtons PointerButtons
  protected override func Build() Blob {
    Builds++
    LastPosition = Host.Input.PointerPosition
    LastButtons = Host.Input.PointerButtons
    return Container{ Width: 200, Height: 100 }
  }
}

internal class Wave3bRecordingAccessibilityAdapter : AccessibilityAdapter {
  internal var Updates int32
  public func Update(tree AccessibilityTree) {
    Updates++
  }
}

internal class Wave3bEmbeddedHost : EmbeddedWindowHost {
  private var storedText string?
  private var storedData TransferData?
  private var storedIntent ClipboardIntent = ClipboardIntent.Copy

  protected override func RequestFrame() { }

  protected override func ReadClipboardTextAsync(cancellationToken CancellationToken) Task[string?] ->
    Task.FromResult[string?](storedText)

  protected override func WriteClipboardTextAsync(value string, cancellationToken CancellationToken) Task[bool] {
    storedText = value
    return Task.FromResult(true)
  }

  protected override func GetClipboardFormatsAsync(cancellationToken CancellationToken) Task[IReadOnlyList[string]] {
    let list = List[string]()
    if let data = storedData {
      for i in 0 ... data.Representations.Count {
        list.Add(data.Representations[i].ContentType)
      }
      if data.Uris.Count > 0 {
        list.Add("text/uri-list")
      }
    }
    return Task.FromResult[IReadOnlyList[string]](list)
  }

  protected override func ReadClipboardAsync(contentTypes IReadOnlyList[string], cancellationToken CancellationToken) Task[TransferData?] {
    guard let data = storedData else { return Task.FromResult[TransferData?](nil) }
    return Task.FromResult[TransferData?](TransferData(data.Representations, data.Uris){ Intent = storedIntent })
  }

  protected override func WriteClipboardAsync(data TransferData, intent ClipboardIntent, cancellationToken CancellationToken) Task[bool] {
    storedData = data
    storedIntent = intent
    return Task.FromResult(true)
  }
}
