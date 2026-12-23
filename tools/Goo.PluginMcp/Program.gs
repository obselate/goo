package Goo.PluginMcp

import ModelContextProtocol.Protocol
import ModelContextProtocol.Server
import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Collections.Immutable
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq
import System.Net.Sockets
import System.Reflection
import System.Reflection.Metadata
import System.Reflection.PortableExecutable
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Text.Encodings.Web
import System.Text.Json
import System.Text.Json.Nodes
import System.Text.RegularExpressions
import System.Threading
import System.Threading.Tasks
import System.Xml
import System.Xml.Linq

class McpHost {
    shared {
        async func RunAsync(root string, verify bool = false) int32 {
            if verify {
                await Verify.Run(root)
                return 0
            }
            let goo = GooServer(root)
            let info = Activator.CreateInstance[Implementation]()
            info.Name = "Goo"
            info.Version = goo.Version
            let opts = McpServerOptions(){
                ServerInfo = info,
                ServerInstructions = "Author standalone Goo .NET desktop, Android, and WebAssembly apps. " +
                    "Use current checkout docs when available. " +
                    "Inspect running apps through Goo DevTools. This is not s&box Goo."
            }
            opts.Handlers.ListToolsHandler = (_, _) ->
                ValueTask[ListToolsResult](ListToolsResult(){Tools = GooServer.ToolDefinitions})
            opts.Handlers.CallToolHandler = (req, ct) -> ValueTask[CallToolResult](
                Task.Run(() -> goo.Call(req.Params.Name, req.Params.Arguments), ct))
            await using let tx = StdioServerTransport("Goo")
            await using let srv = McpServer.Create(tx, opts)
            await srv.RunAsync()
            return 0
        }
    }
}

internal class GooServer {
    data class ProcessResult(Code int32, Output string, Error string) { }
    data class CachedAssets(Mod int64, Len int64, Val JsonNode) { }
    data class LangSpec(Lang string, Dir string, Src string, Ext string) { }
    data class DeclCtx(TArgs[]string, MArgs[]string) { }
    data class SearchUnit(
        Path string, Hash string, Id string, Heading string, Parent string, Start int32, End int32,
        Text string, IdxText string, Words Dictionary[string, int32], Names HashSet[string],
        Ident string, Name string, DefNames[]string, Owner string, Sym string, WordTotal int32
    ) { }
    data class IndexedDoc(
        Mod int64, Len int64, AsmMod int64, AsmLen int64, Units[]SearchUnit, AsmHash string
    ) { }

    class DeclTypes : ISignatureTypeProvider[string, object] {
        let Disp bool
        init(disp bool = false) { Disp = disp }

        shared {
            let Prims Dictionary[string, string] =
                ("Void:|Boolean:bool|Char:char|SByte:int8|Byte:byte|Int16:int16|UInt16:uint16|" +
                "Int32:int32|UInt32:uint32|Int64:int64|UInt64:uint64|Single:float32|Double:float64|" +
                "String:string|Object:object|IntPtr:nint|UIntPtr:nuint")
                .Split('|').Select(x -> x.Split(':')).ToDictionary(x -> x[0], x -> x[1])
        }

        func Fmt(p string, raw string) string {
            let full = p == "" ? raw : "$p.$raw"
            return Disp ? RxR(full, "`[0-9]+", "") : full
        }

        func GetArrayType(e string, s ArrayShape) string ->
            Disp ? "[" + String(',', s.Rank - 1) + "]$e"
                : "$e[${Jn(",", Enumerable.Repeat("0:", s.Rank))}]"
        func GetByReferenceType(e string) string -> "$e@"
        func GetModifiedType(m string, u string, r bool) string -> u
        func GetPinnedType(e string) string -> e
        func GetPointerType(e string) string -> "$e*"
        func GetSZArrayType(e string) string -> Disp ? "[]$e" : "$e[]"
        func GetFunctionPointerType(s MethodSignature[string]) string ->
            "delegate*(${Jn(", ", s.ParameterTypes)})" + (s.ReturnType == "" ? "" : " ${s.ReturnType}")
        func GetGenericInstantiation(g string, a ImmutableArray[string]) string ->
            RxR(g, "`[0-9]+", "") + (Disp ? "[${Jn(", ", a)}]" : "{${Jn(",", a)}}")
        func GetGenericMethodParameter(c object, i int32) string -> Disp ? DeclCtx(c).MArgs[i] : "``$i"
        func GetGenericTypeParameter(c object, i int32) string -> Disp ? DeclCtx(c).TArgs[i] : "`$i"
        func GetPrimitiveType(c PrimitiveTypeCode) string ->
            Disp && Prims.TryGetValue(c.ToString(), out var s) ? s : "System.$c"
        func GetTypeFromSpecification(r MetadataReader, c object, h TypeSpecificationHandle, k byte) string ->
            r.GetTypeSpecification(h).DecodeSignature(this, c)
        func GetTypeFromDefinition(r MetadataReader, h TypeDefinitionHandle, k byte) string {
            let t = r.GetTypeDefinition(h)
            let p = t.GetDeclaringType()
            return Fmt(p.IsNil ? r.GetString(t.Namespace) : GetTypeFromDefinition(r, p, k), r.GetString(t.Name))
        }
        func GetTypeFromReference(r MetadataReader, h TypeReferenceHandle, k byte) string {
            let t = r.GetTypeReference(h)
            return Fmt(t.ResolutionScope.Kind == HandleKind.TypeReference
                ? GetTypeFromReference(r, TypeReferenceHandle(t.ResolutionScope), k)
                : r.GetString(t.Namespace), r.GetString(t.Name))
        }
    }

    let Root string
    let Version string
    let LoadedFingerprint string
    let Gate object = System.Object()
    var CachedKey string = ""
    var CachedStatus JsonObject? = nil
    let Gestures Dictionary[string, string] = Dictionary[string, string]()
    let InputLocks ConcurrentDictionary[string, object] = ConcurrentDictionary[string, object](OrdCmp)
    let Assets ConcurrentDictionary[string, CachedAssets] = ConcurrentDictionary[string, CachedAssets](OrdCmp)
    let Index ConcurrentDictionary[string, IndexedDoc] = ConcurrentDictionary[string, IndexedDoc](OrdCmp)
    let Langs[]LangSpec = []LangSpec{
        LangSpec("gsharp", "", "Program.gs", ".gsproj"), LangSpec("csharp", "CSharp/", "Program.cs", ".csproj"),
        LangSpec("fsharp", "FSharp/", "Program.fs", ".fsproj"),
        LangSpec("vb", "VisualBasic/", "Program.vb", ".vbproj"),
        LangSpec("powershell", "PowerShell/", "", ".csproj")
    }

    init(root string) {
        Root = root == "" ? "" : Resolve(root)
        Version = EntryVersion()
        LoadedFingerprint = Fingerprint()
    }

    func ToolRes(txt string, sc JsonNode?, err bool = false) CallToolResult {
        let b = Activator.CreateInstance[TextContentBlock]()
        b.Text = txt
        return CallToolResult(){
            IsError = err,
            StructuredContent = sc == nil ? nil : JsonSerializer.SerializeToElement(sc),
            Content = List[ContentBlock](){b}
        }
    }

    func Call(name string, args IDictionary[string, JsonElement]?) CallToolResult {
        try {
            let a = Arguments(name, args)
            if name == "goo_capture" { return Capture(a) }
            let res = switch name {
                case "goo_context": Context(S(a, "repository"))
                case "goo_search": Search(a)
                case "goo_read": Read(a)
                case "goo_starter": Starter(a)
                case "goo_list": ListTargets(a)
                case "goo_capabilities": Capabilities(a)
                case "goo_snapshot": Snapshot(a)
                case "goo_input": Input(a)
                case "goo_inspect": Inspect(a)
                case "goo_style_override": Style(a, false)
                case "goo_style_reset": Style(a, true)
                default: throw Arg("Unknown tool: $name")
            }
            return ToolRes(Js(res), name == "goo_search" ? nil : res)
        } catch (err Exception) {
            return ToolRes(err.Message, err is GooFailure f ? f.Detail : nil, true)
        }
    }

    func Arguments(name string, args IDictionary[string, JsonElement]?) JsonObject {
        let tool = ToolDefinitions.FirstOrDefault(x -> x.Name == name) ?? throw Arg("Unknown tool: $name")
        let props = tool.InputSchema.GetProperty("properties")
        if args != nil {
            for k in args.Keys { Req(props.TryGetProperty(k, out var _), "Unknown argument: $k") }
        }
        let res = JO()
        for prop in props.EnumerateObject() {
            let sp = prop.Value
            let has = args != nil && args.TryGetValue(prop.Name, out var val)
            if !has && !sp.TryGetProperty("default", out val) {
                throw Arg("Missing required argument: ${prop.Name}")
            }
            let nul = sp.TryGetProperty("anyOf", out var alts)
            let exp = (nul ? alts[0] : sp).GetProperty("type").GetString()
            let k = val.ValueKind
            let ok = switch exp {
                case "string": k == KS
                case "boolean": k is KT or KF
                case "integer": k == KN && val.TryGetDecimal(out var n) && decimal.Truncate(n) == n
                case "number": k == KN && double.IsFinite(val.GetDouble())
                default: false
            }
            Req(ok || (k == KNull && nul), "${prop.Name} must be $exp")
            if sp.TryGetProperty("enum", out var cs) {
                Req(cs.EnumerateArray().Any(x -> JsonElement.DeepEquals(x, val)),
                    "Invalid ${prop.Name}: ${val.GetRawText()}")
            }
            res[prop.Name] = exp == "integer" && k != KNull
                ? JsonValue.Create(checked(int64(val.GetDecimal()))) : JsonValue.Create(val.Clone())
        }
        return res
    }

    func Failure(
        code string, msg string, phase string, unc bool = false, act string = "", ctx JsonObject? = nil
    ) JsonObject {
        let d = Put(Template("error"), JsonObject(){
            ["code"] = code, ["message"] = msg, ["phase"] = phase, ["mayHaveApplied"] = unc,
            ["pluginVersion"] = Version, ["runtime"] = Template("runtime")
        })
        if act != "" { d["action"] = act }
        return ctx == nil ? d : Put(d, ctx)
    }

    func Fail(
        code string, msg string, phase string, unc bool = false, act string = "", ctx JsonObject? = nil
    ) GooFailure -> GooFailure(Failure(code, msg, phase, unc, act, ctx))

    func FailRt(
        code string, msg string, phase string, hello JsonObject, unc bool = false
    ) GooFailure -> Fail(code, msg, phase, unc, ctx: J("runtime", RuntimeStatus(hello)))

    func Cli()[]string {
        let exe = Env("GOO_CLI") ?? Assembly.GetEntryAssembly()!!.Location
        if !Ex(exe) {
            throw Fail("cli-unavailable",
                "Goo.DevTools is not installed or GOO_CLI does not name a file.", "preflight",
                act: "Install Goo.DevTools or set GOO_CLI to its executable or built CLI DLL.")
        }
        return exe.EndsWith(".dll", OrdI) ? []string{"dotnet", exe} : []string{exe}
    }

    func CliPreflight(timeout double = 5) JsonObject {
        lock Gate {
            try {
                let cmd = Cli()
                let fi = FileInfo(cmd.Last())
                let key = "${Jn("\0", cmd)}:${fi.LastWriteTimeUtc.Ticks}:${fi.Length}"
                if CachedStatus != nil && CachedKey == key { return Dc(CachedStatus)!!.AsObject() }
                let proc = Execute(cmd.Concat([]string{"--version", "--json"}), timeout)
                var ver = JO()
                try { if proc.Code == 0 { ver = ParseObj(proc.Output) } } catch (JsonException) { }
                let feats = StringList(ver["features"]) ? StrArr(ver["features"]!!) : []string{}
                let avail = proc.Code == 0 && S(ver, "version") != ""
                let compat = avail &&
                    Split("list input dev.input errors.structured process-tree-cleanup").All(feats.Contains)
                let st = JsonObject(){
                    ["available"] = avail, ["compatible"] = compat, ["command"] = cmd.Last(),
                    ["version"] = S(ver, "version", Unavail), ["features"] = Strings(feats.Order()),
                    ["issues"] = compat ? JA()
                        : Strings([]string{"The configured Goo CLI is missing required agent features."}),
                    ["actions"] = compat ? JA()
                        : Strings([]string{"Run `dotnet tool update --global Goo.DevTools --version $Version`. " +
                            "Set GOO_CLI only when testing a compatible source build."})
                }
                CachedKey = key
                CachedStatus = Dc(st)!!.AsObject()
                return st
            } catch (err Exception) {
                let st = Template("cliUnavailable")
                st["issues"] = Strings([]string{err is GooFailure f ? S(f.Detail, "message") : err.Message})
                if err is GooFailure f2 { st["actions"] = Strings([]string{S(f2.Detail, "action")}) }
                return st
            }
        }
    }

    func RequireCompat(timeout double = 5, withVer bool = false) {
        let st = CliPreflight(timeout)
        if !B(st, "compatible") {
            throw Fail("cli-incompatible", Str(st["issues"]!![0]!!), "preflight",
                act: Str(st["actions"]!![0]!!), ctx: withVer ? J("cliVersion", Dc(st["version"])) : nil)
        }
    }

    func Run(args IEnumerable[string], timeout double = 25, unc bool = false, phase string = "cli") string {
        let clk = Stopwatch.StartNew()
        try {
            RequireCompat(timeout)
            let rem = timeout - clk.Elapsed.TotalSeconds
            if rem <= 0 { throw TimeoutException() }
            let res = Execute(Cli().Concat(args), rem)
            if res.Code == 0 { return res.Output }
            let out = res.Error + res.Output
            for l in Lines(out).Reverse() {
                try {
                    if JsonNode.Parse(l) is JsonObject v && v["error"] is JsonObject d {
                        let ctx = JO()
                        CopyProps(ctx, d, []string{"cliVersion", "runtime"})
                        throw Fail(ErrText(d, "code", "cli-failed"), ErrText(d, "message", "Goo CLI failed."),
                            ErrText(d, "phase", phase), Truthy(d["mayHaveApplied"]), S(d, "action"), ctx)
                    }
                } catch (JsonException) { }
            }
            let msg = out.Trim() == "" ? "Goo CLI failed." : out[Math.Max(0, out.Length - 6000) ..].Trim()
            throw Fail("cli-failed", msg, phase, unc)
        } catch (TimeoutException) {
            throw GooTimeout(Failure("cli-timeout",
                "Goo CLI timed out.${unc ? " " + RetryMsg : ""}", phase, unc))
        }
    }

    func ListTargets(a JsonObject) JsonObject -> ParseObj(
        Run([]string{"list", "--json"}.Concat(TargetArgs(a)), D(a, "wait") + 15, phase: "discovery"))

    func SnapshotResponse(a JsonObject, timeout double = 4) (JsonObject, JsonObject) {
        let out = Run([]string{"snapshot", "--json"}.Concat(TargetArgs(a)),
            Math.Max(timeout, D(a, "wait") + 1), phase: "snapshot")
        let (res, hello) = ReadResponse(out, "snapshot", "snapshot-failed", false)
        Req(res["payload"] is JsonObject && B(res["payload"]!!, "full"),
            "The runtime returned an incomplete tree. Update Goo to a version supporting full snapshot requests.")
        return (res, hello)
    }

    func ReadResponse(
        output string, phase string, code string = "request-failed", incRt bool = true
    ) (JsonObject, JsonObject) {
        let msgs = Lines(output).Where(x -> !Blank(x)).Select(ParseObj).ToArray()
        let (hello, res) = (msgs.FirstOrDefault(x -> S(x, "type") == "hello") ?? JO(),
            msgs.LastOrDefault(x -> Truthy(x["id"])))
        if res == nil || !B(res, "ok") || Truthy(res["error"]) || S(res, "type") == "error" {
            let d = res?["error"] as JsonObject ?? JO()
            let fb = "Goo request failed: ${res == nil ? "None" : Js(res)}"
            throw Fail(ErrText(d, "code", code), ErrText(d, "message", fb[.. Math.Min(3000, fb.Length)]),
                ErrText(d, "phase", phase), Truthy(d["mayHaveApplied"]))
        }
        if incRt && !res.ContainsKey("runtime") { res["runtime"] = RuntimeStatus(hello) }
        return (res, hello)
    }

    func Capabilities(a JsonObject) JsonObject {
        let (_, hello) = SnapshotResponse(a)
        let caps = hello[CapsK]
        if !StringList(caps) {
            throw FailRt("invalid-handshake", "The runtime returned an invalid capability list.", Hs, hello)
        }
        let (disc, props) = (Has(caps, RtOv) && Has(caps, RtOvD), hello["runtimeOverrideProperties"])
        if disc && (!StringList(props) || StrArr(props!!).Any(x -> x == "")) {
            throw FailRt("invalid-handshake",
                "The runtime advertised override discovery without a valid property list.", Hs, hello)
        }
        return J2("runtime", RuntimeStatus(hello), "runtimeOverrides", J3(
            "available", disc, "properties", disc ? Dc(props) : JA(),
            "reason", disc ? "" : "The runtime does not advertise $RtOv and $RtOvD."))
    }

    func Capture(a JsonObject) CallToolResult {
        let dir = Directory.CreateTempSubdirectory("goo-capture-").FullName
        try {
            let p = Join(dir, "frame.png")
            Run([]string{"capture", "--json", "--output", p}.Concat(TargetArgs(a)),
                D(a, "wait") + 15, phase: "capture")
            let data = RdB(p)
            Req(data.Length >= 8 && data.Take(8).SequenceEqual(PngMagic), "Goo CLI did not produce a PNG")
            return CallToolResult(){
                Content = List[ContentBlock](){ImageContentBlock.FromBytes(ReadOnlyMemory[byte](data), "image/png")}
            }
        } finally { Directory.Delete(dir, true) }
    }

    func Input(a JsonObject) JsonObject {
        let ev = S(a, "event")
        Req(a["target"] == nil || a["node_id"] == nil, "Use target or node_id, not both")
        Req((ev is "click" or "pointer.move" or "pointer.down" or "pointer.up" or "wheel") ||
            (a["target"] == nil && a["node_id"] == nil),
            "target and node_id apply only to pointer and wheel events")
        let key = Jn("\0", TargetArgs(a).Where(x -> !x.StartsWith("--wait=", Ord)))
        lock InputLocks.GetOrAdd(key, _ -> System.Object()) {
            var (gest, mk) = (default(string?), false)
            lock Gate {
                Gestures.TryGetValue(key, out gest)
                if gest == nil && (ev is "pointer.down" or "key.down") {
                    gest = Uid()
                    Gestures[key] = gest
                    mk = true
                }
            }
            let args = List[string](){"input", ev, "--json"}
            args.AddRange(TargetArgs(a))
            if gest != nil { args.Add("--gesture=$gest") }
            let skip = Split("pid event window project pipe app latest wait")
            for kv in a {
                if kv.Value == nil || skip.Contains(kv.Key) { continue }
                let k = kv.Value.GetValueKind()
                if k is KT or KF { if B(a, kv.Key) { args.Add("--${kv.Key}") } }
                else { args.Add("--${kv.Key.Replace('_', '-')}=${k == KS ? Str(kv.Value) : Js(kv.Value)}") }
            }
            var res JsonObject
            try { res = ReadResponse(Run(args, D(a, "wait") + 15, true, "input"), "input").Item1 }
            catch (err GooFailure) {
                if err.Message.Contains("gesture-owned") || err.Message.Contains("gesture-expired") ||
                    (mk && !B(err.Detail, "mayHaveApplied")) { lock Gate { Gestures.Remove(key) } }
                rethrow
            }
            let p = res["payload"]?.AsObject() ?? JO()
            Req(B(p, "applied"), "Input was not acknowledged as applied. Inspect state before another action.")
            lock Gate {
                if B(p, "gestureActive") && S(p, "gestureId") != "" { Gestures[key] = S(p, "gestureId") }
                else { Gestures.Remove(key) }
            }
            res["gestureLease"] = J2("supported", p.ContainsKey("gestureActive"),
                "leaseMs", Dc(p["leaseMs"]) ?? JsonValue.Create(0))
            return res
        }
    }

    func Mutation(
        a JsonObject, cmd string, payload JsonObject, caps List[string], prop string = ""
    ) JsonObject {
        RequireCompat(withVer: true)
        let body = RequestJson(payload)
        Req(body.Length <= 65536, "Request exceeds the endpoint request limit")
        let ts = ListTargets(a)["targets"]?.AsArray()
        if ts == nil || ts.Count == 0 {
            throw Fail("target-not-found", "No live Goo DevTools endpoint matched the target selector.", "discovery")
        }
        if ts.Count > 1 && !B(a, "latest") {
            throw Fail("ambiguous-target",
                "More than one running Goo app matches. Use window, pipe, or latest=true.", "discovery")
        }
        let tgt = (B(a, "latest") ? ts.Last()!! : ts[0]!!).AsObject()
        using let cts = CancellationTokenSource(TimeSpan.FromSeconds(Math.Max(1.0, D(a, "wait") + 15)))
        let tok = cts.Token
        using let stream = ConnectEndpoint(S(tgt, "pipe"), S(tgt, "transport"), tok)
        var hLine string?
        try {
            hLine = Goo.DiagnosticClientTransport
                .ReadBoundedLineAsync(stream, Goo.DiagnosticClientTransport.MaxHandshakeBytes, tok)
                .GetAwaiter().GetResult()
        } catch (OperationCanceledException) {
            throw GooTimeout(Failure("timeout", "Timed out waiting for the Goo endpoint handshake.", Hs))
        } catch (err InvalidDataException) {
            throw Fail("handshake-failed", "${GEp}${err.Message}", Hs)
        } catch (err Exception) when err is IOException or SocketException {
            throw Fail("io-error", "${GEp}failed during handshake: ${err.Message}", Hs)
        }
        let hs = (ok bool, m string) -> { if !ok { throw Fail("handshake-failed", "$GEp$m", Hs) } }
        hs(hLine != nil, "closed before completing its protocol handshake.")
        var hello JsonObject
        try { hello = ParseObj(hLine!!) }
        catch (err Exception) when err is JsonException or InvalidOperationException {
            throw Fail("handshake-failed", "${GEp}returned an invalid handshake.", Hs)
        }
        hs(EqI(S(hello, "protocol"), GDev), "did not confirm protocol $GDev.")
        let (ePid, eWin) = (I(tgt, "pid"), S(tgt, "window"))
        hs((ePid <= 0 || I(hello, "pid") == ePid) && (eWin == "" || Eq(S(hello, "windowId"), eWin)),
            "did not confirm descriptor PID/window identity.")
        let cap = (ok bool, propErr bool, m string) -> {
            if !ok {
                throw FailRt(propErr ? "unsupported-property" : "unsupported-capability",
                    "$Ep$m No request was sent.", Hs, hello)
            }
        }
        let adv = hello[CapsK]
        cap(StringList(adv), false, "did not provide a valid capability list.")
        let miss = caps.Where(c -> !Has(adv, c)).Distinct(OrdCmp).ToArray()
        cap(miss.Length == 0, false, "does not advertise required capability: ${Jn(", ", miss)}.")
        if prop != "" {
            let props = hello["runtimeOverrideProperties"]
            cap(StringList(props), true, "did not provide a valid runtime override property list.")
            cap(StrArr(props!!).Any(x -> EqI(x, prop)), true,
                "does not advertise runtime override property '$prop'.")
        }
        using let r = StreamReader(stream, UTF8Encoding(false), false, 16384, true)
        using let w = StreamWriter(stream, UTF8Encoding(false), 16384, true){AutoFlush = true, NewLine = "\n"}
        let send = (o JsonObject) -> w.WriteLineAsync(Js(o)).WaitAsync(tok).GetAwaiter().GetResult()
        let recv = () -> r.ReadLineAsync(tok).AsTask().GetAwaiter().GetResult()
        let reqId = Uid()
        let unconf = (v string) -> FailRt("request-unconfirmed",
            "$Ep$v acknowledging the $cmd request. It may already have applied. " +
                "Inspect state before another action.", cmd, hello, true)
        var resLine string? = nil
        try {
            send(JsonObject(){
                ["type"] = "hello", ["protocol"] = GDev, ["client"] = "goo-mcp", ["version"] = Version,
                [CapsK] = Strings(Split("tree properties layout events logs accessibility capture " +
                    "source-navigation hot-reload"))
            })
            send(JsonObject(){
                ["type"] = "request", ["id"] = reqId, ["command"] = cmd, ["payload"] = JsonNode.Parse(body)
            })
            while let l = recv() {
                try {
                    if JsonNode.Parse(l) is JsonObject p && Eq(S(p, "id"), reqId) {
                        resLine = l
                        break
                    }
                } catch (JsonException) { }
            }
        } catch (OperationCanceledException) {
            throw GooTimeout(Failure("cli-timeout",
                "${Ep}did not acknowledge the $cmd request. $RetryMsg", cmd, true,
                ctx: J("runtime", RuntimeStatus(hello))))
        } catch (err Exception) when err is IOException or SocketException { throw unconf("failed before") }
        if resLine == nil { throw unconf("closed without") }
        return ReadResponse("$hLine\n$resLine", cmd).Item1
    }

    func Inspect(a JsonObject) JsonObject {
        let act = S(a, "action")
        if act != "select" {
            Req(!Split("target node_id x y").Any(x -> a[x] != nil), "Inspection selectors apply only to select")
            return Mutation(a, "inspect.$act", JO(), List[string](){"inspect.$act"})
        }
        let (p, req) = a["target"] != nil || a["node_id"] != nil
            ? {
                Req(a["x"] == nil && a["y"] == nil, "Use target, node_id, or x/y, not a mixture")
                MutationTarget(a)
            }
            : {
                Req(a["x"] != nil && a["y"] != nil, "select requires target, node_id, or both x and y")
                Req(double.IsFinite(D(a, "x")) && double.IsFinite(D(a, "y")), "x and y must be finite")
                (J2("x", Dc(a["x"]), "y", Dc(a["y"])), List[string]())
            }
        req.Insert(0, "inspect.select")
        return Mutation(a, "inspect.select", p, req)
    }

    func Style(a JsonObject, reset bool) JsonObject {
        let prop = S(a, "property")
        Req(!reset || a["property"] == nil || !Blank(prop), "property must not be empty")
        Req(reset || (!Blank(prop) && !Blank(S(a, "value"))), "property and value must not be empty")
        let (p, req) = MutationTarget(a)
        if !reset || a["property"] != nil { p["property"] = prop }
        if !reset { p["value"] = S(a, "value") }
        req.InsertRange(0, []string{RtOv, RtOvD})
        return Mutation(a, reset ? "property.reset" : "property.override", p, req, prop)
    }

    func ConnectEndpoint(pipe string, tx string, tok CancellationToken) Stream {
        try {
            return Goo.DiagnosticClientTransport
                .ConnectStreamAsync(pipe, tx, TimeSpan.FromSeconds(5), tok)
                .GetAwaiter().GetResult()
        } catch (OperationCanceledException) {
            throw GooTimeout(Failure("cli-timeout", "Timed out connecting to Goo endpoint.", Hs))
        } catch (err Exception) when err is IOException or SocketException or NotSupportedException or ArgumentException {
            throw Fail("io-error", "Could not connect to Goo endpoint '$pipe': ${err.Message}", Hs)
        }
    }

    func Snapshot(a JsonObject) JsonObject {
        let (off, lim, after, wait) = (I(a, "offset"), I(a, "limit"), I(a, "after_sequence"), S(a, "until"))
        let ms = D(a, "timeout") * 1000
        Req(off >= 0 && lim >= 1 && lim <= 200 && after >= 0,
            "offset and after_sequence must be nonnegative; limit must be 1-200")
        Req(wait == "" || (ms >= 1 && ms <= 10000), "until requires timeout from 0.001 through 10 seconds")
        Req(wait != "" || ms == 0, "timeout requires until")
        Req(wait != "" || after == 0, "after_sequence requires until")
        let f = S(a, "fields", DefCompact)
        let names = (f == "" ? DefCompact : f).Split(',').Select(x -> x.Trim()).Where(x -> x != "").ToArray()
        let unk = names.Except(AllCompact.Split(',')).Order(OrdCmp).ToArray()
        Req(unk.Length == 0, "Unknown compact fields: " + Jn(", ", unk))
        let query = B(a, "compact") || a["text"] != nil || a["value"] != nil ||
            Split("role name key state subtree fields until").Any(x -> S(a, x) != "") ||
            off != 0 || after != 0 || lim != 100 || S(a, "match") != "contains"
        if !query {
            let (res, hello) = SnapshotResponse(a)
            res["runtime"] = RuntimeStatus(hello)
            return res
        }
        let clk = Stopwatch.StartNew()
        var (ses, proj) = (default(string?), default(JsonObject?))
        let done = (p JsonObject, o string) -> {
            p["outcome"] = o
            return p
        }
        while true {
            if wait != "" && ses != nil && clk.Elapsed.TotalMilliseconds >= ms { return done(proj!!, "timeout") }
            let rem = wait != "" ? Math.Max(0.001, (ms - clk.Elapsed.TotalMilliseconds) / 1000) : 4.0
            var res JsonObject
            var hello JsonObject
            try { res, hello = SnapshotResponse(a, Math.Min(4, rem)) }
            catch (GooTimeout) {
                if proj == nil { rethrow }
                return done(proj, "timeout")
            }
            Req(Has(hello[CapsK], "target.handles") && Has(hello[CapsK], "tree.resolved-semantics"),
                "This runtime does not support compact resolved semantic snapshots. Update Goo.")
            let cur = S(res["payload"]?["targetIdentity"], "sessionId")
            if ses == nil { ses = cur }
            else {
                Req(ses == cur, "The selected Goo diagnostic session changed while waiting; reacquire targets.")
            }
            proj = Compact(res, a, names)
            proj["runtime"] = RuntimeStatus(hello)
            let cnt = I(proj, "matchedCount")
            if wait == "" { return done(proj, cnt > 0 ? "matched" : "not-matched") }
            let ok = (after == 0 || I(proj, "sequence") > after) && (wait == "missing" ? cnt == 0 : cnt > 0)
            if ok || clk.Elapsed.TotalMilliseconds >= ms { return done(proj, ok ? "matched" : "timeout") }
            Thread.Sleep(int32(Math.Min(100, Math.Max(0, ms - clk.Elapsed.TotalMilliseconds))))
        }
    }

    func Compact(res JsonObject, a JsonObject, names[]string) JsonObject {
        let pl = res["payload"]!!
        let id = pl["targetIdentity"]
        Req(id is JsonObject && S(id, "sessionId") != "",
            "This runtime does not support session-scoped target handles and resolved semantic queries. Update Goo.")
        var nodes = pl["added"]?.AsArray().Select(x -> x!!.AsObject()).ToArray() ?? []JsonObject{}
        let sub = S(a, "subtree")
        if sub != "" {
            let root = nodes.FirstOrDefault(x -> S(x, "target") == sub ||
                (long.TryParse(sub, out var nid) && sub.All(char.IsDigit) && I(x, "id") == nid))
            Req(root != nil, "The subtree target does not exist in this diagnostic session")
            let ok = HashSet[int64](){I(root, "id")}
            var prev = 0
            while ok.Count != prev {
                prev = ok.Count
                for n in nodes { if ok.Contains(I(n, "parentId", -1)) { ok.Add(I(n, "id")) } }
            }
            nodes = nodes.Where(x -> ok.Contains(I(x, "id"))).ToArray()
        }
        let (sel, off, lim) = (nodes.Where(x -> Matches(x, a)).ToArray(), I(a, "offset"), I(a, "limit"))
        let (page, out) = (sel.Skip(int32(off)).Take(int32(lim)).ToArray(), JA())
        for n in page {
            let item = JO()
            for k in names {
                item[k] = switch k {
                    case "role": S(n, "accessibilityRole")
                    case "name": S(n, "accessibilityName")
                    case "value": NodeValue(n)
                    case "state": Strings(StateTokens(n))
                    default: Dc(n[k])
                }
            }
            out.Add(item)
        }
        let pred = J3("until", S(a, "until"), "match", S(a, "match"), "afterSequence", I(a, "after_sequence"))
        for n in Split("role name key text value state") {
            if a[n] != nil && (S(a, n) != "" || n is "text" or "value") { pred[n] = Dc(a[n]) }
        }
        if sub != "" { pred["subtree"] = sub }
        let trunc = off + page.Length < sel.Length
        return JsonObject(){
            ["targetIdentity"] = Dc(id), ["sequence"] = Dc(pl["sequence"]),
            ["outcome"] = "not-matched", ["predicate"] = pred, ["matchedCount"] = sel.Length,
            ["offset"] = off, ["limit"] = lim, ["truncated"] = trunc,
            ["nextOffset"] = trunc ? JsonValue.Create(off + page.Length) : nil, ["nodes"] = out
        }
    }

    func StarterFiles(sp LangSpec, wasm bool) List[string] {
        let l = sp.Lang == "powershell"
            ? List[string](Split("GooStarter.csproj Start.ps1 GooStarter/GooStarter.psd1 GooStarter/GooStarter.psm1"))
            : List[string](){sp.Src, "GooStarter${sp.Ext}"}
        if wasm { l.AddRange([]string{"wwwroot/index.html", "wwwroot/main.js"}) }
        if sp.Lang == "gsharp" { l.Add("global.json") }
        l.Add(".gitignore")
        return l
    }

    func StarterDir(sp LangSpec, wasm bool) string ->
        !wasm ? sp.Dir : sp.Dir == "" ? "Wasm/GSharp/" : "Wasm/${sp.Dir}"

    func Source(repo string) string {
        let ch = repo != "" ? repo : Env("GOO_SOURCE_ROOT") ?? ""
        if ch == "" { return Bundle }
        let root = Resolve(ch)
        Req(Ex(Join(root, "Goo/Goo.gsproj")), "Expected a standalone Goo checkout containing Goo/Goo.gsproj")
        return root
    }

    func Documents(root string)[]string {
        if root == Bundle { return BundledFiles.Keys.Order(OrdCmp).ToArray() }
        let ps = HashSet[string](OrdCmp)
        for d in Split("docs docs/guides docs/devtools docs/tutorials docs/api") {
            let p = Join(root, d)
            if !DirEx(p) { continue }
            for f in Directory.GetFiles(p, "*.md") {
                let rel = RelN(root, f)
                if rel != "docs/nuget-readme.md" { ps.Add(rel) }
            }
        }
        for sp in Langs {
            for wasm in []bool{false, true} {
                if wasm && sp.Lang == "powershell" { continue }
                let dir = StarterDir(sp, wasm)
                for f in StarterFiles(sp, wasm) {
                    let rel = TmplRoot + dir + f
                    if !(wasm && f == "global.json") && Ex(Join(root, rel)) { ps.Add(rel) }
                }
            }
        }
        if Ex(Join(root, TmplRoot + "global.json.in")) { ps.Add(TmplRoot + "global.json.in") }
        for p in Split("Goo Goo.Audio Goo.Wasm") {
            if CheckoutApiXml(root, p) != "" { ps.Add("api/$p.xml") }
        }
        return ps.Order(OrdCmp).ToArray()
    }

    func CheckoutApiXml(root string, proj string) string ->
        Split("net10.0 net11.0").Select(t -> Join(root, "$proj/bin/Release/$t/$proj.xml"))
            .FirstOrDefault(Ex) ?? ""

    func Document(root string, path string, docs[]string) string {
        Req(docs.Contains(path), "Unknown document. Use goo_context to list document paths.")
        if root == Bundle { return BundlePrefix + path }
        let cand = path.StartsWith("api/", Ord) ? CheckoutApiXml(root, NoExt(path)) : Join(root, path)
        let t = Resolve(cand)
        Req(t.StartsWith(root + Path.DirectorySeparatorChar, Ord),
            "Document resolves outside the selected source root")
        return t
    }

    func DocBytes(fn string)[]byte ->
        fn.StartsWith(BundlePrefix, Ord) ? BundledFiles[fn[BundlePrefix.Length ..]] : RdB(fn)

    func GooVersion(root string) string ->
        root == Bundle ? EntryVersion()
            : XDocument.Load(Join(root, "Directory.Build.props")).Descendants("GooReleaseVersion").Single().Value

    func AsmFor(path string, fn string) string ->
        !path.EndsWith(".xml", Ord) ? ""
            : fn.StartsWith(BundlePrefix, Ord) ? Join(AppContext.BaseDirectory, NoExt(path) + ".dll")
            : ChExt(fn, ".dll")

    func PackageDocs(project string) Dictionary[string, string] {
        let res = Dictionary[string, string](OrdCmp)
        var assets JsonNode? = nil
        if project != "" {
            let sel = Resolve(project)
            let p = Join(DirEx(sel) ? sel : DirOf(sel), "obj/project.assets.json")
            Req(Ex(p), "Restore the selected project before reading package API documentation.")
            let fi = FileInfo(p)
            if Assets.TryGetValue(p, out var c) && c.Mod == fi.LastWriteTimeUtc.Ticks &&
                c.Len == fi.Length { assets = c.Val }
            else {
                assets = ParseFile(p)
                Assets[p] = CachedAssets(fi.LastWriteTimeUtc.Ticks, fi.Length, assets)
            }
        }
        let cache = Env("NUGET_PACKAGES") ?? Join(UserHome(), ".nuget/packages")
        let fds = assets == nil ? Array.Empty[string]() : Obj(assets, "packageFolders").Select(x -> x.Key).ToArray()
        let tgts = assets == nil ? Array.Empty[JsonObject]()
            : Obj(assets, "targets").Select(x -> x.Value!!.AsObject()).ToArray()
        for name in Pkgs {
            if assets != nil {
                for lib in Obj(assets, "libraries").Where(x -> x.Key.StartsWith("$name/", OrdI)) {
                    let sub = S(lib.Value, "path")
                    for t in tgts {
                        if t[lib.Key]?["compile"] is not JsonObject refs { continue }
                        for r in refs {
                            let rel = ChExt(r.Key, ".xml")
                            if Fn(rel) != "$name.xml" { continue }
                            if let fn = fds.Select(fd -> Join(Join(fd, sub), rel)).FirstOrDefault(Ex) {
                                res["packages/${lib.Key}/$rel"] = fn
                            }
                        }
                    }
                }
            } else {
                let dir = Join(cache, name.ToLowerInvariant())
                if !DirEx(dir) { continue }
                let ver = Directory.GetDirectories(dir)
                    .Where(x -> System.Version.TryParse(Fn(x).Split('+')[0].Split('-')[0], out var _))
                    .OrderByDescending(Fn, Comparer[string].Create(ComparePkgVer)).FirstOrDefault()
                if ver == nil || !DirEx(Join(ver, "lib")) { continue }
                if let fn = Directory.GetFiles(Join(ver, "lib"), "$name.xml",
                    SearchOption.AllDirectories).Order(OrdCmp).LastOrDefault() {
                    res["packages/$name/${Fn(ver)}/${RelN(ver, fn)}"] = fn
                }
            }
        }
        return res
    }

    func ComparePkgVer(left string, right string) int32 {
        let (a, b) = (left.Split('+')[0].Split('-', 2), right.Split('+')[0].Split('-', 2))
        let v = System.Version.Parse(a[0]).CompareTo(System.Version.Parse(b[0]))
        if v != 0 { return v }
        if a.Length != b.Length { return b.Length.CompareTo(a.Length) }
        if a.Length == 1 { return 0 }
        let (p1, p2) = (a[1].Split('.'), b[1].Split('.'))
        for i in 0 ... Math.Min(p1.Length, p2.Length) {
            let (n1, n2) = (uint64.TryParse(p1[i], out var v1), uint64.TryParse(p2[i], out var v2))
            let o = n1 && n2 ? v1.CompareTo(v2) : n1 != n2 ? n2.CompareTo(n1)
                : string.Compare(p1[i], p2[i], OrdI)
            if o != 0 { return o }
        }
        return p1.Length.CompareTo(p2.Length)
    }

    func PkgStatus(pkgs Dictionary[string, string]) JsonObject {
        let res = JO()
        for n in Pkgs {
            let p = pkgs.Keys.FirstOrDefault(x -> x.StartsWith("packages/$n/", OrdI))
            res[n] = p != nil ? p.Split('/')[2] : Unavail
        }
        return res
    }

    func Provenance(root string) JsonObject {
        let cfg = Join(root, "global.json")
        using let s = root == Bundle ? Res("global.json") : Ex(cfg) ? File.OpenRead(cfg) : nil
        let sdk = s != nil ? S(JsonNode.Parse(s)?["msbuild-sdks"], "Gsharp.NET.Sdk", Unavail) : Unavail
        if root == Bundle {
            return JsonObject(){
                ["kind"] = "bundle", ["repository"] = "https://github.com/obselate/goo",
                ["bundleHash"] = BundleHash, ["dirty"] = false, ["compilerVersion"] = sdk
            }
        }
        let git = (a ...string) -> Execute([]string{"git", "-C", root}.Concat(a), 25)
        let (rev, st) = (git("rev-parse", "HEAD"), git("status", "--porcelain"))
        return JsonObject(){
            ["kind"] = "checkout", ["repository"] = root,
            ["revision"] = rev.Code == 0 ? rev.Output.Trim() : Unavail,
            ["dirty"] = st.Code == 0 ? JsonValue.Create(st.Output != "") : JsonValue.Create(Unavail),
            ["compilerVersion"] = sdk
        }
    }

    func Fingerprint() string {
        let items = List[(string, []byte)]()
        if Root != "" {
            for p in Split(".claude-plugin/plugin.json .mcp.json mcp.json plugin.json " +
                "skills/goo-authoring/SKILL.md skills/goo-authoring/references/best-practices.md " +
                "skills/goo-authoring/references/watch.md") {
                let f = Join(Root, p)
                if Ex(f) { items.Add((p, RdB(f))) }
            }
        }
        for p in Directory.GetFiles(AppContext.BaseDirectory)
            .Where(x -> x.EndsWith(".dll") || x.EndsWith(".json")).Order(OrdCmp) {
            items.Add(("runtime/${Fn(p)}", RdB(p)))
        }
        return HashEntries(items)
    }

    func Configuration() JsonObject {
        let st = Template("configuration")
        st["runtimeEnvironment"] = AppContext.BaseDirectory
        if Root == "" {
            return Put(st, JsonObject(){
                ["configured"] = true, ["manifest"] = "standalone", ["issues"] = JA(), ["actions"] = JA()
            })
        }
        let (path, issues) = (Join(Root, "mcp.json"), List[string]())
        const pfx = "The Goo MCP manifest "
        try {
            let cfg = ParseFile(path)
            let srv = cfg["mcpServers"]?["goo"]
            if S(cfg, "$$schema") != "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json" {
                issues.Add("${pfx}does not use the portable Agent Plugins schema.")
            }
            let exp = Strings([]string{
                "tool", "exec", "Goo.DevTools", "--", "mcp",
                "--plugin-root", "$${PLUGIN_ROOT}"
            })
            if srv == nil || S(srv, "type") != "stdio" || S(srv, "command") != "dotnet" ||
                !JsonNode.DeepEquals(srv["args"], exp) {
                issues.Add("${pfx}does not declare the Goo.DevTools MCP command.")
            }
        } catch (err Exception) { issues.Add("${pfx}is unreadable: ${err.Message}") }
        if issues.Count == 0 { st["actions"] = JA() }
        return Put(st, J3("configured", issues.Count == 0, "manifest", path, "issues", Strings(issues)))
    }

    func Context(repo string) JsonObject {
        let (root, fp, res) = (Source(repo), Fingerprint(), Template("context"))
        Put(res, JsonObject(){
            ["source"] = root, ["bundled"] = root == Bundle, ["provenance"] = Provenance(root),
            ["documents"] = Strings(Documents(root)),
            ["runtime"] = "Install Goo.DevTools $Version and launch with goo dev --project App.gsproj. " +
                "Add --input for agent interaction. Use goo_list to list live windows. " +
                "Runtime tools accept project, pid, pipe, app, window, latest and wait in seconds. " +
                "GOO_CLI may name a goo executable or built Goo.DevTools.Cli.dll."
        })
        let pre = Obj(res, "preflight")
        Put(Obj(pre, "plugin"), JsonObject(){
            ["version"] = Version, ["loadedSource"] = Root == "" ? "standalone" : Root,
            ["loadedFingerprint"] = LoadedFingerprint, ["diskFingerprint"] = fp,
            ["restartRequired"] = fp != LoadedFingerprint
        })
        Put(pre, J2("configuration", Configuration(), "cli", CliPreflight()))
        return res
    }

    func Read(a JsonObject) JsonObject {
        let (root, path, pkgs) = (Source(S(a, "repository")), S(a, "path"), PackageDocs(S(a, "project")))
        let fn = pkgs.TryGetValue(path, out var pf) ? pf : Document(root, path, Documents(root))
        let units = Units(path, fn)
        let (id, line, cnt) = (S(a, "section_id"), I(a, "line"), I(a, "count"))
        let (off, cap) = (I(a, "offset"), I(a, "max_bytes"))
        Req(line >= 1 && cnt >= 0 && cnt <= 240 && off >= 0 && cap >= 64 && cap <= 16000,
            "Use a positive line, count 0-240, nonnegative offset and max_bytes 64-16000")
        let sel = id != "" ? units.FirstOrDefault(x -> x.Id == id)
            : units.LastOrDefault(x -> x.Start <= line)
        Req(sel != nil, "Unknown or stale section_id. Search the selected source again.")
        let text = cnt > 0
            ? Jn("\n", Lines(Utf8(DocBytes(fn))).Skip(int32(line) - 1).Take(int32(cnt)))
            : (sel.Parent != "" ? "${sel.Parent}\n\n" : "") + sel.Text
        Req(off <= text.Length, "offset exceeds the selected unit")
        var (end, used) = (int32(off), 0)
        while end < text.Length {
            let n = char.IsHighSurrogate(text[end]) && end + 1 < text.Length ? 2 : 1
            let sz = Encoding.UTF8.GetByteCount(text.AsSpan(end, n))
            if used + sz > cap { break }
            used += sz
            end += n
        }
        let maxEnd = units.Max(x -> x.End)
        let res = JsonObject(){
            ["source"] = root, ["path"] = path, ["sha256"] = sel.Hash, ["section_id"] = sel.Id,
            ["section"] = sel.Heading, ["totalLines"] = maxEnd,
            ["line"] = cnt > 0 ? line : int64(sel.Start),
            ["endLine"] = cnt > 0 ? Math.Min(line + cnt - 1, int64(maxEnd)) : int64(sel.End),
            ["text"] = text.Substring(int32(off), end - int32(off)), ["complete"] = end == text.Length,
            ["continuation"] = end < text.Length
                ? JsonObject(){["section_id"] = sel.Id, ["offset"] = end, ["line"] = line, ["count"] = cnt}
                : nil,
            ["bytes"] = used
        }
        let asm = AsmFor(path, fn)
        if asm != "" && Ex(asm) {
            res["assembly"] = J2("path", ChExt(path, ".dll"), "sha256", Index[fn].AsmHash)
        }
        return res
    }

    func Starter(a JsonObject) JsonObject {
        let name = S(a, "name")
        Req(Rx(name, "^[A-Za-z][A-Za-z0-9_]{0,63}$"),
            "Use a simple identifier starting with an ASCII letter, up to 64 characters")
        let (lang, target) = (S(a, "language", "csharp"), S(a, "target", "desktop"))
        Req(target is "desktop" or "wasm", "Unknown target: $target")
        let wasm = target == "wasm"
        Req(!(wasm && lang == "powershell"), "PowerShell is not supported for wasm starters")
        let sp = Langs.FirstOrDefault(x -> x.Lang == lang) ?? throw Arg("Unknown language: $lang")
        let (root, files, srcFiles, dir) = (Source(S(a, "repository")), JO(), JO(), StarterDir(sp, wasm))
        let (docs, goo) = (Documents(root), GooVersion(root))
        for fn in StarterFiles(sp, wasm) {
            var rel = wasm && lang == "gsharp" && fn == "global.json"
                ? TmplRoot + "global.json" : TmplRoot + dir + fn
            if lang == "gsharp" && fn == "global.json" && !docs.Contains(rel) { rel += ".in" }
            let b = DocBytes(Document(root, rel, docs))
            srcFiles[rel] = Hash(b)
            files[fn.Replace("GooStarter", name)] =
                Utf8(b).Replace("goostarter", name.ToLowerInvariant()).Replace("GooStarter", name)
                    .Replace(VerTok, goo)
        }
        let (tfm, pf) = (S(a, "framework", "net10.0"), name + sp.Ext)
        var proj = S(files, pf)
        let build = wasm ? "dotnet publish $pf$BldFlags"
            : lang == "powershell" ? "dotnet build $pf -c Release -r ${CurrentRid()} --nologo -warnaserror"
            : "dotnet build $pf$BldFlags"
        let run = wasm ? "Serve bin/Release/$tfm/browser-wasm/publish/wwwroot over HTTP"
            : lang == "powershell" ? "pwsh -NoProfile -File Start.ps1" : "goo dev"
        let prov = Provenance(root)
        let vers = J2("goo", goo,
            "compilerVersion", Dc(prov["compilerVersion"]))
        if lang == "gsharp" {
            let sdk = RxM(proj, "<Project Sdk=\"Gsharp.NET.Sdk/([^\";]+)")
            let ver = sdk.Success ? sdk.Groups[1].Value : S(prov, "compilerVersion")
            Req(ver != Unavail, "The starter requires Gsharp.NET.Sdk in global.json")
            proj = RxR(proj, "Sdk=\"Gsharp\\.NET\\.Sdk(?=[;\"])", "Sdk=\"Gsharp.NET.Sdk/$ver")
            vers["gsharpSdk"] = ver
        }
        files[pf] = proj.Replace(
            "<TargetFramework>net10.0</TargetFramework>", "<TargetFramework>$tfm</TargetFramework>")
        prov["sourceFiles"] = srcFiles
        let gen = JO()
        for f in files { gen[f.Key] = Hash(B8(Str(f.Value))) }
        prov["generatedFiles"] = gen
        return JsonObject(){
            ["source"] = root, ["language"] = lang, ["provenance"] = prov, ["versions"] = vers,
            ["files"] = files, ["lint"] = Unavail, ["build"] = build, ["run"] = run
        }
    }

    func MkUnit(
        path string, h string, id string, hd string, par string, st int32, end int32,
        text string, idx string, nSrc string, ident string, own string, sym string
    ) SearchUnit {
        let ws = Words(idx).GroupBy(x -> x).ToDictionary(x -> x.Key, x -> x.Count())
        return SearchUnit(path, h, id, hd, par, st, end, text, idx, ws, HashSet[string](Words(nSrc)),
            ident, Stem(CaseFold(ident)), DefParts(sym), CaseFold(own), CaseFold(sym), ws.Values.Sum())
    }

    func Units(path string, fn string)[]SearchUnit {
        let bundled = fn.StartsWith(BundlePrefix, Ord)
        let fi = bundled ? nil : FileInfo(fn)
        let (mod, len) = bundled ? (0L, int64(BundledFiles[fn[BundlePrefix.Length ..]].Length))
            : (fi!!.LastWriteTimeUtc.Ticks, fi!!.Length)
        let asm = AsmFor(path, fn)
        let afi = asm != "" && Ex(asm) ? FileInfo(asm) : nil
        let (aMod, aLen) = (afi?.LastWriteTimeUtc.Ticks ?? 0L, afi?.Length ?? 0L)
        if Index.TryGetValue(fn, out var c) && c.Mod == mod && c.Len == len &&
            c.AsmMod == aMod && c.AsmLen == aLen { return c.Units }
        let b = DocBytes(fn)
        let (digest, res) = (Hash(b), List[SearchUnit]())
        if path.EndsWith(".xml", Ord) {
            let decls = Declarations(asm)
            let xml = XDocument.Parse(Utf8(b), LoadOptions.SetLineInfo | LoadOptions.PreserveWhitespace)
            for m in xml.Descendants("member") {
                let name = m.Attribute("name")?.Value ?? ""
                if decls.Count > 0 && !decls.ContainsKey(name) && name.StartsWith("P:", Ord) { continue }
                let parts = name[2 ..].Split('(')[0].Split('.')
                let mn = RxR(Jn(".", parts.TakeLast(name.StartsWith("T:") ? 1 : 2)), "`+[0-9]+", "")
                let decl = decls.TryGetValue(name, out var s) ? s : "Declaration unavailable"
                let sb = StringBuilder("$mn\n\n$decl\n\n${XmlText(m.Element("summary"))}")
                for ch in m.Elements().Where(x -> x.Name.LocalName != "summary") {
                    let p = ch.Attribute("name")?.Value ?? ch.Attribute("cref")?.Value ?? ""
                    sb.Append("\n\n${ch.Name.LocalName}${p == "" ? "" : " $p"}: ${XmlText(ch)}")
                }
                let (text, start) = (sb.ToString(), IXmlLineInfo(m).LineNumber)
                let own = name.StartsWith("T:") ? "" : Jn(".", parts[.. ^1])
                res.Add(MkUnit(path, digest, name, mn, "", start,
                    start + Lines(m.ToString(SaveOptions.DisableFormatting)).Length - 1,
                    text, text, mn, mn.Split('.').Last(), own, mn))
            }
        } else {
            let (ls, starts) = (Lines(Utf8(b)), List[int32](){0})
            var fence = ""
            for i in 0 ... ls.Length {
                let tr = ls[i].TrimStart()
                if tr.StartsWith("```") || tr.StartsWith("~~~") {
                    let mk = tr[.. 3]
                    fence = fence == mk ? "" : fence == "" ? mk : fence
                }
                if fence == "" && i > 0 && Rx(ls[i], "^#{1,6} ") { starts.Add(i) }
            }
            starts.Add(ls.Length)
            let hdDepth = (idx int32) -> idx < ls.Length ? RxM(ls[idx], "^#{1,6}(?= )").Length : 0
            var parent = ""
            for i in 0 ... (starts.Count - 1) {
                let (st, depth) = (starts[i], hdDepth(starts[i]))
                var end = depth == 1 ? ls.Length : starts[i + 1]
                if depth >= 2 {
                    for nx in (i + 1) ... (starts.Count - 1) {
                        if hdDepth(starts[nx]) <= depth { break }
                        end = starts[nx + 1]
                    }
                }
                let hd = st < ls.Length ? ls[st] : ""
                if hd.StartsWith("## ") {
                    parent = hd
                    if hd.StartsWith("## `") {
                        let sum = ls[(st + 1) .. Math.Max(st + 1, starts[i + 1])]
                            .FirstOrDefault(x -> x.Trim() != "" &&
                                ![]string{"```", "Source:", "Sources:", "- ["}.Any(x.StartsWith)) ?? ""
                        if sum != "" { parent += "\n$sum" }
                    }
                }
                let ctx = hd.StartsWith("###") ? parent : ""
                let (text, own) = (Jn("\n", ls[st .. end]), Jn("\n", ls[st .. starts[i + 1]]))
                let dot = ctx.IndexOf(". ")
                let idx = (dot >= 0 ? ctx[.. (dot + 1)] : ctx) + "\n" + own
                let mn = RxM(hd, "^#{2,6} `([^`(]+)").Groups[1].Value.Split('<')[0]
                let owner = RxM(ctx, "^## `([^`< :(]+)").Groups[1].Value
                let sym = mn == "" ? "" : hd.StartsWith("###") && owner != "" ? "$owner.$mn" : mn
                res.Add(MkUnit(path, digest, "${digest[.. 12]}:${st + 1}", hd, ctx, st + 1, end,
                    text, idx, "${ctx.Split('\n')[0]}\n$hd", mn, owner, sym))
            }
        }
        let units = res.ToArray()
        Index[fn] = IndexedDoc(mod, len, aMod, aLen, units, afi != nil ? Hash(RdB(asm)) : "")
        return units
    }

    func Search(a JsonObject) JsonObject {
        let q = S(a, "query")
        let qWords = HashSet[string](Words(q))
        let terms = qWords.Where(x -> !StopWords.Contains(x)).ToList()
        let lim = I(a, "limit")
        Req(terms.Count > 0 && q.Length <= 256 && lim >= 1 && lim <= 20,
            "Supply a query of 1-256 characters and a limit of 1-20")
        let qn = CaseFold(RxR(q.Trim(), "[\\[(<].*$", ""))
        let symQ = Rx(qn, SymRx) ? qn : ""
        let (root, pkgs) = (Source(S(a, "repository")), PackageDocs(S(a, "project")))
        let docs = Documents(root)
        let units = docs.Where(x -> x.EndsWith(".md") || x.EndsWith(".xml"))
            .SelectMany(rel -> Units(rel, Document(root, rel, docs)))
            .Concat(pkgs.SelectMany(kv -> Units(kv.Key, kv.Value))).ToList()
        let freqs = terms.ToDictionary(t -> t, t -> units.Count(x -> x.Words.ContainsKey(t)))
        let avg = units.Count > 0 ? Math.Max(1.0, units.Average(x -> double(x.WordTotal))) : 1.0
        let ranked = units.Select(u -> {
            var (sc, m) = (0.0, 0)
            for t in terms {
                if !u.Words.TryGetValue(t, out var cnt) { continue }
                m++
                let idf = Math.Log(1 + (units.Count - freqs[t] + 0.5) / (freqs[t] + 0.5))
                sc += idf * cnt * 2.2 / (cnt + 1.2 * (0.5 + 0.5 * u.WordTotal / avg))
                if u.Names.Contains(t) { sc += idf * 0.4 }
                if u.Name == t { sc += idf * 2 }
            }
            sc *= Math.Pow(double(m) / terms.Count, 2)
            if terms.Count >= 2 && u.Heading.StartsWith("#") && !u.Heading.Contains('`') { sc *= 2 }
            let defs = symQ != "" && u.Sym != "" && (u.Sym == symQ ||
                (u.Sym.Length > symQ.Length && u.Sym.EndsWith(".$symQ", Ord)) ||
                (symQ.Length > u.Sym.Length && symQ.EndsWith(".${u.Sym}", Ord)))
            var named = !defs && u.DefNames.Length > 1 && u.DefNames.All(qWords.Contains)
            if named {
                let nt = u.DefNames.Count(p -> !StopWords.Contains(p))
                let cmp = u.Ident.Contains('_') || Rx(u.Ident, CamelRx)
                named = u.Owner == "" ? nt == terms.Count
                    : nt * 3 >= terms.Count * 2 || (qWords.Contains(u.Name) && cmp)
            }
            if named { sc *= 2 }
            return (U: u, Score: sc, Defs: defs, Named: named)
        }).Where(x -> x.Score > 0).OrderByDescending(x -> x.Defs).ThenByDescending(x -> x.Score)
            .ThenBy(x -> x.U.Path, OrdCmp).ThenBy(x -> x.U.Start).ToArray()
        if ranked.Length > 1 && !ranked[0].Defs && !ranked[0].Named &&
            ranked[0].U.Ident != "" && ranked[0].U.Owner != "" && !terms.Contains(ranked[0].U.Name) {
            let f = ranked[0].U
            let own = Array.FindIndex(ranked, x -> x.U.Path == f.Path && x.U.Owner == f.Owner &&
                terms.Contains(x.U.Name) && Rx(f.Text,
                    "(?<![\\p{L}\\p{N}_])" + Regex.Escape(x.U.Ident) + "(?![\\p{L}\\p{N}_])"))
            if own > 0 {
                let sel = ranked[own]
                Array.Copy(ranked, 0, ranked, 1, own)
                ranked[0] = sel
            }
        }
        let results = JA()
        for item in ranked.Take(int32(lim)) {
            let u = item.U
            results.Add(JsonObject(){
                ["path"] = u.Path, ["section"] = u.Heading, ["section_id"] = u.Id, ["line"] = u.Start,
                ["excerpt"] = Excerpt(u, terms, results.Count == 0 ? 600 : results.Count < 3 ? 360 : 96)
            })
        }
        return JsonObject(){
            ["mode"] = ranked.Length == 0 ? "none" : "ranked",
            ["total"] = ranked.Length, ["packages"] = PkgStatus(pkgs), ["results"] = results
        }
    }

    func Excerpt(u SearchUnit, terms List[string], cap int32) string {
        let (text, w, pos) = (u.IdxText, cap - 8, List[(S int32, E int32, T int32)]())
        for tok in Regex.Matches(text, TokRx) {
            for wd in Words(tok.Value).Distinct() {
                let t = terms.IndexOf(wd)
                if t >= 0 { pos.Add((tok.Index, tok.Index + tok.Length, t)) }
            }
        }
        var (start, best, lo, hi, cov, hits) = (0, -1, 0, 0, 0, 0)
        let cnt = [terms.Count]int32
        for p in pos {
            var c = Math.Max(0, p.S - w / 4)
            if c > 0 && !char.IsWhiteSpace(text[c - 1]) {
                while c < p.S && !char.IsWhiteSpace(text[c]) { c++ }
            }
            while hi < pos.Count && pos[hi].E <= c + w {
                if cnt[pos[hi].T]++ == 0 { cov++ }
                hits++
                hi++
            }
            while lo < hi && pos[lo].S < c {
                if --cnt[pos[lo].T] == 0 { cov-- }
                hits--
                lo++
            }
            let sc = cov * 100 + Math.Min(hits, 20)
            if sc > best {
                best = sc
                start = c
            }
        }
        if start > 0 && char.IsLowSurrogate(text[start]) { start-- }
        var end = Math.Min(text.Length, start + w)
        if end < text.Length && end > start && char.IsHighSurrogate(text[end - 1]) { end-- }
        return (start > 0 ? "... " : "") + RxR(text.Substring(start, end - start), "\\s+", " ").Trim() +
            (end < text.Length ? " ..." : "")
    }

    shared {
        const Ord StringComparison = StringComparison.Ordinal
        const OrdI StringComparison = StringComparison.OrdinalIgnoreCase
        const Bundle string = "bundle"
        const BldFlags string = " -c Release --nologo -warnaserror"
        const BundlePrefix string = "Goo.PluginMcp.Bundle."
        const TmplRoot string = "templates/Goo.Templates/content/"
        // Template projects name the Goo version as an MSBuild property that only this repository defines.
        const VerTok string = "$$(GooReleaseVersion)"
        const Unavail string = "unavailable"
        const Hs string = "handshake"
        const CapsK string = "capabilities"
        const RtOv string = "runtime-overrides"
        const RtOvD string = "runtime-overrides.describe"
        const GDev string = "goo.devtools/1"
        const Ep string = "The endpoint "
        const GEp string = "The Goo endpoint "
        const KS JsonValueKind = JsonValueKind.String
        const KT JsonValueKind = JsonValueKind.True
        const KF JsonValueKind = JsonValueKind.False
        const KN JsonValueKind = JsonValueKind.Number
        const KNull JsonValueKind = JsonValueKind.Null
        const TokRx string = "[\\p{L}\\p{N}_]+(?:\\+\\+|#)?"
        const CamelRx string = "[\\p{Ll}0-9]\\p{Lu}|\\p{Lu}\\p{Lu}\\p{Ll}"
        const SymRx string = "^[\\p{L}_][\\p{L}\\p{N}_]*(?:\\.[\\p{L}_][\\p{L}\\p{N}_]*)*$"
        const RetryMsg string = "The action may already have applied. " +
            "Inspect state before another action and do not automatically retry it."
        const DefCompact string = "target,id,role,name,key,text,textLength," +
            "textTruncated,value,state,actionable,actionStatus,actionPoint"
        const AllCompact string = "target,id,parentId,kind,role,name,key,text,textLength," +
            "textTruncated,value,state,visible,clipped,clipApproximate,actionable,actionStatus," +
            "actionPoint,accessibilityId,selectionStart,selectionLength,caret,layerReasons"
        let OrdCmp StringComparer = StringComparer.Ordinal
        let PngMagic[]byte = []byte{137, 80, 78, 71, 13, 10, 26, 10}
        let Pkgs[]string = Split("Goo.Widgets Goo.Themes Goo.Animations")
        let BundledFiles Dictionary[string, []byte] = LoadBundledFiles()
        let BundleHash string = HashEntries(BundledFiles.Keys.Order(OrdCmp).Select(k -> (k, BundledFiles[k])))
        let CaseMap Dictionary[int32, string] =
            JsonSerializer.Deserialize[Dictionary[int32, string]](Res("CaseFold.json")!!)
        let StopWords HashSet[string] = HashSet[string](Words(
            "a across an and are as at be by can do does for from get how i in into is it its " +
            "my of on only or should than that the their them then this through to using when " +
            "which while with without"))
        let ReqJsonOpts JsonSerializerOptions = JsonSerializerOptions(){
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
        }
        let Resource JsonElement = LoadResource()
        let ToolDefinitions List[Tool] =
            JsonSerializer.Deserialize[List[Tool]](Resource.GetProperty("tools"))

        func LoadResource() JsonElement {
            using let s = Res("Tools.json")!!
            using let doc = JsonDocument.Parse(s)
            return doc.RootElement.Clone()
        }

        func Res(n string) Stream? ->
            Assembly.GetExecutingAssembly().GetManifestResourceStream("Goo.PluginMcp.$n")
        func Env(n string) string? -> Environment.GetEnvironmentVariable(n)
        func Uid() string -> Guid.NewGuid().ToString("N")
        func EntryVersion() string -> (Assembly.GetEntryAssembly() ?? Assembly.GetExecutingAssembly())
            .GetCustomAttribute[AssemblyInformationalVersionAttribute]()?.InformationalVersion
            .Split('+')[0] ?? "0.0.0"

        func Join(a string, b string) string -> Path.Combine(a, b)
        func ParseFile(p string) JsonNode -> JsonNode.Parse(File.ReadAllText(p))!!
        func ParseObj(s string) JsonObject -> JsonNode.Parse(s)!!.AsObject()
        func JO() JsonObject -> JsonObject()
        func JA() JsonArray -> JsonArray()
        func Js(n JsonNode) string -> n.ToJsonString()
        func Dc(n JsonNode?) JsonNode? -> n?.DeepClone()
        func Str(n JsonNode) string -> n.GetValue[string]()
        func Obj(n JsonNode, k string) JsonObject -> n[k]!!.AsObject()
        func Put(d JsonObject, src JsonObject) JsonObject {
            for kv in src { d[kv.Key] = Dc(kv.Value) }
            return d
        }
        func J(k string, v JsonNode?) JsonObject -> JsonObject(){[k] = v}
        func J2(k1 string, v1 JsonNode?, k2 string, v2 JsonNode?) JsonObject ->
            JsonObject(){[k1] = v1, [k2] = v2}
        func J3(k1 string, v1 JsonNode?, k2 string, v2 JsonNode?, k3 string, v3 JsonNode?) JsonObject ->
            JsonObject(){[k1] = v1, [k2] = v2, [k3] = v3}
        func Arg(m string) Exception -> ArgumentException(m)
        func Blank(s string?) bool -> string.IsNullOrWhiteSpace(s)
        func Eq(a string, b string) bool -> string.Equals(a, b, Ord)
        func EqI(a string, b string) bool -> string.Equals(a, b, OrdI)
        func Rx(s string, p string) bool -> Regex.IsMatch(s, p)
        func RxM(s string, p string) Match -> Regex.Match(s, p)
        func RxR(s string, p string, r string) string -> Regex.Replace(s, p, r)
        func Split(s string)[]string -> s.Split(' ')
        func Ex(p string) bool -> File.Exists(p)
        func DirEx(p string) bool -> Directory.Exists(p)
        func RdB(p string)[]byte -> File.ReadAllBytes(p)
        func B8(s string)[]byte -> Encoding.UTF8.GetBytes(s)
        func Utf8(b[]byte) string -> Encoding.UTF8.GetString(b)
        func Fn(p string) string -> Path.GetFileName(p)
        func NoExt(p string) string -> Path.GetFileNameWithoutExtension(p)
        func ChExt(p string, e string) string -> Path.ChangeExtension(p, e)
        func DirOf(p string) string -> Path.GetDirectoryName(p)!!
        func RelN(r string, p string) string -> Path.GetRelativePath(r, p).Replace('\\', '/')
        func Jn(s string, xs IEnumerable[string]) string -> string.Join(s, xs)
        func UserHome() string -> Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
        func Hash(b[]byte) string -> Convert.ToHexStringLower(SHA256.HashData(b))
        func ResObj(sec string, n string) JsonObject ->
            JsonSerializer.Deserialize[JsonObject](Resource.GetProperty(sec).GetProperty(n))
        func Template(n string) JsonObject -> ResObj("defaults", n)
        func Fixture(n string) JsonObject -> ResObj("verification", n)
        func Req(ok bool, msg string) { if !ok { throw Arg(msg) } }
        func S(n JsonNode?, k string, fb string = "") string -> n?[k]?.GetValue[string]() ?? fb
        func D(n JsonNode?, k string) double -> n?[k]?.GetValue[double]() ?? 0
        func B(n JsonNode?, k string) bool -> n?[k] is JsonValue v && v.TryGetValue[bool](out var b) && b

        func I(n JsonNode?, k string, fb int64 = 0) int64 {
            let v = n?[k]
            if v == nil { return fb }
            return v.AsValue().TryGetValue[int64](out var num) ? num : int64(v.GetValue[int32]())
        }

        func Strings(vs IEnumerable[string]) JsonArray ->
            JsonArray(vs.Select(v -> JsonNode?(v)).ToArray())

        func StrArr(n JsonNode)[]string -> n.AsArray().Select(x -> Str(x!!)).ToArray()
        func CopyProps(dst JsonObject, src JsonObject, keys[]string) {
            for k in keys { if src[k] != nil { dst[k] = Dc(src[k]) } }
        }

        func Truthy(v JsonNode?) bool -> v == nil ? false : switch v.GetValueKind() {
            case KT: true
            case KN: v.GetValue[double]() != 0
            case KS: Str(v) != ""
            case JsonValueKind.Array: v.AsArray().Count != 0
            case JsonValueKind.Object: v.AsObject().Count != 0
            default: false
        }

        func ErrText(d JsonObject, n string, fb string) string -> S(d, n) == "" ? fb : S(d, n)

        func Execute(cmd IEnumerable[string], timeout double) ProcessResult {
            let ps = cmd.ToArray()
            let psi = ProcessStartInfo(ps[0]){
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                UseShellExecute = false
            }
            for p in ps[1 ..] { psi.ArgumentList.Add(p) }
            using let proc = Process.Start(psi)!!
            // An inherited MCP input pipe blocks git on Windows while the server reads it.
            proc.StandardInput.Close()
            let (o, e) = (proc.StandardOutput.ReadToEndAsync(), proc.StandardError.ReadToEndAsync())
            if !proc.WaitForExit(int32(Math.Max(1, timeout * 1000))) {
                proc.Kill(entireProcessTree: true)
                proc.WaitForExit()
                throw TimeoutException()
            }
            return ProcessResult(proc.ExitCode, o.GetAwaiter().GetResult(), e.GetAwaiter().GetResult())
        }

        func TargetArgs(a JsonObject) List[string] {
            let res = List[string]()
            for n in Split("pid project pipe app window wait") {
                let v = a[n]
                if v != nil && !(v.GetValueKind() == KS && S(a, n) == "") {
                    res.Add("--$n=${v.GetValueKind() == KS ? Str(v) : Js(v)}")
                }
            }
            if B(a, "latest") { res.Add("--latest") }
            return res
        }

        func StringList(v JsonNode?) bool ->
            v is JsonArray && v.AsArray().All(x -> x != nil && x.GetValueKind() == KS)
        func Has(v JsonNode?, item string) bool ->
            v is JsonArray && v.AsArray().Any(x -> x != nil && x.GetValueKind() == KS && Str(x) == item)

        func RuntimeStatus(hello JsonObject) JsonObject {
            let st = Template("runtime")
            CopyProps(st, hello, Split("runtimeVersion protocol inspectMode"))
            if hello["version"] != nil { st["protocolVersion"] = Dc(hello["version"]) }
            if StringList(hello[CapsK]) {
                st[CapsK] = Dc(hello[CapsK])
                st["inputPermission"] = Has(hello[CapsK], "input") ? "enabled" : "disabled"
            }
            CopyProps(Obj(st, "identity"), hello, Split("pid windowId sessionId"))
            return st
        }

        func RequestJson(payload JsonObject) string {
            let json = payload.ToJsonString(ReqJsonOpts)
            let sb = StringBuilder(json.Length)
            for ch in json {
                if ch >= '\u007f' { sb.Append("\\u${int32(ch):x4}") } else { sb.Append(ch) }
            }
            return sb.ToString()
        }

        func MutationTarget(a JsonObject) (JsonObject, List[string]) {
            Req((a["target"] == nil) != (a["node_id"] == nil), "Provide exactly one of target or node_id")
            if a["target"] != nil {
                let t = S(a, "target")
                Req(t.Length > 0 && t.Length <= 128, "target must contain 1-128 characters")
                return (J("target", t), List[string](){"target.handles"})
            }
            Req(I(a, "node_id") > 0, "node_id must be positive")
            return (J("nodeId", I(a, "node_id")), List[string]())
        }

        func NodeValue(n JsonObject) string ->
            S(n, "accessibilityValue") != "" ? S(n, "accessibilityValue") : S(n, "text")

        func StateTokens(n JsonObject) List[string] {
            let res = List[string]()
            for k in Split("hovered pressed focused disabled visible clipped actionable") {
                if B(n, k) { res.Add(k) }
            }
            if B(n, "accessibilityHidden") { res.Add("hidden") }
            let st = S(n, "actionStatus")
            if st != "" && !res.Contains(st) { res.Add(st) }
            return res
        }

        func Matches(n JsonObject, a JsonObject) bool {
            let exact = S(a, "match") == "exact"
            let cmp = (act string, exp string) -> exact ? act == exp : act.Contains(exp, Ord)
            for (k, prop) in [](string, string){
                ("role", "accessibilityRole"), ("name", "accessibilityName"), ("key", "key")
            } {
                let exp = CaseFold(S(a, k))
                if exp != "" && !cmp(CaseFold(S(n, prop)), exp) { return false }
            }
            let st = CaseFold(S(a, "state"))
            if st != "" && !StateTokens(n).Any(x -> CaseFold(x) == st) { return false }
            const tail = "from truncated text; narrow the subtree or inspect application state another way"
            for k in []string{"text", "value"} {
                if a[k] == nil { continue }
                let (exp, act, tr) = (CaseFold(S(a, k)),
                    CaseFold(k == "value" ? NodeValue(n) : S(n, "text")), B(n, "textTruncated"))
                Req(!(exact && tr), "Cannot prove exact $k equality $tail")
                let ok = cmp(act, exp)
                Req(ok || !tr, "Cannot prove $k absence $tail")
                if !ok { return false }
            }
            return true
        }

        func CurrentRid() string {
            let arm = RuntimeInformation.OSArchitecture == Architecture.Arm64
            if OperatingSystem.IsWindows() { return arm ? "win-arm64" : "win-x64" }
            if OperatingSystem.IsMacOS() { return "osx-arm64" }
            return arm ? "linux-arm64" : "linux-x64"
        }

        func LoadBundledFiles() Dictionary[string, []byte] {
            let (asm, files) = (Assembly.GetExecutingAssembly(), Dictionary[string, []byte](OrdCmp))
            for n in asm.GetManifestResourceNames().Where(x -> x.StartsWith(BundlePrefix, Ord)) {
                using let s = asm.GetManifestResourceStream(n)!!
                using let ms = MemoryStream()
                s.CopyTo(ms)
                files[n[BundlePrefix.Length ..]] = n.EndsWith("proj", Ord)
                    ? B8(Utf8(ms.ToArray()).Replace(VerTok, EntryVersion())) : ms.ToArray()
            }
            return files
        }

        func HashEntries(entries IEnumerable[(string, []byte)]) string {
            using let h = IncrementalHash.CreateHash(HashAlgorithmName.SHA256)
            for (k, d) in entries {
                h.AppendData(B8(k))
                h.AppendData(d)
            }
            return Convert.ToHexStringLower(h.GetHashAndReset())
        }

        func Lines(text string)[]string {
            if text == "" { return []string{} }
            var ls = Regex.Split(text, "\\r\\n|[\\n\\r\\v\\f\\x1c-\\x1e\\x85\\u2028\\u2029]")
            if ls.Last() == "" { Array.Resize(ref ls, ls.Length - 1) }
            return ls
        }

        func Resolve(path string) string {
            let home = UserHome()
            let exp = path == "~" ? home : path.StartsWith("~/") ? Join(home, path[2 ..]) : path
            let full = Path.GetFullPath(exp)
            var cur = Path.GetPathRoot(full)!!
            for part in full[cur.Length ..].Split(Path.DirectorySeparatorChar) {
                cur = Join(cur, part)
                let fi FileSystemInfo = DirEx(cur) ? DirectoryInfo(cur) : FileInfo(cur)
                if fi.LinkTarget != nil { cur = fi.ResolveLinkTarget(true)!!.FullName }
            }
            return Path.TrimEndingDirectorySeparator(cur)
        }

        func CaseFold(v string) string {
            if v.All(x -> x <= '\u007f') { return v.ToLowerInvariant() }
            let sb = StringBuilder(v.Length)
            var off = 0
            for r in v.EnumerateRunes() {
                if CaseMap.TryGetValue(r.Value, out var f) { sb.Append(f) }
                else { sb.Append(v, off, r.Utf16SequenceLength) }
                off += r.Utf16SequenceLength
            }
            return sb.ToString()
        }

        func DefParts(name string)[]string {
            if name == "" { return Array.Empty[string]() }
            let segs = name.Split('.')
            let ps = Words(segs[^1], false).Distinct().ToArray()
            return ps.Length == 1 && segs.Length > 1
                ? Words(segs[^2], false).Concat(ps).Distinct().ToArray() : ps
        }

        func Words(val string, idents bool = true) IEnumerable[string] {
            let sp = RxR(val, "(?<=[\\p{Ll}0-9])(?=\\p{Lu})|(?<=\\p{Lu})(?=\\p{Lu}\\p{Ll})", " ")
            let ws = Regex.Matches(CaseFold(sp.Replace('_', ' ')), TokRx).Select(x -> Stem(x.Value))
            return !idents ? ws : ws.Concat(Regex.Matches(val, TokRx)
                .Where(x -> x.Value.Contains('_') || Rx(x.Value, CamelRx))
                .Select(x -> Stem(CaseFold(x.Value))))
        }

        func Stem(term string) string {
            var r = term
            if r.EndsWith("ies") && r.Length > 4 { r = r[.. ^3] + "y" }
            else if r.EndsWith("s") && !r.EndsWith("ss") && r.Length > 3 { r = r[.. ^1] }
            if r.EndsWith("ied") && r.Length > 4 { r = r[.. ^3] + "y" }
            else if r.EndsWith("ing") && r.Length > 5 { r = r[.. ^3] }
            else if r.EndsWith("ed") && r.Length > 5 { r = r[.. ^2] }
            let s = r.EndsWith("e") && r.Length > 4 ? r[.. ^1] : r
            return switch s {
                case "component": "cell"
                case "refresh": "rebuild"
                case "typefac": "font"
                case "screenshot": "captur"
                default: s
            }
        }

        func XmlText(el XElement?) string {
            if el == nil { return "" }
            let copy = XElement(el)
            let tags = Split("see seealso paramref typeparamref")
            for r in copy.Descendants().Where(x -> tags.Contains(x.Name.LocalName)).ToArray() {
                r.ReplaceWith(XText(r.Attribute("cref")?.Value ?? r.Attribute("name")?.Value ?? r.Value))
            }
            return RxR(copy.Value, "\\s+", " ").Trim()
        }

        func IsBrowsableNever(r MetadataReader, attrs CustomAttributeHandleCollection) bool {
            for h in attrs {
                let a = r.GetCustomAttribute(h)
                if a.Constructor.Kind != HandleKind.MemberReference { continue }
                let mr = r.GetMemberReference(MemberReferenceHandle(a.Constructor))
                if mr.Parent.Kind != HandleKind.TypeReference { continue }
                let tr = r.GetTypeReference(TypeReferenceHandle(mr.Parent))
                var br = r.GetBlobReader(a.Value)
                if r.GetString(tr.Name) == "EditorBrowsableAttribute" &&
                    r.GetString(tr.Namespace) == "System.ComponentModel" &&
                    br.Length >= 6 && br.ReadUInt16() == uint16(1) && br.ReadInt32() == 1 { return true }
            }
            return false
        }

        func StaticPfx(r MetadataReader, h MethodDefinitionHandle) string ->
            !h.IsNil && (r.GetMethodDefinition(h).Attributes & MethodAttributes.Static) != 0 ? "shared " : ""

        func Declarations(assembly string) Dictionary[string, string] {
            let res = Dictionary[string, string](OrdCmp)
            if assembly == "" || !Ex(assembly) { return res }
            using let s = File.OpenRead(assembly)
            using let pe = PEReader(s)
            let r = pe.GetMetadataReader()
            let (ids, disp) = (DeclTypes(), DeclTypes(true))
            let gs = (h StringHandle) -> r.GetString(h)
            let gArgs = (gp GenericParameterHandleCollection) ->
                gp.Select(x -> gs(r.GetGenericParameter(x).Name)).ToArray()
            let fGen = (ga[]string) -> ga.Length == 0 ? "" : "[${Jn(", ", ga)}]"
            let fSig = (pt ImmutableArray[string]) -> pt.Length == 0 ? "" : "(${Jn(",", pt)})"
            for h in r.TypeDefinitions {
                let (t, name) = (r.GetTypeDefinition(h), ids.GetTypeFromDefinition(r, h, 0))
                let tArgs = gArgs(t.GetGenericParameters())
                let ctx object = DeclCtx(tArgs, Array.Empty[string]())
                res["T:$name"] = "type ${disp.GetTypeFromDefinition(r, h, 0)}${fGen(tArgs)}"
                for fh in t.GetFields() {
                    let f = r.GetFieldDefinition(fh)
                    let fn = gs(f.Name)
                    let p = (f.Attributes & FieldAttributes.Static) != 0 ? "shared " : ""
                    res["F:$name.$fn"] = "$p$fn ${f.DecodeSignature(disp, ctx)}"
                }
                for ph in t.GetProperties() {
                    let prop = r.GetPropertyDefinition(ph)
                    if IsBrowsableNever(r, prop.GetCustomAttributes()) { continue }
                    let (sig, decl, acc) = (
                        prop.DecodeSignature(ids, ctx), prop.DecodeSignature(disp, ctx), prop.GetAccessors())
                    let (p, pn) = (StaticPfx(r, acc.Getter.IsNil ? acc.Setter : acc.Getter), gs(prop.Name))
                    let setOk = !acc.Setter.IsNil &&
                        ((r.GetMethodDefinition(acc.Setter).Attributes & MethodAttributes.MemberAccessMask)
                        is MethodAttributes.Public or MethodAttributes.Family or MethodAttributes.FamORAssem)
                    res["P:$name.$pn${fSig(sig.ParameterTypes)}"] =
                        "$p$pn ${decl.ReturnType}" + (setOk ? " (get, set)" : " (get-only)")
                }
                for eh in t.GetEvents() {
                    let ev = r.GetEventDefinition(eh)
                    let acc = ev.GetAccessors()
                    let p = StaticPfx(r, acc.Adder.IsNil ? acc.Remover : acc.Adder)
                    let et = switch ev.Type.Kind {
                        case HandleKind.TypeDefinition: disp.GetTypeFromDefinition(r, TypeDefinitionHandle(ev.Type), 0)
                        case HandleKind.TypeReference: disp.GetTypeFromReference(r, TypeReferenceHandle(ev.Type), 0)
                        case HandleKind.TypeSpecification:
                            disp.GetTypeFromSpecification(r, ctx, TypeSpecificationHandle(ev.Type), 0)
                        default: ""
                    }
                    let en = gs(ev.Name)
                    res["E:$name.$en"] = "${p}event $en" + (et == "" ? "" : " $et")
                }
                for mh in t.GetMethods() {
                    let m = r.GetMethodDefinition(mh)
                    let mArgs = gArgs(m.GetGenericParameters())
                    let mCtx object = DeclCtx(tArgs, mArgs)
                    let (sig, decl, mn) = (m.DecodeSignature(ids, mCtx), m.DecodeSignature(disp, mCtx), gs(m.Name))
                    let ps = m.GetParameters().Select(x -> r.GetParameter(x)).Where(x -> x.SequenceNumber > 0)
                        .ToDictionary(x -> int32(x.SequenceNumber) - 1, x -> x)
                    let key = "M:$name.${mn.Replace('.', '#')}${mArgs.Length == 0 ? "" : "``${mArgs.Length}"}" +
                        "${fSig(sig.ParameterTypes)}${mn is "op_Implicit" or "op_Explicit" ? "~${sig.ReturnType}" : ""}"
                    let args = decl.ParameterTypes.Select((v, i) -> {
                        let ok = ps.TryGetValue(i, out var pm)
                        let o = ok && (pm.Attributes & ParameterAttributes.Out) != 0
                        return "${o ? "out " : v.EndsWith("@") ? "ref " : ""}${ok ? gs(pm.Name) : "arg$i"} ${v.TrimEnd('@')}"
                    })
                    let ctor = mn is ".ctor" or ".cctor"
                    let dn = ctor ? gs(t.Name).Split('`')[0] : mn
                    res[key] = "${StaticPfx(r, mh)}$dn${fGen(mArgs)}(${Jn(", ", args)})" +
                        (ctor || decl.ReturnType == "" ? "" : " ${decl.ReturnType}")
                }
            }
            return res
        }
    }
}

open class GooFailure : Exception {
    let Detail JsonObject
    init(detail JsonObject) : base(detail.ToJsonString()) { Detail = detail }
}

class GooTimeout : GooFailure {
    init(detail JsonObject) : base(detail) { }
}
