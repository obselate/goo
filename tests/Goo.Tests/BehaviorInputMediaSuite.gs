package GooTests

import Goo
import Goo.Audio
import Goo.Embedding
import System
import System.Collections.Generic
import System.IO
import System.Linq
import System.Text
import System.Threading
import System.Threading.Tasks

internal sealed class InputFocusCell : Cell {
    internal let Btn1 ElementHandle = ElementHandle()
    internal let Btn2 ElementHandle = ElementHandle()
    internal let DragSrc ElementHandle = ElementHandle()
    internal let DropDst ElementHandle = ElementHandle()
    internal let EntryHandle ElementHandle = ElementHandle()
    internal var Btn1Clicks int32
    internal var Btn2Clicks int32
    internal var DroppedText string = ""
    internal var DragEnded bool
    internal var EntryText string = ""

    protected override func Build() Blob -> Column{
        Width: Length.Px(320),
        Height: Length.Px(240),
        Gap: Length.Px(8),
        Padding: Edges(8),
        Children: []Blob{
            Row{
                Gap: Length.Px(8),
                Children: []Blob{
                    Button{
                        OnClick: () -> { Btn1Clicks++ },
                        Handle: Btn1,
                        Width: Length.Px(100),
                        Height: Length.Px(36),
                        Accessibility: Accessibility{ Name: "Primary Action", Description: "Triggers primary click" },
                        Children: []Blob{ Text("First") }
                    },
                    Button{
                        OnClick: () -> { Btn2Clicks++ },
                        Handle: Btn2,
                        Width: Length.Px(100),
                        Height: Length.Px(36),
                        Accessibility: Accessibility{ Name: "Secondary Action" },
                        Children: []Blob{ Text("Second") }
                    }
                }
            },
            Row{
                Gap: Length.Px(8),
                Children: []Blob{
                    Container{
                        Handle: DragSrc,
                        Width: Length.Px(80),
                        Height: Length.Px(36),
                        BackgroundColor: Color.Rgb(50, 120, 220),
                        DragSource: DragSource(
                            (_ DragStartEvent) -> DragData("drag-payload", DragEffect.Copy),
                            (_ DragEndEvent) -> { DragEnded = true }
                        )
                    },
                    Container{
                        Handle: DropDst,
                        Width: Length.Px(80),
                        Height: Length.Px(36),
                        BackgroundColor: Color.Rgb(40, 160, 90),
                        DropTarget: DropTarget(
                            (ev DragEvent) -> DragEffect.Copy,
                            (ev DragEvent) -> {
                                if ev.Kind == DragEventKind.Drop {
                                    DroppedText = ev.Data.Value as string? ?? ""
                                }
                            }
                        )
                    }
                }
            },
            TextEntry{
                Handle: EntryHandle,
                Width: Length.Px(220),
                Height: Length.Px(32),
                Value: EntryText,
                OnChange: (val string) -> { EntryText = val }
            }
        }
    }
}

internal shared class BehaviorInputMediaSuite {
    internal func Register(runner TestRunner) {
        runner.Add("InputFocus", "PointerHitTestButtonFocusTraversalDragDropAndClipboard", () -> TestInputFocusDragClipboard(), false)
        runner.Add("InputFocus", "TextEntryTypingAndImeComposition", () -> TestTextEntryAndIme(), false)
        runner.Add("Accessibility", "SemanticTreePublicationHitTestAndActions", () -> TestAccessibility(), false)
        runner.Add("Media", "ImageDecodePngJpegWebpGifLimitsAndDynamicUpdate", () -> TestImages())
        runner.Add("Media", "SvgParseErrorHandlingAndShaderData", () -> TestSvgAndShaders())
        runner.Add("Audio", "SoundPlayerWavDecodeClampingStreamingAndDevices", () -> TestAudio(), false)
        runner.Add("Diagnostics", "DevToolsAttachWindowMetricsAndApplicationGuards", () -> TestDiagnosticsAndApp(), false)
    }

    private func TestInputFocusDragClipboard() {
        let cell = InputFocusCell{}
        using let host = TestHost()
        let win = host.Mount(cell, 320, 240)

        let b1 = cell.Btn1.BorderBox
        let cx = b1.X + b1.Width * 0.5
        let cy = b1.Y + b1.Height * 0.5
        host.Input.PointerMove(1L, PointerDevice.Mouse, cx, cy, default(KeyModifiers), 0.0F)
        host.Input.PointerPress(1L, PointerDevice.Mouse, cx, cy, PointerButton.Primary, default(KeyModifiers), 1.0F)
        host.Input.PointerRelease(1L, PointerDevice.Mouse, cx, cy, PointerButton.Primary, default(KeyModifiers), 0.0F)
        host.Pump(1)
        Check.Equal(1, cell.Btn1Clicks, "Pointer click must invoke Button 1 OnClick")

        host.Input.KeyPress(Key.Tab, default(KeyModifiers))
        host.Input.KeyRelease(Key.Tab)
        host.Input.KeyPress(Key.Enter, default(KeyModifiers))
        host.Input.KeyRelease(Key.Enter)
        host.Pump(1)
        Check.True(cell.Btn1Clicks + cell.Btn2Clicks >= 2, "Tab + Enter must activate focused button")

        let started = host.Input.BeginDrag(cell.DragSrc)
        Check.True(started, "BeginDrag must start drag from mounted DragSource")
        let accepted = host.Input.UpdateDrag(cell.DropDst)
        Check.True(accepted, "UpdateDrag must negotiate Copy with DropTarget")
        let dropped = host.Input.DropDrag()
        Check.True(dropped, "DropDrag must deliver drop to DropTarget")
        Check.Equal("drag-payload", cell.DroppedText)
        Check.True(cell.DragEnded)

        let wrote = win.Clipboard.WriteTextAsync("goo-fast-clipboard").GetAwaiter().GetResult()
        Check.True(wrote)
        let readBack = win.Clipboard.ReadTextAsync().GetAwaiter().GetResult()
        Check.Equal("goo-fast-clipboard", readBack)

        let tdata = TransferData(
            []TransferRepresentation{TransferRepresentation("text/plain", ReadOnlyMemory[uint8](Encoding.UTF8.GetBytes("binary-ok")))},
            Array.Empty[Uri]()
        )
        Check.True(win.Clipboard.WriteAsync(tdata, ClipboardIntent.Copy).GetAwaiter().GetResult())
        let formats = win.Clipboard.GetFormatsAsync().GetAwaiter().GetResult()
        Check.Equal(1, formats.Count())
        Check.Equal("text/plain", formats[0])
        let roundTrip = Check.NotNull(win.Clipboard.ReadAsync([]string{"text/plain"}).GetAwaiter().GetResult())
        Check.Equal("binary-ok", Encoding.UTF8.GetString(roundTrip.Representations[0].Bytes.ToArray()))
    }

    private func TestTextEntryAndIme() {
        let cell = InputFocusCell{}
        using let host = TestHost()
        let _ = host.Mount(cell, 320, 240)

        let m = cell.EntryHandle.BorderBox
        let cx = m.X + m.Width * 0.5
        let cy = m.Y + m.Height * 0.5
        host.Input.PointerPress(1L, PointerDevice.Mouse, cx, cy, PointerButton.Primary, default(KeyModifiers), 1.0F)
        host.Input.PointerRelease(1L, PointerDevice.Mouse, cx, cy, PointerButton.Primary, default(KeyModifiers), 0.0F)
        host.Pump(1)

        let _ = host.Input.CommitText("Goo")
        host.Pump(1)
        Check.Equal("Goo", cell.EntryText)

        let _ = host.Input.SetComposition("!", 0, 1)
        host.Pump(1)
        let snap = host.Input.Editor
        Check.True(snap.HasValue, "Focused TextEntry must publish FocusedEditorSnapshot")
        let _ = host.Input.CancelComposition()
        let _ = host.Input.CommitText(" Fast")
        host.Pump(1)
        Check.Equal("Goo Fast", cell.EntryText)
    }

    private func TestAccessibility() {
        let cell = InputFocusCell{}
        using let host = TestHost()
        let adapter = TestAccessibilityAdapter()
        host.AccessibilityAdapter = adapter
        let win = host.Mount(cell, 320, 240)
        Check.Equal[AccessibilityAdapter?](adapter, AccessibilityHost.GetAdapter(win))
        Check.True(adapter.Updates >= 1, "AccessibilityAdapter must receive initial semantic tree update")
        let tree = Check.NotNull(adapter.LastTree)
        let root = Check.NotNull(tree.Root)

        let primary = FindNodeByName(root, "Primary Action")
        let found = Check.NotNull(primary, "Semantic tree must expose Primary Action button")
        Check.Equal(AccessibilityRole.Button, found.Role)
        Check.Equal("Triggers primary click", found.Description)

        let hit = host.AccessibilityHitTest(found.Bounds.X + found.Bounds.Width * 0.5, found.Bounds.Y + found.Bounds.Height * 0.5)
        Check.True(hit.HasValue, "AccessibilityHitTest must locate semantic button")

        let acted = AccessibilityHost.PerformAction(win, found.Id, AccessibilityActionRequest(AccessibilityAction.Activate))
        Check.True(acted, "Accessibility Activate action must succeed")
        host.Pump(1)
        Check.Equal(1, cell.Btn1Clicks, "Accessibility Activate must invoke button OnClick")
    }

    private func FindNodeByName(node AccessibilityNode, name string) AccessibilityNode? {
        if node.Name == name { return node }
        for child in node.Children {
            if let hit = FindNodeByName(child, name) { return hit }
        }
        return nil
    }

    private func TestImages() {
        for file in []string{
            "local-rgba.png", "local-rgb.jpg", "local-cmyk.jpg",
            "local-lossless-alpha.webp", "local-lossy.webp", "local-animated.webp",
            "local-transparent.gif", "local-animated.gif"
        } {
            using let img = ImageSource.FromFile(TestPaths.Asset(file))
            Check.True(img.Width > 0 && img.Height > 0, "Decoded $file must have positive dimensions")
        }

        let raw = []uint8{
            255, 0, 0, 255,   0, 255, 0, 255,
            0, 0, 255, 255,   255, 255, 0, 255
        }
        using let src = ImageSource(2, 2, raw)
        let pngBytes = src.EncodePng()
        Check.True(pngBytes.Length > 20)
        using let decoded = ImageSource.FromBytes(ReadOnlyMemory[uint8](pngBytes))
        Check.Equal(2, decoded.Width)
        Check.Equal(2, decoded.Height)
        let readPixels = [16]uint8
        decoded.CopyStraightPixels(readPixels.AsSpan())
        Check.Equal(uint8(255), readPixels[0])
        Check.Equal(uint8(255), readPixels[5])

        using let cropped = src.Crop(1, 0, 1, 2)
        Check.Equal(1, cropped.Width)
        Check.Equal(2, cropped.Height)

        using let resized = src.Resize(4, 4)
        Check.Equal(4, resized.Width)
        Check.Equal(4, resized.Height)

        let tinyLimit = ImageDecodeOptions{ MaxPixelsPerSide: 1 }
        let _ = Check.Throws[ImageLimitException](() -> {
            using let _ = ImageSource.FromBytes(ReadOnlyMemory[uint8](pngBytes), tinyLimit)
        })

        using let dyn = DynamicImageSource(src, false)
        let updated = []uint8{
            10, 20, 30, 255,  40, 50, 60, 255,
            70, 80, 90, 255,  100, 110, 120, 255
        }
        dyn.Publish(2, 2, ReadOnlySpan[uint8](updated))
        let dynBuf = [16]uint8
        dyn.CopyStraightPixels(dynBuf.AsSpan())
        Check.Equal(uint8(10), dynBuf[0])
        Check.Equal(uint8(120), dynBuf[14])
    }

    private func TestSvgAndShaders() {
        let svg = SvgSource.Parse("<svg viewBox=\"0 0 64 48\"><circle cx=\"32\" cy=\"24\" r=\"16\" fill=\"#22aa88\"/></svg>")
        Check.Equal(64.0, svg.ViewBoxWidth)
        Check.Equal(48.0, svg.ViewBoxHeight)

        let _ = Check.Throws[SvgParseException](() -> { let _ = SvgSource.Parse("<svg><unclosed") })

        using let sd = ShaderData([]uint8{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16})
        Check.Equal(16, sd.ByteLength)
        let v0 = sd.ContentVersion
        sd.Publish([]uint8{16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1})
        Check.True(sd.ContentVersion > v0, "ShaderData.Publish must advance ContentVersion")
        sd.Dispose()
        Check.True(sd.IsDisposed)
    }

    private func TestAudio() {
        for (bits, flt, ext) in [](int32, bool, bool){
            (8, false, false), (16, false, false), (24, false, false),
            (32, true, false), (16, false, true), (32, true, true)
        } {
            let wav = BuildWav(bits, flt, ext)
            let decoded = SoundSource.FromWav(wav)
            Check.Equal(8000, decoded.SampleRate)
            Check.Equal(1, decoded.Channels)
            Check.True(decoded.Duration > TimeSpan.Zero)
        }

        let _ = Check.Throws[InvalidDataException](() -> { let _ = SoundSource.FromWav([]uint8{1, 2, 3, 4}) })

        using let devices = SoundPlayer.EnumerateOutputDevices()
        Check.NotNull(devices.Devices)

        if let player = SoundPlayer.TryOpen() {
            using let owned = player
            let cue = SoundSource(8000, 1, []float32{-2.0F, 0.5F, -0.5F, 2.0F})
            if let pb = owned.TryPlay(cue, 0.75F) {
                using let playback = pb
                Check.Approx(0.75, float64(playback.Gain), 0.01)
                playback.Gain = 0.25F
                Check.Approx(0.25, float64(playback.Gain), 0.01)
                playback.Pause()
                playback.Resume()
                playback.Stop()
                Check.Equal(SoundPlaybackStatus.Stopped, playback.Status)
            }
            let streamSrc = SoundStreamSource(8000, 2, (buf[]float32, frames int32) -> 0)
            if let spb = owned.TryPlay(streamSrc, 0.5F) {
                using let splay = spb
                splay.Stop()
            }
            owned.StopAll()
        }
    }

    private func TestDiagnosticsAndApp() {
        Application.Configure(typeof(BehaviorInputMediaSuite).Assembly)
        let _ = Check.Throws[InvalidOperationException](() -> Application.Configure(typeof(object).Assembly))
        let _ = Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Application.AcquireSingleInstance([]string{}, TimeSpan.Zero) })

        using let host = TestHost()
        let win = host.Mount(ProbeCell{}, 320, 240, 2)
        Check.Equal(320.0, win.Size.Width)
        Check.Equal(240.0, win.Size.Height)

        host.UpdateSafeAreaInsets(Edges(12, 0, 16, 0))
        Check.Equal(Length.Px(12), host.SafeAreaInsets.Top)
        host.UpdateKeyboardInsets(Edges(0, 0, 180, 0))
        Check.Equal(Length.Px(180), host.KeyboardInsets.Bottom)
        host.UpdatePreferences(PlatformPreferences{ Theme: SystemTheme.Dark, ReducedMotion: true })
        Check.Equal(SystemTheme.Dark, host.Preferences.Theme)
        Check.True(host.Preferences.ReducedMotion == true)

        host.Suspend()
        Check.True(host.IsSuspended)
        host.Resume()
        Check.False(host.IsSuspended)

        using let dev = DevTools.Attach(win, false)
        Check.NotNull(dev)
    }

    internal func BuildWav(bits int32, floating bool, extensible bool)[]uint8 {
        using let ms = MemoryStream()
        using let w = BinaryWriter(ms)
        let fmtSize = if extensible { 40 } else { 16 }
        let dataSize = bits / 8 * 2
        w.Write(0x46464952u)
        w.Write(uint32(20 + fmtSize + dataSize))
        w.Write(0x45564157u)
        w.Write(0x20746d66u)
        w.Write(uint32(fmtSize))
        w.Write(uint16(if extensible { 65534 } else if floating { 3 } else { 1 }))
        w.Write(uint16(1))
        w.Write(8000u)
        w.Write(uint32(8000 * bits / 8))
        w.Write(uint16(bits / 8))
        w.Write(uint16(bits))
        if extensible {
            w.Write(uint16(22))
            w.Write(uint16(bits))
            w.Write(4u)
            w.Write(if floating { 3u } else { 1u })
            w.Write(0x00100000u)
            w.Write(0xAA000080u)
            w.Write(0x719B3800u)
        }
        w.Write(0x61746164u)
        w.Write(uint32(dataSize))
        if floating {
            w.Write(-2.0F)
            w.Write(2.0F)
        } else if bits == 8 {
            w.Write(uint8(0))
            w.Write(uint8(255))
        } else if bits == 16 {
            w.Write(int16(-32768))
            w.Write(int16(32767))
        } else {
            w.Write([]uint8{0, 0, 128, 255, 255, 127})
        }
        return ms.ToArray()
    }
}
