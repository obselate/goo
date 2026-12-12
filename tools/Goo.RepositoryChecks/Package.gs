import System
import System.Collections.Generic
import System.IO
import System.IO.Compression
import System.Linq
import System.Reflection.Metadata
import System.Reflection.PortableExecutable
import System.Text
import System.Text.Json.Nodes
import System.Text.RegularExpressions

internal shared partial class Checks {
    private let PackageFiles[]string = []string{
        "_rels/.rels",
        "Goo.nuspec",
        "lib/net10.0/Goo.xml",
        "lib/net10.0/Goo.dll",
        "ref/net10.0/Goo.dll",
        "lib/net11.0/Goo.xml",
        "lib/net11.0/Goo.dll",
        "ref/net11.0/Goo.dll",
        "README.md",
        "CHANGELOG.md",
        "LICENSE",
        "THIRD-PARTY-NOTICES.md",
        "buildTransitive/Goo.targets",
        "buildTransitive/Goo.Android.NativeAot.xml",
        "buildTransitive/native/linux-x64/libSDL3.a",
        "buildTransitive/native/linux-x64/libgoo-harfbuzz.a",
        "buildTransitive/native/linux-x64/libgoo-harfbuzz-gpu.a",
        "buildTransitive/native/linux-arm64/libSDL3.a",
        "buildTransitive/native/linux-arm64/libgoo-harfbuzz.a",
        "buildTransitive/native/linux-arm64/libgoo-harfbuzz-gpu.a",
        "contentFiles/any/any/Vulkan/Shaders/Authoring/goo_effect.glsl",
        "contentFiles/any/any/Vulkan/Shaders/Authoring/goo_effect.slang",
        "contentFiles/any/any/Vulkan/Runtime/HarfBuzz-COPYING.txt",
        "contentFiles/any/any/Vulkan/Runtime/MoltenVK-LICENSE.txt",
        "runtimes/linux-x64/native/libSDL3.so",
        "runtimes/linux-x64/native/libgoo-harfbuzz-gpu.so",
        "runtimes/linux-x64/native/libgoo-harfbuzz.so",
        "runtimes/linux-arm64/native/libSDL3.so",
        "runtimes/linux-arm64/native/libgoo-harfbuzz-gpu.so",
        "runtimes/linux-arm64/native/libgoo-harfbuzz.so",
        "runtimes/osx-arm64/native/libMoltenVK.dylib",
        "runtimes/osx-arm64/native/libSDL3.dylib",
        "runtimes/osx-arm64/native/libgoo-harfbuzz-gpu.dylib",
        "runtimes/osx-arm64/native/libgoo-harfbuzz.dylib",
        "runtimes/win-x64/native/goo-harfbuzz-gpu.dll",
        "runtimes/win-x64/native/goo-harfbuzz.dll",
        "runtimes/win-x64/native/SDL3.dll",
        "runtimes/win-arm64/native/goo-harfbuzz-gpu.dll",
        "runtimes/win-arm64/native/goo-harfbuzz.dll",
        "runtimes/win-arm64/native/SDL3.dll",
        "tools/net10.0/any/Goo.ShaderEffectTool.deps.json",
        "tools/net10.0/any/Goo.ShaderEffectTool.dll",
        "tools/net10.0/any/Goo.ShaderEffectTool.runtimeconfig.json",
        "[Content_Types].xml"
    }

    private func ValidatePackage(path string) Dictionary[string, string] {
        using let archive = ZipFile.OpenRead(path)
        let names = HashSet[string](archive.Entries.Select(e -> e.FullName), StringComparer.Ordinal)
        let missing = PackageFiles.Where(n -> !names.Contains(n)).OrderBy(n -> n).ToArray()
        Require(missing.Length == 0, "package is missing required assets: " + string.Join(", ", missing))
        Require(
            !names.Any(n -> n.EndsWith(".spv") || n.EndsWith("/shader-manifest.json")),
            "package contains loose runtime shaders"
        )
        Require(
            !names.Any(n -> n.EndsWith("/text-native-build.json") || n.EndsWith(".provenance.json")),
            "package deploys native provenance"
        )
        let shaderManifest = JsonNode.Parse(
            File.ReadAllText(Path.Combine(Root, "Goo/Shaders/Vulkan/shader-manifest.json"))
        )!!
        let resources = List[string]{
            "Goo.Effects.backdrop_blur.goo-effect",
            "Goo.Effects.filtered_backdrop.goo-effect",
            "Goo.Vulkan.Shaders.shaders.sha256"
        }
        for shader in shaderManifest["shaders"]!!.AsArray() {
            resources.Add("Goo.Vulkan.Shaders." + shader["output"]!!.GetValue[string]())
        }
        for tfm in []string{"net10.0", "net11.0"} {
            let goo = ReadEntry(archive, "lib/$tfm/Goo.dll")
            for resource in resources {
                Require(
                    goo.AsSpan().IndexOf(Encoding.UTF8.GetBytes(resource).AsSpan()) >= 0,
                    "packaged lib/$tfm/Goo.dll is missing embedded shader resources: " + resource
                )
            }
            Require(
                goo.AsSpan().IndexOf(Encoding.UTF8.GetBytes("Goo.Vulkan.Shaders.shader-manifest.json").AsSpan()) < 0,
                "packaged lib/$tfm/Goo.dll embeds shader-manifest.json"
            )
            using let stream = MemoryStream(goo, false)
            using let pe = PEReader(stream)
            let debugEntries = DebugEntries(pe, goo.Length)
            Require(
                debugEntries.Any(e -> e.Type == DebugDirectoryEntryType.CodeView),
                "packaged lib/$tfm/Goo.dll does not contain portable debug symbol metadata"
            )
            Require(
                !debugEntries.Any(e -> e.Type == DebugDirectoryEntryType.EmbeddedPortablePdb),
                "packaged lib/$tfm/Goo.dll should use portable PDBs (.snupkg), not embedded PDBs"
            )
        }
        let snupkgPath = Path.ChangeExtension(path, ".snupkg")
        if File.Exists(snupkgPath) {
            using let symbols = ZipFile.OpenRead(snupkgPath)
            let symbolNames = HashSet[string](symbols.Entries.Select(e -> e.FullName), StringComparer.Ordinal)
            for tfm in []string{"net10.0", "net11.0"} {
                Require(symbolNames.Contains("lib/$tfm/Goo.pdb"), "symbol package is missing lib/$tfm/Goo.pdb")
            }
        }
        let toolRuntimeConfig = JsonNode.Parse(
            Encoding.UTF8.GetString(ReadEntry(archive, "tools/net10.0/any/Goo.ShaderEffectTool.runtimeconfig.json"))
        )!!
        Require(
            toolRuntimeConfig["runtimeOptions"]?["rollForward"]?.GetValue[string]() == "Major",
            "packaged Goo.ShaderEffectTool does not enable Major rollForward"
        )
        let toolBytes = ReadEntry(archive, "tools/net10.0/any/Goo.ShaderEffectTool.dll")
        using let toolStream = MemoryStream(toolBytes, false)
        using let toolPe = PEReader(toolStream)
        let toolMetadata = toolPe.GetMetadataReader()
        for referenceHandle in toolMetadata.AssemblyReferences {
            let referenceName = toolMetadata.GetString(toolMetadata.GetAssemblyReference(referenceHandle).Name)
            Require(
                !referenceName.StartsWith("Gsharp.", StringComparison.OrdinalIgnoreCase),
                "packaged Goo.ShaderEffectTool.dll references unshipped runtime assembly: " + referenceName
            )
        }
        let sources = Dictionary[string, string]{
            ["README.md"] = "docs/nuget-readme.md",
            ["CHANGELOG.md"] = "CHANGELOG.md",
            ["LICENSE"] = "LICENSE",
            ["THIRD-PARTY-NOTICES.md"] = "THIRD-PARTY-NOTICES.md",
            ["buildTransitive/Goo.targets"] = "Goo/Goo.targets",
            ["buildTransitive/Goo.Android.NativeAot.xml"] = "Goo/Goo.Android.NativeAot.xml",
            ["contentFiles/any/any/Vulkan/Runtime/MoltenVK-LICENSE.txt"] = "Goo/Runtime/Vulkan/MoltenVK-LICENSE.txt"
        }
        for source in sources {
            Require(
                ReadEntry(archive, source.Key).SequenceEqual(File.ReadAllBytes(Path.Combine(Root, source.Value))),
                "package " + source.Key + " differs from the release tree"
            )
        }
        for rid in []string{"linux-x64", "linux-arm64"} {
            for name in[]string{"libSDL3.a", "libgoo-harfbuzz.a", "libgoo-harfbuzz-gpu.a"} {
                Require(
                    StartsWithBytes(
                        ReadEntry(archive, "buildTransitive/native/$rid/" + name),
                        Encoding.ASCII.GetBytes("!<arch>\n")
                    ),
                    "packaged $rid/$name is not a static archive"
                )
            }
        }
        let nuspec = Encoding.UTF8.GetString(ReadEntry(archive, "Goo.nuspec"))
        for forbiddenDep in []string{"Hexa.NET.SDL3", "HexaGen.Runtime", "Tmds.DBus.Protocol", "System.Net.Mail"} {
            Require(
                !nuspec.Contains(forbiddenDep, StringComparison.OrdinalIgnoreCase),
                "Goo.nuspec unexpectedly depends on " + forbiddenDep
            )
        }
        let directory = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())
        Directory.CreateDirectory(directory)
        try {
            let sdlDigests = Dictionary[string, string](StringComparer.Ordinal)
            for (rid, machine) in [](string, uint16){("linux-x64", uint16(62)), ("linux-arm64", uint16(183))} {
                for name in []string{"libSDL3.so", "libgoo-harfbuzz.so", "libgoo-harfbuzz-gpu.so"} {
                    let bytes = ReadEntry(archive, "runtimes/$rid/native/$name")
                    Require(
                        bytes.Length >= 20 && StartsWithBytes(bytes, []byte{127, 69, 76, 70}) && bytes[4] == 2 &&
                            System.Buffers.Binary.BinaryPrimitives.ReadUInt16LittleEndian(bytes.AsSpan(18, 2)) == machine,
                        "packaged $rid/$name is not a valid ELF64 library for $rid"
                    )
                    let target = Path.Combine(directory, "$rid-$name")
                    File.WriteAllBytes(target, bytes)
                    RequireGlibc(target)
                    if name == "libSDL3.so" {
                        sdlDigests[rid] = Hash(bytes)
                    }
                }
            }
            ValidateWindowsPayloads(archive)
            let macos = Dictionary[string, []byte]()
            for name in[]string{
                "libMoltenVK.dylib",
                "libSDL3.dylib",
                "libgoo-harfbuzz-gpu.dylib",
                "libgoo-harfbuzz.dylib"
            } {
                macos[name] = ReadEntry(archive, "runtimes/osx-arm64/native/" + name)
            }
            ValidateMacos(macos)
            Require(
                !names.Any(n -> n.StartsWith("runtimes/android-", StringComparison.Ordinal)),
                "Goo.nupkg should not duplicate Goo.Android native payloads"
            )
            Console.WriteLine("Package OK: ${FileInfo(path).Length} bytes")
            return sdlDigests
        } finally {
            Directory.Delete(directory, true)
        }
    }

    private func ValidateWindowsPayloads(archive ZipArchive) {
        let targets = [](string, Machine){
            ("win-x64", Machine.Amd64),
            ("win-arm64", Machine.Arm64)
        }
        let allowedSdlImports = HashSet[string]([]string{
            "ADVAPI32.dll",
            "GDI32.dll",
            "IMM32.dll",
            "KERNEL32.dll",
            "OLEAUT32.dll",
            "SETUPAPI.dll",
            "SHELL32.dll",
            "USER32.dll",
            "VERSION.dll",
            "WINMM.dll",
            "ole32.dll",
            "api-ms-win-crt-runtime-l1-1-0.dll",
            "api-ms-win-crt-stdio-l1-1-0.dll",
            "api-ms-win-crt-string-l1-1-0.dll",
            "api-ms-win-crt-math-l1-1-0.dll",
            "api-ms-win-crt-heap-l1-1-0.dll",
            "api-ms-win-crt-convert-l1-1-0.dll",
            "api-ms-win-crt-private-l1-1-0.dll"
        }, StringComparer.OrdinalIgnoreCase)
        let forbiddenRuntimeImports = []string{
            "vcruntime",
            "msvcp",
            "libstdc++",
            "libgcc",
            "libssp",
            "libunwind",
            "winpthread",
            "msvcrt",
            "freetype",
            "glib",
            "icu",
            "graphite",
            "zlib",
            "png"
        }
        for (rid, machine) in targets {
            let sdlEntry = "runtimes/$rid/native/SDL3.dll"
            let sdlBytes = ReadEntry(archive, sdlEntry)
            let sdlPe = ParsePe(sdlBytes, sdlEntry)
            Require(sdlPe.Machine == machine, "packaged $sdlEntry has unexpected PE machine ${sdlPe.Machine}")
            Require(
                sdlPe.Imports.All(i -> allowedSdlImports.Contains(i)),
                "unexpected $sdlEntry imports: " + string.Join(", ", sdlPe.Imports)
            )
            for name in []string{"goo-harfbuzz.dll", "goo-harfbuzz-gpu.dll"} {
                let entry = "runtimes/$rid/native/$name"
                let bytes = ReadEntry(archive, entry)
                let pe = ParsePe(bytes, entry)
                Require(pe.Machine == machine, "packaged $entry has unexpected PE machine ${pe.Machine}")
                for imported in pe.Imports {
                    let lowered = imported.ToLowerInvariant()
                    for forbidden in forbiddenRuntimeImports {
                        Require(!lowered.Contains(forbidden), "packaged $entry imports forbidden library $imported")
                    }
                }
                if name == "goo-harfbuzz-gpu.dll" {
                    Require(
                        pe.Imports.Any(i -> i.Equals("goo-harfbuzz.dll", StringComparison.OrdinalIgnoreCase)),
                        "packaged $entry does not import goo-harfbuzz.dll"
                    )
                }
            }
        }
    }

    private func StartsWithBytes(bytes[]byte, prefix[]byte) bool -> bytes.AsSpan().StartsWith(prefix.AsSpan())
}
