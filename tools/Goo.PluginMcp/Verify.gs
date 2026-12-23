package Goo.PluginMcp

import Goo.PluginMcp.GooServer
import ModelContextProtocol.Client
import ModelContextProtocol.Protocol
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Linq
import System.Reflection
import System.Text.Json
import System.Text.Json.Nodes
import System.Threading.Tasks

internal class Verify {
    let C McpClient
    let Root string
    let Out string
    const SS string = "StarterSample"
    const Srd string = "sectionRead"
    const Ssr string = "sectionSearch"

    init(c McpClient, root string, outDir string) {
        C = c
        Root = root
        Out = outDir
    }

    shared {
        func Ok(ok bool, d object) { if !ok { throw InvalidOperationException(d.ToString() ?? "") } }
        func Hit0(r JsonObject) JsonNode -> r["results"]!![0]!!
        func Arr(n JsonNode, k string) JsonArray -> n[k]!!.AsArray()
        func Added(s JsonObject) JsonArray -> Arr(s, "added")
        func Res(o JsonObject) JsonArray -> Arr(o, "results")
        func Ser(v object) string -> JsonSerializer.Serialize(v)
        func Keys(n JsonNode, k string) IEnumerable[string] -> Obj(n, k).Select(x -> x.Key).Order()
        func Data(r CallToolResult) JsonObject ->
            ParseObj(r.StructuredContent?.GetRawText() ?? TextContentBlock(r.Content[0]).Text)
        func EntryDll() string -> Assembly.GetEntryAssembly()!!.Location
        func MkP(p string) { Directory.CreateDirectory(DirOf(p)) }
        func Wf(p string, s string) { File.WriteAllText(p, s) }
        func Del(p string) { File.Delete(p) }
        func Cp(a string, b string) { File.Copy(a, b) }
        func Fl(o JsonObject, k string) string -> S(o["files"]!!, k)
        func Sec(r JsonObject) string -> S(Hit0(r), "section")
        func Sid(n JsonNode?) string -> S(n, "section_id")
        func Txt(n JsonNode?) string -> S(n, "text")
        func Pth(n JsonNode?) string -> S(n, "path")
        func HasAll(s string, toks string) bool -> toks.Split('|').All(s.Contains)

        func BuildParams(name string, t JsonObject? = nil) CallToolRequestParams {
            let req = Fixture(name)
            let args = Obj(req, "arguments")
            if t != nil { for kv in t { if !args.ContainsKey(kv.Key) { args[kv.Key] = Dc(kv.Value) } } }
            return JsonSerializer.Deserialize[CallToolRequestParams](req)
        }

        async func Call(c McpClient, n string, t JsonObject? = nil, rej bool = false) CallToolResult {
            let res = await c.CallToolAsync(BuildParams(n, t))
            Ok((res.IsError == true) == rej, "$n: ${Ser(res)}")
            return res
        }

        async func Rd(c McpClient, n string, t JsonObject? = nil) JsonObject -> Data(await Call(c, n, t))

        async func Client(root string, rt string, src string? = nil) McpClient {
            let env = Dictionary[string, string?](){["GOO_DEVTOOLS_DIR"] = rt}
            if src != nil { env["GOO_SOURCE_ROOT"] = src }
            let o = Activator.CreateInstance[StdioClientTransportOptions]()
            o.Command = "dotnet"
            o.Arguments = List[string](){EntryDll(), "mcp", "--plugin-root", root}
            o.EnvironmentVariables = env
            return await McpClient.CreateAsync(StdioClientTransport(o))
        }

        func Merge(t JsonObject, add JsonObject) JsonObject -> Put(t.DeepClone().AsObject(), add)

        func ExitCodes() {
            for (args, code) in [](string, int32){
                ("snapshot --pid ${Int32.MaxValue} --wait 1", 1), ("snapshot --pid none", 2), ("unknown", 2)
            } {
                let res = Execute(List[string](){"dotnet", EntryDll()}.Concat(args.Split(' ')), 30)
                Ok(res.Code == code, "goo $args exited ${res.Code}, expected $code: ${res.Output}${res.Error}")
            }
        }

        async func Run(root string) {
            Ok(!OperatingSystem.IsLinux() || Env("GOO_HEADLESS_WAYLAND") == "1",
                "Run under .github/scripts/with-headless-wayland.sh with a private XDG_CACHE_HOME.")
            let out = Directory.CreateTempSubdirectory("goo-agent-e2e-").FullName
            try {
                Console.WriteLine("Evidence: $out")
                let (app, rt) = (Join(out, "app"), Join(out, "app/.goo/devtools"))
                Directory.CreateDirectory(rt)
                ExitCodes()
                await using let c = await Client(root, Join(out, "unused-runtime"))
                let v = Verify(c, root, out)
                let tools = await c.ListToolsAsync(ListToolsRequestParams())
                Ok(JsonNode.DeepEquals(JsonSerializer.SerializeToNode(tools.Tools),
                    JsonSerializer.SerializeToNode(ToolDefinitions)), "Tool contracts differ")
                v.Wr("tools.json", Ser(tools.Tools))
                await v.Docs()
                let co = await v.Checkout()
                await v.Starter(app, co)
                await v.Live(app, rt, false)
                await v.Live(app, rt, true)
                let res = J("tools", Strings(tools.Tools.Select(x -> x.Name).Order()))
                for k in Split("passed fullSnapshots stableNodeIds projectLocalDiscovery " +
                    "inputPermission clickPointerKeyboard capture") { res[k] = true }
                v.Wr("result.json", Js(res))
                Console.WriteLine(Js(res))
            } finally { Directory.Delete(out, true) }
        }
    }

    func OutP(n string) string -> Join(Out, n)
    func Wr(name string, text string) -> Wf(OutP(name), text)
    func Wb(name string, data[]byte) { File.WriteAllBytes(OutP(name), data) }
    func Go(n string, t JsonObject? = nil, rej bool = false) Task[CallToolResult] -> Call(C, n, t, rej)
    func Read(n string, t JsonObject? = nil) Task[JsonObject] -> Rd(C, n, t)
    func HasText(snap JsonObject, s string) bool -> Added(snap).Any(x -> S(x, "content") == s)

    async func Docs() {
        let ctx = await Go("context")
        Wr("context.json", Ser(ctx))
        let b = Data(ctx)
        let prov = b["provenance"]!!
        Ok(S(prov, "kind") == "bundle" && B(b["preflight"]!!["configuration"]!!, "configured") &&
            S(prov, "bundleHash").Length == 64 && prov["files"] == nil, b)
        let docs = StrArr(b["documents"]!!).ToHashSet(OrdCmp)
        let req = Split("docs/guides/cell.md docs/migration-0.33.md docs/tutorials/drawing-a-gauge.md " +
            "docs/wasm.md api/Goo.xml api/Goo.Audio.xml api/Goo.Wasm.xml " +
            "${TmplRoot}Program.gs ${TmplRoot}CSharp/Program.cs ${TmplRoot}Wasm/CSharp/Program.cs")
        Ok(req.All(docs.Contains) && S(prov, "compilerVersion") ==
            S(ParseFile(Join(Root, "../../global.json"))["msbuild-sdks"]!!, "Gsharp.NET.Sdk"), b)
        let sr = await Go("cellSearch")
        let s = Data(sr)
        Ok(sr.StructuredContent == nil && sr.Content.Count == 1 && S(s, "mode") == "ranked" &&
            (Pth(Hit0(s)) is "docs/guides/cell.md" or "api/Goo.xml"), s)
        let miss = await Read("missingSearch")
        Ok(S(miss, "mode") == "none" && I(miss, "total") == 0 && Res(miss).Count == 0, miss)
        await Go("cellRead")
        for (q, p, toks, noUn) in [](string, string, string, bool){
            ("Text.Measure", "api/Goo.xml", "Text.Measure|Measure(|returns:", false),
            ("Application.GraphicsUnavailable", "api/Goo.xml", "event GraphicsUnavailable", true),
            ("BrowserWindowHost.Configure", "api/Goo.Wasm.xml", "Configure(", true)
        } {
            let ms = await Read(Ssr, J("query", q))
            let hit = Hit0(ms)
            Ok(Pth(hit) == p && S(hit, "section") == q, ms)
            let rd = await Read(Srd, J2("path", p, "section_id", Sid(hit)))
            let txt = Txt(rd)
            Ok(B(rd, "complete") && HasAll(txt, toks) &&
                (!noUn || !txt.Contains("Declaration unavailable")) &&
                (q != "Text.Measure" || S(rd, "sha256").Length == 64), rd)
        }
        await Go("outsideRead", rej: true)
    }

    async func Checkout() string {
        let (co, rel) = (OutP("checkout"), "docs/api/new-api.md")
        let (repo, fresh, img) = (J("repository", co), Join(co, rel), Join(co, "docs/images.md"))
        let srch = (q string, p bool) -> Read(Ssr, p ? J3("repository", co, "query", q, "project", co)
            : J2("repository", co, "query", q))
        let rd = (p string, ex JsonObject? = nil) -> Read(Srd, Merge(J2("repository", co, "path", p), ex ?? JO()))
        let rr = (n string) -> Read(n, repo)
        let okSec = async (q string, p bool, exp string) -> Ok(Sec(await srch(q, p)) == exp, q)
        for d in Split("Goo docs/api obj") { Directory.CreateDirectory(Join(co, d)) }
        Wf(Join(co, "Goo/Goo.gsproj"), "")
        Wf(fresh, "# Newly added API\n\nHeaderOnlyCheck\n\n## Sample\n\nAgentFreshDocument\n")
        let cur = await rr("context")
        Ok(JsonNode.DeepEquals(cur["documents"], Strings([]string{rel})) &&
            S(cur["provenance"]!!, "kind") == "checkout", cur)
        await okSec("HeaderOnlyCheck", false, "# Newly added API")
        Wf(img, "# Images\n\nImageHeaderCheck\n")
        Ok(StrArr((await rr("context"))["documents"]!!).Contains("docs/images.md") &&
            Txt(await rd("docs/images.md")).Contains("ImageHeaderCheck"), "img")
        Del(img)
        Ok(Pth(Hit0(await rr("freshSearch"))) == rel &&
            Txt(await rr("freshRead")).Contains("AgentFreshDocument"), "fresh")
        Del(fresh)
        Ok(Res(await rr("deletedSearch")).All(x -> Pth(x) != rel), "deleted")
        Wf(fresh, "# Straße\n\nﬃ Σς\n\n")
        Ok(I(await rr("unicodeSearch"), "total") == 1 && I(await rr("freshRead"), "totalLines") == 4, "uni")
        Wf(fresh, "# Sample\n\n## `Provider`\n\nProvider for values. TypeOnlyNeedle\n\n" +
            "### `Value`\n\nField summary.\n\n## Clip\n\n${String('a', 500)} DelayedSnippetTerm.")
        let to = await srch("TypeOnlyNeedle", false)
        Ok(Sec(to) == "## `Provider`" &&
            Res(to).All(x -> Pth(x) != rel || S(x, "section") != "### `Value`"), to)
        let ex = S(Hit0(await srch("DelayedSnippetTerm", false)), "excerpt")
        Ok(ex.Contains("DelayedSnippetTerm") && ex.Length <= 600, ex)
        Wf(fresh, "# Sample\n\n## Type\n\n### Row\n\nArrange a row.\n\n" +
            "### Throw\n\nThrow an exception.\n\n### Long\n\n" + String('x', 5000))
        Wf(Join(co, "obj/project.assets.json"), "{\"libraries\":{},\"packageFolders\":{},\"targets\":{}}")
        let row = await srch("row", true)
        Ok(Sec(row) == "### Row" &&
            Res(row).All(x -> S(x, "section") is not ("### Throw" or "## Type")), row)
        let bnd = await rd(rel, J2("line", 13, "max_bytes", 64))
        let off = I(bnd["continuation"]!!, "offset")
        Ok(!B(bnd, "complete") && I(bnd, "bytes") <= 64 && off > 0, bnd)
        let cont = await rd(rel, J2("section_id", Sid(bnd), "offset", off))
        Ok(Txt(cont).StartsWith("x"), cont)
        let lr = await rd(rel, J3("line", 1, "count", 13, "max_bytes", 64))
        let lrEnd = await rd(rel, Obj(lr, "continuation"))
        Ok(!B(lr, "complete") && I(lr, "endLine") == 13 && B(lrEnd, "complete") &&
            Txt(lr) + Txt(lrEnd) == Jn("\n", Lines(File.ReadAllText(fresh)).Take(13)), lrEnd)
        Wf(fresh, "# Changed\n\nNo row definition.\n")
        await Go(Srd, J3("repository", co, "path", rel, "section_id", Sid(Hit0(row))), true)
        let sesDoc = (cls string, obj string, beg string, end string, noun string) ->
            "# Sample\n\n## `$cls`\n\nA retained $obj.\n\n### `$beg()`\n\nBegin $noun. " +
            "Call $end to end the $obj. $end closes the $obj.\n\n### `$end()`\n\nEnd $noun.\n"
        Wf(fresh, sesDoc("TransferSession", "transfer session", "BeginTransfer", "EndTransfer", "a transfer"))
        await okSec("end transfer session", true, "### `EndTransfer()`")
        let guide = Join(co, "docs/api/transfer-guide.md")
        Wf(guide, "# Transfer guide\n\n## Manage retained sessions\n\n" +
            "Begin transfer sessions to start retained work. End transfer sessions to close retained work. " +
            "An end transfer session call completes the retained transfer session.\n")
        await okSec("end transfer session", true, "### `EndTransfer()`")
        await okSec("begin transfer session", true, "### `BeginTransfer()`")
        Wf(fresh, sesDoc("DrawingSession", "drawing buffer", "Begin", "End", "drawing"))
        await okSec("end drawing buffer", true, "### `End()`")
        Del(guide)
        Del(fresh)
        const gw = "Goo.Widgets/1.0.0"
        let (pkgRoot, pkgPath) = (OutP("packages"),
            OutP("packages/goo.widgets/1.0.0/lib/net10.0/Goo.Widgets.xml"))
        MkP(pkgPath)
        Wf(pkgPath, "<doc><members><member name=\"M:Goo.DevTools.Cli.CliApplication." +
            "RunAsync(System.String[])\"><summary>Run the declaration check.</summary>" +
            "<param name=\"args\">Arguments to parse.</param><returns>The exit code.</returns>" +
            "<exception cref=\"T:System.ArgumentException\">Invalid arguments.</exception>" +
            "<seealso cref=\"T:System.String\" /></member></members></doc>")
        Cp(EntryDll(), ChExt(pkgPath, ".dll"))
        Wf(Join(co, "obj/project.assets.json"), Js(J3(
            "libraries", J(gw, J("path", "goo.widgets/1.0.0")),
            "packageFolders", J(pkgRoot + Path.DirectorySeparatorChar, JO()),
            "targets", J("net10.0", J(gw, J("compile", J("lib/net10.0/Goo.Widgets.dll", JO())))))))
        let ps = await srch("CliApplication.RunAsync", true)
        let hit = Hit0(ps)
        Ok(Pth(hit).StartsWith("packages/$gw/") && S(ps["packages"]!!, "Goo.Animations") == Unavail, ps)
        let pr = await rd(Pth(hit), J2("project", co, "section_id", Sid(hit)))
        Ok(B(pr, "complete") && S(pr, "sha256") == Hash(RdB(pkgPath)) && HasAll(Txt(pr),
            "shared RunAsync(args []string)|Task[int32]|Arguments to parse.|" +
            "exception T:System.ArgumentException|seealso T:System.String"), pr)
        if !OperatingSystem.IsWindows() {
            let ext = OutP("outside.md")
            Wf(ext, "Outside selected root")
            File.CreateSymbolicLink(fresh, ext)
            await Go("freshRead", repo, true)
            Del(fresh)
        }
        return co
    }

    async func Starter(app string, co string) {
        let s = await Read("starter")
        let wasmQ = (n string, l string) -> Read("starterQuery", J3("name", n, "target", "wasm", "language", l))
        let wCs = await wasmQ("WasmSample", "csharp")
        Ok(S(wCs, "build") == "dotnet publish WasmSample.csproj$BldFlags" &&
            Fl(wCs, "WasmSample.csproj").Contains("Goo.Wasm") &&
            Fl(wCs, "wwwroot/index.html").Contains("WasmSample") &&
            Fl(wCs, "wwwroot/main.js").Contains("startGooApp"), wCs)
        let wGs = await wasmQ("WasmGsharpSample", "gsharp")
        let wProj = Fl(wGs, "WasmGsharpSample.gsproj")
        Ok(wProj.Contains(";Microsoft.NET.Sdk.WebAssembly") && wProj.Contains("Goo.Wasm") &&
            wGs["files"]!!["global.json"] != nil, wGs)
        let prov = s["provenance"]!!
        Ok(S(s, "run") == "goo dev" && S(s, "lint") == Unavail &&
            S(s, "build") == "dotnet build $SS.gsproj$BldFlags" &&
            Keys(prov, "sourceFiles").SequenceEqual(
                Split(".gitignore GooStarter.gsproj Program.gs global.json.in").Select(x -> TmplRoot + x)) &&
            Keys(prov, "generatedFiles").SequenceEqual(
                Split(".gitignore Program.gs $SS.gsproj global.json")), s)
        for f in Split("global.json Directory.Build.props") { Cp(Join(Root, "../../" + f), Join(co, f)) }
        for src in Obj(prov, "sourceFiles") {
            let p = Join(co, src.Key)
            MkP(p)
            Cp(Join(Root, "../../" + src.Key), p)
        }
        let chkUn = (t JsonObject) -> Ok(S(t, "lint") == Unavail && S(t, "build") == S(s, "build"), t)
        chkUn(await Read("starter", J("repository", co)))
        {
            await using let cfg = await Client(Root, OutP("unused-runtime"), co)
            for exp in []bool{false, true} { chkUn(await Rd(cfg, "starter", exp ? J("repository", co) : JO())) }
        }
        for (tfm, dir, log, o) in [](string, string, string, JsonObject){
            ("net10.0", app, "build.log", s),
            ("net11.0", OutP("app-net11"), "build-net11.log",
                await Read("starter", J("framework", "net11.0")))
        } {
            let sp = Fl(o, "$SS.gsproj")
            Ok(sp.Contains("<OutputType>WinExe</OutputType>") &&
                sp.Contains("<TargetFramework>$tfm</TargetFramework>"), o)
            BuildStarter(dir, log, "$SS.gsproj", false, o)
        }
        for (lang, ext, def) in [](string, string, bool){
            ("csharp", ".csproj", true), ("fsharp", ".fsproj", false),
            ("vb", ".vbproj", false), ("powershell", ".csproj", false)
        } {
            let proj = "$SS$ext"
            let ls = await Read("starterLanguage", def ? nil : J("language", lang))
            Ok(S(ls, "language") == lang && (!def || (S(ls, "run") == "goo dev" &&
                S(ls, "build") == "dotnet build $proj$BldFlags")), ls)
            BuildStarter(OutP("app-$lang"), "build-$lang.log", proj, lang == "powershell", ls)
        }
    }

    func BuildStarter(dir string, log string, proj string, rid bool, s JsonObject) {
        for f in Obj(s, "files") {
            let p = Join(dir, f.Key)
            MkP(p)
            Wf(p, Str(f.Value))
        }
        let args = List[string](){
            "dotnet", "build", Join(dir, proj), "-c", "Release", "--nologo", "-warnaserror", "-m:4"
        }
        if rid { args.AddRange([]string{"-r", CurrentRid()}) }
        let b = Execute(args, 180)
        Wr(log, b.Output + b.Error)
        Ok(b.Code == 0, "$log: ${b.Output}${b.Error}")
    }

    async func Poll(proc Process, sec double, exitMsg string, step() -> Task[JsonNode?]) JsonNode {
        let clk = Stopwatch.StartNew()
        while clk.Elapsed.TotalSeconds < sec {
            Ok(!proc.HasExited, exitMsg)
            if let r = await step() { return r }
            await Task.Delay(250)
        }
        Ok(false, "$exitMsg (timed out)")
        return JO()
    }

    async func Live(app string, rt string, enabled bool) {
        let lbl = enabled ? "input-enabled" : "inspection-only"
        let psi = ProcessStartInfo("dotnet"){
            RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false
        }
        psi.ArgumentList.Add(Join(app, "bin/Release/net10.0/$SS.dll"))
        psi.Environment["GOO_DEVTOOLS"] = "1"
        psi.Environment["GOO_DEVTOOLS_INPUT"] = enabled ? "1" : "0"
        psi.Environment["GOO_DEVTOOLS_DIR"] = rt
        using let proc = Process.Start(psi)!!
        let (o, e) = (proc.StandardOutput.ReadToEndAsync(), proc.StandardError.ReadToEndAsync())
        let t = J2("pid", proc.Id, "project", app)
        try {
            let ts = (await Poll(proc, 30, "Starter exited before discovery", async () -> {
                let a = Arr(await Read("targets", t), "targets")
                return a.Count != 0 ? a : nil
            })).AsArray()
            Ok(ts.Count == 1 && S(ts[0]!!, "window") != "", ts)
            t["window"] = S(ts[0]!!, "window")
            let (before, again) = (await ReadySnap(proc, t), await Snap(t))
            let nodes = Added(before)
            Ok(nodes.Count > 0 && nodes.Select(x -> I(x, "id")).Order()
                .SequenceEqual(Added(again).Select(x -> I(x, "id")).Order()) &&
                HasText(before, "Count: 0"), before)
            let btn = I(nodes.First(x -> S(x, "kind") == "Button"), "id")
            await Observe(t, btn, lbl)
            Wr("$lbl-before.json", Js(before))
            let sel = Merge(t, J("node_id", btn))
            if enabled { await EnabledInput(t, sel) }
            else {
                let err = Ser(await Go("click", sel, true))
                Ok(err.Contains("does not permit input") && HasText(await Snap(t), "Count: 0"), err)
            }
        } finally {
            if !proc.HasExited { proc.Kill(entireProcessTree: true) }
            await proc.WaitForExitAsync()
            Wr("$lbl.log", await o + await e)
        }
        Ok(Arr(await Read("targets", t), "targets").Count == 0, "dead target")
        Console.WriteLine("$lbl passed")
    }

    async func EnabledInput(t JsonObject, sel JsonObject) {
        for (n, tgt, rej) in [](string, JsonObject, bool){
            ("inspectEnter", t, false), ("inspectSelect", sel, false), ("inspectClear", t, false),
            ("inspectExit", t, false), ("inspectEnter", sel, true), ("inspectMixed", sel, true),
            ("overrideWidth", sel, false), ("resetWidth", sel, false), ("resetAll", sel, false),
            ("invalidProperty", sel, true), ("invalidPid", sel, true),
            ("overrideWithoutSelector", t, true), ("unknownInput", t, true), ("invalidKey", t, true)
        } { await Go(n, tgt, rej) }
        let stale = Ser(await Go("staleInput", t, true))
        Ok(stale.Contains("stale-target"), stale)
        let beforePng = await Capture(t)
        Wb("before.png", beforePng)
        for ev in Split("click pointer.down pointer.up key.down key.up") {
            let ap = await Read(ev, ev.StartsWith("key.") ? t : sel)
            Ok(B(ap, "ok") && B(ap["payload"]!!, "applied"), ap)
            if ev == "pointer.down" { await Go("invalidKey", t, true) }
        }
        var after = await Snap(t)
        Ok(HasText(after, "Count: 3") &&
            Added(after).Any(x -> I(x, "id") == I(sel, "node_id") && S(x, "kind") == "Button"), after)
        for n in Split("pointer.cancel reset") { await Go(n, t) }
        after = await Snap(t)
        Ok(!Added(after).Any(x -> B(x, "focused") || B(x, "pressed")), "Input reset failed")
        Wr("after.json", Js(after))
        let afterPng = await Capture(t)
        Ok(!afterPng.SequenceEqual(beforePng), "Capture did not change after input")
        Wb("after.png", afterPng)
    }

    func FullPayload(p JsonObject) JsonObject {
        Ok(B(p, "ok") && B(p["payload"]!!, "full"), p)
        return Obj(p, "payload")
    }

    async func ReadySnap(proc Process, t JsonObject) JsonObject ->
        (await Poll(proc, 20, "Starter exited before first snapshot", async () -> {
            let res = await C.CallToolAsync(BuildParams("snapshot", t))
            if res.IsError != true { return FullPayload(Data(res)) }
            Ok(S(Data(res), "code") == "timeout", "snapshot: ${Ser(res)}")
            return nil
        })).AsObject()

    async func Snap(t JsonObject) JsonObject -> FullPayload(await Read("snapshot", t))

    async func Observe(t JsonObject, btn int64, lbl string) {
        Ok((await Read("capabilities", t))["runtime"]!!["capabilities"] is JsonArray, "caps")
        let cmp = await Read("compact", t)
        let n0 = cmp["nodes"]!![0]!!
        let handle = S(n0, "target")
        Ok(I(cmp, "matchedCount") == 1 && S(cmp, "outcome") == "matched" && I(n0, "id") == btn &&
            handle != "", cmp)
        Wr("$lbl-compact.json", Js(cmp))
        for w in Split("exists missing timeout") {
            let obs = await Read(w, t)
            Ok(S(obs, "outcome") == (w == "timeout" ? "timeout" : "matched") &&
                (w != "missing" || I(obs, "matchedCount") == 0), obs)
        }
        let sub = await Read("subtree", Merge(t, J("subtree", handle)))
        Ok(Arr(sub, "nodes").Any(x -> I(x, "id") == btn), sub)
        for n in Split("invalidFields unknownSubtree timeoutWithoutWait sequenceWithoutWait oversizedPage") {
            await Go(n, t, true)
        }
    }

    async func Capture(t JsonObject)[]byte {
        let img = (await Go("capture", t)).Content.OfType[ImageContentBlock]().Single()
        let px = img.DecodedData.ToArray()
        Ok(img.MimeType == "image/png" && px.Take(8).SequenceEqual(PngMagic), "Capture is not PNG")
        return px
    }
}
