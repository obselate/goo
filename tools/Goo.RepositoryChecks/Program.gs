import System
import System.Buffers.Binary
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.IO.Compression
import System.Linq
import System.Reflection.Metadata
import System.Reflection.PortableExecutable
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Text.Json.Nodes
import System.Text.RegularExpressions
import System.Xml.Linq

try { Checks.Execute(Environment.GetCommandLineArgs()[1 ..]) }
catch (err Exception) {
    Console.Error.WriteLine(err.Message)
    Environment.ExitCode = 1
}

internal shared class Checks {
    data class PeMeta(Machine Machine, Imports HashSet[string]) { }
    class MachoMeta {
        let Deps HashSet[string] = HashSet[string](Cmp)
        let Rpaths HashSet[string] = HashSet[string](Cmp)
        var InstallName string? = nil
        var MinOs uint32? = nil
    }

    const Ord StringComparison = StringComparison.Ordinal
    const OrdI StringComparison = StringComparison.OrdinalIgnoreCase
    const InlineVer string = `\b0\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?\b`
    const TmplDir string = "templates/Goo.Templates/content"
    const Chg string = "CHANGELOG.md"
    const Bt string = "buildTransitive/"
    const Cf string = "contentFiles/any/any/"
    const IlErr string = "[IL]: Error ["
    const IlBase string = "ilverify-baseline.txt"
    const MdLinkRx string = `!?\[[^\]\n]*\]\(([^)\n]+)\)`
    const Ml RegexOptions = RegexOptions.Multiline
    let Cmp StringComparer = StringComparer.Ordinal
    let CmpI StringComparer = StringComparer.OrdinalIgnoreCase
    let Tfms[]string = Sp("net10.0 net11.0")
    let LinRids[]string = Sp("linux-x64 linux-arm64")
    let WinRids[]string = Sp("win-x64 win-arm64")
    let MacRids[]string = Sp("osx-arm64 osx-x64")
    let LinuxSo[]string = Sp("libSDL3.so libgoo-harfbuzz.so libgoo-harfbuzz-gpu.so")
    let LinuxA[]string = Sp("libSDL3.a libgoo-harfbuzz.a libgoo-harfbuzz-gpu.a")
    let WinDll[]string = Sp("SDL3.dll goo-harfbuzz.dll goo-harfbuzz-gpu.dll")
    let MacDylib[]string =
        Sp("libSDL3.dylib libgoo-harfbuzz-gpu.dylib libgoo-harfbuzz.dylib")
    let ElfMagic[]byte = []byte{127, 69, 76, 70}
    let Root string = Full(P(AppContext.BaseDirectory, "../../../../.."))
    let GenOrdRx Regex = Regex(`(?<=[.+])(<(?:[^<>]|<[^<>]*>)*_)\d+>`)
    let OffRx Regex = Regex(`\[offset 0x[0-9A-Fa-f]+\]`)
    let AnonRx Regex = Regex(`\bAnonymousType(\d+)_[0-9A-Fa-f]+\b`)

    func Sp(s string)[]string -> s.Split(' ')
    func P(a string, b string) string -> Path.Combine(a, b)
    func Rel(p string) string -> P(Root, p)
    func RelP(p string) string -> Path.GetRelativePath(Root, p)
    func RelN(r string, p string) string -> Path.GetRelativePath(r, p).Replace('\\', '/')
    func Name(p string) string -> Path.GetFileName(p)
    func Stem(p string) string -> Path.GetFileNameWithoutExtension(p)
    func DirOf(p string) string? -> Path.GetDirectoryName(p)
    func Full(p string) string -> Path.GetFullPath(p)
    func Ex(p string) bool -> File.Exists(p)
    func RdT(p string) string -> File.ReadAllText(p)
    func RdB(p string)[]byte -> File.ReadAllBytes(p)
    func RdL(p string)[]string -> File.ReadAllLines(p)
    func WrT(p string, s string) { File.WriteAllText(p, s) }
    func WrB(p string, b[]byte) { File.WriteAllBytes(p, b) }
    func Zip(p string) ZipArchive -> ZipFile.OpenRead(p)
    func Names(a ZipArchive)[]string -> a.Entries.Select(e -> e.FullName).ToArray()
    func Files(d string, pat string = "*", all bool = false)[]string ->
        Directory.GetFiles(d, pat, all ? SearchOption.AllDirectories : SearchOption.TopDirectoryOnly)
    func Out(s string) { Console.WriteLine(s) }
    func Fail(m string) Exception -> InvalidDataException(m)
    func Req(ok bool, m string) { if !ok { throw Fail(m) } }
    func Json(p string) JsonNode -> JsonNode.Parse(RdT(p))!!
    func Obj(n JsonNode, k string) JsonObject -> n[k]!!.AsObject()
    func S(n JsonNode, k string) string -> n[k]?.GetValue[string]() ?? ""
    func U8(b[]byte) string -> Encoding.UTF8.GetString(b)
    func B8(s string)[]byte -> Encoding.UTF8.GetBytes(s)
    func Jn(s string, xs IEnumerable[string]) string -> string.Join(s, xs)
    func Csv(xs IEnumerable[string]) string -> Jn(", ", xs)
    func Sort(xs IEnumerable[string]) IOrderedEnumerable[string] -> xs.OrderBy(x -> x, Cmp)
    func ReadLf(p string) string -> RdT(p).Replace("\r\n", "\n").Replace('\r', '\n')
    func Hash(b[]byte) string -> Convert.ToHexStringLower(SHA256.HashData(b))
    func HasPfx(b[]byte, p[]byte) bool -> b.AsSpan().StartsWith(p.AsSpan())
    func EqB(a[]byte, b[]byte) bool -> a.AsSpan().SequenceEqual(b)
    func Rt(rid string, n string) string -> "runtimes/$rid/native/$n"
    func U16(b[]byte, off int32) uint16 -> BinaryPrimitives.ReadUInt16LittleEndian(b.AsSpan(off, 2))
    func Rx(s string, p string, o RegexOptions = RegexOptions.None) bool -> Regex.IsMatch(s, p, o)
    func RxM(s string, p string, o RegexOptions = RegexOptions.None) Match -> Regex.Match(s, p, o)
    func RxMs(s string, p string, o RegexOptions = RegexOptions.None) MatchCollection -> Regex.Matches(s, p, o)
    func NoLoose(names IEnumerable[string], kind string) {
        Req(!names.Any(n -> n.EndsWith(".spv") || n.EndsWith("/shader-manifest.json")),
            "$kind contains loose runtime shaders")
    }

    func Execute(args[]string) {
        if args.Length == 0 || args.Any(a -> a is "--help" or "-h") {
            Out("Usage: Goo.RepositoryChecks <command>\n" +
                "  release --check|--write|--dry-run|--notes\n  onboarding\n" +
                "  accessibility PACKAGE\n  android APK_OR_AAB\n  macos DIRECTORY osx-arm64|osx-x64\n  wasm PACKAGE\n" +
                "  ilverify ASSEMBLY... [--assets PROJECT_ASSETS_JSON]\n" +
                "  --manifests DIRECTORY --version VERSION\n  --package FILE --bundle DIRECTORY")
            return
        }
        if args[0].StartsWith("--", Ord) {
            Artifacts(args)
            return
        }
        let rest = args[1 ..]
        switch args[0] {
            case "release" { Release(rest) }
            case "onboarding" {
                Req(rest.Length == 0, "onboarding does not accept arguments")
                Onboarding()
            }
            case "accessibility" { Accessibility(rest) }
            case "android" { Android(rest) }
            case "macos" {
                Req(rest.Length == 2 && MacRids.Contains(rest[1]),
                    "Expected macos DIRECTORY osx-arm64|osx-x64")
                let dylibs = Dictionary[string, []byte](Cmp)
                for f in Files(rest[0], "*.dylib") { dylibs[Name(f)] = RdB(f) }
                ValidateMacos(dylibs, rest[1])
                Out("macOS payloads OK (${rest[1]}): ${Csv(Sort(dylibs.Keys))}")
            }
            case "wasm" {
                Req(rest.Length == 1, "Expected wasm PACKAGE")
                ValidateWasm(rest[0])
            }
            case "ilverify" { VerifyIl(rest) }
            case _ { throw ArgumentException("Unknown repository check: " + args[0]) }
        }
    }

    func Artifacts(args[]string) {
        let vals = Dictionary[string, string](Cmp)
        let ok = Sp("--manifests --version --package --bundle")
        for var i = 0; i < args.Length; i += 2 {
            Req(i + 1 < args.Length, "Expected option and path pairs")
            Req(ok.Contains(args[i]), "Unknown option: " + args[i])
            Req(vals.TryAdd(args[i], args[i + 1]), "Duplicate option: " + args[i])
        }
        if vals.ContainsKey("--manifests") {
            Req(vals.Count == 2 && vals.ContainsKey("--version"),
                "Expected --manifests DIRECTORY --version VERSION")
            ValidateManifests(vals["--manifests"], vals["--version"])
            return
        }
        Req(vals.Count == 2 && vals.ContainsKey("--package") && vals.ContainsKey("--bundle"),
            "Expected --package FILE --bundle DIRECTORY")
        ValidateBundle(vals["--bundle"], ValidatePackage(vals["--package"]))
    }

    func WithTemp(pfx string, act Action[string]) {
        let tmp = P(Path.GetTempPath(), "$pfx${Guid.NewGuid()}")
        Directory.CreateDirectory(tmp)
        try { act(tmp) }
        finally { Directory.Delete(tmp, true) }
    }

    func RunProc(exe string, args IEnumerable[string], inRoot bool) (int32, string, string) {
        let psi = ProcessStartInfo(exe){RedirectStandardOutput = true, RedirectStandardError = true}
        if inRoot { psi.WorkingDirectory = Root }
        for a in args { psi.ArgumentList.Add(a) }
        using let p = Process.Start(psi) ?? throw IOException("Could not start $exe")
        let (o, e) = (p.StandardOutput.ReadToEndAsync(), p.StandardError.ReadToEndAsync())
        p.WaitForExit()
        return (p.ExitCode, o.Result, e.Result)
    }

    func Run(exe string, args ...string) string {
        let (code, o, e) = RunProc(exe, args, true)
        Req(code == 0, "$exe: $e")
        return o
    }

    func ReqGlibc(path string) {
        let (code, o, _) = RunProc("readelf", []string{"--version-info", path}, false)
        if code != 0 { return }
        for m in RxMs(o, `GLIBC_(\d+\.\d+)`) {
            let v = Version.Parse(m.Groups[1].Value)
            Req(v.CompareTo(Version(2, 27)) <= 0, "$path requires GLIBC_$v, maximum is GLIBC_2.27")
        }
    }

    func CheckElf(b[]byte, rid string, msg string, tmp string, fn string) {
        let m = rid == "linux-arm64" ? uint16(183) : uint16(62)
        Req(b.Length >= 20 && HasPfx(b, ElfMagic) && b[4] == 2 && U16(b, 18) == m, msg)
        let t = P(tmp, fn)
        WrB(t, b)
        ReqGlibc(t)
    }

    func ReqEntries(a ZipArchive, path string, items IEnumerable[string]) {
        for e in items { Req(a.GetEntry(e) != nil, "$path: missing required entry $e") }
    }

    func ValidateManifests(dir string, ver string) {
        let rids = [](string, []string){
            ("linux-x64", LinuxSo), ("linux-arm64", LinuxSo),
            ("win-x64", WinDll), ("win-arm64", WinDll),
            ("osx-arm64", MacDylib), ("osx-x64", MacDylib)
        }
        for (pkg, pt) in [](string, string){("Goo.DevTools", "DotnetTool"), ("Goo.Templates", "Template")} {
            let path = P(dir, "$pkg.$ver.nupkg")
            using let a = Zip(path)
            let ns = a.Entries.Where(e -> e.FullName.EndsWith(".nuspec")).ToArray()
            Req(ns.Length == 1, "$path: expected one nuspec")
            using let s = ns[0].Open()
            let ds = XDocument.Load(s).Descendants().ToArray()
            Req(ds.Any(e -> e.Name.LocalName == "id" && e.Value == pkg), "$path: package id is missing")
            Req(ds.Any(e -> e.Name.LocalName == "packageType" && e.Attribute("name")?.Value == pt),
                "$path: package type is missing")
            let es = Names(a)
            if pkg == "Goo.DevTools" {
                for tfm in Tfms {
                    let pfx = "tools/$tfm/any/"
                    ReqEntries(a, path,
                        Sp("DotnetToolSettings.xml Goo.DevTools.Cli.dll inspector/Goo.DevTools.dll")
                        .Select(x -> pfx + x))
                    for (rid, libs) in rids { ReqEntries(a, path, libs.Select(l -> pfx + Rt(rid, l))) }
                    for e in es.Where(x -> x.StartsWith(pfx, Ord)) {
                        let rel = e[pfx.Length ..]
                        Req(!rel.EndsWith(".pdb", OrdI), "$path: unexpected debug symbols $e")
                        if !rel.StartsWith("runtimes/", Ord) {
                            let fn = Name(rel)
                            Req(!(fn.EndsWith(".so", OrdI) || fn.EndsWith(".dylib", OrdI) ||
                                WinDll.Contains(fn)), "$path: unexpected flat native payload $e")
                        }
                    }
                }
            } else {
                Req(!es.Any(e -> e.StartsWith("lib/", Ord) || e.StartsWith("ref/", Ord)),
                    "$path: template package must not contain lib/ or ref/ assemblies")
            }
        }
        let audio = P(dir, "Goo.Audio.$ver.nupkg")
        if Ex(audio) {
            using let a = Zip(audio)
            for tfm in Tfms {
                ReqEntries(a, audio, []string{
                    "lib/$tfm/Goo.Audio.dll", "lib/$tfm/Goo.Audio.xml", "ref/$tfm/Goo.Audio.dll"
                })
            }
        }
        let wasm = P(dir, "Goo.Wasm.$ver.nupkg")
        if Ex(wasm) { ValidateWasm(wasm) }
    }

    func ValidateWasm(path string) {
        Req(Ex(path), "Missing package: $path")
        using let a = Zip(path)
        let bt = Sp("Goo.Wasm.props Goo.Wasm.targets Goo.Wasm.ILLink.Substitutions.xml " +
            "Goo.Wasm.NoFont.ILLink.Substitutions.xml goo-wasm.js HarfBuzz-COPYING.txt VendSans-OFL.txt")
            .Select(x -> Bt + x)
        ReqEntries(a, path, bt.Concat(Sp("README.md LICENSE")))
        for tfm in Tfms {
            ReqEntries(a, path, []string{
                "lib/$tfm/Goo.Wasm.dll", "lib/$tfm/Goo.Wasm.xml", "lib/$tfm/Goo.Wasm.Interop.dll",
                "${Bt}native/browser-wasm/$tfm/goo-harfbuzz.a",
                "${Bt}native/browser-wasm/$tfm/goo-harfbuzz-gpu.a"
            })
        }
    }

    func ReadVersion() string {
        let v = XDocument.Load(Rel("Directory.Build.props")).Descendants("GooReleaseVersion")
            .FirstOrDefault()?.Value ?? ""
        Req(Rx(v, `\A(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?\z`),
            "Directory.Build.props: GooReleaseVersion is missing or invalid")
        return v
    }

    func Release(args[]string) {
        Req(args.Length == 1 && (args[0] is "--check" or "--write" or "--dry-run" or "--notes"),
            "Expected one of --check, --write, --dry-run or --notes")
        let (mode, ver, frags) = (args[0], ReadVersion(), ChangelogFragments())
        if mode == "--dry-run" {
            for (p, _) in SyncFiles(ver) { Out("Synchronize ${RelP(p)} to $ver") }
            Console.Write("\n" + JoinedChangelog(ver, frags))
            return
        }
        if mode == "--notes" {
            Req(frags.Count == 0,
                "Join changelog.d fragments with release --write before extracting release notes")
            let text = ReadLf(Rel(Chg))
            let es = RxMs(text, "^## " + Regex.Escape(ver) + ` - \d{4}-\d{2}-\d{2}[ \t]*$`, Ml)
            Req(es.Count != 0, "$Chg: release entry for Goo $ver is missing")
            Req(es.Count == 1, "$Chg: duplicate release entries for Goo $ver")
            let e = es[0]
            let nx = RxM(text[(e.Index + e.Length) ..], "^## ", Ml)
            let end = nx.Success ? e.Index + e.Length + nx.Index : text.Length
            Req(text[(e.Index + e.Length) .. end].Trim().Length != 0,
                "$Chg: release entry for Goo $ver is empty")
            Console.Write(text[e.Index .. end].TrimEnd() + "\n")
            return
        }
        if mode == "--write" {
            let log = JoinedChangelog(ver, frags)
            for (p, exp) in SyncFiles(ver) { if RdT(p) != exp { WrT(p, exp) } }
            WrT(Rel(Chg), log)
            for p in frags.Keys { File.Delete(p) }
        }
        CheckRelease(ver)
        Out(mode == "--write" ? "Synchronized Goo $ver" : "Release version OK: Goo $ver")
    }

    func ChangelogFragments() Dictionary[string, string] {
        let res = Dictionary[string, string](Cmp)
        Req(!Rx(RdT(Rel(Chg)), "^## Unreleased", Ml),
            "Add pending changes in changelog.d, not a $Chg Unreleased section")
        let dir = Rel("changelog.d")
        if !Directory.Exists(dir) { return res }
        for p in Sort(Files(dir)) {
            let text = ReadLf(p).Trim()
            Req(Rx(Name(p), `\A[a-z0-9][a-z0-9.-]*\.md\z`) &&
                Rx(text, `\A## (Added|Changed|Fixed|Removed)\n\n- [^\n]+(?:\n- [^\n]+)*\z`),
                "${RelP(p)}: expected ## Added, Changed, Fixed or Removed, " +
                    "a blank line and one or more single-line bullets")
            res.Add(p, text)
        }
        return res
    }

    func JoinedChangelog(ver string, frags Dictionary[string, string]) string {
        let text = ReadLf(Rel(Chg))
        if Rx(text, "^## " + Regex.Escape(ver) + " - ", Ml) {
            Req(frags.Count == 0,
                "$Chg already contains Goo $ver. Update GooReleaseVersion before joining fragments")
            return text
        }
        Req(frags.Count != 0, "No changelog.d fragments to join for Goo $ver")
        let first = RxM(text, "^## ", Ml)
        Req(first.Success, "$Chg has no version sections")
        let secs = List[string]()
        for sec in Sp("Added Changed Fixed Removed") {
            let bs = frags.Values.Where(f -> f.StartsWith("## $sec\n"))
                .Select(f -> f[(f.IndexOf("\n\n") + 2) ..]).ToArray()
            if bs.Length != 0 { secs.Add("### $sec\n\n" + Jn("\n", bs)) }
        }
        return text[.. first.Index] + "## $ver - ${DateTime.UtcNow:yyyy-MM-dd}\n\n" +
            Jn("\n\n", secs) + "\n\n" + text[first.Index ..]
    }

    func CheckRelease(ver string) {
        let stale = SyncFiles(ver).Where(kv -> RdT(kv.Key) != kv.Value).Select(kv -> RelP(kv.Key)).ToArray()
        Req(stale.Length == 0, "release version is stale in:\n" + Jn("\n", stale))
    }

    func ReplaceVer(text string, pat string, ver string, cnt int32, msg string) string {
        let rx = Regex(pat)
        Req(rx.Matches(text).Count == cnt, msg)
        return rx.Replace(text, m -> m.Groups[1].Value + ver + m.Groups[2].Value)
    }

    func SyncFiles(ver string) Dictionary[string, string] {
        let res = Dictionary[string, string]()
        let tr = Rel("templates/Goo.Templates/README.md")
        let tt = RdT(tr)
        Req(Rx(tt, InlineVer), "templates/Goo.Templates/README.md: no synchronized release version found")
        res[tr] = Regex.Replace(Regex.Replace(tt, InlineVer, ver),
            `(?<=/releases/download/v)` + InlineVer[2 .. ^2], ver)
        let tmpls = Rel(TmplDir)
        for p in Files(tmpls, "*proj", true) {
            res[p] = ReplaceVer(RdT(p),
                `(<PackageReference Include="Goo(?:\.Android|\.Wasm)?" Version=")[^"]+(" />)`,
                ver, 1, "${RelP(p)}: expected one Goo PackageReference")
        }
        for p in Files(tmpls, "template.json", true) {
            res[p] = ReplaceVer(RdT(p), `("(?:defaultValue|replaces)": ")` + InlineVer + `("[,])`,
                ver, 2, "${RelP(p)}: expected two Goo version fields")
        }
        for (paths, pat, cnt, msg) in [](string, string, int32, string){
            ("plugins/goo/README.md", `(and Goo\.DevTools )[^ ]+(\.)`, 1,
                "expected one current CLI prerequisite version"),
            ("plugins/goo/plugin.json plugins/goo/.claude-plugin/plugin.json",
                `("version": ")[^"]+(")`, 1, "expected one plugin version"),
            ("tools/Goo.DevTools.Cli/.mcp/server.json", `("version": ")[^"]+(")`, 2,
                "expected two MCP server versions"),
            ("plugins/goo/mcp.json plugins/goo/.mcp.json", `(Goo\.DevTools@)[^"]+(")`, 1,
                "expected one pinned Goo.DevTools package"),
            ("docs/csharp.md docs/fsharp.md docs/gsharp.md docs/visual-basic.md docs/powershell.md docs/wasm.md",
                `(<PackageReference Include="Goo(?:\.Wasm)?" Version=")[^"]+(" />)`, 1,
                "expected one Goo PackageReference")
        } {
            for rel in Sp(paths) { res[Rel(rel)] = ReplaceVer(RdT(Rel(rel)), pat, ver, cnt, "$rel: $msg") }
        }
        return res
    }

    func Onboarding() {
        let ver = ReadVersion()
        let tracked = Run("git", "ls-files", "-z").Split('\0').Where(p -> p.Length != 0 && Ex(Rel(p))).ToArray()
        let expPkgs = HashSet[string](
            Sp("Goo Goo.Accessibility Goo.Audio Goo.Android Goo.Wasm Goo.DevTools Goo.Templates"), Cmp)
        let pkgs = HashSet[string](Cmp)
        for rel in tracked.Where(r -> Sp(".csproj .gsproj .fsproj .vbproj").Any(r.EndsWith)) {
            let proj = XDocument.Load(Rel(rel))
            let id = proj.Descendants("PackageId").FirstOrDefault()?.Value
            if id != nil && id.StartsWith("Goo") {
                pkgs.Add(id)
                Req(proj.Descendants("Version").FirstOrDefault()?.Value == "$(GooReleaseVersion)",
                    "$rel: package version must use $(GooReleaseVersion)")
            }
            for r in proj.Descendants("PackageReference").Where(x -> x.Attribute("Include")?.Value == "Goo") {
                let req = rel.StartsWith("$TmplDir/") ? ver : "$(GooReleaseVersion)"
                let decl = r.Attribute("VersionOverride")?.Value ?? r.Attribute("Version")?.Value
                Req(decl == req, "$rel: Goo reference is $decl, expected $req")
            }
        }
        Req(pkgs.SetEquals(expPkgs),
            "Goo package IDs differ: found=${Csv(Sort(pkgs))} expected=${Csv(Sort(expPkgs))}")
        for p in Files(Rel(TmplDir), "template.json", true) {
            let sym = Json(p)["symbols"]!!["goo-version"]!!
            Req(S(sym, "defaultValue") == ver && S(sym, "replaces") == ver,
                "${RelP(p)}: template Goo version must be $ver")
        }
        CheckRelease(ver)
        Req(Rx(ReadLf(Rel(Chg)), "^## " + Regex.Escape(ver) + ` - \d{4}-\d{2}-\d{2}$`, Ml),
            "$Chg: release heading for $ver is missing")
        let prose = MdProse(RdT(Rel("docs/nuget-readme.md")))
        let relLinks = RxMs(prose, MdLinkRx).Select(m -> m.Groups[1].Value)
            .Concat(RxMs(prose, `(?:href|src)="([^"]+)"`).Select(m -> m.Groups[1].Value))
            .Where(t -> !Sp("# http:// https://").Any(t.StartsWith)).ToArray()
        Req(relLinks.Length == 0, "docs/nuget-readme.md: NuGet cannot resolve relative links: ${Csv(relLinks)}")
        const srvP = "tools/Goo.DevTools.Cli/.mcp/server.json"
        let srv = Json(Rel(srvP))
        let (name, desc) = (S(srv, "name"), S(srv, "description"))
        Req(name.Length > 0, "$srvP: name is required")
        Req(desc.Length >= 1 && desc.Length <= 100,
            "$srvP: description must be 1-100 characters (got ${desc.Length})")
        Req(RdT(Rel("tools/Goo.DevTools.Cli/README.md")).Contains("mcp-name: $name"),
            "tools/Goo.DevTools.Cli/README.md: missing mcp-name: $name")
        const sk = "skills/goo-authoring"
        let (pDir, pubDir) = (Rel("plugins/goo/$sk"), Rel(sk))
        let ls = (d string) -> Sort(Files(d, "*", true).Select(p -> RelN(d, p))).ToArray()
        let pFiles = ls(pDir)
        Req(pFiles.SequenceEqual(ls(pubDir), Cmp), "$sk file list differs from plugins/goo/$sk")
        for rel in pFiles {
            Req(EqB(RdB(P(pDir, rel)), RdB(P(pubDir, rel))), "$sk/$rel differs from plugins/goo/$sk/$rel")
        }
        let fails = List[string]()
        for rel in tracked.Where(r -> r.EndsWith(".md")) {
            let p = Rel(rel)
            for m in RxMs(MdProse(RdT(p)), MdLinkRx) {
                let t = Regex.Split(m.Groups[1].Value.Trim(), `\s+`)[0].Trim('<', '>')
                if t.Length == 0 || Sp("# http:// https:// mailto:").Any(t.StartsWith) { continue }
                let dest = ResolvePath(P(DirOf(p) ?? Root, t.Split('#')[0]))
                if dest != Root && !dest.StartsWith(Root + Path.DirectorySeparatorChar, Ord) {
                    fails.Add("$rel: $t resolves outside the repository")
                } else if !Path.Exists(dest) { fails.Add("$rel: $t") }
            }
        }
        Req(fails.Count == 0, "broken local Markdown links:\n" + Jn("\n", fails))
        Out("Onboarding metadata OK: Goo $ver, 7 packages")
    }

    func MdProse(text string) string {
        let ls = List[string]()
        var fenced = false
        for l in text.Replace("\r\n", "\n").Split('\n') {
            if l.TrimStart().StartsWith("```") { fenced = !fenced }
            else if !fenced { ls.Add(Regex.Replace(l, "`[^`]*`", "")) }
        }
        return Jn("\n", ls)
    }

    func ResolvePath(path string) string {
        let full = Path.IsPathRooted(path) ? path : P(Environment.CurrentDirectory, path)
        let root = Path.GetPathRoot(full) ?? ""
        var res = root
        for part in full[root.Length ..].Split(Path.DirectorySeparatorChar) {
            if part == "." || part.Length == 0 { continue }
            if part == ".." {
                res = DirOf(res) ?? root
                continue
            }
            res = P(res, part)
            let fi FileSystemInfo = Directory.Exists(res) ? DirectoryInfo(res) : FileInfo(res)
            if fi.LinkTarget != nil { res = fi.ResolveLinkTarget(true)?.FullName ?? res }
        }
        return res
    }

    func U32(b[]byte, off int32) uint32 {
        Req(off >= 0 && off <= b.Length - 4, "native payload has truncated metadata")
        return BinaryPrimitives.ReadUInt32LittleEndian(b.AsSpan(off, 4))
    }

    func ReadEntry(a ZipArchive, name string)[]byte {
        let e = a.GetEntry(name) ?? throw Fail("Missing archive entry: $name")
        using let s = e.Open()
        using let ms = MemoryStream()
        s.CopyTo(ms)
        return ms.ToArray()
    }

    func CheckPe(
        b[]byte, label string, rid string, pfx string, bad([]string)? = nil, badPfx string = ""
    ) PeMeta {
        let pe = ParsePe(b, label)
        let m = rid == "win-arm64" ? Machine.Arm64 : Machine.Amd64
        Req(pe.Machine == m, "$pfx $label has unexpected PE machine ${pe.Machine}")
        if bad != nil {
            for imp in pe.Imports {
                let low = imp.ToLowerInvariant()
                for f in bad { Req(!low.Contains(f), "$badPfx $imp") }
            }
        }
        return pe
    }

    func ParsePe(b[]byte, label string) PeMeta {
        Req(HasPfx(b, []byte{77, 90}), "$label is not a PE library")
        using let ms = MemoryStream(b, false)
        using let pe = PEReader(ms)
        let hdrs = pe.PEHeaders
        let opt = hdrs.PEHeader ?? throw Fail("$label is missing a PE optional header")
        Req(opt.Magic == PEMagic.PE32Plus, "$label is not a PE32+ library")
        let (imps, dir) = (HashSet[string](Cmp), opt.ImportTableDirectory)
        if dir.RelativeVirtualAddress != 0 && dir.Size > 0 {
            var off = RvaToOff(hdrs, dir.RelativeVirtualAddress, label)
            while off + 20 <= b.Length {
                let nRva = U32(b, off + 12)
                if U32(b, off) == 0u && nRva == 0u && U32(b, off + 16) == 0u { break }
                let nOff = RvaToOff(hdrs, int32(nRva), label)
                let end = Array.IndexOf[byte](b, 0, nOff)
                Req(end > nOff, "$label has an unterminated import DLL name")
                imps.Add(Encoding.ASCII.GetString(b, nOff, end - nOff))
                off += 20
            }
        }
        return PeMeta(hdrs.CoffHeader.Machine, imps)
    }

    func RvaToOff(hdrs PEHeaders, rva int32, label string) int32 {
        for s in hdrs.SectionHeaders {
            let sz = Math.Max(s.VirtualSize, s.SizeOfRawData)
            if rva >= s.VirtualAddress && rva < s.VirtualAddress + sz {
                let off = s.PointerToRawData + (rva - s.VirtualAddress)
                Req(off >= 0, "$label has an invalid section offset")
                return off
            }
        }
        throw Fail("$label has unmapped PE RVA 0x${rva:X}")
    }

    func MachoStr(b[]byte, cmd int32, sz int32, off int32) string {
        Req(off >= 8 && off < sz, "Mach-O load command has an invalid string offset")
        let st = cmd + off
        let end = Array.IndexOf[byte](b, 0, st, sz - off)
        Req(end >= 0, "Mach-O load command has an unterminated string")
        return UTF8Encoding(false, true).GetString(b, st, end - st)
    }

    func ParseMacho(b[]byte, expectedCpu uint32, archLabel string) MachoMeta {
        let chk = (ok bool, m string) -> Req(ok, "native payload $m")
        chk(b.Length >= 32, "has a truncated Mach-O header")
        chk(U32(b, 0) == 0xFEEDFACFu && U32(b, 4) == expectedCpu && U32(b, 12) == 6u,
            "is not a thin $archLabel Mach-O dylib")
        let (cnt, cmdB) = (U32(b, 16), U32(b, 20))
        chk(cmdB <= uint32(b.Length - 32), "has a truncated Mach-O load-command table")
        let (end, res) = (32 + int32(cmdB), MachoMeta())
        var pos = 32
        for var i uint32 = 0u; i < cnt; i++ {
            chk(pos <= end - 8, "has a truncated Mach-O load command")
            let u = (o int32) -> U32(b, pos + o)
            let (cmd, cSz) = (u(0) & 0x7FFFFFFFu, u(4))
            chk(cSz >= 8u && cSz <= uint32(end - pos), "has an invalid Mach-O load command")
            let sz = int32(cSz)
            if cmd is 0x0Cu or 0x0Du or 0x18u or 0x1Fu or 0x20u or 0x23u {
                chk(sz >= 24, "has a truncated Mach-O dylib command")
                let n = MachoStr(b, pos, sz, int32(u(8)))
                if cmd == 0x0Du {
                    chk(res.InstallName == nil, "has multiple Mach-O install names")
                    res.InstallName = n
                } else { res.Deps.Add(n) }
            } else if cmd == 0x1Cu {
                chk(sz >= 12, "has a truncated Mach-O rpath command")
                res.Rpaths.Add(MachoStr(b, pos, sz, int32(u(8))))
            } else if cmd is 0x32u or 0x24u {
                chk(sz >= (cmd == 0x32u ? 24 : 16), "has a truncated minimum macOS command")
                if cmd == 0x32u { chk(u(8) == 1u, "does not target macOS") }
                let v = u(cmd == 0x32u ? 12 : 8)
                chk(res.MinOs == nil || res.MinOs == v, "has conflicting minimum macOS metadata")
                res.MinOs = v
            }
            pos += sz
        }
        chk(pos == end, "has inconsistent Mach-O load commands")
        chk(res.InstallName != nil && res.MinOs != nil, "lacks Mach-O identity or minimum macOS metadata")
        return res
    }

    func ValidateMacos(payloads Dictionary[string, []byte], rid string) {
        let expectedCpu = rid == "osx-x64" ? 0x01000007u : 0x0100000Cu
        let archLabel = rid == "osx-x64" ? "x86_64" : "arm64"
        Req(!payloads.Keys.Any(k -> k.Contains("MoltenVK", OrdI)),
            "macOS $rid payload must not contain MoltenVK")
        let meta = Dictionary[string, MachoMeta](Cmp)
        for kv in payloads {
            if kv.Key.EndsWith(".dylib") { meta.Add(kv.Key, ParseMacho(kv.Value, expectedCpu, archLabel)) }
        }
        Req(HashSet[string](meta.Keys).SetEquals(MacDylib), "macOS $rid native payload set is incomplete")
        for n in MacDylib {
            let (d, pk) = (meta[n], "packaged $rid/$n")
            Req(d.InstallName == "@rpath/$n", "$pk has an unexpected Mach-O install name")
            Req(d.MinOs!!.CompareTo(0x000D0000u) <= 0, "$pk requires macOS above 13.0")
            for dep in d.Deps {
                Req(Sp("/System/Library/ /usr/lib/ @rpath/").Any(dep.StartsWith),
                    "$pk has an unexpected dependency: $dep")
                Req(!dep.StartsWith("@rpath/") ||
                    (n == "libgoo-harfbuzz-gpu.dylib" && dep == "@rpath/libgoo-harfbuzz.dylib"),
                    "$pk has an unexpected private dependency: $dep")
            }
            if n == "libgoo-harfbuzz-gpu.dylib" {
                Req(d.Rpaths.Contains("@loader_path/") || d.Rpaths.Contains("@loader_path"),
                    "$pk is missing @loader_path LC_RPATH")
            }
        }
    }

    func ValidatePackage(path string) Dictionary[string, string] {
        const st = "tools/net10.0/any/Goo.ShaderTool"
        let exp = List[string](Sp("_rels/.rels Goo.nuspec README.md CHANGELOG.md LICENSE " +
            "THIRD-PARTY-NOTICES.md [Content_Types].xml"))
        exp.AddRange(Sp("Goo.targets Goo.Android.NativeAot.xml").Select(x -> Bt + x))
        exp.AddRange(Sp("Shaders/Authoring/goo.slang Vulkan/Runtime/HarfBuzz-COPYING.txt").Select(x -> Cf + x))
        exp.AddRange(Sp(".deps.json .dll .runtimeconfig.json").Select(x -> st + x))
        for tfm in Tfms { exp.AddRange([]string{"lib/$tfm/Goo.xml", "lib/$tfm/Goo.dll", "ref/$tfm/Goo.dll"}) }
        for rid in LinRids {
            exp.AddRange(LinuxA.Select(a -> "${Bt}native/$rid/$a"))
            exp.AddRange(LinuxSo.Select(s -> Rt(rid, s)))
        }
        for rid in MacRids { exp.AddRange(MacDylib.Select(d -> Rt(rid, d))) }
        for rid in WinRids { exp.AddRange(WinDll.Select(d -> Rt(rid, d))) }
        using let a = Zip(path)
        let names = HashSet[string](Names(a), Cmp)
        let miss = Sort(exp.Where(n -> !names.Contains(n))).ToArray()
        Req(miss.Length == 0, "package is missing required assets: ${Csv(miss)}")
        Req(!names.Any(n -> n.Contains("MoltenVK", OrdI)), "package must not contain MoltenVK assets")
        NoLoose(names, "package")
        Req(!names.Any(n -> n.EndsWith("/text-native-build.json") || n.EndsWith(".provenance.json")),
            "package deploys native provenance")
        let mf = Json(Rel("Goo/Shaders/Vulkan/shader-manifest.json"))
        let res = Sp("Goo.Shaders.Internal.backdrop_blur Goo.Shaders.Internal.filtered_backdrop " +
            "Goo.Vulkan.Shaders.shaders.sha256")
            .Concat(mf["shaders"]!!.AsArray().Select(s -> "Goo.Vulkan.Shaders." + S(s!!, "output")))
            .Concat(mf["shaders"]!!.AsArray().Select(s ->
                "Goo.Metal.Shaders." + Path.ChangeExtension(S(s!!, "output"), ".metal"))).ToArray()
        for tfm in Tfms {
            let (goo, lbl) = (ReadEntry(a, "lib/$tfm/Goo.dll"), "packaged lib/$tfm/Goo.dll")
            for r in res { Req(goo.AsSpan().IndexOf(B8(r)) >= 0, "$lbl is missing embedded shader resources: $r") }
            Req(goo.AsSpan().IndexOf(B8("Goo.Vulkan.Shaders.shader-manifest.json")) < 0,
                "$lbl embeds shader-manifest.json")
            using let ms = MemoryStream(goo, false)
            using let pe = PEReader(ms)
            let dbg = pe.ReadDebugDirectory()
            Req(dbg.All(e -> e.DataSize == 0 || (e.DataPointer >= 0 && e.DataSize > 0 &&
                e.DataPointer <= goo.Length - e.DataSize)), "managed assembly has invalid debug data")
            Req(dbg.Any(e -> e.Type == DebugDirectoryEntryType.CodeView),
                "$lbl does not contain portable debug symbol metadata")
            Req(!dbg.Any(e -> e.Type == DebugDirectoryEntryType.EmbeddedPortablePdb),
                "$lbl should use portable PDBs (.snupkg), not embedded PDBs")
        }
        let snupkg = Path.ChangeExtension(path, ".snupkg")
        if Ex(snupkg) {
            using let syms = Zip(snupkg)
            ReqEntries(syms, snupkg, Tfms.Select(t -> "lib/$t/Goo.pdb"))
        }
        let cfg = JsonNode.Parse(U8(ReadEntry(a, "$st.runtimeconfig.json")))!!
        Req(cfg["runtimeOptions"]?["rollForward"]?.GetValue[string]() == "Major",
            "packaged Goo.ShaderTool does not enable Major rollForward")
        using let tMs = MemoryStream(ReadEntry(a, "$st.dll"), false)
        using let tPe = PEReader(tMs)
        let meta = tPe.GetMetadataReader()
        let badRef = meta.AssemblyReferences.Select(h -> meta.GetString(meta.GetAssemblyReference(h).Name))
            .FirstOrDefault(n -> n.StartsWith("Gsharp.", OrdI))
        Req(badRef == nil, "packaged Goo.ShaderTool.dll references unshipped runtime assembly: $badRef")
        for (pe, rp) in [](string, string){
            ("README.md", "docs/nuget-readme.md"), (Chg, Chg), ("LICENSE", "LICENSE"),
            ("THIRD-PARTY-NOTICES.md", "THIRD-PARTY-NOTICES.md"),
            ("${Bt}Goo.targets", "Goo/Goo.targets"),
            ("${Bt}Goo.Android.NativeAot.xml", "Goo/Goo.Android.NativeAot.xml"),
            ("${Cf}Shaders/Authoring/goo.slang", "Goo/Shaders/Authoring/goo.slang")
        } { Req(EqB(ReadEntry(a, pe), RdB(Rel(rp))), "package $pe differs from the release tree") }
        let nuspec = U8(ReadEntry(a, "Goo.nuspec"))
        for dep in Sp("Hexa.NET.SDL3 HexaGen.Runtime Tmds.DBus.Protocol System.Net.Mail") {
            Req(!nuspec.Contains(dep, OrdI), "Goo.nuspec unexpectedly depends on $dep")
        }
        let sdlDigests = Dictionary[string, string](Cmp)
        WithTemp("", tmp -> {
            for rid in LinRids {
                for n in LinuxA {
                    Req(HasPfx(ReadEntry(a, "${Bt}native/$rid/$n"), Encoding.ASCII.GetBytes("!<arch>\n")),
                        "packaged $rid/$n is not a static archive")
                }
                for n in LinuxSo {
                    let b = ReadEntry(a, Rt(rid, n))
                    CheckElf(b, rid, "packaged $rid/$n is not a valid ELF64 library for $rid", tmp, "$rid-$n")
                    if n == "libSDL3.so" { sdlDigests[rid] = Hash(b) }
                }
            }
        })
        let okSdl = HashSet[string](
            Sp("ADVAPI32 GDI32 IMM32 KERNEL32 OLEAUT32 SETUPAPI SHELL32 USER32 VERSION WINMM ole32")
                .Select(x -> "$x.dll")
                .Concat(Sp("runtime stdio string math heap convert private")
                    .Select(x -> "api-ms-win-crt-$x-l1-1-0.dll")), CmpI)
        let bad = Sp("vcruntime msvcp libstdc++ libgcc libssp libunwind winpthread " +
            "freetype glib icu graphite zlib png")
        for rid in WinRids {
            let se = Rt(rid, "SDL3.dll")
            let sp = CheckPe(ReadEntry(a, se), se, rid, "packaged")
            Req(sp.Imports.All(okSdl.Contains), "unexpected $se imports: ${Csv(sp.Imports)}")
            for n in []string{"goo-harfbuzz.dll", "goo-harfbuzz-gpu.dll"} {
                let e = Rt(rid, n)
                let pe = CheckPe(ReadEntry(a, e), e, rid, "packaged", bad, "packaged $e imports forbidden library")
                if n == "goo-harfbuzz-gpu.dll" {
                    Req(pe.Imports.Any(i -> i.Equals("goo-harfbuzz.dll", OrdI)),
                        "packaged $e does not import goo-harfbuzz.dll")
                }
            }
        }
        for rid in MacRids {
            ValidateMacos(MacDylib.ToDictionary(n -> n, n -> ReadEntry(a, Rt(rid, n))), rid)
        }
        Req(!names.Any(n -> n.StartsWith("runtimes/android-", Ord)),
            "Goo.nupkg should not duplicate Goo.Android native payloads")
        Out("Package OK: ${FileInfo(path).Length} bytes")
        return sdlDigests
    }

    func ValidateBundle(path string, sdlDigests Dictionary[string, string]) {
        let (files, dirs) = (List[string](), Stack[string]())
        dirs.Push(path)
        while dirs.Count > 0 {
            for e in Directory.EnumerateFileSystemEntries(dirs.Pop()) {
                let attr = File.GetAttributes(e)
                Req((attr & FileAttributes.ReparsePoint) == 0, "bundle must not contain symlinks")
                if (attr & FileAttributes.Directory) != 0 { dirs.Push(e) }
                else if Ex(e) { files.Add(e) }
            }
        }
        let names = HashSet[string](files.Select(p -> RelN(path, p)), Cmp)
        NoLoose(names, "bundle")
        Req(!names.Any(n -> n.EndsWith("text-native-build.json")), "bundle contains native provenance")
        let docs = Sp("README.md $Chg LICENSE THIRD-PARTY-NOTICES.md")
        let exp = HashSet[string](
            RdL(Rel(".github/scripts/linux-bundle-files.txt")).Concat(docs).Append("SHA256SUMS"), Cmp)
        Req(names.SetEquals(exp), "bundle allowlist mismatch, missing=${Csv(Sort(exp.Except(names)))} " +
            "unexpected=${Csv(Sort(names.Except(exp)))}")
        for n in docs { Req(EqB(RdB(P(path, n)), RdB(Rel(n))), "bundle $n differs from the release tree") }
        let total = files.Sum(p -> FileInfo(p).Length)
        Out("Bundle size: $total bytes")
        let sums = Dictionary[string, string](Cmp)
        for l in RdL(P(path, "SHA256SUMS")) {
            let m = RxM(l, `^([0-9a-f]{64})  ([^\n]+)$`)
            Req(m.Success && !sums.ContainsKey(m.Groups[2].Value), "invalid checksum line: $l")
            sums.Add(m.Groups[2].Value, m.Groups[1].Value)
        }
        exp.Remove("SHA256SUMS")
        Req(exp.SetEquals(sums.Keys), "SHA256SUMS allowlist mismatch")
        for kv in sums { Req(Hash(RdB(P(path, kv.Key))) == kv.Value, "checksum mismatch: ${kv.Key}") }
        let hashes = HashSet[string](Cmp)
        for n in LinuxSo {
            let b = RdB(P(path, n))
            Req(HasPfx(b, ElfMagic), "native payload is not ELF: $n")
            Req(hashes.Add(Hash(b)), "duplicate native payloads: $n")
        }
        let sdl = RdB(P(path, "libSDL3.so"))
        Req(sdl.Length >= 20, "bundle libSDL3.so is truncated")
        let rid = U16(sdl, 18) == uint16(183) ? "linux-arm64" : "linux-x64"
        Req(sdlDigests.TryGetValue(rid, out var expD) && Hash(sdl) == expD,
            "bundle and package contain different SDL payloads for $rid")
        for f in files { ReqGlibc(f) }
        Out("Bundle OK: $total bytes, native=${Csv(Sort(LinuxSo))}")
    }

    func Android(args[]string) {
        Req(args.Length > 0, "Expected Android package and optional --abi values")
        let (pkgPath, abis) = (args[0], List[string]())
        for var i = 1; i < args.Length; i += 2 {
            Req(args[i] == "--abi" && i + 1 < args.Length, "Expected --abi arm64-v8a, --abi armeabi-v7a, or --abi x86_64")
            Req(args[i + 1] is "arm64-v8a" or "armeabi-v7a" or "x86_64", "Unknown Android ABI: " + args[i + 1])
            abis.Add(args[i + 1])
        }
        let mf = Json(Rel("tools/Goo.TextNative/manifest.json"))
        let pol = mf["build"]!!["android"]!!
        using let a = Zip(pkgPath)
        let (names, pfx) = (Names(a), Path.GetExtension(pkgPath) == ".aab" ? "base" : "")
        let bad = names.Where(n -> Rx(n, "lib(?:SDL|Skia|goo-freetype|goo-text-native)",
            RegexOptions.IgnoreCase)).ToArray()
        Req(bad.Length == 0, "Unexpected legacy or desktop native payloads: ${Csv(bad)}")
        WithTemp("", tmp -> {
            for abi in (abis.Count > 0 ? abis.ToArray() : Sp("arm64-v8a armeabi-v7a x86_64")) {
                let rid = abi == "arm64-v8a" ? "android-arm64"
                    : abi == "armeabi-v7a" ? "android-arm" : "android-x64"
                for item in Obj(mf["outputs"]!!, rid) {
                    let fn = item.Value.GetValue[string]()
                    let mem = "$pfx/lib/$abi/$fn".TrimStart('/')
                    Req(names.Count(n -> n == mem) == 1, "Expected one native payload: $mem")
                    let b = ReadEntry(a, mem)
                    Req(EqB(b, RdB(Rel("Goo/Runtime/Vulkan/$rid/$fn"))),
                        "Packaged native payload differs from repository copy: $mem")
                    let bin = P(tmp, fn)
                    WrB(bin, b)
                    let needed = Sort(RxMs(Run("readelf", "--dynamic", bin), `Shared library: \[([^]]+)\]`)
                        .Select(m -> m.Groups[1].Value)).ToArray()
                    let req = Sort(pol["requiredNeeded"]!![item.Key]!!.AsArray()
                        .Select(n -> n!!.GetValue[string]()))
                    Req(needed.SequenceEqual(req), "Android dependency mismatch: $mem: ${Csv(needed)}")
                    let aligns = Run("readelf", "--program-headers", "--wide", bin).Split('\n')
                        .Where(l -> l.TrimStart().StartsWith("LOAD "))
                        .Select(l -> int64.Parse(Regex.Split(l.Trim(), `\s+`).Last().Replace("0x", ""),
                            NumberStyles.HexNumber)).ToArray()
                    Req(aligns.Length > 0 && aligns.Min() >= pol["minimumPageAlignment"]!!.GetValue[int64](),
                        "Android 16 KB page alignment missing: $mem")
                    Out("Verified $mem")
                }
            }
        })
        Out("Android package OK: $pkgPath")
    }

    func Accessibility(args[]string) {
        Req(args.Length == 1, "Expected AccessKit package")
        using let a = Zip(args[0])
        let (rtRoot, payloads) = (Rel("Goo.Accessibility/Runtime"), HashSet[string](Cmp))
        let badWin = Sp("vcruntime msvcp libgcc libstdc++ libunwind winpthread")
        WithTemp("goo-accesskit-abi-", tmp -> {
            for src in Files(rtRoot, "*", true) {
                let rel = RelN(rtRoot, src)
                let ps = rel.Split('/')
                Req(ps.Length == 2, "Invalid AccessKit native path: $rel")
                let (rid, fn) = (ps[0], ps[1])
                let entry = Rt(rid, fn)
                let b = ReadEntry(a, entry)
                Req(EqB(b, RdB(src)), "AccessKit payload differs from repository copy: $entry")
                payloads.Add(entry)
                if LinRids.Contains(rid) {
                    CheckElf(b, rid, "AccessKit $entry is not a valid ELF64 library for $rid", tmp, "$rid-$fn")
                } else if WinRids.Contains(rid) {
                    CheckPe(b, entry, rid, "AccessKit", badWin, "AccessKit $entry imports forbidden runtime")
                }
            }
        })
        Req(payloads.Count > 0, "No AccessKit payloads found")
        let names = Names(a)
        Req(payloads.SetEquals(names.Where(n -> n.StartsWith("runtimes/"))), "Native payload set differs")
        Req(!names.Any(n -> n.StartsWith("lib/") || n.StartsWith("ref/")),
            "The runtime package must remain native-only")
        Req(!names.Any(n -> n.Contains("osx-x64")), "Unsupported osx-x64 payload must not be packaged")
        Req(!names.Contains("native-build.json"), "Provenance manifest must not be packaged")
        Req(Sp("LICENSE-MIT LICENSE-APACHE README.md").All(names.Contains),
            "Missing AccessKit licenses or README")
        Out("${Name(args[0])}: ${payloads.Count} native payloads, licenses, and glibc baseline passed")
    }

    func NormIl(l string) string ->
        AnonRx.Replace(OffRx.Replace(GenOrdRx.Replace(l, "$1ordinal>"), "[offset]"), "AnonymousType$1_hash")

    func IsConflict(s string) bool -> Sp("<<<<<<< ======= >>>>>>> |||||||").Any(p -> s.StartsWith(p, Ord))

    func LoadIlBaseline(path string, strict bool) HashSet[string] {
        let res = HashSet[string](Cmp)
        var (prev, has) = ("", false)
        for raw in RdL(path) {
            let l = raw.TrimEnd('\r')
            Req(!IsConflict(l), "Merge conflict marker in $IlBase: $l")
            if !strict {
                if l.StartsWith(IlErr, Ord) { res.Add(NormIl(l)) }
                continue
            }
            Req(l.StartsWith(IlErr, Ord), "Invalid $IlBase entry: $l")
            Req(NormIl(l) == l, "Unnormalized $IlBase entry (run ilverify --update): $l")
            Req(res.Add(l), "Duplicate $IlBase entry: $l")
            Req(!has || Cmp.Compare(prev, l) < 0, "Unsorted $IlBase entry: $l")
            prev = l
            has = true
        }
        return res
    }

    func VerifyIl(args[]string) {
        let asms = List[string]()
        var (assetsOv, update) = ("", false)
        for var i = 0; i < args.Length; i++ {
            if args[i] == "--assets" {
                i++
                Req(i < args.Length && assetsOv.Length == 0, "Expected one --assets path")
                assetsOv = Full(args[i])
            } else if args[i] == "--update" { update = true }
            else { asms.Add(Full(args[i])) }
        }
        Req(asms.Count > 0, "Expected at least one assembly")
        let basePath = Rel("tools/Goo.RepositoryChecks/$IlBase")
        let baseline = update ? HashSet[string](Cmp) : LoadIlBaseline(basePath, true)
        let (obs, clk) = (HashSet[string](Cmp), Stopwatch.StartNew())
        var newDiag = 0
        let okLine = `^(All Classes and Methods in .+ Verified\.|\d+ Error\(s\) Verifying .+|` +
            `Types found: \d+|Types verified: \d+|Methods found: \d+|Methods verified: \d+)$`
        for asm in asms {
            Req(Ex(asm), "Assembly not found: $asm")
            let outDir = DirOf(asm)!!
            var proj = DirectoryInfo(outDir)
            while assetsOv.Length == 0 && !Ex(P(proj.FullName, "obj/project.assets.json")) {
                proj = proj.Parent ?? throw Fail("No project.assets.json for $asm")
            }
            let aPath = assetsOv.Length != 0 ? assetsOv : P(proj.FullName, "obj/project.assets.json")
            let assets = Json(aPath)
            let (major, refs) = (ResolveTargetMajor(outDir, assets), Dictionary[string, string](CmpI))
            for d in []string{outDir, ResolveRuntimeDir(major)} {
                for f in Files(d, "*.dll") { refs.TryAdd(Stem(f), f) }
            }
            let pkgDirs = Obj(assets, "packageFolders").Select(fd -> fd.Key).ToArray()
            let libs = assets["libraries"]!!
            let allT = Obj(assets, "targets").ToArray()
            let hitT = allT.Where(t -> t.Key.StartsWith("net$major.0", OrdI)).ToArray()
            for t in (hitT.Length > 0 ? hitT : allT) {
                for lib in t.Value!!.AsObject() {
                    let meta = libs[lib.Key]!!
                    if S(meta, "type") != "package" { continue }
                    let sub = S(meta, "path")
                    for sec in Sp("runtime runtimeTargets compile") {
                        if lib.Value[sec] is not JsonObject so { continue }
                        for a in so {
                            if !a.Key.EndsWith(".dll", OrdI) ||
                                (sec == "runtimeTargets" && S(a.Value, "assetType") != "runtime") { continue }
                            let n = Stem(a.Key)
                            if refs.ContainsKey(n) { continue }
                            let f = pkgDirs.Select(fd -> P(P(fd, sub), a.Key)).FirstOrDefault(Ex)
                            Req(f != nil, "Reference asset not found: ${lib.Key}/${a.Key}")
                            refs.Add(n, f!!)
                        }
                    }
                }
            }
            if asm.EndsWith("Goo.Android.dll", Ord) {
                let tfm = Name(outDir)
                let res = JsonNode.Parse(Run("dotnet", "msbuild", P(proj.FullName, "Goo.Android.gsproj"),
                    "-nologo", "-p:TargetFramework=$tfm", "-target:ResolveFrameworkReferences",
                    "-getItem:ResolvedTargetingPack"))!!
                let pack = res["Items"]!!["ResolvedTargetingPack"]!!.AsArray()
                    .Single(p -> S(p!!, "Identity") == "Microsoft.Android")!!
                for f in Files(P(S(pack, "Path"), "ref/${tfm.Split('-')[0]}"), "*.dll") {
                    refs.TryAdd(Stem(f), f)
                }
                let des = Path.Combine(DirOf(aPath)!!, "Release", tfm,
                    "_Microsoft.Android.Resource.Designer.dll")
                Req(Ex(des), "Android resource designer not found: $des")
                refs["_Microsoft.Android.Resource.Designer"] = des
            }
            let cmd = List[string]{
                "tool", "run", "ilverify", "--", asm, "-s", "System.Private.CoreLib", "--statistics"
            }
            for r in refs.Values { cmd.AddRange([]string{"-r", r}) }
            let (code, o, e) = RunProc("dotnet", cmd, true)
            let output = o + e
            let (found, ver) = (RxM(output, `^Methods found: (\d+)\s*$`, Ml),
                RxM(output, `^Methods verified: (\d+)\s*$`, Ml))
            var diagCnt = 0
            for raw in output.Split('\n') {
                let l = raw.TrimEnd('\r')
                if l.StartsWith(IlErr, Ord) {
                    let pfx = "[$asm : "
                    Req(l.Contains(pfx), "Unrecognized ILVerify diagnostic: $l")
                    let d = NormIl(l.Replace(pfx, "[${Name(asm)} : "))
                    diagCnt++
                    obs.Add(d)
                    if !update && !baseline.Contains(d) {
                        Console.Error.WriteLine(d)
                        newDiag++
                    }
                } else if l.Length != 0 && !Rx(l, okLine) {
                    throw Fail("Unexpected ILVerify output for $asm:\n$output")
                }
            }
            Req(((code == 0 && diagCnt == 0) || (code == 2 && diagCnt > 0)) && found.Success &&
                ver.Success && found.Groups[1].Value == ver.Groups[1].Value,
                "ILVerify failed or did not verify every method in $asm:\n$output")
            Out("${Name(asm)}: ${ver.Groups[1].Value}/${found.Groups[1].Value} methods verified, " +
                "$diagCnt diagnostics")
        }
        Out("${asms.Count} assemblies, $newDiag new diagnostics, ${clk.Elapsed.TotalSeconds:F3} seconds")
        if update {
            let pfxs = asms.Select(a -> "[${Name(a)} : ").ToArray()
            if Ex(basePath) {
                for n in LoadIlBaseline(basePath, false) { if !pfxs.Any(p -> n.Contains(p, Ord)) { obs.Add(n) } }
            }
            let sorted = Sort(obs).ToArray()
            WrT(basePath, sorted.Length == 0 ? "" : Jn("\n", sorted) + "\n")
            Out("Updated $basePath (${sorted.Length} entries)")
            return
        }
        Req(newDiag == 0, "IL verification found new diagnostics")
    }

    func ResolveTargetMajor(outDir string, assets JsonNode) string ->
        []string{Name(Path.TrimEndingDirectorySeparator(outDir))}
            .Concat(Obj(assets, "targets").Select(t -> t.Key))
            .Select(k -> RxM(k, `^net(\d+)\.0\b`)).FirstOrDefault(m -> m.Success)?.Groups[1].Value
            ?? Environment.Version.Major.ToString()

    func ResolveRuntimeDir(major string) string {
        let root = DirOf(Path.TrimEndingDirectorySeparator(RuntimeEnvironment.GetRuntimeDirectory())) ?? ""
        let dirs = Directory.GetDirectories(root, "$major.*")
        return dirs.OrderBy(d -> Name(d).Contains('-'))
            .ThenByDescending(d -> Version.Parse(Name(d).Split('-')[0])).FirstOrDefault() ??
            throw Fail("Could not find Microsoft.NETCore.App $major.* runtime in $root")
    }
}
