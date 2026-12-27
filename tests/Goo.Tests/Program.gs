package GooTests

import Goo
import System

func Main(args[]string) int32 {
    var mode = "all"
    var filter string? = nil
    var junitPath string? = nil
    var updateGoldens = false
    var updateApi = false

    for arg in args {
        if arg == "--update-goldens" {
            updateGoldens = true
        } else if arg == "--update-api" {
            updateApi = true
        } else if arg.StartsWith("--mode=", StringComparison.Ordinal) {
            mode = arg[7 ..]
        } else if arg.StartsWith("--filter=", StringComparison.Ordinal) {
            filter = arg[9 ..]
        } else if arg.StartsWith("--junit=", StringComparison.Ordinal) {
            junitPath = arg[8 ..]
        } else if arg == "--gpu" || arg == "--vulkan" {
            mode = "gpu"
        } else if arg == "--help" || arg == "-h" {
            Console.WriteLine("Usage: Goo.Tests [--mode=all|api|behavior|goldens|gpu] [--filter=<substr>] [--update-goldens] [--update-api] [--junit=<path>]")
            return 0
        } else {
            Console.Error.WriteLine("Unknown argument: $arg")
            return 2
        }
    }

    let isGpuMode = mode == "gpu" || mode == "vulkan"

    // Latch renderer preference before any OffscreenRenderSession or Window is created.
    if isGpuMode {
        Application.Renderer = RendererPreference.Gpu
    } else {
        Application.Renderer = RendererPreference.Software
    }

    Check.ResetAssertions()
    let runner = TestRunner()

    if isGpuMode {
        GoldenSuite.RegisterGpuGoldens(runner)
        BehaviorCoreSuite.RegisterNativeWindows(runner)
        runner.Add("Regressions", "OffscreenRenderDrawsPortals", () -> BehaviorCoreSuite.TestOffscreenPortals(), false)
        BehaviorHeadlessSuite.RegisterShapes(runner)
        BehaviorElementSuite.RegisterPainting(runner)
    } else {
        if mode == "all" || mode == "api" {
            ApiContractSuite.Register(runner, updateApi)
            ApiExerciseRegistry.Register(runner)
        }
        if mode == "all" || mode == "behavior" {
            BehaviorCoreSuite.Register(runner)
            BehaviorHeadlessSuite.Register(runner)
            BehaviorLayoutTextSuite.Register(runner)
            BehaviorInputMediaSuite.Register(runner)
            BehaviorWheelSuite.Register(runner)
            BehaviorTextPaintSuite.Register(runner)
            BehaviorRebuildSuite.Register(runner)
            BehaviorErrorSuite.Register(runner)
            BehaviorPrecedenceSuite.Register(runner)
            BehaviorElementSuite.Register(runner)
            BehaviorCustomLayoutSuite.Register(runner)
            BehaviorInputRuleSuite.Register(runner)
            BehaviorValueSuite.Register(runner)
            BehaviorIdentitySuite.Register(runner)
            BehaviorMistakeSuite.Register(runner)
        }
        if mode == "all" || mode == "goldens" {
            GoldenSuite.RegisterSoftwareGoldens(runner, updateGoldens)
        }
    }

    return runner.Execute(filter, junitPath)
}
