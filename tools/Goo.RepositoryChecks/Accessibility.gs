import System
import System.Collections.Generic
import System.IO
import System.IO.Compression
import System.Linq
import System.Reflection.PortableExecutable
import System.Security.Cryptography
import System.Text.Json.Nodes

internal shared partial class Checks {
    private func Accessibility(arguments[]string) {
        Require(arguments.Length == 1, "Expected AccessKit package")
        let packagePath = arguments[0]
        using let archive = ZipFile.OpenRead(packagePath)
        let runtimeRoot = Path.Combine(Root, "Goo.Accessibility/Runtime")
        let payloads = HashSet[string](StringComparer.Ordinal)
        for sourceFile in Directory.GetFiles(runtimeRoot, "*", SearchOption.AllDirectories) {
            let relative = Path.GetRelativePath(runtimeRoot, sourceFile).Replace('\\', '/')
            let parts = relative.Split('/')
            Require(parts.Length == 2, "Invalid AccessKit native path: " + relative)
            let rid = parts[0]
            let filename = parts[1]
            let entry = "runtimes/$rid/native/$filename"
            let bytes = ReadEntry(archive, entry)
            let expected = File.ReadAllBytes(sourceFile)
            Require(bytes.AsSpan().SequenceEqual(expected), "AccessKit payload differs from repository copy: " + entry)
            payloads.Add(entry)
            if rid == "linux-x64" || rid == "linux-arm64" {
                let expectedMachine = if rid == "linux-arm64" { uint16(183) } else { uint16(62) }
                Require(
                    bytes.Length >= 20 && StartsWithBytes(bytes, []byte{127, 69, 76, 70}) && bytes[4] == 2 &&
                        System.Buffers.Binary.BinaryPrimitives.ReadUInt16LittleEndian(bytes.AsSpan(18, 2)) == expectedMachine,
                    "AccessKit $entry is not a valid ELF64 library for $rid"
                )
                let directory = Path.Combine(Path.GetTempPath(), "goo-accesskit-abi-" + Guid.NewGuid().ToString())
                Directory.CreateDirectory(directory)
                try {
                    let binary = Path.Combine(directory, filename)
                    File.WriteAllBytes(binary, bytes)
                    RequireGlibc(binary)
                } finally {
                    Directory.Delete(directory, true)
                }
            } else if rid == "win-x64" || rid == "win-arm64" {
                let pe = ParsePe(bytes, entry)
                let expectedMachine = if rid == "win-arm64" { Machine.Arm64 } else { Machine.Amd64 }
                Require(pe.Machine == expectedMachine, "AccessKit $entry has unexpected PE machine ${pe.Machine}")
                for imported in pe.Imports {
                    let lowered = imported.ToLowerInvariant()
                    for forbidden in []string{"vcruntime", "msvcp", "libgcc", "libstdc++", "libunwind", "winpthread"} {
                        Require(!lowered.Contains(forbidden), "AccessKit $entry imports forbidden runtime $imported")
                    }
                }
            }
        }
        Require(payloads.Count > 0, "No AccessKit payloads found")
        let names = archive.Entries.Select(e -> e.FullName).ToArray()
        Require(payloads.SetEquals(names.Where(n -> n.StartsWith("runtimes/"))), "Native payload set differs")
        Require(!names.Any(n -> n.StartsWith("lib/") || n.StartsWith("ref/")), "The runtime package must remain native-only")
        Require(!names.Any(n -> n.Contains("osx-x64")), "Unsupported osx-x64 payload must not be packaged")
        Require(!names.Contains("native-build.json"), "Provenance manifest must not be packaged")
        Require(
            names.Contains("LICENSE-MIT") && names.Contains("LICENSE-APACHE") && names.Contains("README.md"),
            "Missing AccessKit licenses or README"
        )
        Console.WriteLine(
            "${Path.GetFileName(packagePath)}: ${payloads.Count} native payloads, licenses, and glibc baseline passed"
        )
    }

    private func ReadEntry(archive ZipArchive, name string)[]byte {
        let entry = archive.GetEntry(name) ?? throw InvalidDataException("Missing archive entry: " + name)
        using let stream = entry.Open()
        using let output = MemoryStream()
        stream.CopyTo(output)
        return output.ToArray()
    }

    private func ReadJson(archive ZipArchive, name string) JsonNode -> JsonNode.Parse(ReadEntry(archive, name)) ??
        throw InvalidDataException("Missing JSON: " + name)
}
