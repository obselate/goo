#!/usr/bin/env dotnet
#:include *.cs
using System.Diagnostics;
using Goo;

Application.Renderer = RendererPreference.Software;
FontSource.FromPath("Test", "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf").Register();

if (args is ["performance", var name, var count])
{
    var work = Performance.Cases.Single(c => c.Item1 == name).Item2();
    for (var i = 0; i < 3; i++) work();
    var bytes = GC.GetTotalAllocatedBytes(true);
    var start = Stopwatch.GetTimestamp();
    for (var i = 0; i < int.Parse(count); i++) work();
    var time = Stopwatch.GetElapsedTime(start);
    Console.WriteLine($"{GC.GetTotalAllocatedBytes(true) - bytes}\t{time.Ticks}");
    return;
}

(string Id, Func<string> Run)[] cases =
[
    .. Values.Cases, .. Cells.Cases, .. Styles.Cases, .. Layouts.Cases, .. Elements.Cases, .. Painting.Cases, .. Inputs.Cases,
    .. Texts.Cases, .. Motions.Cases, .. Access.Cases, .. Windows.Cases, .. Members.Cases, .. Details.Cases,
    .. Trees.Cases, .. Editing.Cases, .. Formats.Cases, .. Pixels.Cases, .. Ways.Cases, .. Limits.Cases
];
var first = args is ["--after", var id] ? Array.FindIndex(cases, c => c.Id == id) + 1 : 0;
foreach (var test in cases[first..])
{
    // The name comes first, so that a report can tell which case ended the program.
    Console.Write($"{test.Id}\t");
    Console.WriteLine($"{Result(test.Run)}\t{Bytes(test.Run)}");
}

static string Result(Func<string> run)
{
    try
    {
        return run();
    }
    catch (Exception error)
    {
        return $"{error.GetType().Name}: {error.Message.ReplaceLineEndings(" ")}";
    }
    finally
    {
        Kit.CloseAll();
    }
}

// The second run shows what the case costs when everything is warm.
static long Bytes(Func<string> run)
{
    var before = GC.GetAllocatedBytesForCurrentThread();
    Result(run);
    return GC.GetAllocatedBytesForCurrentThread() - before;
}
