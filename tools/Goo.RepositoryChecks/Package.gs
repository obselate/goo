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
        "contentFiles/any/any/Vulkan/Shaders/Authoring/goo_effect.glsl",
        "contentFiles/any/any/Vulkan/Shaders/Authoring/goo_effect.slang",
        "contentFiles/any/any/Vulkan/Runtime/HarfBuzz-COPYING.txt",
        "contentFiles/any/any/Vulkan/Runtime/MoltenVK-LICENSE.txt",
        "runtimes/linux-x64/native/libSDL3.so",
        "runtimes/linux-x64/native/libgoo-harfbuzz-gpu.so",
        "runtimes/linux-x64/native/libgoo-harfbuzz.so",
        "runtimes/android-arm64/native/libgoo-harfbuzz.so",
        "runtimes/android-arm64/native/libgoo-harfbuzz-gpu.so",
        "runtimes/android-x64/native/libgoo-harfbuzz.so",
        "runtimes/android-x64/native/libgoo-harfbuzz-gpu.so",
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

    private func ValidatePackage(path string) string {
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
            Require(
                DebugEntries(pe, goo.Length).Any(e -> e.Type == DebugDirectoryEntryType.EmbeddedPortablePdb),
                "packaged lib/$tfm/Goo.dll does not contain embedded debug symbols"
            )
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
        for name in[]string{"libSDL3.a", "libgoo-harfbuzz.a", "libgoo-harfbuzz-gpu.a"} {
            Require(
                StartsWithBytes(
                    ReadEntry(archive, "buildTransitive/native/linux-x64/" + name),
                    Encoding.ASCII.GetBytes("!<arch>\n")
                ),
                "packaged $name is not a static archive"
            )
        }
        let nuspec = Encoding.UTF8.GetString(ReadEntry(archive, "Goo.nuspec"))
        let dependency = Regex.Match(nuspec, `<dependency id="Hexa.NET.SDL3"[^>]+>`)
        Require(
            dependency.Success && dependency.Value.Contains("Native"),
            "Hexa.NET.SDL3 native assets are not excluded"
        )
        let directory = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString())
        Directory.CreateDirectory(directory)
        try {
            let sdl = ReadEntry(archive, "runtimes/linux-x64/native/libSDL3.so")
            Require(StartsWithBytes(sdl, []byte{127, 69, 76, 70}), "packaged libSDL3.so is not an ELF library")
            let target = Path.Combine(directory, "libSDL3.so")
            File.WriteAllBytes(target, sdl)
            RequireGlibc(target)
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
            ValidateAndroidPayloads(archive)
            Console.WriteLine("Package OK: ${FileInfo(path).Length} bytes")
            return Hash(sdl)
        } finally {
            Directory.Delete(directory, true)
        }
    }

    private func ValidateWindowsPayloads(archive ZipArchive) {
        let targets = [](string, Machine, string){
            ("win-x64", Machine.Amd64, "2632e21625861a0dc106f2b1abb649e610d8be88534ba74c76a763abe5aefaa3"),
            ("win-arm64", Machine.Arm64, "209049e7b7f5c1e3ec05bf6798293e85c629fa737d2105aa92c322cf93a05797")
        }
        let expectedSdlImports = []string{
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
            "ole32.dll"
        }
        let forbiddenTextImports = []string{
            "vcruntime",
            "msvcp",
            "libstdc++",
            "libgcc",
            "libssp",
            "libunwind",
            "winpthread",
            "freetype",
            "glib",
            "icu",
            "graphite",
            "zlib",
            "png"
        }
        for (rid, machine, expectedSdlSha256) in targets {
            let sdlEntry = "runtimes/$rid/native/SDL3.dll"
            let sdlBytes = ReadEntry(archive, sdlEntry)
            Require(Hash(sdlBytes) == expectedSdlSha256, "packaged $sdlEntry does not match the pinned SDL release")
            let sdlPe = ParsePe(sdlBytes, sdlEntry)
            Require(sdlPe.Machine == machine, "packaged $sdlEntry has unexpected PE machine ${sdlPe.Machine}")
            Require(
                sdlPe.Imports.SetEquals(expectedSdlImports),
                "unexpected $sdlEntry imports: " + string.Join(", ", sdlPe.Imports)
            )
            for name in []string{"goo-harfbuzz.dll", "goo-harfbuzz-gpu.dll"} {
                let entry = "runtimes/$rid/native/$name"
                let bytes = ReadEntry(archive, entry)
                let pe = ParsePe(bytes, entry)
                Require(pe.Machine == machine, "packaged $entry has unexpected PE machine ${pe.Machine}")
                for imported in pe.Imports {
                    let lowered = imported.ToLowerInvariant()
                    for forbidden in forbiddenTextImports {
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

    private func ValidateAndroidPayloads(archive ZipArchive) {
        let targets = [](string, uint16){("android-arm64", uint16(183)), ("android-x64", uint16(62))}
        for (rid, machine) in targets {
            for name in []string{"libgoo-harfbuzz.so", "libgoo-harfbuzz-gpu.so"} {
                let bytes = ReadEntry(archive, "runtimes/$rid/native/$name")
                Require(
                    bytes.Length >= 20 && StartsWithBytes(bytes, []byte{127, 69, 76, 70}) && bytes[4] == 2 &&
                        System.Buffers.Binary.BinaryPrimitives.ReadUInt16LittleEndian(bytes.AsSpan(18, 2)) == machine,
                    "packaged $rid/$name is not a valid ELF64 library for $rid"
                )
            }
        }
    }

    private func ValidateSoftwareRenderer(path string, publish string) {
        using let archive = ZipFile.OpenRead(path)
        let directory = Path.Combine(Root, "artifacts", "software-renderer-check-" + Guid.NewGuid().ToString())
        Directory.CreateDirectory(directory)
        try {
            for rid in []string{"win-x64", "linux-x64"} {
                let provenance = ReadJson(archive, "provenance/$rid/provenance.json")
                Require(provenance["rid"]!!.GetValue[string]() == rid, "Renderer RID mismatch")
                Require(provenance["mesa"]!!.GetValue[string]() == "26.2.6", "Renderer Mesa version mismatch")
                let artifacts = provenance["artifacts"]!!.AsObject()
                let driver = if rid == "win-x64" { "vulkan_lvp.dll" } else { "libvulkan_lvp.so" }
                let loader = if rid == "win-x64" { "vulkan-1.dll" } else { "libgoo-vulkan.so.1" }
                Require(artifacts.ContainsKey(driver) && artifacts.ContainsKey(loader), "Renderer driver or loader missing")
                let licenses = if rid == "win-x64" {
                    []string{"Mesa-MIT.txt", "Mesa-component-notices.txt", "LLVM-LICENSE.txt", "Apache-2.0.txt", "VulkanRT-License.txt"}
                } else {
                    []string{"MIT", "LLVM-copyright.txt", "GCC-copyright.txt", "GPL-3.0.txt", "Vulkan-Loader-LICENSE.txt"}
                }
                for name in licenses {
                    Require(archive.GetEntry("licenses/$rid/$name")?.Length > 0, "Renderer license missing: $rid/$name")
                }
                for artifact in artifacts {
                    let bytes = ReadEntry(archive, "runtimes/$rid/native/" + artifact.Key)
                    Require(Hash(bytes) == artifact.Value["sha256"]!!.GetValue[string](), "Renderer hash mismatch: " + artifact.Key)
                    Require(StartsWithBytes(bytes, if rid == "win-x64" { []byte{77, 90} } else { []byte{127, 69, 76, 70} }), "Renderer native format mismatch: " + artifact.Key)
                    if rid == "linux-x64" && OperatingSystem.IsLinux() {
                        let native = Path.Combine(directory, artifact.Key)
                        File.WriteAllBytes(native, bytes)
                        let versions = Inspect("readelf", []string{"--version-info", native}, true)
                        for match in Regex.Matches(versions, `GLIBC_(\d+\.\d+)`) {
                            Require(Version.Parse(match.Groups[1].Value).CompareTo(Version(2, 35)) <= 0, "Renderer requires glibc newer than 2.35")
                        }
                        let dynamic = Inspect("readelf", []string{"-d", native}, true)
                        Require(dynamic.Contains(`$ORIGIN`), "Renderer dependency lookup is not relative to the library")
                        for match in Regex.Matches(dynamic, `Shared library: \[(.*?)\]`) {
                            let name = match.Groups[1].Value
                            Require(artifacts.ContainsKey(name) || []string{"libc.so.6", "libm.so.6", "libdl.so.2", "libpthread.so.0", "librt.so.1", "ld-linux-x86-64.so.2"}.Contains(name), "Renderer dependency is not bundled: " + name)
                        }
                    }
                    if publish != "" && ((rid == "win-x64") == File.Exists(Path.Combine(publish, "vulkan_lvp.dll"))) {
                        let published = Path.Combine(publish, artifact.Key)
                        Require(File.Exists(published) && Hash(File.ReadAllBytes(published)) == Hash(bytes), "Published renderer differs: " + artifact.Key)
                    }
                }
                Console.WriteLine("Software renderer $rid: " + artifacts.Sum(a -> a.Value["bytes"]!!.GetValue[int64]()).ToString() + " native bytes")
                if publish != "" && ((rid == "win-x64") == File.Exists(Path.Combine(publish, "vulkan_lvp.dll"))) {
                    for license in archive.Entries.Where(e -> e.FullName.StartsWith("licenses/$rid/") && e.Length > 0) {
                        let published = Path.Combine(publish, "licenses/Goo.SoftwareRenderer", Path.GetFileName(license.FullName))
                        Require(File.Exists(published) && Hash(File.ReadAllBytes(published)) == Hash(ReadEntry(archive, license.FullName)), "Published renderer license differs: " + license.FullName)
                    }
                }
            }
            Require(archive.GetEntry("buildTransitive/Goo.SoftwareRenderer.targets") != nil, "Renderer publish targets missing")
            Console.WriteLine("Software renderer package OK")
        } finally {
            Directory.Delete(directory, true)
        }
    }

    private func StartsWithBytes(bytes[]byte, prefix[]byte) bool -> bytes.AsSpan().StartsWith(prefix.AsSpan())
}
