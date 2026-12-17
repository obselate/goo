import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Linq
import System.Runtime.InteropServices
import System.Text.Json.Nodes
import System.Text.RegularExpressions

internal shared partial class Checks {
    private let GeneratedOrdinalPattern Regex = Regex(`(?<=[.+])(<(?:[^<>]|<[^<>]*>)*_)\d+>`)

    private let IlOffsetPattern Regex = Regex(`\[offset 0x[0-9A-Fa-f]+\]`)

    private let AnonymousTypeHashPattern Regex = Regex(`\bAnonymousType(\d+)_[0-9A-Fa-f]+\b`)

    private func NormalizeIlDiagnostic(line string) string {
        var normalized = GeneratedOrdinalPattern.Replace(line, "$1ordinal>")
        normalized = IlOffsetPattern.Replace(normalized, "[offset]")
        return AnonymousTypeHashPattern.Replace(normalized, "AnonymousType$1_hash")
    }

    private func HasConflictMarker(line string) bool ->
    line.StartsWith("<<<<<<<", StringComparison.Ordinal) || line.StartsWith("=======", StringComparison.Ordinal) ||
        line.StartsWith(">>>>>>>", StringComparison.Ordinal) || line.StartsWith("|||||||", StringComparison.Ordinal)

    private func LoadIlBaseline(baselinePath string) HashSet[string] {
        let baseline = HashSet[string](StringComparer.Ordinal)
        var previous = ""
        var hasPrevious = false
        for raw in File.ReadAllLines(baselinePath) {
            let line = raw.TrimEnd('\r')
            Require(!HasConflictMarker(line), "Merge conflict marker in ilverify-baseline.txt: " + line)
            Require(
                line.StartsWith("[IL]: Error [", StringComparison.Ordinal),
                "Invalid ilverify-baseline.txt entry: " + line
            )
            Require(
                NormalizeIlDiagnostic(line) == line,
                "Unnormalized ilverify-baseline.txt entry (run ilverify --update): " + line
            )
            Require(baseline.Add(line), "Duplicate ilverify-baseline.txt entry: " + line)
            Require(
                !hasPrevious || StringComparer.Ordinal.Compare(previous, line) < 0,
                "Unsorted ilverify-baseline.txt entry: " + line
            )
            previous = line
            hasPrevious = true
        }
        return baseline
    }

    private func VerifyIl(arguments[]string) {
        let assemblies = List[string]()
        var assetsOverride = ""
        var updateBaseline = false
        for var index = 0; index < arguments.Length; index++ {
            if arguments[index] == "--assets" {
                index++
                Require(index < arguments.Length && assetsOverride.Length == 0, "Expected one --assets path")
                assetsOverride = Path.GetFullPath(arguments[index])
            } else if arguments[index] == "--update" {
                updateBaseline = true
            } else {
                assemblies.Add(Path.GetFullPath(arguments[index]))
            }
        }
        Require(assemblies.Count > 0, "Expected at least one assembly")
        let baselinePath = Path.Combine(Root, "tools/Goo.RepositoryChecks/ilverify-baseline.txt")
        let baseline = if updateBaseline {
            HashSet[string](StringComparer.Ordinal)
        } else {
            LoadIlBaseline(baselinePath)
        }
        let observed = HashSet[string](StringComparer.Ordinal)
        let started = Stopwatch.StartNew()
        var newDiagnostics = 0
        for assembly in assemblies {
            Require(File.Exists(assembly), "Assembly not found: " + assembly)
            let outputDirectory = Path.GetDirectoryName(assembly)!!
            var project = DirectoryInfo(outputDirectory)
            while assetsOverride.Length == 0 && !File.Exists(
                Path.Combine(project.FullName, "obj/project.assets.json")
            ) {
                project = project.Parent ?? throw InvalidDataException("No project.assets.json for " + assembly)
            }
            let assetsPath = if assetsOverride.Length != 0 {
                assetsOverride
            } else {
                Path.Combine(project.FullName, "obj/project.assets.json")
            }
            let assets = JsonNode.Parse(File.ReadAllText(assetsPath))!!
            let targetMajor = ResolveTargetMajor(outputDirectory, assets)
            let runtimeDirectory = ResolveRuntimeDirectory(targetMajor)
            let references = Dictionary[string, string](StringComparer.OrdinalIgnoreCase)
            for file in Directory.GetFiles(outputDirectory, "*.dll") {
                references.TryAdd(Path.GetFileNameWithoutExtension(file), file)
            }
            for file in Directory.GetFiles(runtimeDirectory, "*.dll") {
                references.TryAdd(Path.GetFileNameWithoutExtension(file), file)
            }
            let targetPrefix = "net" + targetMajor + ".0"
            let allTargets = assets["targets"]!!.AsObject().ToArray()
            let matchingTargets = allTargets
                .Where(t -> t.Key.StartsWith(targetPrefix, StringComparison.OrdinalIgnoreCase))
                .ToArray()
            let selectedTargets = if matchingTargets.Length > 0 {
                matchingTargets
            } else {
                allTargets
            }
            for target in selectedTargets {
                for library in target.Value!!.AsObject() {
                    let metadata = assets["libraries"]!![library.Key]!!
                    if metadata["type"]!!.GetValue[string]() != "package" {
                        continue
                    }
                    let libraryValue = library.Value
                    for section in[]string{"runtime", "runtimeTargets", "compile"} {
                        if libraryValue[section] == nil {
                            continue
                        }
                        for asset in libraryValue[section]!!.AsObject() {
                            if !asset.Key.EndsWith(".dll", StringComparison.OrdinalIgnoreCase) {
                                continue
                            }
                            if section == "runtimeTargets" &&
                                asset.Value["assetType"]!!.GetValue[string]() != "runtime" {
                                continue
                            }
                            let name = Path.GetFileNameWithoutExtension(asset.Key)
                            if references.ContainsKey(name) {
                                continue
                            }
                            var resolved = false
                            for folder in assets["packageFolders"]!!.AsObject() {
                                let file = Path.Combine(folder.Key, metadata["path"]!!.GetValue[string](), asset.Key)
                                if File.Exists(file) {
                                    references.Add(name, file)
                                    resolved = true
                                    break
                                }
                            }
                            Require(resolved, "Reference asset not found: " + library.Key + "/" + asset.Key)
                        }
                    }
                }
            }
            if assembly.EndsWith("Goo.Android.dll", StringComparison.Ordinal) {
                let tfm = Path.GetFileName(outputDirectory)
                let baseTfm = tfm.Split('-')[0]
                let resolved = JsonNode.Parse(
                    Run(
                        "dotnet",
                        []string{
                            "msbuild",
                            Path.Combine(project.FullName, "Goo.Android.gsproj"),
                            "-nologo",
                            "-p:TargetFramework=" + tfm,
                            "-target:ResolveFrameworkReferences",
                            "-getItem:ResolvedTargetingPack"
                        }
                    )
                )!!
                let pack = resolved["Items"]!!["ResolvedTargetingPack"]!!.AsArray().Single(
                    p -> p!!["Identity"]!!.GetValue[string]() == "Microsoft.Android"
                )!!
                let directory = Path.Combine(pack["Path"]!!.GetValue[string](), "ref/" + baseTfm)
                for file in Directory.GetFiles(directory, "*.dll") {
                    references.TryAdd(Path.GetFileNameWithoutExtension(file), file)
                }
                let designer = Path.Combine(
                    Path.GetDirectoryName(assetsPath)!!,
                    "Release",
                    tfm,
                    "_Microsoft.Android.Resource.Designer.dll"
                )
                Require(File.Exists(designer), "Android resource designer not found: " + designer)
                references["_Microsoft.Android.Resource.Designer"] = designer
            }
            let start = ProcessStartInfo("dotnet")
            start.WorkingDirectory = Root
            start.RedirectStandardOutput = true
            start.RedirectStandardError = true
            for argument in[]string{
                "tool",
                "run",
                "ilverify",
                "--",
                assembly,
                "-s",
                "System.Private.CoreLib",
                "--statistics"
            } {
                start.ArgumentList.Add(argument)
            }
            for reference in references.Values {
                start.ArgumentList.Add("-r")
                start.ArgumentList.Add(reference)
            }
            using let process = Process.Start(start) ?? throw IOException("Could not start ILVerify")
            let stdout = process.StandardOutput.ReadToEndAsync()
            let stderr = process.StandardError.ReadToEndAsync()
            process.WaitForExit()
            let output = stdout.Result + stderr.Result
            let found = Regex.Match(output, `(?m)^Methods found: (\d+)\s*$`)
            let verified = Regex.Match(output, `(?m)^Methods verified: (\d+)\s*$`)
            var diagnosticCount = 0
            for raw in output.Split('\n') {
                let line = raw.TrimEnd('\r')
                if line.StartsWith("[IL]: Error [", StringComparison.Ordinal) {
                    let prefix = "[" + assembly + " : "
                    Require(line.Contains(prefix), "Unrecognized ILVerify diagnostic: " + line)
                    let diagnostic = NormalizeIlDiagnostic(
                        line.Replace(prefix, "[" + Path.GetFileName(assembly) + " : ")
                    )
                    diagnosticCount++
                    observed.Add(diagnostic)
                    if !updateBaseline && !baseline.Contains(diagnostic) {
                        Console.Error.WriteLine(diagnostic)
                        newDiagnostics++
                    }
                } else if line.Length != 0 && !Regex.IsMatch(
                    line,
                    `^(All Classes and Methods in .+ Verified\.|\d+ Error\(s\) Verifying .+|Types found: \d+|Types verified: \d+|Methods found: \d+|Methods verified: \d+)$`
                ) {
                    throw InvalidDataException("Unexpected ILVerify output for " + assembly + ":\n" + output)
                }
            }
            Require(
                (process.ExitCode == 0 && diagnosticCount == 0 || process.ExitCode == 2 && diagnosticCount > 0) &&
                    found.Success &&
                    verified.Success &&
                    found.Groups[1].Value == verified.Groups[1].Value,
                "ILVerify failed or did not verify every method in " + assembly + ":\n" + output
            )
            Console.WriteLine(
                Path.GetFileName(assembly) +
                    ": " +
                    verified.Groups[1].Value +
                    "/" +
                    found.Groups[1].Value +
                    " methods verified, " +
                    diagnosticCount.ToString() + " diagnostics"
            )
        }
        Console.WriteLine(
            assemblies.Count.ToString() + " assemblies, " + newDiagnostics.ToString() +
                " new diagnostics, " +
                started.Elapsed.TotalSeconds.ToString("F3") +
                " seconds"
        )
        if updateBaseline {
            let refreshedPrefixes = assemblies.Select(assembly -> "[" + Path.GetFileName(assembly) + " : ").ToArray()
            let updated = HashSet[string](observed, StringComparer.Ordinal)
            if File.Exists(baselinePath) {
                for raw in File.ReadAllLines(baselinePath) {
                    let existing = raw.TrimEnd('\r')
                    Require(!HasConflictMarker(existing), "Merge conflict marker in ilverify-baseline.txt: " + existing)
                    if !existing.StartsWith("[IL]: Error [", StringComparison.Ordinal) {
                        continue
                    }
                    let normalized = NormalizeIlDiagnostic(existing)
                    let isRefreshed = refreshedPrefixes.Any(
                        prefix -> normalized.Contains(prefix, StringComparison.Ordinal)
                    )
                    if !isRefreshed {
                        updated.Add(normalized)
                    }
                }
            }
            let sorted = updated.OrderBy(entry -> entry, StringComparer.Ordinal).ToArray()
            let content = if sorted.Length == 0 {
                ""
            } else {
                string.Join("\n", sorted) + "\n"
            }
            File.WriteAllText(baselinePath, content)
            Console.WriteLine("Updated " + baselinePath + " (" + sorted.Length.ToString() + " entries)")
            return
        }
        Require(newDiagnostics == 0, "IL verification found new diagnostics")
    }

    private func ResolveTargetMajor(outputDirectory string, assets JsonNode) string {
        let directoryName = Path.GetFileName(Path.TrimEndingDirectorySeparator(outputDirectory))
        let directoryMatch = Regex.Match(directoryName, `^net(\d+)\.0\b`)
        if directoryMatch.Success {
            return directoryMatch.Groups[1].Value
        }
        for target in assets["targets"]!!.AsObject() {
            let targetMatch = Regex.Match(target.Key, `^net(\d+)\.0\b`)
            if targetMatch.Success {
                return targetMatch.Groups[1].Value
            }
        }
        return Environment.Version.Major.ToString()
    }

    private func ResolveRuntimeDirectory(major string) string {
        let current = Path.TrimEndingDirectorySeparator(RuntimeEnvironment.GetRuntimeDirectory())
        let sharedRoot = Path.GetDirectoryName(current) ?? current
        let matches = Directory
            .GetDirectories(sharedRoot, major + ".*")
            .Where(d -> !Path.GetFileName(d).Contains('-'))
            .OrderByDescending(d -> Version.Parse(Path.GetFileName(d)))
            .ToArray()
        if matches.Length > 0 {
            return matches[0]
        }
        let anyMatches = Directory
            .GetDirectories(sharedRoot, major + ".*")
            .OrderByDescending(d -> Version.Parse(Path.GetFileName(d).Split('-')[0]))
            .ToArray()
        Require(anyMatches.Length > 0, "Could not find Microsoft.NETCore.App $major.* runtime in $sharedRoot")
        return anyMatches[0]
    }
}
