package GooSoftwareRendererFixtures

import Goo
import System
import System.Diagnostics
import System.Linq
import System.Numerics

internal class InteractiveMemoryPresenter : SoftwarePresenter, SoftwareSurfaceHost {
    private let surface []uint32 = [1920 * 1080]uint32
    public prop SupportsPerPixelAlpha bool { get -> false }
    public func CreateSoftwarePresenter() SoftwarePresenter -> this
    public func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool {
        for row in damage.Y ... damage.Bottom {
            let offset = row * width + damage.X
            pixels.Slice(offset, damage.Width).CopyTo(surface.AsSpan(offset, damage.Width))
        }
        return true
    }
    internal func Matches(pixels ReadOnlySpan[uint32]) bool -> pixels.SequenceEqual(surface)
    public func Dispose() { }
}

internal class InteractiveScene(mode string, icon ImageSource?, editor TextEditorController?, progress State[float64]) : Cell {
    override func Build() Blob {
        let root = Container{Width: Percent(100), Height: Percent(100), BackgroundColor: Theme.Background}
        if mode.StartsWith("scroll-", StringComparison.Ordinal) {
            let list = Container{Width: 720, Height: 1000, OverflowX: Overflow.Hidden, OverflowY: Overflow.Scroll,
                ScrollbarVisibilityY: ScrollbarVisibility.Hidden, BackgroundColor: Theme.Background}
            let contents = Container{Width: 720, Height: 64000, FlexShrink: 0}
            for index in 0 ... 2000 {
                let row = Container{Width: 720, Height: 32, FlexShrink: 0, FlexDirection: FlexDirection.Row,
                    AlignItems: AlignItems.Center, Gap: 12, BorderRadius: 7,
                    BackgroundColor: index % 7 == 3 ? Theme.PanelRaised : Theme.Background}
                row.Add(Image{Source: icon!!, Width: 20, Height: 20})
                row.Add(Text{Content: "Row $index — Project notes", FontSize: 16, Color: Theme.Light})
                contents.Add(row)
            }
            list.Add(contents)
            root.Add(list)
        } else if editor != nil {
            root.Add(TextEditor{Controller: editor!!, Width: 800, Height: 900, FontSize: 16, TextWrap: TextWrap.Wrap,
                Color: Theme.Light, CaretColor: Theme.Warning, BackgroundColor: Theme.Panel,
                ScrollbarVisibilityY: ScrollbarVisibility.Hidden})
            if mode == "editor-blur" {
                root.Add(Shape{Position: PositionType.Absolute, Left: 240, Top: 548, Width: 60, Height: 40,
                    Path: PathsScene.Star, Fill: VectorPaint(Theme.Accent)})
                for top in []int32{32, 532} {
                    root.Add(Container{Position: PositionType.Absolute, Left: 44, Top: top, Width: 340, Height: 76,
                        BorderRadius: 8, BackdropBlur: 8, BackgroundColor: Color.Rgba(255, 255, 255, 40)})
                }
            }
        } else if mode == "hover" {
            let shadows = []BoxShadow{BoxShadow{OffsetY: 2, Blur: 4, Color: Color.Rgba(0, 0, 0, 150)}}
            for index in 0 ... 400 {
                root.Add(Container{Position: PositionType.Absolute, Left: 8 + (index % 20) * 92,
                    Top: 8 + (index / 20) * 52, Width: 80, Height: 40, BorderRadius: 6,
                    BackgroundColor: Theme.Panel, BoxShadows: shadows})
            }
        } else {
            root.Add(Container{Width: 96, Height: 96, BorderRadius: 8, BackgroundColor: Theme.Panel,
                Container{Width: progress.Value, Height: 14, BorderRadius: 6, BackgroundColor: Theme.Accent}})
        }
        return root
    }
}

func RunInteractiveBenchmark(args []string) int32 {
    if args.Length < 2 || args.Length > 5 {
        Console.Error.WriteLine("Usage: interactive <scroll-1|scroll-17|scroll-400|editor|editor-blur|hover|progress> [frames=300] [threads=4] [verify|baseline]")
        return 2
    }
    let mode = args[1]
    let scrollStep = switch mode {
        case "scroll-1": 1
        case "scroll-17": 17
        case "scroll-400": 400
        case "editor", "editor-blur", "hover", "progress": 0
        case _: -1
    }
    var count = 300
    var threads = 4
    let verify = args.Length == 5 && args[4] == "verify"
    let baseline = args.Length == 5 && args[4] == "baseline"
    if scrollStep < 0 || args.Length > 2 && (!Int32.TryParse(args[2], out count) || count <= 2)
        || args.Length > 3 && (!Int32.TryParse(args[3], out threads) || threads < 1 || threads > 8)
        || args.Length == 5 && !verify && !baseline { return 2 }

    const Width int32 = 1920
    const Height int32 = 1080
    let icon = scrollStep > 0 ? loadImage("local-rgba.png") : nil
    using let editor = if mode == "editor" || mode == "editor-blur" {
        TextEditorController(TextDocument(string.Join("\n", Enumerable.Repeat("Editing a line of text in the document.", 200))))
    } else { nil }
    let progress = State[float64](8.0)
    let window = Window{Background: Theme.Background, Root: InteractiveScene(mode, icon, editor, progress)}
    window.PrepareOffscreenPage(OffscreenRenderOptions(LayoutSize(Width, Height), 1.0, Theme.Background))
    let root = window.Tree!!
    editor?.Focus()
    let memory = InteractiveMemoryPresenter()
    using let target = SoftwareWindowTarget(memory, optimizeDamage: !baseline)
    target.RasterizerWorkers = threads
    target.MeasureFrames = true
    target.Resize(Width, Height)
    using let reference = SoftwareSceneRasterizer()
    reference.WorkerCount = threads
    let expected = verify ? [Width * Height]uint32 : Array.Empty[uint32]()
    let measurements = [count]SoftwareFrameMeasurement
    var mismatch = -1
    var steadyAllocBytes = 0L
    try {
        for index in 0 ... count {
            if scrollStep > 0 {
                let list = root.Children[0]
                let limit = 150 * scrollStep
                let offset = float32(limit - Math.Abs(index * scrollStep % (2 * limit) - limit))
                list.ScrollY = offset
                list.PlacedScrollY = offset
            } else if let active = editor {
                active.Execute(TextCommand.Insert("x"))
                window.UpdateTree(1.0 / 60.0)
                let node = root.Children[0]
                node.BlinkT = float64(index) / 60.0
            } else if mode == "hover" {
                if index > 0 {
                    let previous = root.Children[InteractiveCardIndex(index - 1)]
                    previous.BackgroundColor = Theme.Panel
                    previous.MarkSceneDirty()
                }
                let hovered = root.Children[InteractiveCardIndex(index)]
                hovered.BackgroundColor = Theme.PanelRaised
                hovered.MarkSceneDirty()
            } else {
                progress.Value = float64(8 + index % 89)
                window.UpdateTree(1.0 / 60.0)
            }
            let capture = if verify && mode == "progress" && index == 3 {
                if target.RequestCapture(root, nil, Theme.Background, Vector2.One) != WindowReadbackRequestStatus.Accepted {
                    throw InvalidOperationException("Interactive capture was not accepted")
                }
                target.TakeCaptureResult() ?? throw InvalidOperationException("Interactive capture was not ready")
            } else { nil }
            let allocStart = index >= 2 ? GC.GetAllocatedBytesForCurrentThread() : 0L
            target.BeginFrame()
            target.Render(root, nil, Theme.Background, Vector2.One, nil)
            target.Present()
            if index >= 2 { steadyAllocBytes += GC.GetAllocatedBytesForCurrentThread() - allocStart }
            measurements[index] = target.Measurement
            if scrollStep > 0 && index > 0 && target.Measurement.PresentDamage.IsEmpty {
                throw InvalidOperationException("Scroll did not present (offset=${root.Children[0].PlacedScrollY}, extent=${root.Children[0].ContentH})")
            }
            if verify {
                target.DrawFullReference(reference, expected)
                if let result = capture {
                    if target.Measurement.RasterDamage.Width > 96 || target.Measurement.RasterDamage.Height > 96 {
                        throw InvalidOperationException("Capture invalidated undamaged pixels in the next frame")
                    }
                    let bytes = result.Pixels
                    for pixel in 0 ... expected.Length {
                        let packed = expected[pixel]
                        let offset = pixel * 4
                        if bytes[offset] != uint8(packed >> 16) || bytes[offset + 1] != uint8(packed >> 8)
                            || bytes[offset + 2] != uint8(packed) || bytes[offset + 3] != uint8(packed >> 24) {
                            throw InvalidOperationException("Interactive capture differs from the full redraw")
                        }
                    }
                }
                let actual = target.RetainedPixels.AsSpan()
                if (!actual.SequenceEqual(expected) || !memory.Matches(expected)) && mismatch < 0 {
                    mismatch = index
                    for pixel in 0 ... expected.Length {
                        if actual[pixel] != expected[pixel] {
                            Console.Error.WriteLine("first-mismatch: x=${pixel % Width} y=${pixel / Width} actual=${actual[pixel]:X8} expected=${expected[pixel]:X8}")
                            break
                        }
                    }
                }
            }
        }
    } finally {
        window.Close()
        icon?.Dispose()
    }

    let samples = [count - 2]float64
    let reasons = [Enum.GetValues[SoftwareFullRedrawReason]().Length]int32
    var totalDamage int64
    var haloFrames = 0
    Console.WriteLine("frame,damage_pixels,damage_rows,raster_pixels,raster_ms,present_ms,full_redraw")
    for index in 0 ... count {
        let sample = measurements[index]
        let damage = sample.PresentDamage.Width * sample.PresentDamage.Height
        let raster = sample.RasterDamage.Width * sample.RasterDamage.Height
        let rasterMs = float64(sample.RasterTicks) * 1000.0 / Stopwatch.Frequency
        let presentMs = float64(sample.PresentTicks) * 1000.0 / Stopwatch.Frequency
        Console.WriteLine("$index,$damage,${sample.PresentDamage.Height},$raster,${rasterMs:F4},${presentMs:F4},${sample.FullRedraw}")
        if index >= 2 {
            samples[index - 2] = rasterMs + presentMs
            reasons[int32(sample.FullRedraw)]++
            totalDamage += damage
            if raster > damage && raster < Width * Height { haloFrames++ }
        }
    }
    if mode == "editor-blur" && verify {
        Console.WriteLine("software-interactive-halo: partial_halo_frames=$haloFrames")
        if haloFrames == 0 { return 1 }
    }
    Array.Sort(samples)
    let median = (samples[(samples.Length - 1) / 2] + samples[samples.Length / 2]) / 2.0
    let p95 = samples[int32(Math.Ceiling(samples.Length * 0.95)) - 1]
    let p99 = samples[int32(Math.Ceiling(samples.Length * 0.99)) - 1]
    let max = samples[samples.Length - 1]
    let damagePercent = float64(totalDamage) * 100.0 / (int64(Width) * Height * samples.Length)
    let allocPerFrame = steadyAllocBytes / int64(samples.Length)
    Console.WriteLine("software-interactive: scene=$mode threads=$threads frames=$count median_ms=${median:F3} p95_ms=${p95:F3} p99_ms=${p99:F3} max_ms=${max:F3} alloc_bytes_per_op=$allocPerFrame mean_damage_pct=${damagePercent:F3} full_invalidated=${reasons[1]} full_scale=${reasons[2]} full_text=${reasons[3]} full_scene=${reasons[4]} baseline=$baseline verified=$verify mismatch=$mismatch")
    return mismatch >= 0 || !verify && !baseline && (p99 > 3.5 || max > 6.0) ? 1 : 0
}

private func InteractiveCardIndex(index int32) int32 {
    let row = index / 20 % 20
    let column = index % 20
    return row * 20 + (row % 2 == 0 ? column : 19 - column)
}
