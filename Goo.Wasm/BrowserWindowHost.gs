package Goo.Wasm

import Goo
import Goo.Embedding
import Goo.Wasm.Interop
import System
import System.Collections.Generic
import System.IO
import System.Text
import System.Threading
import System.Threading.Tasks

/// Hosts one Goo window in a WebGPU canvas with browser-owned frame pacing.
public class BrowserWindowHost : EmbeddedWindowHost {
  private var handle int32
  private var lastTimestamp float64
  private var inFrame bool
  private var ready bool
  private var wheelX float64
  private var wheelY float64
  private var lastCursor Cursor = Cursor.Default
  private var clipboardText string = ""

  private init() { }

  shared {
    private var defaultFontLoaded bool

    /// Routes Application.Run to the canvas without changing application source.
    public func Configure(canvasId string = "goo") {
      EnsureOpenUriHost()
      Application.RunHost = (window Window) -> { Start(window, canvasId) }
    }

    private func EnsureOpenUriHost() {
      if Application.OpenUriHost != nil { return }
      Application.OpenUriHost = (uri Uri, token CancellationToken) -> {
        if token.IsCancellationRequested { return Task.FromCanceled[bool](token) }
        return Task.FromResult(BrowserInterop.OpenUri(uri.AbsoluteUri))
      }
    }

    private async func Start(window Window, canvasId string) void {
      try {
        await AttachAsync(window, canvasId)
      } catch (error Exception) {
        Console.Error.WriteLine(error.ToString())
        rethrow
      }
    }

    /// Initializes WebGPU asynchronously, then attaches the window without SDL.
    public async func AttachAsync(window Window, canvasId string) Task[BrowserWindowHost] {
      if !OperatingSystem.IsBrowser() { throw PlatformNotSupportedException("The browser host requires browser-wasm") }
      EnsureOpenUriHost()
      EnsureDefaultFont()
      let host = BrowserWindowHost()
      host.handle = await BrowserInterop.Initialize(canvasId, []string{
        Shader("batched_ui.vert"),
        Shader("batched_ui_fast.frag"),
        Shader("batched_ui.frag"),
        Shader("path_band.vert"),
        Shader("path_band.frag"),
        Shader("path_stroke.frag"),
        Shader("analytic.vert"),
        Shader("analytic_blend.frag"),
        Shader("browser_text.vert"),
        Shader("browser_text_fast.frag"),
        Shader("browser_text.frag"),
        Shader("browser_text_paint.frag"),
        Shader("shader_effect.vert"),
      }, host.Frame, host.Metrics, host.Spatial, host.TextEvent)
      try {
        window.Attach(host)
        host.AttachPresentation()
        BrowserInterop.SyncPreferences(host.handle)
        host.ready = true
        host.RequestFrame()
        return host
      } catch {
        BrowserInterop.Dispose(host.handle)
        host.Dispose()
        rethrow
      }
    }

    private func EnsureDefaultFont() {
      if defaultFontLoaded { return }
      using let stream = typeof(BrowserWindowHost).Assembly.GetManifestResourceStream("Goo.Wasm.DefaultSans.ttf")
      if stream == nil { return }
      let bytes = [int32(stream.Length)]uint8
      stream.ReadExactly(bytes)
      FontRegistry.SetFallback(FontSource.FromMemory("sans-serif", bytes))
      defaultFontLoaded = true
    }

    private func Shader(name string) string {
      using let stream = typeof(BrowserWindowHost).Assembly.GetManifestResourceStream("Goo.Wasm.Shaders.$name.wgsl")
        ?? throw InvalidOperationException("Missing browser shader: $name")
      using let reader = StreamReader(stream)
      return reader.ReadToEnd()
    }
  }

  private func Frame(timestamp float64) {
    if !ready || IsSuspended { return }
    let dt = if lastTimestamp == 0.0 { TimeSpan.Zero } else { TimeSpan.FromMilliseconds(Math.Max(0.0, timestamp - lastTimestamp)) }
    lastTimestamp = timestamp
    inFrame = true
    try { RenderFrame(dt) } finally { inFrame = false }
    BrowserInterop.Schedule(handle, NextFrameDelay?.TotalSeconds ?? Double.PositiveInfinity)
  }

  private func Metrics(width float64, height float64, scale float64) {
    Resize(int32(width), int32(height), int32(Math.Round(width * scale)), int32(Math.Round(height * scale)))
  }

  private func Spatial(meta int32, a float64, b float64) {
    let op = meta & 15
    if op == 13 {
      Visibility(a != 0.0)
      return
    }
    if op == 12 {
      if Window != nil { SetFocused(a != 0.0) }
      return
    }
    guard let window = Window else { return }
    let input = window.PlatformInput
    let modifiers = KeyModifiers(uint8((meta >> 9) & 15))
    if op <= 3 {
      let device = PointerDevice((meta >> 4) & 3)
      let slot = int64((meta >> 13) & 1023)
      let pointerId = if device == PointerDevice.Mouse { 1L } else { slot }
      let pressure = float32((meta >> 23) & 255) / 255.0F
      if op == 0 {
        input.PointerMove(pointerId, device, a, b, modifiers, pressure)
      } else if op == 1 {
        input.PointerPress(pointerId, device, a, b, PointerButton((meta >> 6) & 7), modifiers, pressure)
      } else if op == 2 {
        input.PointerRelease(pointerId, device, a, b, PointerButton((meta >> 6) & 7), modifiers, pressure)
      } else {
        input.PointerCancel(pointerId, device)
      }
      RequestFrame()
      return
    }
    if op == 4 {
      input.PointerHoverInvalidated()
      RequestFrame()
      return
    }
    if op == 5 {
      wheelX = a
      wheelY = b
      return
    }
    if op == 6 {
      input.PointerWheel(wheelX, wheelY, a, b, modifiers, WheelPrecision((meta >> 13) & 3))
      RequestFrame()
      return
    }
    if op == 7 {
      input.PointerPinch(PointerEventKind.PinchBegin, float32(wheelX), float32(wheelY), float32(a))
      RequestFrame()
      return
    }
    if op == 8 {
      input.PointerPinch(PointerEventKind.PinchUpdate, float32(wheelX), float32(wheelY), float32(a))
      RequestFrame()
      return
    }
    if op == 9 {
      input.PointerPinch(PointerEventKind.PinchEnd, float32(wheelX), float32(wheelY), float32(a))
      RequestFrame()
      return
    }
    if op == 10 {
      input.KeyPress(Key(int32(a)), modifiers)
      RequestFrame()
      return
    }
    if op == 11 {
      input.KeyRelease(Key(int32(a)), modifiers)
      RequestFrame()
    }
  }

  private func TextEvent(kindAndA int32, value string, b int32) {
    let kind = kindAndA & 15
    let a = kindAndA >> 4
    if kind == 3 {
      InputPolicy.Mac = b != 0
      let theme = SystemTheme(a & 3)
      let rmCode = (a >> 4) & 3
      let hcCode = (a >> 8) & 3
      let reducedMotion bool? = if rmCode == 0 { nil } else { rmCode == 2 }
      let highContrast bool? = if hcCode == 0 { nil } else { hcCode == 2 }
      let locales IReadOnlyList[string]? = if value.Length == 0 { nil }
        else { value.Split('\n', StringSplitOptions.RemoveEmptyEntries) }
      UpdatePreferences(PlatformPreferences{
        Theme: theme,
        ReducedMotion: reducedMotion,
        HighContrast: highContrast,
        PreferredLocales: locales,
      })
      return
    }
    guard let window = Window else { return }
    let input = window.PlatformInput
    if kind == 0 {
      input.QueueTextInput(value)
    } else if kind == 1 {
      input.QueueTextComposition(value, a, b)
    } else if kind == 2 {
      input.QueueTextCompositionCancel()
    } else if kind == 4 {
      clipboardText = value
      BrowserInterop.SetClipboardCache(handle, value, false)
      let pasteMods = KeyModifiers.Primary
      input.KeyPress(Key.V, pasteMods)
      input.KeyRelease(Key.V, pasteMods)
    }
    RequestFrame()
  }

  private func Visibility(visible bool) {
    if visible {
      lastTimestamp = 0.0
      Resume()
    } else {
      Suspend()
    }
    if ready { BrowserInterop.Schedule(handle, if visible { 0.0 } else { Double.PositiveInfinity }) }
  }

  protected override func RequestFrame() {
    if ready && !inFrame && !IsSuspended { BrowserInterop.Schedule(handle, 0.0) }
  }

  protected override func SetCursor(value Cursor) {
    if value == lastCursor { return }
    lastCursor = value
    if handle != 0 { BrowserInterop.SetCursor(handle, int32(value)) }
  }

  protected override prop CanPickFiles bool { get -> handle != 0 }

  protected override async func ShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions,
    cancellationToken CancellationToken) Task[IReadOnlyList[PickedFile]] {
    cancellationToken.ThrowIfCancellationRequested()
    if handle == 0 || kind == FileDialogKind.Folder { return Array.Empty[PickedFile]() }
    if kind == FileDialogKind.SaveFile {
      let fileName = if options.SuggestedName.Length > 0 { options.SuggestedName } else { "download" }
      let uri = Uri("blob:goo-save/" + Uri.EscapeDataString(fileName))
      let file = PickedFile.FromStreams(fileName, uri, nil, nil, (token CancellationToken) -> {
        if token.IsCancellationRequested { return Task.FromCanceled[Stream?](token) }
        let stream Stream = BrowserDownloadStream(fileName)
        return Task.FromResult[Stream?](stream)
      })
      return []PickedFile{ file }
    }
    let accept = buildAcceptAttribute(options.Filters)
    let payload = await BrowserInterop.PickFiles(accept, options.Multiple).WaitAsync(cancellationToken)
    if payload == nil || payload.Length == 0 { return Array.Empty[PickedFile]() }
    let lines = payload.Split('\n', StringSplitOptions.RemoveEmptyEntries)
    let results = List[PickedFile](lines.Length)
    for line in lines {
      let tab = line.IndexOf('\t')
      if tab <= 0 { continue }
      let name = line.Substring(0, tab)
      let base64 = line.Substring(tab + 1)
      let bytes = Convert.FromBase64String(base64)
      let uri = Uri("blob:goo-pick/" + Uri.EscapeDataString(name))
      results.Add(PickedFile.FromStreams(name, uri, nil, (token CancellationToken) -> {
        if token.IsCancellationRequested { return Task.FromCanceled[Stream?](token) }
        let stream Stream = MemoryStream(bytes, false)
        return Task.FromResult[Stream?](stream)
      }, nil))
    }
    return results
  }

  private func buildAcceptAttribute(filters IReadOnlyList[FileDialogFilter]) string {
    if filters.Count == 0 { return "" }
    let parts = List[string]()
    for filter in filters {
      for pattern in filter.Pattern.Split(';') {
        let trimmed = pattern.Trim()
        if trimmed.Length == 0 || trimmed == "*" || trimmed == "*.*" { continue }
        if trimmed.StartsWith("*.", StringComparison.Ordinal) {
          parts.Add(trimmed.Substring(1))
        } else if trimmed.StartsWith(".", StringComparison.Ordinal) {
          parts.Add(trimmed)
        } else {
          parts.Add("." + trimmed)
        }
      }
    }
    return String.Join(",", parts)
  }

  internal override func ChangeTitle(value string) {
    if handle != 0 { BrowserInterop.SetTitle(value) }
  }

  protected override func StartTextInput() bool {
    if handle == 0 { return false }
    BrowserInterop.StartTextInput(handle)
    return true
  }

  protected override func StopTextInput() {
    if handle != 0 { BrowserInterop.StopTextInput(handle) }
  }

  protected override func SetImeArea(x int32, y int32, width int32, height int32, cursor int32) bool {
    if handle == 0 { return false }
    BrowserInterop.SetImeArea(handle, x, y, width, height)
    return true
  }

  protected override func ReadClipboardText() ClipboardTextResult ->
    if clipboardText.Length == 0 { ClipboardTextResult(ClipboardReadStatus.Empty) }
    else { ClipboardTextResult(ClipboardReadStatus.Success, clipboardText) }

  protected override func WriteClipboardText(value string) ClipboardWriteResult {
    if !ClipboardTransfer.TextFits(value) {
      return ClipboardWriteResult(DataTransferStatus.TooLarge, "Clipboard text exceeds 16 MiB")
    }
    clipboardText = value
    if handle != 0 { BrowserInterop.SetClipboardCache(handle, value, true) }
    return ClipboardWriteResult(DataTransferStatus.Success)
  }

  protected override func QueryClipboardFormats() ClipboardFormats ->
    if clipboardText.Length == 0 { ClipboardFormats(ClipboardReadStatus.Empty, []string{}) }
    else { ClipboardFormats(ClipboardReadStatus.Success, []string{"text/plain"}) }

  protected override async func ReadClipboardDataAsync(contentTypes IReadOnlyList[string]) Task[ClipboardDataResult] {
    var wantsText = false
    for contentType in contentTypes {
      if String.Equals(contentType, "text/plain", StringComparison.OrdinalIgnoreCase) {
        wantsText = true
        break
      }
    }
    if !wantsText { return ClipboardDataResult(ClipboardReadStatus.Empty) }
    var text = clipboardText
    if handle != 0 {
      try {
        if let systemText = await BrowserInterop.ReadSystemClipboard(handle) {
          text = systemText
          clipboardText = systemText
        }
      } catch (_ Exception) { }
    }
    if text.Length == 0 { return ClipboardDataResult(ClipboardReadStatus.Empty) }
    if !ClipboardTransfer.TextFits(text) {
      return ClipboardDataResult(ClipboardReadStatus.TooLarge, error: "Clipboard text exceeds 16 MiB")
    }
    let rep = TransferRepresentation("text/plain", Encoding.UTF8.GetBytes(text))
    return ClipboardDataResult(ClipboardReadStatus.Success,
      TransferData([]TransferRepresentation{rep}, Array.Empty[Uri]()))
  }

  protected override async func WriteClipboardAsync(data TransferData, intent ClipboardIntent) Task[ClipboardWriteResult] {
    if data.Uris.Count > 0 {
      return ClipboardWriteResult(DataTransferStatus.Unsupported, "Browser clipboard does not publish file URIs")
    }
    for rep in data.Representations {
      if String.Equals(rep.ContentType, "text/plain", StringComparison.OrdinalIgnoreCase) {
        let text = Encoding.UTF8.GetString(rep.Bytes.Span)
        if !ClipboardTransfer.TextFits(text) {
          return ClipboardWriteResult(DataTransferStatus.TooLarge, "Clipboard text exceeds 16 MiB")
        }
        clipboardText = text
        if handle != 0 {
          BrowserInterop.SetClipboardCache(handle, text, false)
          let _ = await BrowserInterop.WriteSystemClipboard(text)
        }
        return ClipboardWriteResult(DataTransferStatus.Success)
      }
    }
    return ClipboardWriteResult(DataTransferStatus.Unsupported, "Browser clipboard supports text/plain")
  }

  internal override func CreateRenderTarget(bridge EmbeddedWindowBridge) WindowRenderTarget {
    if BrowserInterop.IsSoftware(handle) {
      let target = SoftwareWindowTarget(Canvas2dSurfaceHost(handle))
      target.RasterizerWorkers = 1
      return target
    }
    return WebGpuWindowTarget(handle)
  }
  internal override async func DrainCloseCallbacks(window Window) void {
    ready = false
    while window.IsOpen {
      await Task.Delay(1)
      window.Close()
    }
  }
}

internal sealed class BrowserDownloadStream : MemoryStream {
  private let fileName string
  private var saved bool

  internal init(fileName string) {
    this.fileName = fileName
  }

  protected override func Dispose(disposing bool) {
    if disposing && !saved {
      saved = true
      let _ = BrowserInterop.SaveFile(fileName, Convert.ToBase64String(ToArray()))
    }
    base.Dispose(disposing)
  }
}
