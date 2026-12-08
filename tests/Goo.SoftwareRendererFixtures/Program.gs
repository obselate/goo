package GooSoftwareRendererFixtures

import Goo
import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.Numerics

func Main(rawArgs[]string) int32 {
    Application.Configure("Goo software renderer fixtures", "1.0", "org.goo.software.renderer.fixtures")
    let filtered = List[string]()
    var argIndex = 0
    while argIndex < rawArgs.Length {
        if rawArgs[argIndex] == "--renderer" {
            if argIndex + 1 >= rawArgs.Length {
                Console.Error.WriteLine("--renderer requires auto, vulkan, or software.")
                return 2
            }
            Application.Renderer = switch rawArgs[argIndex + 1] {
                case "auto": RendererPreference.Automatic
                case "vulkan": RendererPreference.Vulkan
                case "software": RendererPreference.Software
                case _: {
                    Console.Error.WriteLine("Unknown renderer: " + rawArgs[argIndex + 1])
                    return 2
                }
            }
            argIndex += 2
            continue
        }
        filtered.Add(rawArgs[argIndex])
        argIndex++
    }
    let args = filtered.ToArray()
    if args.Length > 0 && args[0] == "interactive" { return RunInteractiveBenchmark(args) }
    let scenes = Dictionary[string, Func[Cell]]{["shapes"] = () -> ShapesScene(), ["text"] = () -> TextScene(), ["borders"] = () -> BordersScene(),
        ["transforms"] = () -> TransformsScene(), ["images"] = () -> ImagesScene(), ["paths"] = () -> PathsScene(),
        ["shadows"] = () -> ShadowsScene(), ["layers"] = () -> LayersScene(), ["textstyles"] = () -> TextStylesScene(),
        ["transformedcontent"] = () -> TransformedContentScene()}
    let scene = args.Length > 1 ? args[1] : Environment.GetEnvironmentVariable("GOO_RENDER_SCENE") ?? "shapes"
    if args.Length == 0 {
        Application.Run(Window{Title: "Goo software renderer fixtures", Size: LayoutSize(1440, 900),
            Background: Theme.Background, Root: scenes[scene](), Scenes: scenes, VSync: false})
        return 0
    }

    let benchmark = (args.Length == 4 || args.Length == 5) && args[0] == "benchmark"
    if !scenes.TryGetValue(scene, out var factory) || (!benchmark && (args.Length != 3 || args[0] != "region")) {
        Console.Error.WriteLine("Usage: [--renderer auto|vulkan|software] benchmark <scene> <width>x<height> <count> [threads] | region <scene> <width>x<height>")
        return 2
    }
    let size = args[2].Split('x')
    var count = 0
    if size.Length != 2 || !Int32.TryParse(size[0], out var width) || !Int32.TryParse(size[1], out var height)
        || width <= 0 || height <= 0 || (benchmark && (!Int32.TryParse(args[3], out count) || count <= 0)) {
        Console.Error.WriteLine("The width, height and benchmark count must be positive integers.")
        return 2
    }

    let window = Window{Background: Theme.Background, Root: factory()}
    window.PrepareOffscreenPage(OffscreenRenderOptions{ Size: LayoutSize(width, height), PixelWidth: width, PixelHeight: height,
        Background: Theme.Background, MaxBytes: 536870912 })
    let compiler = VulkanSceneCompiler()
    using let atlases = VulkanTextAtlasSet(1048576uL)
    let text = VulkanTextScene(atlases, VulkanColorGlyphAtlas(nativeBudgetBytes: 32uL * 1024uL * 1024uL, deferOfflineUploads: false))
    let images = SoftwareImageScene()
    compiler.SetImageScene(images)
    compiler.SetTextScene(text)
    text.BeginCompile(uint64.MaxValue, 1.0F)
    compiler.Compile(window.Tree, Theme.Background, float32(width), float32(height))
    let frame = compiler.Frame
    VulkanWindowTarget.ScaleSceneFrame(frame, 1.0F, 1.0F)

    using let rasterizer = SoftwareSceneRasterizer()
    if !benchmark { rasterizer.WorkerCount = 1 }
    if args.Length == 5 {
        if !Int32.TryParse(args[4], out var threads) || threads < 1 || threads > 8 {
            Console.Error.WriteLine("The thread count must be from 1 to 8.")
            return 2
        }
        rasterizer.WorkerCount = threads
    }
    let pixels = [checked(width * height)]uint32
    let pixelBuffer = SoftwarePixelBuffer.FromWords(pixels, pixels.Length)
    let full = VulkanDamageRegion{Width: width, Height: height}
    let start = Stopwatch.GetTimestamp()
    rasterizer.Rasterize(frame, text, atlases, Vector2.One, pixelBuffer, width, height, full, images)
    if benchmark {
        let cold = Stopwatch.GetElapsedTime(start).TotalMilliseconds.ToString("F3", CultureInfo.InvariantCulture)
        Console.WriteLine("software-benchmark-cold: scene=$scene size=${width}x${height} threads=${rasterizer.WorkerCount} ms=$cold skipped=${rasterizer.SkippedDraws}")
        for index in 1 ... 20 { rasterizer.Rasterize(frame, text, atlases, Vector2.One, pixelBuffer, width, height, full, images) }
        let times = [count]float64
        let allocBefore = GC.GetAllocatedBytesForCurrentThread()
        for index in 0 ... count {
            let warmStart = Stopwatch.GetTimestamp()
            rasterizer.Rasterize(frame, text, atlases, Vector2.One, pixelBuffer, width, height, full, images)
            times[index] = Stopwatch.GetElapsedTime(warmStart).TotalMilliseconds
        }
        let allocPerOp = (GC.GetAllocatedBytesForCurrentThread() - allocBefore) / int64(count)
        Array.Sort(times)
        let median = ((times[(count - 1) / 2] + times[count / 2]) / 2.0).ToString("F3", CultureInfo.InvariantCulture)
        let p95 = times[int32(Math.Ceiling(count * 0.95)) - 1].ToString("F3", CultureInfo.InvariantCulture)
        let p99 = times[int32(Math.Ceiling(count * 0.99)) - 1].ToString("F3", CultureInfo.InvariantCulture)
        let max = times[count - 1].ToString("F3", CultureInfo.InvariantCulture)
        Console.WriteLine("software-benchmark: scene=$scene size=${width}x${height} threads=${rasterizer.WorkerCount} median_ms=$median p95_ms=$p95 p99_ms=$p99 max_ms=$max alloc_bytes_per_op=$allocPerOp skipped=${rasterizer.SkippedDraws}")
        return 0
    }

    let before = ReadOnlySpan[uint32](pixels).ToArray()
    let halfWidth = Math.Max(1, width / 2)
    let halfHeight = Math.Max(1, height / 2)
    let regions = []VulkanDamageRegion{
        VulkanDamageRegion{Width: halfWidth, Height: halfHeight},
        VulkanDamageRegion{X: width / 4, Y: height / 4, Width: halfWidth, Height: halfHeight},
        VulkanDamageRegion{X: width - halfWidth, Y: height - halfHeight, Width: halfWidth, Height: halfHeight},
    }
    var identical = true
    for region in regions {
        rasterizer.Rasterize(frame, text, atlases, Vector2.One, pixelBuffer, width, height, region, images)
        identical = ReadOnlySpan[uint32](pixels).SequenceEqual(before) && identical
    }
    using let threaded = SoftwareSceneRasterizer()
    threaded.WorkerCount = 4
    threaded.Rasterize(frame, text, atlases, Vector2.One, pixelBuffer, width, height, full, images)
    let threadsIdentical = ReadOnlySpan[uint32](pixels).SequenceEqual(before)
    let outcome = identical ? "true" : "false"
    let threadOutcome = threadsIdentical ? "true" : "false"
    Console.WriteLine("software-region: scene=$scene identical=$outcome threads_identical=$threadOutcome")
    return identical && threadsIdentical ? 0 : 1
}
