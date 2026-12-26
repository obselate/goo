// Runs every case in every language, compares the results with cases.json and the cost with the baseline.
//   dotnet run report.cs -- [--goo <version>] [--language <id>] [--no-build] [--save-baseline]
// --goo tests a released package. Without it, the checkout is tested.
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

const int Rounds = 2;
const double Noise = 0.02, PowerShellNoise = 0.10;

var root = Folder();
var artifacts = Path.Combine(root, "artifacts");
var rid = RuntimeInformation.RuntimeIdentifier;
var baselinePath = Path.Combine(root, "baseline", $"{rid}.tsv");
string? Option(string name) => args.SkipWhile(a => a != name).Skip(1).FirstOrDefault();
var goo = Option("--goo");
string[] gooArgs = goo is null ? [] : [$"-p:GooVersion={goo}"];
Language[] languages =
[
    new("csharp", "C#", "csharp.cs"), new("fsharp", "F#", "fsharp.fsproj"), new("visualbasic", "Visual Basic", "visualbasic.vbproj"),
    new("gsharp", "G#", "gsharp.gsproj"), new("powershell", "PowerShell", null)
];
if (Option("--language") is { } only) languages = [.. languages.Where(l => l.Id == only)];
var list = JsonSerializer.Deserialize(File.ReadAllText(Path.Combine(root, "cases.json")), Json.Default.Cases)!;
var tests = list.All.SelectMany(area => area.Value.Select(c => new Test(area.Key, c.Key, c.Value, list.Known.GetValueOrDefault(c.Key), 0)))
    .Concat(list.Performance.Select(c => new Test("Performance", c.Key, null, null, c.Value))).ToArray();
var baseline = File.Exists(baselinePath)
    ? File.ReadLines(baselinePath).Skip(1).Select(line => line.Split('\t')).ToDictionary(f => (f[0], f[1]), f => new Measure(null, Number(f[2]), Number(f[3]), Number(f[4])))
    : [];
var baselineName = baseline.Count == 0 ? null : File.ReadLines(baselinePath).First();
var hasPerf = OperatingSystem.IsLinux() && Start("perf", ["stat", "-e", "instructions:u", "true"]).Exit == 0;

var buildErrors = new ConcurrentDictionary<string, string>();
if (!args.Contains("--no-build")) Build();
else foreach (var language in languages.Where(l => l.Project is not null && !Directory.Exists(Path.Combine(artifacts, l.Id)))) buildErrors[language.Id] = "Run it once without --no-build";
foreach (var (id, error) in buildErrors) Console.WriteLine($"{id} does not build: {error}");
languages = [.. languages.Where(l => !buildErrors.ContainsKey("Goo") && !buildErrors.ContainsKey(l.Id))];
var results = new ConcurrentDictionary<(string Language, string Id), Measure>();
Parallel.ForEach(languages, new() { MaxDegreeOfParallelism = 3 }, language =>
{
    // A run can use more memory by chance, so a second run confirms a regression and a new baseline.
    bool Again(Test test) => args.Contains("--save-baseline") || Compare(test, language).Status == Status.Regressed;
    RunCases(language);
    if (tests.Any(t => t.Count == 0 && Again(t))) RunCases(language);
    foreach (var test in tests.Where(t => t.Count > 0))
    {
        Keep(language, test.Id, RunPerformance(language, test));
        if (Again(test)) Keep(language, test.Id, RunPerformance(language, test));
    }
});

var commit = goo ?? Start("git", ["-C", root, "rev-parse", "--short", "HEAD"]).Output.Trim();
var title = $"{(commit == "" ? "checkout" : commit)}, {rid}, {DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)} UTC";
Directory.CreateDirectory(artifacts);
var rows = (from test in tests from language in languages select Compare(test, language)).ToArray();
var saved = rows.Where(r => r.Status is not (Status.Broke or Status.Known))
    .Select(r => string.Join('\t', r.Language.Id, r.Test.Id, Text(r.Now.Bytes), Text(r.Now.Instructions), Text(r.Now.Nanoseconds)))
    .Concat(baseline.Where(b => languages.All(l => l.Id != b.Key.Item1)).Select(b => string.Join('\t', b.Key.Item1, b.Key.Item2, Text(b.Value.Bytes), Text(b.Value.Instructions), Text(b.Value.Nanoseconds))));
if (args.Contains("--save-baseline"))
{
    Directory.CreateDirectory(Path.GetDirectoryName(baselinePath)!);
    File.WriteAllLines(baselinePath, saved.Prepend(title));
}
var page = Path.Combine(artifacts, "report.html");
File.WriteAllText(page, Html());

foreach (var row in rows.Where(r => r.Status is Status.Broke or Status.Regressed or Status.Fixed or Status.Faster))
    Console.WriteLine($"{row.Status,-10} {row.Test.Id,-32} {row.Language.Name,-13} {row.Detail}");
Console.WriteLine(string.Join(", ", rows.GroupBy(r => r.Status).OrderBy(g => g.Key).Select(g => $"{g.Key} {g.Count()}")));
Console.WriteLine(page);
return buildErrors.IsEmpty && rows.All(r => r.Status is not (Status.Broke or Status.Regressed)) ? 0 : 1;

void Build()
{
    if (goo is null) Publish("Goo", root, ["build", "../../Goo/Goo.gsproj", "-c", "Release", "-f", "net11.0"]);
    Parallel.ForEach(languages.Where(l => l.Project is not null), new() { MaxDegreeOfParallelism = 2 }, l =>
        Publish(l.Id, Path.Combine(root, "cases", l.Id), ["publish", l.Project!, "-c", "Release", "-r", rid, "-o", Path.Combine(artifacts, l.Id), "-p:BuildProjectReferences=false", .. gooArgs]));
}

void Publish(string id, string folder, string[] command)
{
    var (exit, output, _) = Start("dotnet", command, folder);
    if (exit == 0) return;
    var error = output.Split('\n').FirstOrDefault(line => line.Contains(": error ")) ?? output;
    buildErrors[id] = error[(error.IndexOf(": error ", StringComparison.Ordinal) + 2)..].Trim();
}

string[] Command(Language language, params string[] arguments) => language.Project is null
    ? ["pwsh", "-NoProfile", "-File", "powershell.ps1", Path.Combine(artifacts, "bin", "visualbasic", $"release_{rid}"), .. arguments]
    : [Path.Combine(artifacts, language.Id, language.Id), .. arguments];

// Runs all cases in one program. When a case ends the program or hangs, a new program continues with the next case.
void RunCases(Language language)
{
    string[] after = [];
    while (true)
    {
        var lines = new BlockingCollection<string>();
        using var process = Launch(Command(language, after), Path.Combine(root, "cases", language.Id));
        var errors = process.StandardError.ReadToEndAsync();
        _ = Task.Run(() =>
        {
            while (process.StandardOutput.ReadLine() is { } line) lines.Add(line);
            lines.CompleteAdding();
        });
        string? unfinished = null;
        bool started = false, hangs = false;
        while (!lines.IsCompleted)
        {
            if (!lines.TryTake(out var line, TimeSpan.FromSeconds(60)))
            {
                hangs = !lines.IsCompleted;
                break;
            }
            started = true;
            var fields = line.Split('\t');
            if (fields.Length == 3) Keep(language, fields[0], new(fields[1], Number(fields[2])));
            else if (fields.Length == 2) unfinished = fields[0];
        }
        if (hangs) process.Kill(true);
        process.WaitForExit();
        if (!hangs && process.ExitCode == 0) return;
        unfinished ??= tests.FirstOrDefault(t => t.Count == 0 && !results.ContainsKey((language.Id, t.Id)))?.Id;
        if (unfinished is null || results.ContainsKey((language.Id, unfinished))) return;
        results[(language.Id, unfinished)] = new(hangs ? "Hangs" : $"Ends the program: {errors.Result.Split('\n')[0]}");
        // A program that ends at its start would end the same way for every other case.
        if (!started && !hangs) return;
        after = ["--after", unfinished];
    }
}

// Keeps the lower cost of two runs with the same result.
void Keep(Language language, string id, Measure now) => results.AddOrUpdate((language.Id, id), now, (_, before) => before.Result != now.Result ? now
    : new(now.Result, Math.Min(before.Bytes, now.Bytes), Math.Min(before.Instructions, now.Instructions), Math.Min(before.Nanoseconds, now.Nanoseconds)));

Measure RunPerformance(Language language, Test test)
{
    try
    {
        // PowerShell starts a JIT and an interpreter, so its instruction count is not stable.
        if (language.Project is null) return Once(language, test, test.Count).Measure;
        var best = new Measure(null, double.MaxValue, double.MaxValue, double.MaxValue);
        for (var i = 0; i < Rounds; i++)
        {
            var (once, one) = Once(language, test, test.Count);
            // A run of twice the work removes the cost of the start.
            var instructions = hasPerf ? (Once(language, test, test.Count * 2).Total - one) / (double)test.Count : 0;
            best = new(null, Math.Min(best.Bytes, once.Bytes), Math.Min(best.Instructions, instructions), Math.Min(best.Nanoseconds, once.Nanoseconds));
        }
        return best;
    }
    catch (InvalidOperationException failure) { return new(failure.Message); }
}

(Measure Measure, long Total) Once(Language language, Test test, int count)
{
    var command = Command(language, "performance", test.Id, $"{count}");
    if (hasPerf) command = ["perf", "stat", "-x,", "-e", "instructions:u", "--", .. command];
    var (exit, output, errors) = Start(command[0], command[1..], Path.Combine(root, "cases", language.Id));
    var fields = output.Trim().Split('\t');
    if (exit != 0 || fields.Length < 2) throw new InvalidOperationException($"Ends the program: {errors.Split('\n')[0]}");
    var total = hasPerf ? long.Parse(errors.TrimEnd().Split('\n')[^1].Split(',')[0], CultureInfo.InvariantCulture) : 0;
    return (new(null, Number(fields[0]) / count, 0, Number(fields[1]) * 100 / count), total);
}

Process Launch(string[] command, string? folder)
{
    var info = new ProcessStartInfo(command[0], command[1..]) { RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = folder ?? root };
    // A fixed garbage collector budget keeps the instruction count stable.
    info.Environment["DOTNET_gcConcurrent"] = "0";
    info.Environment["DOTNET_GCgen0size"] = "0x4000000";
    // PowerShell 7.6 targets .NET 10. This runs it on .NET 11.
    if (command.Contains("pwsh")) info.Environment["DOTNET_ROLL_FORWARD"] = "LatestMajor";
    return Process.Start(info)!;
}

(int Exit, string Output, string Errors) Start(string file, string[] arguments, string? folder = null)
{
    using var process = Launch([file, .. arguments], folder);
    var errors = process.StandardError.ReadToEndAsync();
    var output = process.StandardOutput.ReadToEnd();
    process.WaitForExit();
    return (process.ExitCode, output, errors.Result);
}

Row Compare(Test test, Language language)
{
    var now = results.GetValueOrDefault((language.Id, test.Id), new("Not run"));
    var right = now.Result == test.Expect;
    if (!right && test.Known is not null) return new(test, language, now, null, Status.Known, $"Expected {test.Expect}, got {now.Result}");
    if (!right) return new(test, language, now, null, Status.Broke, test.Expect is null ? now.Result! : $"Expected {test.Expect}, got {now.Result}");
    if (test.Known is not null) return new(test, language, now, null, Status.Fixed, "Remove it from the known list");
    if (!baseline.TryGetValue((language.Id, test.Id), out var before)) return new(test, language, now, null, Status.New, "");
    var noise = language.Project is null ? PowerShellNoise : Noise;
    double instructions = Change(before.Instructions, now.Instructions, noise), bytes = Change(before.Bytes, now.Bytes, noise);
    var status = instructions > 0 || bytes > 0 ? Status.Regressed : instructions < 0 || bytes < 0 ? Status.Faster : Status.Unchanged;
    var detail = string.Join(", ", new[]
    {
        instructions == 0 ? "" : $"{Percent(instructions)} work",
        bytes == 0 ? "" : $"memory {before.Bytes:N0} B to {now.Bytes:N0} B"
    }.Where(part => part != ""));
    return new(test, language, now, before, status, detail);
}

// The change against the baseline, or 0 inside the noise. A change from 0 counts as 100 %.
double Change(double before, double now, double noise)
{
    var change = before == now ? 0 : before == 0 ? 1 : now / before - 1;
    return Math.Abs(change) <= noise || Math.Abs(now - before) < 16 ? 0 : change;
}

string Html()
{
    string Encode(string value) => WebUtility.HtmlEncode(value);
    var html = new StringBuilder($$"""
        <!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Goo in every language</title>
        <style>
        :root { color-scheme: light dark; --page: light-dark(#ffffff, #191919); --ink: light-dark(#191919, #efefef); --soft: light-dark(#666666, #9c9c9c);
          --line: light-dark(#e7e7e7, #303030); --good: light-dark(#006c10, #53c556); --bad: light-dark(#b3201f, #ff7b78); --known: light-dark(#8a5a00, #fbb315); --fast: light-dark(#1c5cab, #6ea8f0) }
        body { font: 15px/1.5 system-ui; background: var(--page); color: var(--ink); max-width: 1180px; margin: 40px auto; padding: 0 20px }
        h1 { font-size: 26px; margin: 0 } h2 { font-size: 18px; margin: 32px 0 8px } header p { color: var(--soft); margin: 4px 0 20px }
        ul { display: flex; flex-wrap: wrap; gap: 28px; list-style: none; padding: 0; margin: 0 } li b { display: block; font-size: 30px; line-height: 1.2 }
        details > summary { cursor: pointer; padding: 10px 0; border-top: 1px solid var(--line) } summary span { color: var(--soft); margin-left: 8px }
        div { overflow-x: auto } table { border-collapse: collapse; width: 100%; margin-bottom: 16px; font-size: 14px; font-variant-numeric: tabular-nums }
        th, td { text-align: left; vertical-align: top; padding: 6px 10px; border-bottom: 1px solid var(--line) } th { font-weight: 500 } thead th, small { color: var(--soft); font-weight: 400 } small { display: block }
        td { white-space: nowrap } td.text { white-space: normal; overflow-wrap: anywhere; min-width: 260px } a { color: var(--fast) }
        .Broke b, .Regressed b { color: var(--bad) } .Known b { color: var(--known) } .Faster b { color: var(--fast) } .Unchanged b, .New b, .Fixed b { color: var(--good) }
        </style>
        <header><h1>Goo in every language</h1><p>{{Encode(title)}}{{(baselineName is null ? "" : $"<br>Compared with {Encode(baselineName)}")}}</p><ul>
        """);
    foreach (var group in rows.GroupBy(r => r.Status).OrderBy(g => g.Key)) html.Append($"<li class=\"{group.Key}\"><b>{group.Count():N0}</b>{Label(group.Key)}</li>");
    html.Append("</ul></header>");
    foreach (var (id, error) in buildErrors) html.Append($"<p class=\"Broke\"><b>{id} does not build.</b> {Encode(error)}</p>");

    var changes = rows.Where(r => r.Status is not (Status.Unchanged or Status.New)).OrderBy(r => r.Status).GroupBy(r => (r.Status, r.Test.Id, r.Detail)).ToArray();
    if (changes.Length > 0)
    {
        html.Append("<h2>What needs a look</h2><div><table><thead><tr><th>Result</th><th>Case</th><th>Languages</th><th>Details</th></tr></thead>");
        foreach (var change in changes)
            html.Append($"<tr><td class=\"{change.Key.Status}\">{Mark(change.Key.Status)}</td><th>{Name(change.Key.Id)}<small>{change.First().Test.Area}</small></th><td>{string.Join(", ", change.Select(r => r.Language.Name))}</td><td class=\"text\">{Issue(change.First().Test.Known)}{Encode(change.Key.Detail)}</td></tr>");
        html.Append("</table></div>");
    }

    html.Append("<h2>All cases</h2>");
    foreach (var area in rows.GroupBy(r => r.Test.Area))
    {
        var bad = area.Count(r => r.Status is Status.Broke or Status.Regressed);
        html.Append($"<details><summary>{Encode(area.Key)}<span>{area.Select(r => r.Test.Id).Distinct().Count()} cases{(bad == 0 ? "" : $", {bad} to look at")}</span></summary><div><table><thead><tr><th>Case</th>")
            .AppendJoin("", languages.Select(l => $"<th>{l.Name}</th>")).Append("</tr></thead>");
        foreach (var test in area.GroupBy(r => r.Test))
            html.Append($"<tr><th>{Name(test.Key.Id)}</th>").AppendJoin("", test.Select(r => $"<td class=\"{r.Status}\">{Mark(r.Status)}<small>{Cost(r)}</small></td>")).Append("</tr>");
        html.Append("</table></div></details>");
    }
    return html.Append("</html>").ToString();
}

string Cost(Row row) => row.Status is Status.Broke or Status.Known ? ""
    : (row.Test.Count == 0 ? "" : $"{row.Now.Nanoseconds / 1000:N1} µs, ") + $"{row.Now.Bytes:N0} B";
string Issue(string? known) => known is null ? "" : known.StartsWith('#') ? $"<a href=\"https://github.com/obselate/goo/issues/{known[1..]}\">{known}</a> " : $"{WebUtility.HtmlEncode(known)} ";
string Name(string id) => char.ToUpperInvariant(id[0]) + id[1..].Replace('-', ' ');
string Label(Status status) => status switch { Status.Broke => "broke", Status.Regressed => "got slower or use more memory", Status.Known => "known bugs", Status.Fixed => "fixed", Status.Faster => "got faster or use less memory", Status.Unchanged => "work, unchanged", _ => "work" };
string Mark(Status status) => status switch
{
    Status.Broke => "<b>✕</b> Broke", Status.Regressed => "<b>▲</b> Regressed", Status.Known => "<b>●</b> Known bug", Status.Fixed => "<b>✓</b> Fixed", Status.Faster => "<b>▼</b> Better", _ => "<b>✓</b> Works"
};
static string Percent(double change) => change.ToString("+0.0%;-0.0%", CultureInfo.InvariantCulture);
static double Number(string text) => double.Parse(text, CultureInfo.InvariantCulture);
static string Text(double value) => Math.Round(value).ToString(CultureInfo.InvariantCulture);
static string Folder([CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;

enum Status { Broke, Regressed, Known, Fixed, Faster, Unchanged, New }
record Cases([property: JsonPropertyName("cases")] Dictionary<string, Dictionary<string, string>> All, Dictionary<string, string> Known, Dictionary<string, int> Performance);
record Test(string Area, string Id, string? Expect, string? Known, int Count);
record Language(string Id, string Name, string? Project);
record Measure(string? Result, double Bytes = 0, double Instructions = 0, double Nanoseconds = 0);
record Row(Test Test, Language Language, Measure Now, Measure? Before, Status Status, string Detail);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(Cases))]
partial class Json : JsonSerializerContext;
