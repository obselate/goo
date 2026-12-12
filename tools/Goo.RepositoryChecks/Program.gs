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
                "  wasm PACKAGE\n" +
                "  ilverify ASSEMBLY... [--assets PROJECT_ASSETS_JSON]\n" +
                "  --manifests DIRECTORY --version VERSION\n" +
                "  --package FILE --bundle DIRECTORY")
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
        } else if arguments[0] == "wasm" {
            Require(rest.Length == 1, "Expected wasm PACKAGE")
            ValidateWasmPackage(rest[0])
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
                    "--bundle"
                }.Contains(arguments[index]),
                "Unknown option: " + arguments[index]
            )
            Require(values.TryAdd(arguments[index], arguments[index + 1]), "Duplicate option: " + arguments[index])
            index += 2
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
        let digests = ValidatePackage(values["--package"])
        ValidateBundle(values["--bundle"], digests)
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
                let entries = archive.Entries.Select(e -> e.FullName).ToArray()
                for tfm in []string{"net10.0", "net11.0"} {
                    let prefix = "tools/$tfm/any/"
                    for relative in []string{
                        "DotnetToolSettings.xml",
                        "Goo.DevTools.Cli.dll",
                        "inspector/Goo.DevTools.dll",
                        "runtimes/linux-x64/native/libSDL3.so",
                        "runtimes/linux-x64/native/libgoo-harfbuzz.so",
                        "runtimes/linux-x64/native/libgoo-harfbuzz-gpu.so",
                        "runtimes/linux-arm64/native/libSDL3.so",
                        "runtimes/linux-arm64/native/libgoo-harfbuzz.so",
                        "runtimes/linux-arm64/native/libgoo-harfbuzz-gpu.so",
                        "runtimes/win-x64/native/SDL3.dll",
                        "runtimes/win-x64/native/goo-harfbuzz.dll",
                        "runtimes/win-x64/native/goo-harfbuzz-gpu.dll",
                        "runtimes/win-arm64/native/SDL3.dll",
                        "runtimes/win-arm64/native/goo-harfbuzz.dll",
                        "runtimes/win-arm64/native/goo-harfbuzz-gpu.dll",
                        "runtimes/osx-arm64/native/libSDL3.dylib",
                        "runtimes/osx-arm64/native/libMoltenVK.dylib",
                        "runtimes/osx-arm64/native/libgoo-harfbuzz.dylib",
                        "runtimes/osx-arm64/native/libgoo-harfbuzz-gpu.dylib"
                    } {
                        let entry = prefix + relative
                        Require(archive.GetEntry(entry) != nil, "$path: missing required entry $entry")
                    }
                    for entry in entries.Where(e -> e.StartsWith(prefix, StringComparison.Ordinal)) {
                        let relative = entry.Substring(prefix.Length)
                        Require(!relative.EndsWith(".pdb", StringComparison.OrdinalIgnoreCase), "$path: unexpected debug symbols $entry")
                        if !relative.StartsWith("runtimes/", StringComparison.Ordinal) {
                            let fileName = Path.GetFileName(relative)
                            Require(
                                !fileName.EndsWith(".so", StringComparison.OrdinalIgnoreCase) &&
                                    !fileName.EndsWith(".dylib", StringComparison.OrdinalIgnoreCase) &&
                                    fileName != "SDL3.dll" &&
                                    fileName != "goo-harfbuzz.dll" &&
                                    fileName != "goo-harfbuzz-gpu.dll",
                                "$path: unexpected flat native payload $entry"
                            )
                        }
                    }
                }
            } else if item.Key == "Goo.Templates" {
                let entries = archive.Entries.Select(e -> e.FullName).ToArray()
                Require(
                    !entries.Any(e -> e.StartsWith("lib/", StringComparison.Ordinal) || e.StartsWith("ref/", StringComparison.Ordinal)),
                    "$path: template package must not contain lib/ or ref/ assemblies"
                )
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
        let wasmPath = Path.Combine(directory, "Goo.Wasm.$version.nupkg")
        if File.Exists(wasmPath) {
            ValidateWasmPackage(wasmPath)
        }
    }

    private func ValidateWasmPackage(wasmPath string) {
        Require(File.Exists(wasmPath), "Missing package: $wasmPath")
        using let wasmArchive = ZipFile.OpenRead(wasmPath)
        for entry in []string{
            "lib/net10.0/Goo.Wasm.dll",
            "lib/net10.0/Goo.Wasm.xml",
            "lib/net10.0/Goo.Wasm.Interop.dll",
            "lib/net11.0/Goo.Wasm.dll",
            "lib/net11.0/Goo.Wasm.xml",
            "lib/net11.0/Goo.Wasm.Interop.dll",
            "buildTransitive/Goo.Wasm.props",
            "buildTransitive/Goo.Wasm.targets",
            "buildTransitive/Goo.Wasm.ILLink.Substitutions.xml",
            "buildTransitive/Goo.Wasm.NoFont.ILLink.Substitutions.xml",
            "buildTransitive/goo-wasm.js",
            "buildTransitive/HarfBuzz-COPYING.txt",
            "buildTransitive/VendSans-OFL.txt",
            "buildTransitive/native/browser-wasm/net10.0/goo-harfbuzz.a",
            "buildTransitive/native/browser-wasm/net10.0/goo-harfbuzz-gpu.a",
            "buildTransitive/native/browser-wasm/net11.0/goo-harfbuzz.a",
            "buildTransitive/native/browser-wasm/net11.0/goo-harfbuzz-gpu.a",
            "README.md",
            "LICENSE"
        } {
            Require(wasmArchive.GetEntry(entry) != nil, "$wasmPath: missing required entry $entry")
        }
    }
}
