import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.IO.Compression
import System.Linq
import System.Security.Cryptography
import System.Text.RegularExpressions
import System.Xml.Linq

let arguments = Environment.GetCommandLineArgs().Skip(1).ToArray()
try {
    Checks.Execute(arguments)
} catch (error Exception) {
    Console.Error.WriteLine(error.Message)
    Environment.ExitCode = 1
}

internal shared partial class Checks {
    private let Root string = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../.."))

    internal func Execute(arguments[]string) {
        if arguments.Length == 0 || arguments.Any(a -> a == "--help" || a == "-h") {
            Console.WriteLine("Usage: Goo.RepositoryChecks <command>\n" +
                "  release --check|--write|--dry-run|--notes\n" +
                "  onboarding\n" +
                "  accessibility PACKAGE\n" +
                "  android APK_OR_AAB\n" +
                "  ilverify ASSEMBLY... [--assets PROJECT_ASSETS_JSON]\n" +
                "  --manifests DIRECTORY --version VERSION\n" +
                "  --package FILE --bundle DIRECTORY\n" +
                "  --software-renderer FILE [--renderer-publish DIRECTORY]")
            return
        }
        if arguments[0].StartsWith("--", StringComparison.Ordinal) {
            Artifacts(arguments)
            return
        }
        let rest = arguments.Skip(1).ToArray()
        if arguments[0] == "release" {
            Release(rest)
        } else if arguments[0] == "onboarding" {
            Require(rest.Length == 0, "onboarding does not accept arguments")
            Onboarding()
        } else if arguments[0] == "accessibility" {
            Accessibility(rest)
        } else if arguments[0] == "android" {
            Android(rest)
        } else if arguments[0] == "ilverify" {
            VerifyIl(rest)
        } else {
            throw ArgumentException("Unknown repository check: " + arguments[0])
        }
    }

    private func Artifacts(arguments[]string) {
        let values = Dictionary[string, string](StringComparer.Ordinal)
        var index = 0
        while index < arguments.Length {
            Require(index + 1 < arguments.Length, "Expected option and path pairs")
            Require(
                []string{
                    "--manifests",
                    "--version",
                    "--package",
                    "--bundle",
                    "--software-renderer",
                    "--renderer-publish"
                }.Contains(arguments[index]),
                "Unknown option: " + arguments[index]
            )
            Require(values.TryAdd(arguments[index], arguments[index + 1]), "Duplicate option: " + arguments[index])
            index += 2
        }
        if values.ContainsKey("--software-renderer") {
            Require(
                values.Count == 1 || (values.Count == 2 && values.ContainsKey("--renderer-publish")),
                "Expected --software-renderer FILE [--renderer-publish DIRECTORY]"
            )
            ValidateSoftwareRenderer(
                values["--software-renderer"],
                if values.ContainsKey("--renderer-publish") {
                    values["--renderer-publish"]
                } else {
                    ""
                }
            )
            return
        }
        if values.ContainsKey("--manifests") {
            Require(
                values.Count == 2 && values.ContainsKey("--version"),
                "Expected --manifests DIRECTORY --version VERSION"
            )
            ValidateManifests(values["--manifests"], values["--version"])
            return
        }
        Require(
            values.Count == 2 && values.ContainsKey("--package") && values.ContainsKey("--bundle"),
            "Expected --package FILE --bundle DIRECTORY"
        )
        let digest = ValidatePackage(values["--package"])
        ValidateBundle(values["--bundle"], digest)
    }

    private func Hash(bytes[]byte) string -> Convert.ToHexStringLower(SHA256.HashData(bytes))

    private func Require(condition bool, message string) {
        if !condition {
            throw InvalidDataException(message)
        }
    }

    private func Run(executable string, arguments[]string) string {
        let start = ProcessStartInfo(executable)
        start.WorkingDirectory = Root
        start.RedirectStandardOutput = true
        start.RedirectStandardError = true
        for argument in arguments {
            start.ArgumentList.Add(argument)
        }
        using let process = Process.Start(start) ?? throw IOException("Could not start " + executable)
        let output = process.StandardOutput.ReadToEndAsync()
        let error = process.StandardError.ReadToEndAsync()
        process.WaitForExit()
        Require(process.ExitCode == 0, executable + ": " + error.Result)
        return output.Result
    }

    private func Inspect(executable string, arguments[]string, required bool) string {
        let start = ProcessStartInfo(executable)
        start.RedirectStandardOutput = true
        start.RedirectStandardError = true
        for argument in arguments {
            start.ArgumentList.Add(argument)
        }
        using let process = Process.Start(start) ?? throw IOException("Could not start " + executable)
        let output = process.StandardOutput.ReadToEndAsync()
        let error = process.StandardError.ReadToEndAsync()
        process.WaitForExit()
        if process.ExitCode != 0 {
            Require(!required, "could not inspect native payload: " + string.Join(" ", arguments))
            return ""
        }
        return output.Result
    }

    private func RequireGlibc(path string) {
        let output = Inspect("readelf", []string{"--version-info", path}, false)
        for match in Regex.Matches(output, `GLIBC_(\d+\.\d+)`) {
            let version = Version.Parse(match.Groups[1].Value)
            Require(version.CompareTo(Version(2, 27)) <= 0, "$path requires GLIBC_$version, maximum is GLIBC_2.27")
        }
    }

    private func ValidateManifests(directory string, version string) {
        let packages = Dictionary[string, string]{
            ["Goo.DevTools"] = "DotnetTool",
            ["Goo.Templates"] = "Template"
        }
        for item in packages {
            let path = Path.Combine(directory, item.Key + ".$version.nupkg")
            using let archive = ZipFile.OpenRead(path)
            let nuspecs = archive.Entries.Where(e -> e.FullName.EndsWith(".nuspec")).ToArray()
            Require(nuspecs.Length == 1, "$path: expected one nuspec")
            using let stream = nuspecs[0].Open()
            let document = XDocument.Load(stream)
            Require(
                document.Descendants().Any(e -> e.Name.LocalName == "id" && e.Value == item.Key),
                "$path: package id is missing"
            )
            Require(
                document.Descendants().Any(
                    e -> e.Name.LocalName == "packageType" && e.Attribute("name")?.Value == item.Value
                ),
                "$path: package type is missing"
            )
            if item.Key == "Goo.DevTools" {
                for entry in []string{
                    "tools/net10.0/any/Goo.DevTools.Cli.dll",
                    "tools/net11.0/any/Goo.DevTools.Cli.dll",
                    "tools/net10.0/any/inspector/Goo.DevTools.dll",
                    "tools/net11.0/any/inspector/Goo.DevTools.dll"
                } {
                    Require(archive.GetEntry(entry) != nil, "$path: missing required entry $entry")
                }
            }
        }
        let audioPath = Path.Combine(directory, "Goo.Audio.$version.nupkg")
        if File.Exists(audioPath) {
            using let audioArchive = ZipFile.OpenRead(audioPath)
            for entry in []string{
                "lib/net10.0/Goo.Audio.dll",
                "lib/net10.0/Goo.Audio.xml",
                "ref/net10.0/Goo.Audio.dll",
                "lib/net11.0/Goo.Audio.dll",
                "lib/net11.0/Goo.Audio.xml",
                "ref/net11.0/Goo.Audio.dll"
            } {
                Require(audioArchive.GetEntry(entry) != nil, "$audioPath: missing required entry $entry")
            }
        }
    }
}
