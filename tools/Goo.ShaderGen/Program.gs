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
    data class Tool(Project string = "", Version string = "", Commit string = "", Executable string = "") { }
    data class Archive(Rid string = "", File string = "", Url string = "", Sha256 string = "") { }
    data class StructMember(Name string = "", Offset int32 = 0, Type string = "") { }
    data class InterfaceLocation(Location int32 = 0, Type string = "", Name string = "") { }
    data class ShaderDescriptor(
        Set int32 = 0, Binding int32 = 0, Type string = "", Count int32? = nil, StorageStruct string? = nil
    ) { }
    data class AbiStruct(TypeName string = "", Size int32 = 0, Members List[StructMember]? = nil) { }
    data class Toolchain(
        Sdk string = "", SlangVersion string = "", Compiler Tool? = nil, Validator Tool? = nil,
        Archives List[Archive]? = nil
    ) { }
    data class HarfBuzzSpec(
        Root string = "", Tag string = "", Commit string = "", Provenance string = "",
        ProvenanceSha256 string = "", AtlasSet int32 = 0, AtlasBinding int32 = 0,
        Parts Dictionary[string, string]? = nil, Assemblies Dictionary[string, List[string]]? = nil
    ) { }
    data class GeneratedAbiSpec(Path string = "", Sha256 string? = nil, Bytes int64? = nil) { }
    data class Shader(
        Id string = "", Stage string = "", Source string = "", Output string = "", EntryPoint string = "",
        Assembly string? = nil, SourceSha256 string? = nil, OutputSha256 string? = nil, OutputBytes int64? = nil,
        Capabilities List[uint32]? = nil, Inputs List[InterfaceLocation]? = nil,
        Outputs List[InterfaceLocation]? = nil, Descriptors List[ShaderDescriptor]? = nil,
        PushConstants string? = nil
    ) { }
    data class Manifest(
        Toolchain Toolchain? = nil, CompileFlags List[string]? = nil,
        CompatibilityCompileFlags List[string]? = nil, GeneratedAbi GeneratedAbiSpec? = nil,
        AbiStructs List[AbiStruct]? = nil, Harfbuzz HarfBuzzSpec? = nil, Shaders List[Shader]? = nil
    ) { }
    data class BuiltShader(Idx int32, Spec Shader, Source[]uint8, Output[]uint8) { }

    const Ord StringComparison = StringComparison.Ordinal
    const ShaderDir string = "Goo/Shaders/Vulkan/Source"
    const ProdDir string = "Goo/Shaders/Vulkan"
    const ManifestName string = "shader-manifest.json"
    const AbiPath string = "Goo/Rendering/Vulkan/VulkanShaderAbi.Generated.gs"
    let JsonOpts JsonSerializerOptions = JsonSerializerOptions{
        DefaultIgnoreCondition: JsonIgnoreCondition.WhenWritingNull, Encoder: JavaScriptEncoder.Default,
        IncludeFields: true, PropertyNamingPolicy: JsonNamingPolicy.CamelCase, WriteIndented: true
    }
    let StrictUtf8 UTF8Encoding = UTF8Encoding(false, true)

    func P(a string, b string) string -> Path.Combine(a, b)
    func Ex(p string) bool -> File.Exists(p)
    func RdB(p string)[]uint8 -> File.ReadAllBytes(p)
    func Env(k string) string? -> Environment.GetEnvironmentVariable(k)
    func WrB(p string, b[]uint8) {
        Directory.CreateDirectory(Path.GetDirectoryName(p)!!)
        File.WriteAllBytes(p, b)
    }
    func B8(s string)[]uint8 -> Encoding.UTF8.GetBytes(s)
    func Fail(msg string) Exception -> InvalidOperationException(msg)
    func Check(ok bool, msg string) { if !ok { throw Fail(msg) } }
    func Req(ok bool, path string, exp string) -> Check(ok, "Invalid $path, expected $exp")
    func ReqCount(act int32, exp int32, path string) -> Check(act == exp, "$path count must be $exp")
    func Hash(b[]uint8) string -> Convert.ToHexStringLower(SHA256.HashData(b))

    func Main(args[]string) int32 {
        try {
            const usage = "Usage: Goo.ShaderGen generate|check|generate-webgpu|check-webgpu|generate-metal|check-metal"
            if args.Length == 1 && (args[0] is "--help" or "-h") {
                Console.WriteLine(usage)
                return 0
            }
            if args.Length == 1 && args[0] is "generate-webgpu" or "check-webgpu" { return ExecuteWebGpu(args[0]) }
            if args.Length == 1 && args[0] is "generate-metal" or "check-metal" { return ExecuteMetal(args[0]) }
            if args.Length == 1 && args[0] is "generate" or "check" { return Execute(args[0]) }
            Console.Error.WriteLine(usage)
            return 2
        } catch (ex Exception) {
            Console.Error.WriteLine(ex.Message)
            return 1
        }
    }

    func WithTemp(pfx string, fn(string) -> int32) int32 {
        let dir = P(Path.GetTempPath(), "$pfx-${Guid.NewGuid():N}")
        Directory.CreateDirectory(dir)
        try { return fn(dir) }
        finally { if Directory.Exists(dir) { Directory.Delete(dir, true) } }
    }

    func ExecuteWebGpu(mode string) int32 {
        let root = FindRepoRoot()
        let (vkSrc, wasmSrc, outRoot) = (P(root, ShaderDir), P(root, "Goo.Wasm/Shaders/Source"),
            P(root, "Goo.Wasm/Shaders"))
        let mPath = Path.Combine(root, ProdDir, ManifestName)
        let m = ParseManifest(mPath, RdB(mPath))
        let tc = m.Toolchain!!
        let comp = FindTool(tc.Compiler!!.Executable, "SLANG_SDK")
        CheckCompiler(comp, m)
        let val = FindTool("naga", "NAGA_SDK")
        let names = ("batched_ui.vert batched_ui.frag batched_ui_fast.frag path_band.vert " +
            "path_band.frag path_stroke.frag analytic.vert analytic_blend.frag shader_effect.vert " +
            "browser_text.vert browser_text_fast.frag browser_text.frag browser_text_paint.frag").Split(' ')
        return WithTemp("goo-wgsl", tmp -> {
            for name in names {
                let outP = P(tmp, "$name.wgsl")
                let st = name.EndsWith(".vert", Ord) ? "vertex" : "fragment"
                let src = P(name.StartsWith("browser_", Ord) ? wasmSrc : vkSrc, "$name.slang")
                let args = List[string]{
                    src, "-I", vkSrc, "-target", "wgsl", "-std", tc.SlangVersion,
                    "-DGOO_WEBGPU=1", "-entry", "main", "-stage", st, "-matrix-layout-row-major",
                    "-fp-mode", "precise", "-O2", "-warnings-as-errors", "all"
                }
                if name == "browser_text_paint.frag" { args.Add("-Wno-41035") }
                args.AddRange([]string{"-o", outP})
                RunChecked(comp, args)
                RunChecked(val, []string{outP})
                let (b, dest) = (RdB(outP), P(outRoot, "$name.wgsl"))
                if mode == "generate-webgpu" { WrB(dest, b) } else { RequireMatch(b, dest, "browser WGSL") }
            }
            Console.WriteLine("Validated ${names.Length} generated browser WGSL shaders")
            return 0
        })
    }

    func ExecuteMetal(mode string) int32 {
        let root = FindRepoRoot()
        let (vkSrc, wasmSrc, outRoot) = (P(root, ShaderDir), P(root, "Goo.Wasm/Shaders/Source"),
            P(root, "Goo/Shaders/Metal"))
        let mPath = Path.Combine(root, ProdDir, ManifestName)
        let m = ParseManifest(mPath, RdB(mPath))
        let tc = m.Toolchain!!
        let comp = FindTool(tc.Compiler!!.Executable, "SLANG_SDK")
        CheckCompiler(comp, m)
        let names = ("batched_ui.vert batched_ui.frag batched_ui_fast.frag path_band.vert " +
            "path_band.frag path_stroke.frag analytic.vert analytic_blend.frag shader_effect.vert " +
            "backdrop_blur.frag backdrop_mip.comp " +
            "browser_text.vert browser_text_fast.frag browser_text.frag browser_text_paint.frag").Split(' ')
        return WithTemp("goo-metal", tmp -> {
            for name in names {
                let outP = P(tmp, "$name.metal")
                let st = if name.EndsWith(".vert", Ord) { "vertex" }
                    else if name.EndsWith(".comp", Ord) { "compute" }
                    else { "fragment" }
                let src = P(name.StartsWith("browser_", Ord) ? wasmSrc : vkSrc, "$name.slang")
                let args = List[string]{
                    src, "-I", vkSrc, "-target", "metal", "-std", tc.SlangVersion,
                    "-DGOO_METAL=1", "-entry", "main", "-stage", st, "-matrix-layout-row-major",
                    "-fp-mode", "default", "-O2", "-Wno-40100", "-warnings-as-errors", "all"
                }
                if name == "browser_text_paint.frag" { args.Add("-Wno-41035") }
                args.AddRange([]string{"-o", outP})
                RunChecked(comp, args)
                let (b, dest) = (RdB(outP), P(outRoot, "$name.metal"))
                if mode == "generate-metal" { WrB(dest, b) } else { RequireMatch(b, dest, "Metal MSL") }
            }
            Console.WriteLine("${mode == "generate-metal" ? "Generated" : "Checked"} ${names.Length} Metal MSL shaders")
            return 0
        })
    }

    func Execute(mode string) int32 {
        let root = FindRepoRoot()
        let sep = Path.DirectorySeparatorChar
        let (sRoot, pRoot) = (P(root, ShaderDir.Replace('/', sep)), P(root, ProdDir.Replace('/', sep)))
        let mPath = P(pRoot, ManifestName)
        let mBytes = ReadSource(mPath)
        var m = ParseManifest(mPath, mBytes)
        ValidateHb(m, root)
        Check(mode != "check" || mBytes.AsSpan().SequenceEqual(B8(FormatManifest(m))),
            "Manifest is not canonical: $mPath")
        let tc = m.Toolchain!!
        let (comp, val) = (FindTool(tc.Compiler!!.Executable, "SLANG_SDK"),
            FindTool(tc.Validator!!.Executable, "VULKAN_SDK"))
        CheckCompiler(comp, m)
        CheckValidator(val, m)
        return WithTemp("goo-shader-gen", tmp -> {
            let built = BuildShaders(m, IndexStructs(m), root, sRoot, tmp, comp, val)
            let abi = BuildAbi(m)
            for b in built {
                let sSha = b.Spec.Assembly == nil
                    ? ShaderSourceDigest.Compute(Path.Combine(root, ShaderDir, b.Spec.Source)) : Hash(b.Source)
                m.Shaders!![b.Idx] = b.Spec with{
                    SourceSha256 = sSha, OutputSha256 = Hash(b.Output), OutputBytes = b.Output.LongLength
                }
            }
            m = m with{GeneratedAbi = m.GeneratedAbi!! with{Sha256 = Hash(abi), Bytes = abi.LongLength}}
            let (genM, abiDest, gen) = (B8(FormatManifest(m)), ResolveChild(root, AbiPath, "generated ABI"),
                mode == "generate")
            let emit = (b[]uint8, p string, d string) -> { if gen { WrB(p, b) } else { RequireMatch(b, p, d) } }
            emit(genM, mPath, "production shader manifest")
            for b in built {
                emit(b.Output, ResolveChild(pRoot, b.Spec.Output, "production output"), "production shader")
            }
            emit(abi, abiDest, "generated Vulkan shader ABI")
            Console.WriteLine("${gen ? "Generated" : "Checked"} ${built.Count} shaders and $mPath")
            return 0
        })
    }

    func ParseManifest(path string, b[]uint8) Manifest ->
        JsonSerializer.Deserialize[Manifest](b, JsonOpts) ?? throw Fail("Manifest is empty: $path")

    func FormatManifest(m Manifest) string -> CompactJson(JsonSerializer.Serialize(m, JsonOpts)) + "\n"

    func CompactJson(indented string) string {
        let (ls, res) = (indented.Split('\n'), StringBuilder(indented.Length))
        var i = 0
        while i < ls.Length {
            let l = ls[i].TrimEnd('\r')
            let tr = l.TrimStart()
            let (obj, arr) = (tr.EndsWith("{", Ord), tr.EndsWith("[", Ord))
            var outLine = l
            var next = i + 1
            if (obj || arr) && i + 1 < ls.Length {
                let cl = obj ? "}" : "]"
                var (end, leaf) = (i + 1, true)
                while end < ls.Length && ls[end].Trim() is not (cl or "$cl,") {
                    if HasOpen(ls[end].Trim()) {
                        leaf = false
                        break
                    }
                    end++
                }
                if leaf && end < ls.Length {
                    let col = StringBuilder(l)
                    for k in (i + 1) ... (end + 1) {
                        let p = ls[k].Trim()
                        if arr && (k == i + 1 || k == end) { col.Append(p) } else { col.Append(' ').Append(p) }
                    }
                    if col.Length <= 115 {
                        outLine = col.ToString()
                        next = end + 1
                    }
                }
            }
            if res.Length > 0 { res.Append('\n') }
            res.Append(outLine)
            i = next
        }
        return res.ToString()
    }

    func HasOpen(text string) bool {
        var (str, esc) = (false, false)
        for ch in text {
            if esc { esc = false }
            else if ch == '\\' && str { esc = true }
            else if ch == '"' { str = !str }
            else if !str && (ch is '{' or '[') { return true }
        }
        return false
    }

    func IndexStructs(m Manifest) Dictionary[string, AbiStruct] {
        let res = Dictionary[string, AbiStruct](StringComparer.Ordinal)
        for e in m.AbiStructs!! {
            Req(e.TypeName.Length > 0, "abiStructs.typeName", "non-empty")
            Req(e.Size > 0, "abiStructs[${e.TypeName}].size", "positive")
            Req((e.Members?.Count ?? 0) > 0, "abiStructs[${e.TypeName}].members", "non-empty")
            Check(res.TryAdd(e.TypeName, e), "Duplicate ABI struct: ${e.TypeName}")
        }
        return res
    }

    func BuildShaders(
        m Manifest, structs Dictionary[string, AbiStruct], root string, sRoot string,
        tmp string, comp string, val string
    ) List[BuiltShader] {
        let built = List[BuiltShader]()
        let shaders = m.Shaders!!
        for idx in 0 ... shaders.Count {
            let s = shaders[idx]
            let glsl = s.Assembly != nil
            let src = glsl ? AssembleHb(m, s, root) : ReadSource(ResolveChild(sRoot, s.Source, "source"))
            let tSrc = Path.Combine(tmp, "sources", s.Id + (glsl ? ".glsl" : ".slang"))
            WrB(tSrc, src)
            let tOut = P(tmp, s.Output)
            let args = glsl
                ? List[string](m.CompatibilityCompileFlags!!){"-stage", s.Stage, tSrc, "-o", tOut}
                : List[string](m.CompileFlags!!){
                    "-std", m.Toolchain!!.SlangVersion, "-lang", "slang", tSrc, "-I", sRoot,
                    "-entry", s.EntryPoint, "-stage", s.Stage, "-o", tOut
                }
            RunChecked(comp, args)
            Check(Ex(tOut), "Compiler produced no output: ${s.Id}")
            RunChecked(val, []string{"--target-env", "vulkan1.3", tOut})
            let outB = RdB(tOut)
            ValidateRefl(structs, s, SpirvReflection.Read(outB))
            built.Add(BuiltShader(idx, s, src, outB))
        }
        return built
    }

    func ReadSource(path string)[]uint8 {
        let b = RdB(path)
        Check(b.AsSpan().IndexOf(uint8('\r')) < 0, "Source must use LF line endings: $path")
        return b
    }

    func ValidateHb(m Manifest, root string) {
        let hb = m.Harfbuzz!!
        let hRoot = ResolveChild(root, hb.Root, "harfbuzz root")
        Req(Hash(ReadSource(ResolveChild(hRoot, hb.Provenance, "harfbuzz provenance"))) ==
            hb.ProvenanceSha256, "harfbuzz.provenanceSha256", hb.ProvenanceSha256)
        let parts = hb.Parts ?? Dictionary[string, string]()
        for p in parts {
            Req(Hash(ReadSource(ResolveChild(hRoot, p.Key, "harfbuzz part"))) == p.Value,
                "harfbuzz.parts[${p.Key}]", p.Value)
        }
        for p in (hb.Assemblies ?? Dictionary[string, List[string]]()) {
            for part in p.Value {
                Check(parts.ContainsKey(part), "harfbuzz.assemblies[${p.Key}] references unknown part: $part")
            }
        }
    }

    func AssembleHb(m Manifest, s Shader, root string)[]uint8 {
        let (hb, id) = (m.Harfbuzz!!, s.Assembly!!)
        Check(hb.Assemblies != nil && hb.Assemblies.TryGetValue(id, out var parts),
            "Unknown HarfBuzz assembly: $id")
        let (hRoot, outB) = (ResolveChild(root, hb.Root, "harfbuzz root"), List[uint8]())
        outB.AddRange(StrictUtf8.GetBytes("#version 450 core\n"))
        if id is "hb_gpu_draw_fragment" or "hb_gpu_draw_fast_fragment" or "hb_gpu_draw_unclipped_fragment" {
            outB.AddRange(StrictUtf8.GetBytes("#define HB_GPU_NO_MSAA\n"))
        }
        if id == "hb_gpu_draw_unclipped_fragment" {
            outB.AddRange(StrictUtf8.GetBytes("#define GOO_TEXT_NO_CLIP\n"))
        }
        for part in parts {
            var b = ReadSource(ResolveChild(hRoot, part, "harfbuzz part"))
            var text = StrictUtf8.GetString(b)
            if part == "src/hb-gpu-fragment.glsl" {
                const decl = "uniform isamplerBuffer hb_gpu_atlas;"
                const fetch = "  return texelFetch (hb_gpu_atlas, offset);"
                let qual = "[[vk::binding(${hb.AtlasBinding}, ${hb.AtlasSet})]] Buffer<ivec4> hb_gpu_atlas;"
                Check(CountSub(text, decl) == 1 && CountSub(text, fetch) == 1,
                    "HarfBuzz atlas declaration is not unique: $part")
                text = text.Replace(decl, qual, Ord).Replace(fetch, "  return hb_gpu_atlas.Load(offset);", Ord)
                b = StrictUtf8.GetBytes(text)
            } else if part == "src/hb-gpu-paint-fragment.glsl" {
                const clips = "      ivec4 op2 = hb_gpu_fetch (cursor + 1);\n" +
                    "      int clip2_payload = (op2.r << 16) | (op2.g & 0xffff);\n" +
                    "      int clip3_payload = (op2.b << 16) | (op2.a & 0xffff);\n"
                const cov = "      float cov = _hb_gpu_layer_coverage (renderCoord, pixelsPerEm,\n" +
                    "\t\t\t\t\t  base, aux,\n\t\t\t\t\t  payload, clip2_payload, clip3_payload);\n"
                const bnd = "    if (op_type == 0)"
                Check(CountSub(text, clips) == 2 && CountSub(text, cov) == 2 && CountSub(text, bnd) == 1,
                    "HarfBuzz paint coverage source no longer matches: $part")
                let common = "    float cov = 0.0;\n    if (op_type == 0 || op_type == 1)\n    {\n" +
                    clips + cov.Replace("float cov =", "cov =", Ord) + "    }\n\n"
                text = text.Replace(clips, "", Ord).Replace(cov, "", Ord).Replace(bnd, common + bnd, Ord)
                b = StrictUtf8.GetBytes(text)
            }
            outB.AddRange(b)
            if b.Length == 0 || b[^1] != uint8('\n') { outB.Add(uint8('\n')) }
            outB.Add(uint8('\n'))
        }
        return outB.ToArray()
    }

    func CountSub(text string, val string) int32 {
        var (n, off) = (0, 0)
        while (off = text.IndexOf(val, off, Ord)) >= 0 {
            n++
            off += val.Length
        }
        return n
    }

    func BuildAbi(m Manifest)[]uint8 {
        Req(m.GeneratedAbi!!.Path == "VulkanShaderAbi.Generated.gs",
            "generatedAbi.path", "VulkanShaderAbi.Generated.gs")
        let sb = StringBuilder(
            "// <auto-generated> Generated by tools/Goo.ShaderGen. Do not edit manually. </auto-generated>\n" +
                "package Goo\n\nimport System.Runtime.InteropServices\n\ninternal shared class VulkanShaderAbi {\n")
        for c in ("ScissorChainWords:int32:16 ScissorMaxDepth:int32:10 ScissorChainFlagForceZero:uint32:2u " +
            "ScissorRecordWords:int32:24 ScissorKindZero:uint32:0u ScissorKindRoundedBox:uint32:1u " +
            "ScissorKindPathBand:uint32:2u ScissorKindLinearMask:uint32:3u UiKindSolid:uint32:0u " +
            "UiKindShadow:uint32:1u UiKindBorder:uint32:2u UiKindLinearGradient:uint32:3u " +
            "UiKindRadialGradient:uint32:4u UiKindSampledImage:uint32:5u").Split(' ') {
            let p = c.Split(':')
            sb.Append("    const Goo${p[0]} ${p[1]} = ${p[2]}\n")
        }
        sb.Append("}\n")
        for e in m.AbiStructs!! {
            sb.Append("\n@StructLayout(LayoutKind.Explicit, Size: ${e.Size})\n" +
                "internal unsafe struct ${e.TypeName} {\n")
            for mem in e.Members!! { AppendMember(sb, mem.Name, mem.Offset, mem.Type) }
            sb.Append("}\n")
        }
        return B8(sb.ToString())
    }

    func AppendMember(sb StringBuilder, name string, off int32, type string) {
        let (sc, kind) = type == "float" || type.StartsWith("vec") || type == "mat4" ? ("float32", type)
            : type == "int" || type.StartsWith("ivec") ? ("int32", type.TrimStart('i'))
            : type == "uint" || type.StartsWith("uvec") ? ("uint32", type.TrimStart('u'))
            : throw Fail("Unsupported host packing type: $type")
        let sfxs = switch kind {
            case "float", "int", "nt": []string{""}
            case "vec2": "_x _y".Split(' ')
            case "vec3": "_x _y _z".Split(' ')
            case "vec4": "_x _y _z _w".Split(' ')
            case "mat4": Enumerable.Range(0, 16).Select(k -> "_m${k / 4}${k % 4}").ToArray()
            default: throw Fail("Unsupported host packing type: $type")
        }
        for i in 0 ... sfxs.Length {
            sb.Append("    @FieldOffset(${off + i * 4}) var $name${sfxs[i]} $sc\n")
        }
    }

    func RequireMatch(exp[]uint8, path string, desc string) {
        Check(Ex(path), "Missing $desc: $path")
        Check(RdB(path).AsSpan().SequenceEqual(exp), "$desc differs: $path")
    }

    func ValidateRefl(structs Dictionary[string, AbiStruct], s Shader, r SpirvModuleReflection) {
        let p = "shader[${s.Id}].reflection"
        let caps = s.Capabilities ?? List[uint32]()
        let descs = s.Descriptors ?? List[ShaderDescriptor]()
        Req(r.Stage == s.Stage, "$p.stage", s.Stage)
        Req(r.EntryPoint == s.EntryPoint, "$p.entryPoint", s.EntryPoint)
        ReqCount(r.Capabilities.Count, caps.Count, "$p.capabilities")
        for i in 0 ... caps.Count { Req(r.Capabilities[i] == caps[i], "$p.capabilities[$i]", "${caps[i]}") }
        CheckLocs(r.Inputs, s.Inputs ?? Array.Empty[InterfaceLocation](), "$p.inputs")
        CheckLocs(r.Outputs, s.Outputs ?? Array.Empty[InterfaceLocation](), "$p.outputs")
        Req(r.DescriptorCount == descs.Count, "$p.descriptorCount", "${descs.Count}")
        ReqCount(r.Descriptors.Count, descs.Count, "$p.descriptors")
        for i in 0 ... descs.Count {
            let (a, e, dp) = (r.Descriptors[i], descs[i], "$p.descriptors[$i]")
            let cnt = e.Count ?? 1
            Req(a.Set == e.Set, "$dp.set", "${e.Set}")
            Req(a.Binding == e.Binding, "$dp.binding", "${e.Binding}")
            Req(a.Type == e.Type, "$dp.type", e.Type)
            Req(a.Count == cnt, "$dp.count", "$cnt")
            if let sn = e.StorageStruct {
                Check(structs.TryGetValue(sn, out var lay), "Unknown storage ABI struct '$sn' at $dp")
                Req(a.Type == "storage-buffer", "$dp.storageStruct.type", "storage-buffer")
                Req(a.StorageStride == lay.Size, "$dp.storageStruct.stride", "${lay.Size}")
                CheckPairs(a.StorageMembers.Select(x -> (x.Offset, x.Type)).ToArray(),
                    lay.Members!!.Select(x -> (x.Offset, x.Type)).ToArray(), "$dp.storageStruct.members", "offset")
            }
        }
        if let pn = s.PushConstants {
            Check(structs.TryGetValue(pn, out var exp), "Unknown push constant ABI struct '$pn' on shader: ${s.Id}")
            let pc = r.PushConstant ?? throw Fail("Shader has no reflected push constants: ${s.Id}")
            Req(pc.Size == exp.Size, "$p.pushConstants.size", "${exp.Size}")
            CheckPairs(pc.Members.Select(x -> (x.Offset, x.Type)).ToArray(),
                exp.Members!!.Select(x -> (x.Offset, x.Type)).ToArray(), "$p.pushConstants.members", "offset")
        } else { Check(r.PushConstant == nil, "Shader has unexpected push constants: ${s.Id}") }
    }

    func CheckPairs(act[](int32, string), exp[](int32, string), path string, k string) {
        ReqCount(act.Length, exp.Length, path)
        for i in 0 ... exp.Length {
            Req(act[i].Item1 == exp[i].Item1, "$path[$i].$k", "${exp[i].Item1}")
            Req(act[i].Item2 == exp[i].Item2, "$path[$i].type", exp[i].Item2)
        }
    }

    func CheckLocs(act IReadOnlyList[SpirvInterface], exp IReadOnlyList[InterfaceLocation], path string) {
        Check(act.Select(v -> v.Location).Distinct().Count() == act.Count, "$path contains duplicate locations")
        CheckPairs(act.Select(x -> (x.Location, x.Type)).ToArray(),
            exp.Select(x -> (x.Location, x.Type)).ToArray(), path, "location")
    }

    func FindRepoRoot() string {
        let prod = ProdDir.Replace('/', Path.DirectorySeparatorChar)
        for start in []string{Directory.GetCurrentDirectory(), AppContext.BaseDirectory} {
            var cur DirectoryInfo? = DirectoryInfo(Path.GetFullPath(start))
            while cur != nil {
                if Ex(Path.Combine(cur.FullName, prod, ManifestName)) { return cur.FullName }
                cur = cur.Parent
            }
        }
        throw Fail("Could not find the goo-gsharp repository root")
    }

    func FindTool(exe string, sdkEnv string) string {
        let names = OperatingSystem.IsWindows() ? []string{exe, "$exe.exe"} : []string{exe}
        let dirs = List[string]()
        if let sdk = Env(sdkEnv) && !string.IsNullOrWhiteSpace(sdk) {
            dirs.AddRange([]string{P(sdk, "bin"), P(sdk, "Bin")})
        }
        if let path = Env("PATH") && !string.IsNullOrWhiteSpace(path) {
            dirs.AddRange(path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        }
        return dirs.SelectMany(d -> names.Select(n -> P(d, n))).FirstOrDefault(Ex) ??
            throw Fail("Could not find $exe in $sdkEnv or PATH")
    }

    func CheckCompiler(comp string, m Manifest) ->
        Req(RunChecked(comp, []string{"-version"}).Trim() == m.Toolchain!!.Compiler!!.Version,
            "slangc.version", m.Toolchain!!.Compiler!!.Version)

    func CheckValidator(val string, m Manifest) {
        let (out, tv) = (RunChecked(val, []string{"--version"}), m.Toolchain!!.Validator!!)
        Req(out.Contains("SPIRV-Tools v${tv.Version}", Ord), "spirv-val.version", tv.Version)
        Req(out.Contains("vulkan-sdk-${m.Toolchain!!.Sdk}", Ord) || out.Contains("g${tv.Commit[..8]}", Ord),
            "spirv-val.sdk", m.Toolchain!!.Sdk)
    }

    func RunChecked(path string, args IEnumerable[string]) string {
        let psi = ProcessStartInfo(path){
            UseShellExecute = false, RedirectStandardOutput = true,
            RedirectStandardError = true, CreateNoWindow = true
        }
        for a in args { psi.ArgumentList.Add(a) }
        using let p = Process.Start(psi) ?? throw Fail("Could not start $path")
        let (o, e) = (p.StandardOutput.ReadToEndAsync(), p.StandardError.ReadToEndAsync())
        p.WaitForExit()
        Task.WaitAll(o, e)
        Check(p.ExitCode == 0,
            "$path failed with exit code ${p.ExitCode}: ${(e.Result + Environment.NewLine + o.Result).Trim()}")
        return o.Result + e.Result
    }

    func ResolveChild(root string, child string, kind string) string {
        let full = Path.GetFullPath(P(root, child.Replace('/', Path.DirectorySeparatorChar)))
        let rel = Path.GetRelativePath(root, full)
        Check(!Path.IsPathRooted(rel) && rel != ".." &&
            !rel.StartsWith(".." + Path.DirectorySeparatorChar, Ord),
            "$kind path escapes its directory: $child")
        return full
    }
}
