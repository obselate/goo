package GooCases

import Goo
import System
import System.Diagnostics
import System.Linq

func Main(args []string) {
    Application.Renderer = RendererPreference.Software
    FontSource.FromPath("Test", "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf").Register()

    if args is ["performance", var name, var count] {
        Measure(Performance.Cases.Single(c -> c.Item1 == name).Item2(), int32.Parse(count))
        return
    }

    let cases = [](string, Func[string]){ ...Values.Cases, ...Cells.Cases, ...Styles.Cases, ...Layouts.Cases, ...Elements.Cases, ...Painting.Cases, ...Inputs.Cases, ...Texts.Cases, ...Motions.Cases, ...Access.Cases, ...Windows.Cases, ...Members.Cases, ...Details.Cases, ...Trees.Cases, ...Editing.Cases, ...Formats.Cases, ...Pixels.Cases, ...Ways.Cases, ...Limits.Cases }
    let first = args is ["--after", var id] ? Array.FindIndex(cases, c -> c.Item1 == id) + 1 : 0
    for (id, run) in cases[first..] {
        // The name comes first, so that a report can tell which case ended the program.
        Console.Write("$id\t")
        Console.WriteLine("${Result(run)}\t${Bytes(run)}")
    }
}

func Measure(work Action, count int32) {
    for _ in 0 ... 3 { work() }
    let bytes = GC.GetTotalAllocatedBytes(true)
    let start = Stopwatch.GetTimestamp()
    for _ in 0 ... count { work() }
    let time = Stopwatch.GetElapsedTime(start)
    Console.WriteLine("${GC.GetTotalAllocatedBytes(true) - bytes}\t${time.Ticks}")
}

func Result(run Func[string]) string {
    try {
        return run()
    } catch (error Exception) {
        return "${error.GetType().Name}: ${error.Message.ReplaceLineEndings(" ")}"
    } finally {
        CloseAll()
    }
}

// The second run shows what the case costs when everything is warm.
func Bytes(run Func[string]) int64 {
    let before = GC.GetAllocatedBytesForCurrentThread()
    let _ = Result(run)
    return GC.GetAllocatedBytesForCurrentThread() - before
}
