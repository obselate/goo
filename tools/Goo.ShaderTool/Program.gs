import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Linq
import System.Text.RegularExpressions
import System.Threading.Tasks

internal shared class Program {
    data struct Desc(
        Set int32, Bind int32, Type string, Cnt int32, Stride int32?, Dim string?, Arr bool?
    ) : IEquatable[Desc] { }

    let Descs[]Desc = []Desc{
        Desc(0, 0, "combined-image-sampler", 1, nil, "2d", false),
        Desc(1, 0, "combined-image-sampler", 1, nil, "2d", false),
        Desc(2, 0, "storage-buffer", 1, 4, nil, nil)
    }

    func P(a string, b string) string -> Path.Combine(a, b)
    func Full(p string) string -> Path.GetFullPath(p)
    func Ex(p string) bool -> File.Exists(p)
    func RdB(p string)[]uint8 -> File.ReadAllBytes(p)
    func Env(k string) string? -> Environment.GetEnvironmentVariable(k)
    func Inv(m string) Exception -> InvalidOperationException(m)
    func Req(ok bool, p string, exp string) { if !ok { throw Inv("$p must be $exp") } }
    func W32(b[]uint8, off int32, v uint32) ->
        BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(off, 4), v)

    func Main(args[]string) int32 {
        try {
            if (args.Length is 2 or 3) && args[0] == "validate" {
                Validate(args[1], args.Length > 2 && args[2].Length != 0 && bool.Parse(args[2]))
                return 0
            }
            if args.Length == 4 && args[0] == "compile" {
                Compile(args[1], args[2], args[3])
                return 0
            }
            if args.Length == 3 && args[0] == "compilecheck" {
                CompileCheck(args[1], args[2])
                return 0
            }
            Console.Error.WriteLine(
                "Usage: Goo.ShaderTool <compile SOURCE.slang AUTHORING_ROOT OUTPUT.gsp|" +
                    "compilecheck SOURCE.slang AUTHORING_ROOT|validate INPUT.spv [SOURCE_INDEPENDENT]>")
            return 2
        } catch (err Exception) {
            Console.Error.WriteLine(err.Message)
            return 1
        }
    }

    func ValidateAbi(r SpirvModuleReflection, indep bool = false) {
        Req(r.Stage == "fragment", "stage", "fragment")
        Req(r.EntryPoint == "main", "entryPoint", "main")
        Req(r.Capabilities.Contains(1u), "capabilities.shader", "present")
        for i in 0 ... r.Capabilities.Count {
            Req(r.Capabilities[i] is 1u or 50u, "capabilities[$i]", "Shader or ImageQuery")
        }
        const ext = "SPV_KHR_storage_buffer_storage_class"
        for i in 0 ... r.Extensions.Count { Req(r.Extensions[i] == ext, "extensions[$i]", ext) }
        var prev = -1
        for inp in r.Inputs {
            let exp = inp.Location == 0 ? "vec2" : "vec4"
            Req((inp.Location is 0 or 1 or 2 or 3) && inp.Location > prev,
                "inputs.location", "supported, strictly increasing location")
            Req(inp.Type == exp, "inputs.type", exp)
            prev = inp.Location
        }
        Req(r.Outputs.Count == 1, "outputs.count", "1")
        Req(r.Outputs[0].Location == 0, "outputs[0].location", "0")
        Req(r.Outputs[0].Type == "vec4", "outputs[0].type", "vec4")
        var (pSet, pBind) = (-1, -1)
        for i in 0 ... r.Descriptors.Count {
            let (v, p) = (r.Descriptors[i], "descriptors[$i]")
            Req(v.Set > pSet || (v.Set == pSet && v.Binding > pBind), "$p.order", "strictly increasing")
            let e = Descs.FirstOrDefault(c -> c.Set == v.Set && c.Bind == v.Binding)
            Req(e.Cnt != 0 && (!indep || v.Set >= 2), p, "supported binding")
            Req(v.Type == e.Type, "$p.type", e.Type)
            Req(v.Count == e.Cnt, "$p.count", "${e.Cnt}")
            Req(v.StorageStride == e.Stride, "$p.storageStride", e.Stride?.ToString() ?? "null")
            Req(v.ImageDimension == e.Dim, "$p.imageDimension", e.Dim ?? "null")
            Req(v.ImageArrayed == e.Arr, "$p.imageArrayed", e.Arr?.ToString() ?? "null")
            if v.Type == "storage-buffer" { Req(v.StorageMembers.Count == 0, "$p.members.count", "0") }
            pSet = v.Set
            pBind = v.Binding
        }
        if let pc = r.PushConstant { Req(pc.Size <= 128, "pushConstants.size", "<= 128") }
    }

    func BaseArgs(inp string, root string, tgt string, extra ...string) List[string] {
        let args = List[string]{
            "-lang", "slang", "-std", "2026", inp, "-I", root, "-entry", "main", "-stage", "fragment",
            "-target", tgt, "-matrix-layout-row-major", "-fp-mode", "default", "-O2",
            "-Wall", "-Wpedantic", "-warnings-as-errors", "all", "-diagnostic-color", "never"
        }
        args.AddRange(extra)
        return args
    }

    func FindExe(exe string, envVar string, binDirs[]string, rawWin bool) string? {
        let names = OperatingSystem.IsWindows() ? (rawWin ? []string{exe, "$exe.exe"} : []string{"$exe.exe"})
            : []string{exe}
        let dirs = List[string]()
        if let sdk = Env(envVar) && !string.IsNullOrWhiteSpace(sdk) {
            dirs.AddRange(binDirs.Select(d -> P(sdk, d)))
        }
        if let path = Env("PATH") && !string.IsNullOrWhiteSpace(path) {
            dirs.AddRange(path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
        }
        return dirs.SelectMany(d -> names.Select(n -> P(d, n))).Where(Ex).Select(Full).FirstOrDefault()
    }

    func RunChecked(exe string, args IEnumerable[string]) {
        let psi = ProcessStartInfo(exe){
            UseShellExecute = false, RedirectStandardOutput = true,
            RedirectStandardError = true, CreateNoWindow = true
        }
        for a in args { psi.ArgumentList.Add(a) }
        using let p = Process.Start(psi) ?? throw Inv("Could not start $exe")
        let (o, e) = (p.StandardOutput.ReadToEndAsync(), p.StandardError.ReadToEndAsync())
        p.WaitForExit()
        Task.WaitAll(o, e)
        if p.ExitCode != 0 {
            throw Inv("${Path.GetFileName(exe)} failed with exit code ${p.ExitCode}: ${(e.Result + o.Result).Trim()}")
        }
    }

    func Compile(input string, authRoot string, outProg string) {
        let (src, inc) = (Full(input), Full(authRoot))
        if !Ex(src) { throw FileNotFoundException("Shader source does not exist", src) }
        if !Directory.Exists(inc) {
            throw DirectoryNotFoundException("Shader authoring root does not exist: $inc")
        }
        if !Path.GetExtension(src).Equals(".slang", StringComparison.OrdinalIgnoreCase) {
            throw Inv("Goo shader source extension must be .slang")
        }
        let mod = P(inc, "goo.slang")
        if !Ex(mod) { throw FileNotFoundException("Goo shader authoring module is missing", mod) }
        let slang = FindExe("slangc", "SLANG_SDK", []string{"bin"}, false) ??
            throw Inv("Could not find slangc in SLANG_SDK or PATH. " +
                "Install Slang from https://github.com/shader-slang/slang/releases")
        RunChecked(slang, []string{"-version"})
        let val = FindExe("spirv-val", "VULKAN_SDK", []string{"bin", "Bin"}, true)
        let (tmpSpv, tmpWgsl, tmpMsl) = (
            P(Path.GetTempPath(), "goo-shader-${Guid.NewGuid():N}.spv"),
            P(Path.GetTempPath(), "goo-shader-${Guid.NewGuid():N}.wgsl"),
            P(Path.GetTempPath(), "goo-shader-${Guid.NewGuid():N}.metal"))
        try {
            RunChecked(slang, BaseArgs(src, inc, "spirv", "-capability", "SPIRV_1_5",
                "-restrictive-capability-check", "-o", tmpSpv))
            if val != nil { RunChecked(val, []string{"--target-env", "vulkan1.3", tmpSpv}) }
            let spv = RdB(tmpSpv)
            let refl = SpirvReflection.Read(spv, true)
            let indep = !refl.Descriptors.Any(d -> d.Set < 2)
            ValidateAbi(refl, indep)
            let wArgs = BaseArgs(src, inc, "wgsl", "-D", "GOO_WEBGPU=1")
            if indep { wArgs.AddRange([]string{"-D", "GOO_SOURCE_INDEPENDENT=1"}) }
            wArgs.AddRange([]string{"-o", tmpWgsl})
            RunChecked(slang, wArgs)
            if let naga = FindExe("naga", "NAGA_SDK", []string{"bin"}, false) { RunChecked(naga, []string{tmpWgsl}) }
            let wgsl = RdB(tmpWgsl)
            let mArgs = BaseArgs(src, inc, "metal", "-D", "GOO_METAL=1", "-Wno-40100")
            if indep { mArgs.AddRange([]string{"-D", "GOO_SOURCE_INDEPENDENT=1"}) }
            mArgs.AddRange([]string{"-o", tmpMsl})
            RunChecked(slang, mArgs)
            let msl = RdB(tmpMsl)
            let entryBytes = System.Text.Encoding.UTF8.GetBytes("main_0")
            let stripped = Regex.Replace(Regex.Replace(File.ReadAllText(src).Replace("\r\n", "\n"),
                `/\*[\s\S]*?\*/`, ""), `//[^\n]*`, "")
            let rep = Regex.IsMatch(stripped, `^\s*#\s*define\s+GOO_REPLACES_BACKDROP\b`, RegexOptions.Multiline)
            let bundle = [checked(24 + spv.Length + wgsl.Length + msl.Length + entryBytes.Length)]uint8
            W32(bundle, 0, 0x52444853u)
            W32(bundle, 4, (indep ? 1u : 0u) | (rep ? 2u : 0u) | 4u)
            W32(bundle, 8, checked(uint32(spv.Length)))
            W32(bundle, 12, checked(uint32(wgsl.Length)))
            W32(bundle, 16, checked(uint32(msl.Length)))
            W32(bundle, 20, checked(uint32(entryBytes.Length)))
            var off = 24
            spv.CopyTo(bundle, off)
            off += spv.Length
            wgsl.CopyTo(bundle, off)
            off += wgsl.Length
            msl.CopyTo(bundle, off)
            off += msl.Length
            entryBytes.CopyTo(bundle, off)
            let dest = Full(outProg)
            let dir = Path.GetDirectoryName(dest) ?? throw Inv("Shader output has no parent directory")
            Directory.CreateDirectory(dir)
            let tmp = P(dir, ".${Path.GetFileName(dest)}.${Guid.NewGuid():N}.tmp")
            try {
                File.WriteAllBytes(tmp, bundle)
                File.Move(tmp, dest, true)
            } finally { if Ex(tmp) { File.Delete(tmp) } }
            Console.WriteLine("Compiled $input")
        } finally {
            for p in []string{tmpSpv, tmpWgsl, tmpMsl} { if Ex(p) { File.Delete(p) } }
        }
    }

    func CompileCheck(input string, authRoot string) {
        let dir = P(Path.GetTempPath(), "goo-shader-compilecheck-${Guid.NewGuid():N}")
        Directory.CreateDirectory(dir)
        let (a, b) = (P(dir, "first.gsp"), P(dir, "second.gsp"))
        try {
            Compile(input, authRoot, a)
            Compile(input, authRoot, b)
            if !RdB(a).AsSpan().SequenceEqual(RdB(b)) {
                throw Inv("Shader compile output is not deterministic: first.gsp")
            }
        } finally { Directory.Delete(dir, true) }
        Console.WriteLine("Compile check passed for $input")
    }

    func Validate(input string, indep bool) {
        let p = Full(input)
        if !Ex(p) { throw FileNotFoundException("Shader SPIR-V input does not exist", p) }
        let val = FindExe("spirv-val", "VULKAN_SDK", []string{"bin", "Bin"}, true) ??
            throw Inv("Could not find spirv-val in VULKAN_SDK or PATH.")
        RunChecked(val, []string{"--target-env", "vulkan1.3", p})
        ValidateAbi(SpirvReflection.Read(RdB(p), true), indep)
        Console.WriteLine("Validated $input")
    }
}
