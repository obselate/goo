import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Linq
import System.Security.Cryptography
import System.Text
import System.Text.Encodings.Web
import System.Text.Json
import System.Text.Json.Serialization
import System.Threading.Tasks

internal shared class Program {
    private class Manifest {
        public var Toolchain Toolchain = Toolchain()
        public var Target Target = Target()
        public var CompileFlags List[string] = List[string]()
        public var CompatibilityCompileFlags List[string] = List[string]()
        public var PrimitiveRecord PrimitiveRecord = PrimitiveRecord()
        public var TextInstanceRecord TextInstanceRecord = TextInstanceRecord()
        public var Assemblies List[ShaderAssembly] = List[ShaderAssembly]()
        public var Shaders List[Shader] = List[Shader]()
        public var Pipelines List[Pipeline] = List[Pipeline]()
    }

    private class Toolchain {
        public var Sdk string = string.Empty
        public var Compiler Tool = Tool()
        public var CompatibilityCompiler Tool = Tool()
        public var Validator Tool = Tool()
        public var Dependencies List[Dependency] = List[Dependency]()
        public var Archives List[Archive] = List[Archive]()
        public var Registry Registry = Registry()
    }

    private class Tool {
        public var Project string = string.Empty
        public var Version string = string.Empty
        public var Commit string = string.Empty
        public var Executable string = string.Empty
    }

    private class Dependency {
        public var Project string = string.Empty
        public var Version string = string.Empty
        public var Commit string = string.Empty
    }

    private class Archive {
        public var Rid string = string.Empty
        public var File string = string.Empty
        public var Url string = string.Empty
        public var Sha256 string = string.Empty
    }

    private class Registry {
        public var Project string = string.Empty
        public var Version string = string.Empty
        public var Commit string = string.Empty
        public var VkXmlSha256 string = string.Empty
    }

    private class Target {
        public var Language string = string.Empty
        public var SlangVersion string = string.Empty
        public var Vulkan string = string.Empty
        public var Spirv string = string.Empty
    }

    private class Shader {
        public var Id string = string.Empty
        public var Stage string = string.Empty
        public var Source string = string.Empty
        public var Output string = string.Empty
        public var EntryPoint string = string.Empty
        public var Assembly string? = nil
        public var SourceSha256 string? = nil
        public var OutputSha256 string? = nil
        public var OutputBytes int64? = nil
        public var Capabilities List[uint32] = List[uint32]()
    }

    private class ShaderAssembly {
        public var Id string = string.Empty
        public var Kind string = string.Empty
        public var Tag string = string.Empty
        public var Commit string = string.Empty
        public var Provenance string = string.Empty
        public var ProvenanceSha256 string = string.Empty
        public var AtlasSet int32 = 0
        public var AtlasBinding int32 = 0
        public var Parts List[AssemblyPart] = List[AssemblyPart]()
    }

    private class AssemblyPart {
        public var Path string = string.Empty
        public var Sha256 string = string.Empty
    }

    private class HostPacking {
        public var Path string = string.Empty
        public var TypeName string = string.Empty
        public var Sha256 string? = nil
        public var Bytes int64? = nil
    }

    private class Pipeline {
        public var Id string = string.Empty
        public var Topology string = string.Empty
        public var VertexInput string = string.Empty
        public var PushConstants PushConstants = PushConstants()
        public var DescriptorCount int32 = 0
        public var Descriptors List[Descriptor] = List[Descriptor]()
        public var Stages List[PipelineStage] = List[PipelineStage]()
        public var ColorFormat string = string.Empty
        public var SampleCount int32 = 0
        public var Blend string = string.Empty
        public var ColorPacking string? = nil
        public var DepthStencil string = string.Empty
        public var CullMode string = string.Empty
        public var FrontFace string = string.Empty
        public var HostPacking HostPacking = HostPacking()
    }

    private class Descriptor {
        public var Set int32 = 0
        public var Binding int32 = 0
        public var Type string = string.Empty
        public var Count int32 = 0
        public var Stages List[string] = List[string]()
    }

    private class PushConstants {
        public var Offset int32 = 0
        public var Size int32 = 0
        public var Stages List[string] = List[string]()
        public var Members List[PushConstantMember] = List[PushConstantMember]()
    }

    private class PushConstantMember {
        public var Name string = string.Empty
        public var Offset int32 = 0
        public var Type string = string.Empty
    }

    private class PrimitiveRecord {
        public var Set int32 = 0
        public var Binding int32 = 0
        public var Stride int32 = 0
        public var Stages List[string] = List[string]()
        public var Members List[PushConstantMember] = List[PushConstantMember]()
    }

    private class TextInstanceRecord {
        public var Set int32 = 0
        public var Binding int32 = 0
        public var Stride int32 = 0
        public var Stages List[string] = List[string]()
        public var Members List[PushConstantMember] = List[PushConstantMember]()
        public var HostPacking HostPacking = HostPacking()
    }

    private class PipelineStage {
        public var Shader string = string.Empty
        public var Stage string = string.Empty
        public var EntryPoint string = string.Empty
        public var Inputs List[InterfaceLocation] = List[InterfaceLocation]()
        public var Outputs List[InterfaceLocation] = List[InterfaceLocation]()
    }

    private class InterfaceLocation {
        public var Location int32 = 0
        public var Type string = string.Empty
        public var Name string = string.Empty
    }

    private data class BuiltShader(Spec Shader, TemporaryOutput string, Source[]uint8, Output[]uint8, Reflection SpirvModuleReflection) { }

    private class HostPackingArtifact {
        public let Path string
        public let Packings List[HostPacking] = List[HostPacking]()
        public let Bytes[]uint8

        init(packing HostPacking, bytes[]uint8) {
            Path = packing.Path
            Packings.Add(packing)
            Bytes = bytes
        }
    }

    private data class ToolResult(ExitCode int32, StandardOutput string, StandardError string) { }

    private const ShaderDirectory string = "Goo/Shaders/Vulkan/Source"
    private const WasmShaderDirectory string = "Goo.Wasm/Shaders/Source"
    private const ProductionDirectory string = "Goo/Shaders/Vulkan"
    private const ManifestName string = "shader-manifest.json"
    private const GeneratedAbiPath string = "Goo/Rendering/Vulkan/VulkanShaderAbi.Generated.gs"
    private const GeneratedAbiFileName string = "VulkanShaderAbi.Generated.gs"
    private const HarfBuzzFragmentPath string = "tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-fragment.glsl"
    private const HarfBuzzPaintFragmentPath string = "tools/Goo.ShaderGen/Vendored/HarfBuzz-14.3.1/src/hb-gpu-paint-fragment.glsl"
    private let JsonOptions JsonSerializerOptions = JsonSerializerOptions{
        DefaultIgnoreCondition: JsonIgnoreCondition.WhenWritingNull,
        Encoder: JavaScriptEncoder.Default,
        IncludeFields: true,
        PropertyNamingPolicy: JsonNamingPolicy.CamelCase,
        WriteIndented: true
    }
    private let StrictUtf8 UTF8Encoding = UTF8Encoding(false, true)

    private func Main(args[]string) int32 {
        try {
            if args.Length == 1 && (args[0] == "generate-webgpu" || args[0] == "check-webgpu") {
                return ExecuteWebGpu(args[0])
            }
            if args.Length == 1 && (args[0] == "--help" || args[0] == "-h") {
                Console.WriteLine("Usage: Goo.ShaderGen generate|check|generate-webgpu|check-webgpu")
                return 0
            }
            if args.Length != 1 || (args[0] != "generate" && args[0] != "check") {
                Console.Error.WriteLine("Usage: Goo.ShaderGen generate|check|generate-webgpu|check-webgpu")
                return 2
            }
            return Execute(args[0])
        } catch (exception Exception) {
            Console.Error.WriteLine(exception.Message)
            return 1
        }
    }

    private func ExecuteWebGpu(mode string) int32 {
        let root = FindRepositoryRoot()
        let vulkanSourceRoot = Path.Combine(root, ShaderDirectory)
        let wasmSourceRoot = Path.Combine(root, WasmShaderDirectory)
        let outputRoot = Path.Combine(root, "Goo.Wasm", "Shaders")
        let manifestPath = Path.Combine(root, ProductionDirectory, ManifestName)
        let manifest = DeserializeManifest(manifestPath, File.ReadAllBytes(manifestPath))
        let compiler = FindTool(manifest.Toolchain.Compiler.Executable, "SLANG_SDK")
        RequireCompilerVersion(compiler, manifest)
        let validator = FindTool("naga", "NAGA_SDK")
        let temporaryRoot = Path.Combine(Path.GetTempPath(), "goo-wgsl-" + Guid.NewGuid().ToString("N"))
        Directory.CreateDirectory(temporaryRoot)
        try {
            for name in []string{"analytic.vert", "analytic_solid.frag", "analytic_border.frag",
                "browser_text.vert", "browser_text.frag"} {
                let output = Path.Combine(temporaryRoot, name + ".wgsl")
                let stage = if name.EndsWith(".vert", StringComparison.Ordinal) { "vertex" } else { "fragment" }
                let sourcePath = Path.Combine(
                    if name == "analytic.vert" { vulkanSourceRoot } else { wasmSourceRoot },
                    name + ".slang"
                )
                RequireSuccess(compiler, RunTool(compiler, []string{
                    sourcePath,
                    "-I", vulkanSourceRoot,
                    "-target", "wgsl", "-std", manifest.Target.SlangVersion,
                    "-DGOO_WEBGPU=1", "-entry", "main", "-stage", stage,
                    "-matrix-layout-row-major", "-fp-mode", "precise", "-O2",
                    "-warnings-as-errors", "all", "-o", output,
                }))
                RequireSuccess(validator, RunTool(validator, []string{output}))
                let bytes = File.ReadAllBytes(output)
                let destination = Path.Combine(outputRoot, name + ".wgsl")
                if mode == "generate-webgpu" {
                    Directory.CreateDirectory(outputRoot)
                    File.WriteAllBytes(destination, bytes)
                } else {
                    RequireByteMatch(bytes, destination, "browser WGSL")
                }
            }
            Console.WriteLine("Validated five generated browser WGSL shaders")
            return 0
        } finally {
            Directory.Delete(temporaryRoot, true)
        }
    }

    private func Execute(mode string) int32 {
        let repositoryRoot = FindRepositoryRoot()
        let shaderRoot = Path.Combine(repositoryRoot, ShaderDirectory.Replace('/', Path.DirectorySeparatorChar))
        let productionRoot = Path.Combine(repositoryRoot, ProductionDirectory.Replace('/', Path.DirectorySeparatorChar))
        let manifestPath = Path.Combine(productionRoot, ManifestName)
        let manifestBytes = File.ReadAllBytes(manifestPath)
        EnsureLf(manifestPath, manifestBytes)
        let manifest = DeserializeManifest(manifestPath, manifestBytes)
        ValidateAssemblyFiles(manifest, repositoryRoot)
        let canonicalInput = SerializeManifest(manifest)
        if !manifestBytes.AsSpan().SequenceEqual(Encoding.UTF8.GetBytes(canonicalInput)) {
            throw InvalidOperationException("Manifest is not canonical: $manifestPath")
        }
        let compilerPath = FindTool(manifest.Toolchain.Compiler.Executable, "SLANG_SDK")
        let compatibilityCompilerPath = FindTool(manifest.Toolchain.CompatibilityCompiler.Executable, "SLANG_SDK")
        let validatorPath = FindTool(manifest.Toolchain.Validator.Executable, "VULKAN_SDK")
        RequireCompilerVersion(compilerPath, manifest)
        RequireCompatibilityCompilerVersion(compatibilityCompilerPath, manifest)
        RequireValidatorVersion(validatorPath, manifest)
        let temporaryRoot = Path.Combine(Path.GetTempPath(), "goo-shader-gen-" + Guid.NewGuid().ToString("N"))
        Directory.CreateDirectory(temporaryRoot)
        try {
            let builtShaders = BuildShaders(
                manifest,
                repositoryRoot,
                shaderRoot,
                temporaryRoot,
                compilerPath,
                compatibilityCompilerPath,
                validatorPath
            )
            let (hostPackings, generatedAbiBytes) = BuildHostPackings(manifest, builtShaders)
            let generatedManifest = BuildGeneratedManifest(manifest, builtShaders, hostPackings)
            let generatedManifestBytes = Encoding.UTF8.GetBytes(generatedManifest)
            if mode == "generate" {
                WriteProduction(repositoryRoot, productionRoot, builtShaders, generatedManifestBytes, generatedAbiBytes)
                Console.WriteLine("Generated ${builtShaders.Count} shaders and $manifestPath")
                return 0
            }
            CheckProduction(repositoryRoot, productionRoot, builtShaders, generatedManifestBytes, generatedAbiBytes)
            Console.WriteLine("Checked ${builtShaders.Count} shaders and $manifestPath")
            return 0
        } finally {
            if Directory.Exists(temporaryRoot) {
                Directory.Delete(temporaryRoot, true)
            }
        }
    }

    private func DeserializeManifest(path string, bytes[]uint8) Manifest {
        let manifest Manifest? = JsonSerializer.Deserialize[Manifest](bytes, JsonOptions)
        return manifest ?? throw InvalidOperationException("Manifest is empty: $path")
    }

    private func SerializeManifest(manifest Manifest) string -> JsonSerializer.Serialize(manifest, JsonOptions) + "\n"

    private func BuildGeneratedManifest(
        manifest Manifest,
        builtShaders IReadOnlyList[BuiltShader],
        hostPackings IReadOnlyList[HostPackingArtifact]
    ) string {
        for builtShader in builtShaders {
            builtShader.Spec.SourceSha256 = if builtShader.Spec.Assembly == nil {
                ShaderSourceDigest.Compute(Path.Combine(FindRepositoryRoot(), ShaderDirectory, builtShader.Spec.Source))
            } else { HashBytes(builtShader.Source) }
            builtShader.Spec.OutputSha256 = HashBytes(builtShader.Output)
            builtShader.Spec.OutputBytes = builtShader.Output.LongLength
        }
        for hostPacking in hostPackings {
            let hash = HashBytes(hostPacking.Bytes)
            for packing in hostPacking.Packings {
                packing.Sha256 = hash
                packing.Bytes = hostPacking.Bytes.LongLength
            }
        }
        return SerializeManifest(manifest)
    }

    private func BuildShaders(
        manifest Manifest,
        repositoryRoot string,
        shaderRoot string,
        temporaryRoot string,
        compilerPath string,
        compatibilityCompilerPath string,
        validatorPath string
    ) List[BuiltShader] {
        let builtShaders = List[BuiltShader]()
        for shader in manifest.Shaders {
            let isGlslAssembly = shader.Assembly != nil
            let sourceBytes = if isGlslAssembly {
                AssembleShaderSource(manifest, shader, repositoryRoot)
            } else {
                ReadSourceFile(ResolveChildPath(shaderRoot, shader.Source, "source"))
            }
            let extension = if isGlslAssembly {
                ".glsl"
            } else {
                ".slang"
            }
            let temporarySource = Path.Combine(temporaryRoot, "sources", shader.Id + extension)
            Directory.CreateDirectory(Path.GetDirectoryName(temporarySource)!!)
            File.WriteAllBytes(temporarySource, sourceBytes)
            let temporaryOutput = Path.Combine(temporaryRoot, shader.Output)
            var compilerArguments List[string]
            var selectedCompilerPath string
            if isGlslAssembly {
                selectedCompilerPath = compatibilityCompilerPath
                compilerArguments = List[string](manifest.CompatibilityCompileFlags){
                    "-stage",
                    shader.Stage,
                    temporarySource,
                    "-o",
                    temporaryOutput
                }
            } else {
                selectedCompilerPath = compilerPath
                compilerArguments = List[string](manifest.CompileFlags){
                    "-std",
                    manifest.Target.SlangVersion,
                    "-lang",
                    "slang",
                    temporarySource,
                    "-I",
                    shaderRoot,
                    "-entry",
                    shader.EntryPoint,
                    "-stage",
                    shader.Stage,
                    "-o",
                    temporaryOutput
                }
            }
            let compilerResult = RunTool(selectedCompilerPath, compilerArguments)
            RequireSuccess(selectedCompilerPath, compilerResult)
            if !File.Exists(temporaryOutput) {
                throw InvalidOperationException("Compiler produced no output: ${shader.Id}")
            }
            let validatorResult = RunTool(validatorPath, []string{"--target-env", "vulkan1.3", temporaryOutput})
            RequireSuccess(validatorPath, validatorResult)
            let outputBytes = File.ReadAllBytes(temporaryOutput)
            let reflection = SpirvReflection.Read(outputBytes)
            ValidateShaderReflection(manifest, shader, reflection)
            builtShaders.Add(BuiltShader(shader, temporaryOutput, sourceBytes, outputBytes, reflection))
        }
        return builtShaders
    }

    private func ReadSourceFile(path string)[]uint8 {
        let bytes = File.ReadAllBytes(path)
        EnsureLf(path, bytes)
        return bytes
    }

    private func ValidateAssemblyFiles(manifest Manifest, repositoryRoot string) {
        for assembly in manifest.Assemblies {
            let provenancePath = ResolveRepositoryPath(repositoryRoot, assembly.Provenance, "assembly provenance")
            let provenance = ReadSourceFile(provenancePath)
            Require(
                HashBytes(provenance) == assembly.ProvenanceSha256,
                "assembly[${assembly.Id}].provenanceSha256",
                assembly.ProvenanceSha256
            )
            for part in assembly.Parts {
                let path = ResolveRepositoryPath(repositoryRoot, part.Path, "assembly part")
                let bytes = ReadSourceFile(path)
                Require(
                    HashBytes(bytes) == part.Sha256,
                    "assembly[${assembly.Id}].part[${part.Path}].sha256",
                    part.Sha256
                )
            }
        }
    }

    private func AssembleShaderSource(manifest Manifest, shader Shader, repositoryRoot string)[]uint8 {
        let assembly = manifest.Assemblies.Single((value ShaderAssembly) -> value.Id == shader.Assembly)
        let output = List[uint8]()
        AppendUtf8(output, "#version 450 core\n")
        if assembly.Id == "hb_gpu_draw_fragment" || assembly.Id == "hb_gpu_draw_fast_fragment" {
            AppendUtf8(output, "#define HB_GPU_NO_MSAA\n")
        }
        for part in assembly.Parts {
            let path = ResolveRepositoryPath(repositoryRoot, part.Path, "assembly part")
            var partBytes = ReadSourceFile(path)
            var partText = StrictUtf8.GetString(partBytes)
            if part.Path == HarfBuzzFragmentPath {
                const declaration = "uniform isamplerBuffer hb_gpu_atlas;"
                const fetch = "  return texelFetch (hb_gpu_atlas, offset);"
                let qualified = "[[vk::binding(${assembly.AtlasBinding}, ${assembly.AtlasSet})]] Buffer<ivec4> hb_gpu_atlas;"
                if CountOccurrences(partText, declaration) != 1 || CountOccurrences(partText, fetch) != 1 {
                    throw InvalidOperationException("HarfBuzz atlas declaration is not unique: ${part.Path}")
                }
                partText = partText.Replace(declaration, qualified, StringComparison.Ordinal)
                partText = partText.Replace(fetch, "  return hb_gpu_atlas.Load(offset);", StringComparison.Ordinal)
                partBytes = StrictUtf8.GetBytes(partText)
            }
            if part.Path == HarfBuzzPaintFragmentPath {
                const clips =
                    "      ivec4 op2 = hb_gpu_fetch (cursor + 1);\n" +
                    "      int clip2_payload = (op2.r << 16) | (op2.g & 0xffff);\n" +
                    "      int clip3_payload = (op2.b << 16) | (op2.a & 0xffff);\n"
                const coverage =
                    "      float cov = _hb_gpu_layer_coverage (renderCoord, pixelsPerEm,\n" +
                    "\t\t\t\t\t  base, aux,\n" +
                    "\t\t\t\t\t  payload, clip2_payload, clip3_payload);\n"
                const boundary = "    if (op_type == 0)"
                if CountOccurrences(partText, clips) != 2 || CountOccurrences(partText, coverage) != 2 ||
                    CountOccurrences(partText, boundary) != 1 {
                    throw InvalidOperationException("HarfBuzz paint coverage source no longer matches: ${part.Path}")
                }
                let common = "    float cov = 0.0;\n    if (op_type == 0 || op_type == 1)\n    {\n" +
                    clips + coverage.Replace("float cov =", "cov =", StringComparison.Ordinal) + "    }\n\n"
                partText = partText.Replace(clips, "", StringComparison.Ordinal)
                partText = partText.Replace(coverage, "", StringComparison.Ordinal)
                partText = partText.Replace(boundary, common + boundary, StringComparison.Ordinal)
                partBytes = StrictUtf8.GetBytes(partText)
            }
            output.AddRange(partBytes)
            if partBytes.Length == 0 || partBytes[^1] != uint8('\n') {
                output.Add(uint8('\n'))
            }
            output.Add(uint8('\n'))
        }
        return output.ToArray()
    }

    private func CountOccurrences(text string, value string) int32 {
        var count = 0
        var offset = 0
        while (offset = text.IndexOf(value, offset, StringComparison.Ordinal)) >= 0 {
            count++
            offset += value.Length
        }
        return count
    }

    private func AppendUtf8(output List[uint8], value string) {
        output.AddRange(StrictUtf8.GetBytes(value))
    }

    private func BuildHostPackings(manifest Manifest, builtShaders IReadOnlyList[BuiltShader]) (
        List[HostPackingArtifact],
        []uint8
    ) {
        let packings = List[HostPacking]()
        let structsByName = Dictionary[string, (int32, IReadOnlyList[PushConstantMember])](StringComparer.Ordinal)
        let orderedStructs = List[(string, int32, IReadOnlyList[PushConstantMember])]()
        let RegisterStruct = (
            packing HostPacking,
            packingSize int32,
            packingMembers IReadOnlyList[PushConstantMember]
        ) -> {
            Require(packing.Path == GeneratedAbiFileName, "hostPacking[${packing.TypeName}].path", GeneratedAbiFileName)
            packings.Add(packing)
            if structsByName.TryGetValue(packing.TypeName, out var existing) {
                Require(
                    existing.Item1 == packingSize,
                    "hostPacking[${packing.TypeName}].size",
                    existing.Item1.ToString()
                )
                RequireMembersEqual(
                    existing.Item2,
                    packingMembers,
                    "hostPacking[${packing.TypeName}].members"
                )
                return
            }
            structsByName.Add(packing.TypeName, (packingSize, packingMembers))
            orderedStructs.Add((packing.TypeName, packingSize, packingMembers))
        }
        RegisterStruct(
            manifest.TextInstanceRecord.HostPacking,
            manifest.TextInstanceRecord.Stride,
            manifest.TextInstanceRecord.Members
        )
        for pipeline in manifest.Pipelines {
            var packingSize int32
            var packingMembers IReadOnlyList[PushConstantMember]
            if pipeline.PushConstants.Stages.Count > 0 {
                let stage = pipeline.Stages.First(
                    (value PipelineStage) ->
                    pipeline.PushConstants.Stages.Contains(value.Stage, StringComparer.Ordinal)
                )
                let shader = builtShaders.Single((value BuiltShader) -> value.Spec.Id == stage.Shader)
                let pushConstant = shader
                    .Reflection
                    .PushConstant ??
                    throw InvalidOperationException(
                    "Declared shader stage has no reflected push constants: ${pipeline.Id}"
                )
                let expected = pipeline.PushConstants
                Require(
                    pushConstant.Size == expected.Size,
                    "pipeline[${pipeline.Id}].hostPacking.size",
                    expected.Size.ToString()
                )
                packingSize = pushConstant.Size
                packingMembers = expected.Members
            } else {
                Require(manifest.PrimitiveRecord.Stride > 0, "primitiveRecord.stride", "positive")
                packingSize = manifest.PrimitiveRecord.Stride
                packingMembers = pipeline.PushConstants.Members
                Require(packingMembers.Count > 0, "pipeline[${pipeline.Id}].hostPacking.members", "non-empty")
            }
            RegisterStruct(pipeline.HostPacking, packingSize, packingMembers)
        }
        let text = StringBuilder()
        AppendLf(text, "// <auto-generated> Generated by tools/Goo.ShaderGen. Do not edit manually. </auto-generated>")
        AppendLf(text, "package Goo")
        AppendLf(text)
        AppendLf(text, "import System.Runtime.InteropServices")
        AppendLf(text)
        AppendLf(text, "internal shared class VulkanShaderAbi {")
        AppendLf(text, "    const GooScissorChainWords int32 = 16")
        AppendLf(text, "    const GooScissorMaxDepth int32 = 10")
        AppendLf(text, "    const GooScissorChainFlagForceZero uint32 = 2u")
        AppendLf(text, "    const GooScissorRecordWords int32 = 24")
        AppendLf(text, "    const GooScissorKindZero uint32 = 0u")
        AppendLf(text, "    const GooScissorKindRoundedBox uint32 = 1u")
        AppendLf(text, "    const GooScissorKindPathBand uint32 = 2u")
        AppendLf(text, "    const GooUiKindSolid uint32 = 0u")
        AppendLf(text, "    const GooUiKindShadow uint32 = 1u")
        AppendLf(text, "    const GooUiKindBorder uint32 = 2u")
        AppendLf(text, "    const GooUiKindLinearGradient uint32 = 3u")
        AppendLf(text, "    const GooUiKindRadialGradient uint32 = 4u")
        AppendLf(text, "    const GooUiKindSampledImage uint32 = 5u")
        AppendLf(text, "}")
        for (typeName, packingSize, packingMembers) in orderedStructs {
            AppendLf(text)
            text.Append("@StructLayout(LayoutKind.Explicit, Size: ").Append(packingSize).Append(")\n")
            text.Append("internal unsafe struct ").Append(typeName).Append(" {\n")
            for var index = 0; index < packingMembers.Count; index++ {
                let expectedMember = packingMembers[index]
                AppendHostMember(text, expectedMember.Name, expectedMember.Offset, expectedMember.Type)
            }
            AppendLf(text, "}")
        }
        let bytes = Encoding.UTF8.GetBytes(text.ToString())
        let artifacts = List[HostPackingArtifact]()
        if packings.Count > 0 {
            let artifact = HostPackingArtifact(packings[0], bytes)
            for var index = 1; index < packings.Count; index++ {
                artifact.Packings.Add(packings[index])
            }
            artifacts.Add(artifact)
        }
        return (artifacts, bytes)
    }

    private func RequireMembersEqual(
        expected IReadOnlyList[PushConstantMember],
        actual IReadOnlyList[PushConstantMember],
        path string
    ) {
        if actual.Count != expected.Count {
            throw InvalidOperationException("$path count must be ${expected.Count}")
        }
        for var index = 0; index < expected.Count; index++ {
            Require(actual[index].Name == expected[index].Name, "$path[$index].name", expected[index].Name)
            Require(actual[index].Offset == expected[index].Offset, "$path[$index].offset", expected[index].Offset.ToString())
            Require(actual[index].Type == expected[index].Type, "$path[$index].type", expected[index].Type)
        }
    }

    private func AppendHostMember(text StringBuilder, name string, offset int32, type string) {
        let (scalarType, suffixes) = switch type {
            case "float": ("float32", []string{string.Empty})
            case "vec2": ("float32", []string{"_x", "_y"})
            case "vec3": ("float32", []string{"_x", "_y", "_z"})
            case "vec4": ("float32", []string{"_x", "_y", "_z", "_w"})
            case "mat4": (
                "float32",
                []string{
                    "_m00",
                    "_m01",
                    "_m02",
                    "_m03",
                    "_m10",
                    "_m11",
                    "_m12",
                    "_m13",
                    "_m20",
                    "_m21",
                    "_m22",
                    "_m23",
                    "_m30",
                    "_m31",
                    "_m32",
                    "_m33"
                }
            )
            case "int": ("int32", []string{string.Empty})
            case "ivec2": ("int32", []string{"_x", "_y"})
            case "ivec3": ("int32", []string{"_x", "_y", "_z"})
            case "ivec4": ("int32", []string{"_x", "_y", "_z", "_w"})
            case "uint": ("uint32", []string{string.Empty})
            case "uvec2": ("uint32", []string{"_x", "_y"})
            case "uvec3": ("uint32", []string{"_x", "_y", "_z"})
            case "uvec4": ("uint32", []string{"_x", "_y", "_z", "_w"})
            default: throw InvalidOperationException("Unsupported host packing type: $type")
        }
        for var index = 0; index < suffixes.Length; index++ {
            text
                .Append("    @FieldOffset(")
                .Append(offset + index * 4)
                .Append(") var ")
                .Append(name)
                .Append(suffixes[index])
                .Append(' ')
                .Append(scalarType)
                .Append('\n')
        }
    }

    private func AppendLf(text StringBuilder, value string = "") {
        text.Append(value).Append('\n')
    }

    private func WriteProduction(
        repositoryRoot string,
        productionRoot string,
        builtShaders IReadOnlyList[BuiltShader],
        generatedManifestBytes[]uint8,
        generatedAbiBytes[]uint8
    ) {
        Directory.CreateDirectory(productionRoot)
        for builtShader in builtShaders {
            let outputPath = ResolveChildPath(productionRoot, builtShader.Spec.Output, "production output")
            Directory.CreateDirectory(Path.GetDirectoryName(outputPath)!!)
            File.WriteAllBytes(outputPath, builtShader.Output)
        }
        File.WriteAllBytes(Path.Combine(productionRoot, ManifestName), generatedManifestBytes)
        let abiPath = ResolveRepositoryPath(repositoryRoot, GeneratedAbiPath, "generated ABI")
        Directory.CreateDirectory(Path.GetDirectoryName(abiPath)!!)
        File.WriteAllBytes(abiPath, generatedAbiBytes)
    }

    private func CheckProduction(
        repositoryRoot string,
        productionRoot string,
        builtShaders IReadOnlyList[BuiltShader],
        generatedManifestBytes[]uint8,
        generatedAbiBytes[]uint8
    ) {
        RequireByteMatch(
            generatedManifestBytes,
            Path.Combine(productionRoot, ManifestName),
            "production shader manifest"
        )
        for builtShader in builtShaders {
            let productionPath = ResolveChildPath(productionRoot, builtShader.Spec.Output, "production output")
            RequireByteMatch(builtShader.Output, productionPath, "production shader")
        }
        RequireByteMatch(
            generatedAbiBytes,
            ResolveRepositoryPath(repositoryRoot, GeneratedAbiPath, "generated ABI"),
            "generated Vulkan shader ABI"
        )
    }

    private func RequireByteMatch(expectedBytes[]uint8, actualPath string, description string) {
        if !File.Exists(actualPath) {
            throw InvalidOperationException("Missing $description: $actualPath")
        }
        let actualBytes = File.ReadAllBytes(actualPath)
        if !actualBytes.AsSpan().SequenceEqual(expectedBytes) {
            throw InvalidOperationException("$description differs: $actualPath")
        }
    }

    private func ValidateShaderReflection(manifest Manifest, shader Shader, reflection SpirvModuleReflection) {
        Require(reflection.Stage == shader.Stage, "shader[${shader.Id}].reflection.stage", shader.Stage)
        Require(
            reflection.EntryPoint == shader.EntryPoint,
            "shader[${shader.Id}].reflection.entryPoint",
            shader.EntryPoint
        )
        RequireCapabilities(
            reflection.Capabilities,
            shader.Capabilities,
            "shader[${shader.Id}].reflection.capabilities"
        )
        if shader.Id == "shader_effect_vertex" {
            RequireReflectedLocations(reflection.Inputs, Array.Empty[InterfaceLocation](), "shader[${shader.Id}].reflection.inputs")
            RequireReflectedLocations(
                reflection.Outputs,
                []InterfaceLocation{
                    InterfaceLocation{Location: 0, Type: "vec2", Name: "uv"},
                    InterfaceLocation{Location: 1, Type: "vec4", Name: "rect"},
                    InterfaceLocation{Location: 2, Type: "vec4", Name: "params"},
                    InterfaceLocation{Location: 3, Type: "vec4", Name: "state"}
                },
                "shader[${shader.Id}].reflection.outputs"
            )
            let effectDescriptors = []Descriptor{
                Descriptor{Set: 3, Binding: 0, Type: "storage-buffer", Count: 1, Stages: List[string]{"vertex"}}
            }
            Require(reflection.DescriptorCount == 1, "shader[${shader.Id}].reflection.descriptorCount", "1")
            RequireReflectedDescriptors(reflection.Descriptors, effectDescriptors, "shader[${shader.Id}].reflection.descriptors")
            let actualPrimitive = reflection.Descriptors[0]
            Require(actualPrimitive.StorageStride == manifest.PrimitiveRecord.Stride,
                "shader[${shader.Id}].primitiveRecord.stride", manifest.PrimitiveRecord.Stride.ToString())
            if actualPrimitive.StorageMembers.Count != manifest.PrimitiveRecord.Members.Count {
                throw InvalidOperationException(
                    "shader[${shader.Id}].primitiveRecord.members count must be ${manifest.PrimitiveRecord.Members.Count}"
                )
            }
            for var index = 0; index < manifest.PrimitiveRecord.Members.Count; index++ {
                let actualMember = actualPrimitive.StorageMembers[index]
                let expectedMember = manifest.PrimitiveRecord.Members[index]
                Require(actualMember.Offset == expectedMember.Offset,
                    "shader[${shader.Id}].primitiveRecord.members[$index].offset", expectedMember.Offset.ToString())
                Require(actualMember.Type == expectedMember.Type,
                    "shader[${shader.Id}].primitiveRecord.members[$index].type", expectedMember.Type)
            }
            if reflection.PushConstant != nil {
                throw InvalidOperationException("Shader has unexpected push constants: ${shader.Id}")
            }
            return
        }
        let pipelines = manifest
            .Pipelines
            .Where((value Pipeline) -> value.Stages.Any((stage PipelineStage) -> stage.Shader == shader.Id))
            .ToList()
        if pipelines.Count == 0 {
            throw InvalidOperationException("Missing pipeline stage for shader: ${shader.Id}")
        }
        for pipeline in pipelines {
            let stage = pipeline.Stages.Single((value PipelineStage) -> value.Shader == shader.Id)
            RequireReflectedLocations(reflection.Inputs, stage.Inputs, "shader[${shader.Id}].reflection.inputs")
            RequireReflectedLocations(reflection.Outputs, stage.Outputs, "shader[${shader.Id}].reflection.outputs")
            let expectedDescriptors = pipeline
                .Descriptors
                .Where((value Descriptor) -> value.Stages.Contains(shader.Stage, StringComparer.Ordinal))
                .ToList()
            Require(
                reflection.DescriptorCount == expectedDescriptors.Count,
                "shader[${shader.Id}].reflection.descriptorCount",
                expectedDescriptors.Count.ToString()
            )
            RequireReflectedDescriptors(
                reflection.Descriptors,
                expectedDescriptors,
                "shader[${shader.Id}].reflection.descriptors"
            )
            let hasTextInstanceRecord = expectedDescriptors.Any(
                (value Descriptor) -> value.Set == manifest
                    .TextInstanceRecord
                    .Set &&
                    value.Binding == manifest
                    .TextInstanceRecord
                    .Binding &&
                    value
                    .Stages
                    .SequenceEqual(manifest.TextInstanceRecord.Stages, StringComparer.Ordinal)
            )
            if hasTextInstanceRecord {
                RequireTextInstanceRecordReflection(reflection, manifest.TextInstanceRecord, shader.Id)
            }
            if (pipeline.Stages[0].Shader == "analytic_vertex" || pipeline.Stages[0].Shader == "batched_ui_vertex") &&
                expectedDescriptors.Any(
                (value Descriptor) -> value.Set == manifest
                    .PrimitiveRecord
                    .Set &&
                    value.Binding == manifest
                    .PrimitiveRecord
                    .Binding
            ) {
                RequirePrimitiveRecordReflection(reflection, manifest.PrimitiveRecord, shader.Id)
            }
                let hasPushConstants = pipeline.PushConstants.Stages.Contains(shader.Stage, StringComparer.Ordinal)
            if !hasPushConstants {
                if reflection.PushConstant != nil {
                    throw InvalidOperationException("Shader has unexpected push constants: ${shader.Id}")
                }
                continue
            }
            let reflected = reflection.PushConstant ??
                throw InvalidOperationException("Shader has no reflected push constants: ${shader.Id}")
            let expected = pipeline.PushConstants
            Require(
                reflected.Size == expected.Size,
                "shader[${shader.Id}].reflection.pushConstants.size",
                expected.Size.ToString()
            )
            if reflected.Members.Count != expected.Members.Count {
                throw InvalidOperationException(
                    "shader[${shader.Id}].reflection.pushConstants.members count must be ${expected.Members.Count}"
                )
            }
            for var index = 0; index < expected.Members.Count; index++ {
                let actual = reflected.Members[index]
                let member = expected.Members[index]
                Require(
                    actual.Offset == member.Offset,
                    "shader[${shader.Id}].reflection.pushConstants.members[$index].offset",
                    member.Offset.ToString()
                )
                Require(
                    actual.Type == member.Type,
                    "shader[${shader.Id}].reflection.pushConstants.members[$index].type",
                    member.Type
                )
            }
        }
    }

    private func RequirePrimitiveRecordReflection(
        reflection SpirvModuleReflection,
        expected PrimitiveRecord,
        shaderId string
    ) {
        let actual = reflection.Descriptors.SingleOrDefault(
            (value SpirvDescriptor) -> value.Set == expected.Set && value.Binding == expected.Binding
        ) ??
            throw InvalidOperationException("Shader has no primitive record descriptor: $shaderId")
        Require(actual.Type == "storage-buffer", "shader[$shaderId].primitiveRecord.type", "storage-buffer")
        Require(
            actual.StorageStride == expected.Stride,
            "shader[$shaderId].primitiveRecord.stride",
            expected.Stride.ToString()
        )
        if actual.StorageMembers.Count != expected.Members.Count {
            throw InvalidOperationException(
                "shader[$shaderId].primitiveRecord.members count must be ${expected.Members.Count}"
            )
        }
        for var index = 0; index < expected.Members.Count; index++ {
            let actualMember = actual.StorageMembers[index]
            let expectedMember = expected.Members[index]
            Require(
                actualMember.Offset == expectedMember.Offset,
                "shader[$shaderId].primitiveRecord.members[$index].offset",
                expectedMember.Offset.ToString()
            )
            Require(
                actualMember.Type == expectedMember.Type,
                "shader[$shaderId].primitiveRecord.members[$index].type",
                expectedMember.Type
            )
        }
    }

    private func RequireTextInstanceRecordReflection(
        reflection SpirvModuleReflection,
        expected TextInstanceRecord,
        shaderId string
    ) {
        let actual = reflection.Descriptors.SingleOrDefault(
            (value SpirvDescriptor) -> value.Set == expected.Set && value.Binding == expected.Binding
        ) ??
            throw InvalidOperationException("Shader has no text instance record descriptor: $shaderId")
        Require(actual.Type == "storage-buffer", "shader[$shaderId].textInstanceRecord.type", "storage-buffer")
        Require(
            actual.StorageStride == expected.Stride,
            "shader[$shaderId].textInstanceRecord.stride",
            expected.Stride.ToString()
        )
        if actual.StorageMembers.Count != expected.Members.Count {
            throw InvalidOperationException(
                "shader[$shaderId].textInstanceRecord.members count must be ${expected.Members.Count}"
            )
        }
        for var index = 0; index < expected.Members.Count; index++ {
            let actualMember = actual.StorageMembers[index]
            let expectedMember = expected.Members[index]
            Require(
                actualMember.Offset == expectedMember.Offset,
                "shader[$shaderId].textInstanceRecord.members[$index].offset",
                expectedMember.Offset.ToString()
            )
            Require(
                actualMember.Type == expectedMember.Type,
                "shader[$shaderId].textInstanceRecord.members[$index].type",
                expectedMember.Type
            )
        }
    }

    private func RequireReflectedLocations(
        actual IReadOnlyList[SpirvInterface],
        expected IReadOnlyList[InterfaceLocation],
        path string
    ) {
        if actual.Select((value SpirvInterface) -> value.Location).Distinct().Count() != actual.Count {
            throw InvalidOperationException("$path contains duplicate locations")
        }
        if actual.Count != expected.Count {
            throw InvalidOperationException("$path count must be ${expected.Count}")
        }
        for var index = 0; index < expected.Count; index++ {
            Require(
                actual[index].Location == expected[index].Location,
                "$path[$index].location",
                expected[index].Location.ToString()
            )
            Require(actual[index].Type == expected[index].Type, "$path[$index].type", expected[index].Type)
        }
    }

    private func RequireReflectedDescriptors(
        actual IReadOnlyList[SpirvDescriptor],
        expected IReadOnlyList[Descriptor],
        path string
    ) {
        if actual.Count != expected.Count {
            throw InvalidOperationException("$path count must be ${expected.Count}")
        }
        for var index = 0; index < expected.Count; index++ {
            let actualDescriptor = actual[index]
            let expectedDescriptor = expected[index]
            Require(
                actualDescriptor.Set == expectedDescriptor.Set,
                "$path[$index].set",
                expectedDescriptor.Set.ToString()
            )
            Require(
                actualDescriptor.Binding == expectedDescriptor.Binding,
                "$path[$index].binding",
                expectedDescriptor.Binding.ToString()
            )
            Require(actualDescriptor.Type == expectedDescriptor.Type, "$path[$index].type", expectedDescriptor.Type)
            Require(
                actualDescriptor.Count == expectedDescriptor.Count,
                "$path[$index].count",
                expectedDescriptor.Count.ToString()
            )
        }
    }

    private func RequireCapabilities(actual IReadOnlyList[uint32], expected IReadOnlyList[uint32], path string) {
        if actual.Count != expected.Count {
            throw InvalidOperationException("$path count must be ${expected.Count}")
        }
        for var index = 0; index < expected.Count; index++ {
            Require(actual[index] == expected[index], "$path[$index]", expected[index].ToString())
        }
    }

    private func Require(condition bool, path string, expected string) {
        if !condition {
            throw InvalidOperationException("Invalid $path, expected $expected")
        }
    }

    private func FindRepositoryRoot() string {
        let starts[]string = []string{Directory.GetCurrentDirectory(), AppContext.BaseDirectory}
        for start in starts {
            var current DirectoryInfo? = DirectoryInfo(Path.GetFullPath(start))
            while current != nil {
                let manifestPath = Path.Combine(
                    current.FullName,
                    ProductionDirectory.Replace('/', Path.DirectorySeparatorChar),
                    ManifestName
                )
                if File.Exists(manifestPath) {
                    return current.FullName
                }
                current = current.Parent
            }
        }
        throw InvalidOperationException("Could not find the goo-gsharp repository root")
    }

    private func FindTool(executable string, sdkEnvironmentVariable string) string {
        let names = if OperatingSystem.IsWindows() {
            []string{executable, executable + ".exe"}
        } else {
            []string{executable}
        }
        let sdk string? = Environment.GetEnvironmentVariable(sdkEnvironmentVariable)
        if !string.IsNullOrWhiteSpace(sdk) {
            for bin in[]string{"bin", "Bin"} {
                for name in names {
                    let candidate = Path.Combine(sdk, bin, name)
                    if File.Exists(candidate) {
                        return candidate
                    }
                }
            }
        }
        let path string? = Environment.GetEnvironmentVariable("PATH")
        if !string.IsNullOrWhiteSpace(path) {
            for directory in path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries) {
                for name in names {
                    let candidate = Path.Combine(directory, name)
                    if File.Exists(candidate) {
                        return candidate
                    }
                }
            }
        }
        throw InvalidOperationException("Could not find $executable in $sdkEnvironmentVariable or PATH")
    }

    private func RequireCompilerVersion(compilerPath string, manifest Manifest) {
        let result = RunTool(compilerPath, []string{"-version"})
        RequireSuccess(compilerPath, result)
        let output = (result.StandardOutput + result.StandardError).Trim()
        Require(output == manifest.Toolchain.Compiler.Version, "slangc.version", manifest.Toolchain.Compiler.Version)
    }

    private func RequireCompatibilityCompilerVersion(compilerPath string, manifest Manifest) {
        let result = RunTool(compilerPath, []string{"-version"})
        RequireSuccess(compilerPath, result)
        let output = (result.StandardOutput + result.StandardError).Trim()
        Require(
            output == manifest.Toolchain.CompatibilityCompiler.Version,
            "slangc.compatibility.version",
            manifest.Toolchain.CompatibilityCompiler.Version
        )
    }

    private func RequireValidatorVersion(validatorPath string, manifest Manifest) {
        let result = RunTool(validatorPath, []string{"--version"})
        RequireSuccess(validatorPath, result)
        let output = result.StandardOutput + result.StandardError
        Require(
            output.Contains("SPIRV-Tools v${manifest.Toolchain.Validator.Version}", StringComparison.Ordinal),
            "spirv-val.version",
            manifest.Toolchain.Validator.Version
        )
        Require(
            output.Contains("vulkan-sdk-${manifest.Toolchain.Sdk}", StringComparison.Ordinal) || output.Contains(
                "g${manifest.Toolchain.Validator.Commit[..8]}",
                StringComparison.Ordinal
            ),
            "spirv-val.sdk",
            manifest.Toolchain.Sdk
        )
    }

    private func RunTool(path string, arguments IEnumerable[string]) ToolResult {
        let startInfo = ProcessStartInfo{
            FileName: path,
            UseShellExecute: false,
            RedirectStandardOutput: true,
            RedirectStandardError: true,
            CreateNoWindow: true
        }
        for argument in arguments {
            startInfo.ArgumentList.Add(argument)
        }
        using let process = Process.Start(startInfo) ?? throw InvalidOperationException("Could not start $path")
        let outputTask = process.StandardOutput.ReadToEndAsync()
        let errorTask = process.StandardError.ReadToEndAsync()
        process.WaitForExit()
        Task.WaitAll(outputTask, errorTask)
        return ToolResult(process.ExitCode, outputTask.Result, errorTask.Result)
    }

    private func RequireSuccess(path string, result ToolResult) {
        if result.ExitCode != 0 {
            let details = (result.StandardError + Environment.NewLine + result.StandardOutput).Trim()
            throw InvalidOperationException("$path failed with exit code ${result.ExitCode}: $details")
        }
    }

    private func ResolveChildPath(root string, child string, kind string) string {
        let fullPath = Path.GetFullPath(Path.Combine(root, child.Replace('/', Path.DirectorySeparatorChar)))
        let relative = Path.GetRelativePath(root, fullPath)
        if Path.IsPathRooted(relative) || relative == ".." || relative.StartsWith(
            ".." + Path.DirectorySeparatorChar,
            StringComparison.Ordinal
        ) {
            throw InvalidOperationException("$kind path escapes its directory: $child")
        }
        return fullPath
    }

    private func ResolveRepositoryPath(repositoryRoot string, child string, kind string) string -> ResolveChildPath(
        repositoryRoot,
        child,
        kind
    )

    private func EnsureLf(path string, bytes ReadOnlySpan[uint8]) {
        if bytes.IndexOf(uint8('\r')) >= 0 {
            throw InvalidOperationException("Source must use LF line endings: $path")
        }
    }

    private func HashBytes(bytes[]uint8) string -> Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()
}
