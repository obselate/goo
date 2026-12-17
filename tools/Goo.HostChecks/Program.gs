import Microsoft.Win32
import System
import System.Collections.Generic
import System.Diagnostics
import System.Formats.Tar
import System.IO
import System.Linq
import System.Net.Http
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Text.Json.Nodes
import System.Text.RegularExpressions
import System.Threading
import System.Threading.Tasks
import System.Xml.Linq

internal class HostChecks {
    data struct CmdResult(Code int32, Output string, Error string) : IEquatable[CmdResult] { }

    class LoggedProc : IDisposable {
        let Process Process
        let so StreamWriter
        let se StreamWriter
        let rds[]Task

        init(cmd[]string, outP string, errP string? = nil, env Dictionary[string, string?]? = nil) {
            so = StreamWriter(outP){AutoFlush = true}
            se = errP == nil ? so : StreamWriter(errP){AutoFlush = true}
            try { Process = Start(cmd, env) }
            catch {
                so.Dispose()
                if se != so { se.Dispose() }
                rethrow
            }
            rds = []Task{Copy(Process.StandardOutput, so), Copy(Process.StandardError, se)}
        }

        func Wait(sec int32) {
            Req(Process.WaitForExit(sec * 1000), "process timed out")
            Task.WaitAll(rds)
        }

        public func Dispose() {
            try {
                Stop(Process)
                Task.WaitAll(rds)
            } finally {
                Process.Dispose()
                so.Dispose()
                if se != so { se.Dispose() }
            }
        }

        shared {
            async func Copy(r StreamReader, w StreamWriter) {
                while let l = await r.ReadLineAsync() { lock w { w.WriteLine(l) } }
            }
        }
    }

    class Child : IDisposable {
        let Process Process
        let o Task[string]
        let e Task[string]

        init(cmd[]string, dir string = "", env Dictionary[string, string?]? = nil) {
            Process = Start(cmd, env, dir: dir)
            o = Process.StandardOutput.ReadToEndAsync()
            e = Process.StandardError.ReadToEndAsync()
        }

        func Text() string -> o.GetAwaiter().GetResult() + e.GetAwaiter().GetResult()

        func Complete(sec int32) {
            Req(Process.WaitForExit(sec * 1000), "App host check timed out")
            Req(Process.ExitCode == 0, "App host check exited ${Process.ExitCode}:\n" + Text())
        }

        public func Dispose() {
            Stop(Process, 10)
            let t = Text()
            if Process.ExitCode != 0 && t.Length > 0 { Err(t) }
            Process.Dispose()
        }
    }

    class Host : IDisposable {
        let Prog string
        let OutDir string
        let Kids List[Child] = List[Child]()
        let Env Dictionary[string, string?] = Dictionary[string, string?]()

        init(prog string, root string) {
            Prog = Full(prog)
            OutDir = Full(root)
            Req(!Path.Exists(OutDir), "Output already exists: $OutDir")
            Mk(OutDir)
        }

        func Uid(p string) string -> p + Guid.NewGuid().ToString("N")
        func Touch(p string) { using let _ = File.Open(p, FileMode.OpenOrCreate) }
        func Case(n string) string -> Mk(P(OutDir, n))

        func Spawn(cmd[]string, dir string = "", env Dictionary[string, string?]? = nil) Child {
            let c = Child(cmd, dir, env)
            Kids.Add(c)
            return c
        }

        func Cmd(args ...string)[]string {
            Req(Ex(Prog), "Program does not exist: $Prog")
            let pfx = Path.GetExtension(Prog) == ".dll" ? []string{Exe("dotnet"), Prog} : []string{Prog}
            return pfx.Concat(args).ToArray()
        }

        func Launch(mode string, id string, d string, tag string = "", cwd string = "") Child {
            let a = tag != "" ? []string{mode, id, "--output=$d", tag} : []string{mode, id, "--output=$d"}
            return Spawn(Cmd(a), cwd == "" ? d : cwd, Env)
        }

        func WaitFile(
            dir string, name string, sec int32 = 25, kid Child? = nil, err string = "", iv int32 = 20
        ) string {
            let path = P(dir, name)
            Poll(sec, iv, () -> {
                Req(!Volatile.Read(in Cancelled), "Activation check cancelled")
                if err != "" && Ex(err) { throw Inv(Rd(err)) }
                if Ex(path) { return true }
                if kid != nil && kid.Process.HasExited {
                    kid.Complete(30)
                    throw Inv("Receiver exited before $name")
                }
                return false
            }, () -> throw TimeoutException(name))
            return path
        }

        func StopSes(ses string, sec int32 = 25, iv int32 = 20) {
            Touch(P(ses, "stop"))
            WaitFile(ses, "exited", sec, err: P(ses, "error"), iv: iv)
        }

        func Observed(dir string, idx int32, kind string, init_ bool, tgt string, sec int32 = 25) {
            let ls = RdL(WaitFile(dir, "$idx.event", sec, err: P(dir, "error")))
            Req(ls.SequenceEqual([]string{kind, init_ ? "initial" : "warm", tgt}),
                "Native activation changed: ${Csv(ls)}")
        }

        func Runtime() {
            let rt = Mk(P(OutDir, "r"))
            if !IsWin() {
                File.SetUnixFileMode(rt, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute)
            }
            Env["XDG_RUNTIME_DIR"] = rt
        }

        func Exe(name string) string {
            let f = IsWin() ? "$name.exe" : name
            for d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator) {
                let p = P(d, f)
                if Ex(p) { return Full(p) }
            }
            throw FileNotFoundException("Required executable: $name")
        }

        func Placement() -> Run(Cmd("placement", "native", "--output=$OutDir"), 120)

        func AppHost() {
            Runtime()
            const si = "single-instance: "
            let nid = () -> Uid("org.goo.tests.")
            let w10 = (d string, f string, c Child) -> WaitFile(d, f, kid: c, iv: 10)
            let done = (d string, cs ...Child) -> {
                Touch(P(d, "stop"))
                for c in cs { c.Complete(30) }
            }
            let (out, id) = (Case("forward"), nid())
            let (snd, rcv) = (Mk(P(out, "sender cwd")), Mk(P(out, "receiver cwd")))
            let pri = Launch("primary", id, out, cwd: rcv)
            w10(out, "primary.ready", pri)
            Launch("secondary", id, out, cwd: snd).Complete(30)
            w10(out, "closed.ready", pri)
            Launch("closed", id, out, cwd: snd).Complete(30)
            pri.Complete(30)
            Req(Ex(P(out, "passed")), "Activation checks did not finish")
            Out("${si}arguments, URI, documents, notification, UI thread and queue rejection passed")

            let (eOut, eId) = (Case("election"), nid())
            let (e1, e2) = (Launch("elect", eId, eOut, "one"), Launch("elect", eId, eOut, "two"))
            Touch(P(eOut, "start"))
            w10(eOut, "one.status", e1)
            w10(eOut, "two.status", e2)
            let st = []string{Rd(P(eOut, "one.status")), Rd(P(eOut, "two.status"))}.Order().ToArray()
            Req(st.SequenceEqual([]string{"Forwarded", "Primary"}), "Concurrent ownership changed: ${Csv(st)}")
            done(eOut, e1, e2)
            Out("${si}concurrent launches elected one primary")

            let (tOut, tId) = (Case("timeout"), nid())
            let stld = Launch("stall", tId, tOut)
            w10(tOut, "stall.ready", stld)
            Launch("timeout", tId, tOut).Complete(30)
            done(tOut, stld)
            Out("${si}missing endpoint timed out without another primary")

            let (rOut, rId) = (Case("restart"), nid())
            let first = Launch("hold", rId, rOut, "first")
            w10(rOut, "first.ready", first)
            Stop(first.Process, 10)
            let sec = Launch("hold", rId, rOut, "second")
            w10(rOut, "second.ready", sec)
            done(rOut, sec)
            Out("${si}exited owner and stale endpoint recovered")

            if IsLin() {
                Launch("unsupported", nid(), Case("unsupported")).Complete(30)
                Out("${si}missing runtime context returned Unsupported")
            }
        }

        func Desktop() {
            Runtime()
            let (ses, id, scheme, ext) = (Case("s"), Uid("org.goo.activation."),
                Uid("goo-activation-"), Uid(".gooactivation"))
            let pfx = Cmd("activated", id, "--output=$ses")
            let doc = P(ses, "one document$ext")
            Wr(doc, "activation document")
            let keys = List[string]()
            try {
                if IsWin() {
                    const sc = "Software\\Classes\\"
                    let (sKey, dKey, eKey) = ("$sc$scheme", Uid("${sc}Goo."), "$sc$ext")
                    keys.AddRange([]string{eKey, dKey, sKey})
                    let reg = (k string, n string, v string) -> {
                        using let h = Registry.CurrentUser.CreateSubKey(k, true)
                        h.SetValue(n, v, RegistryValueKind.String)
                    }
                    let wc = (fl string) -> string.Join(" ", pfx.Concat([]string{fl}).Select(WinArg)) + " \"%1\""
                    reg(sKey, "", "URL:Goo activation qualification")
                    reg(sKey, "URL Protocol", "")
                    reg("$sKey\\shell\\open\\command", "", wc("--goo-open-uri"))
                    reg(eKey, "", dKey[sc.Length ..])
                    reg("$dKey\\shell\\open\\command", "", wc("--goo-open-documents"))
                } else {
                    Req(IsLin(),
                        "This driver qualifies Windows and Linux. macOS uses the signed-bundle driver.")
                    Exe("gio")
                    let df = (n string, fl string, fld string) -> {
                        let exe = string.Join(" ", pfx.Concat([]string{fl}).Select(v ->
                            "\"" + v.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("$", "\\$")
                                .Replace("`", "\\`").Replace("%", "%%") + "\""))
                        Wr(P(OutDir, "$n.desktop"),
                            "[Desktop Entry]\nType=Application\nName=Goo activation qualification\n" +
                                "Terminal=false\nNoDisplay=true\nExec=$exe $fld\n")
                    }
                    df("links", "--goo-open-uri", "%u")
                    df("documents", "--goo-open-documents", "%U")
                }
                try {
                    let (cold, warm) = ("$scheme://cold/%CE%BB", "$scheme://warm/route")
                    OpenDesktop("links", cold)
                    Observed(ses, 1, "OpenUri", true, cold)
                    OpenDesktop("links", warm)
                    Observed(ses, 2, "OpenUri", false, warm)
                    OpenDesktop("documents", doc)
                    Observed(ses, 3, "OpenDocuments", false, doc)
                    StopSes(ses, iv: 10)
                    for n in Sp("stop exited pid 1.event 2.event 3.event") { File.Delete(P(ses, n)) }
                    OpenDesktop("documents", doc)
                    Observed(ses, 1, "OpenDocuments", true, doc)
                    StopSes(ses, iv: 10)
                    Out("desktop-activation: native cold/warm URI, cold/warm document " +
                        "and owner-thread delivery passed")
                } finally {
                    Touch(P(ses, "stop"))
                    if Ex(P(ses, "pid")) && !Ex(P(ses, "error")) { WaitFile(ses, "exited", 45, iv: 10) }
                }
            } finally {
                if IsWin() { for k in keys { Registry.CurrentUser.DeleteSubKeyTree(k, false) } }
            }
        }

        func OpenDesktop(name string, tgt string) {
            if IsWin() {
                using let _ = Process.Start(ProcessStartInfo(tgt){UseShellExecute = true, Verb = "open"})
            } else {
                let v = name == "documents" ? Uri(tgt).AbsoluteUri : tgt
                Run([]string{Exe("gio"), "launch", P(OutDir, "$name.desktop"), v}, 10, Env)
            }
        }

        func WinArg(v string) string {
            let (q, sb) = (v.Length == 0 || v.Contains(' ') || v.Contains('\t'), StringBuilder())
            if q { sb.Append('"') }
            var sl = 0
            for ch in v {
                if ch == '\\' { sl++ }
                else {
                    sb.Append('\\', ch == '"' ? sl * 2 + 1 : sl)
                    sb.Append(ch)
                    sl = 0
                }
            }
            sb.Append('\\', sl * (q ? 2 : 1))
            if q { sb.Append('"') }
            return sb.ToString()
        }

        func MacosHost() {
            let (ses, id, scheme, ext) = (Case("session"), Uid("org.goo.host."),
                Uid("goo-host-"), Uid("goohost"))
            let (app, plistPath) = (P(OutDir, "Goo.AppHostTests.app"), P(OutDir, "Info.plist"))
            let plist = XDocument.Load("tests/Goo.PackageTests/Info.plist")
            let dict = plist.Root!!.Element("dict")!!
            let x = (t string, v object) -> XElement(t, v)
            let xArr = (s string) -> x("array", x("string", s))
            SetBundleId(dict, id, "Goo.AppHostTests", "Goo AppHost Tests")
            SetPlist(dict, "CFBundleURLTypes", x("array", XElement("dict",
                x("key", "CFBundleURLName"), x("string", id), x("key", "CFBundleURLSchemes"), xArr(scheme))))
            SetPlist(PlistVal(dict, "CFBundleDocumentTypes").Element("dict")!!,
                "LSItemContentTypes", xArr("$id.document"))
            let exp = PlistVal(dict, "UTExportedTypeDeclarations").Element("dict")!!
            SetPlist(exp, "UTTypeIdentifier", x("string", "$id.document"))
            SetPlist(exp, "UTTypeTagSpecification", XElement("dict",
                x("key", "public.filename-extension"), xArr(ext)))
            SavePlist(plist, plistPath)
            StageMacApp(Prog, app, OutDir, "Goo.AppHostTests", plistPath)
            let (one, two) = (P(OutDir, "one document.$ext"), P(OutDir, "two document.$ext"))
            Wr(one, "one")
            Wr(two, "two")
            let om = (tgts[]string, fresh bool = false) -> {
                let args = List[string]{"open"}
                if fresh { args.Add("-n") }
                args.AddRange([]string{"-a", app})
                args.AddRange(tgts)
                if fresh { args.AddRange([]string{"--args", "activated", id, "--output=$ses"}) }
                Run(args.ToArray(), 15)
            }
            let docs = (idx int32, init_ bool) -> {
                Observed(ses, idx, "OpenDocuments", init_, one, 30)
                let f = WaitFile(ses, "$idx.documents", 30, err: P(ses, "error"))
                Req(RdL(f).SequenceEqual([]string{Uri(one).AbsoluteUri, Uri(two).AbsoluteUri}),
                    "Native document batch changed")
            }
            try {
                om([]string{"$scheme://cold/route"}, true)
                Observed(ses, 1, "OpenUri", true, "$scheme://cold/route", 30)
                om([]string{"$scheme://warm/route"})
                Observed(ses, 2, "OpenUri", false, "$scheme://warm/route", 30)
                let fwd = List[string]()
                var idx = 3
                for sfx in []string{"one", "two"} {
                    om([]string{"$scheme://forwarded/$sfx"}, true)
                    let ls = RdL(WaitFile(ses, "$idx.event", 30, err: P(ses, "error")))
                    Req(ls.Length >= 3 && ls[0] == "OpenUri" && ls[1] == "warm",
                        "Forwarded native activation changed: ${Csv(ls)}")
                    fwd.Add(ls[2])
                    idx++
                }
                Req(fwd.Order().SequenceEqual([]string{"$scheme://forwarded/one", "$scheme://forwarded/two"}),
                    "Forwarded URI batch changed")
                om([]string{one, two})
                docs(5, false)
                StopSes(ses, 30)
                for f in Directory.GetFileSystemEntries(ses) { File.Delete(f) }
                om([]string{one, two}, true)
                docs(1, true)
                StopSes(ses, 30)
                Out("macOS app-host: cold/warm URI, forced new-instance forwarding " +
                    "and cold/warm document batches passed")
            } finally {
                Touch(P(ses, "stop"))
                if !Ex(P(ses, "exited")) && Ex(P(ses, "pid")) {
                    let pid = "${int32.Parse(Rd(P(ses, "pid")))}"
                    let ps = []string{"ps", "-p", pid, "-o", "command="}
                    let r = Run(ps, 15, req: false)
                    let cmd = r.Output + r.Error
                    if cmd.Contains(P(app, "Contents/MacOS/Goo.AppHostTests")) &&
                        (ses.Length == 0 || cmd.Contains(ses)) {
                        let k = Run([]string{"kill", "-TERM", pid}, 15, req: false)
                        if k.Code != 0 { Req(Run(ps, 15, req: false).Code != 0, k.Output + k.Error) }
                    }
                }
            }
        }

        func Wayland() {
            let gfxEnv = Dictionary[string, string?](Env)
            gfxEnv["VK_DRIVER_FILES"] = P(OutDir, "missing-driver.json")
            Run(Cmd("graphics-unavailable", "org.goo.graphics.failure", "--output=$OutDir"), 30, gfxEnv)
            let (id, log) = (Uid("org.goo.token."), P(OutDir, "native.log"))
            Env["XDG_ACTIVATION_TOKEN"] = nil
            Env["WAYLAND_DEBUG"] = "client"
            let pri = Spawn(Cmd("activated", id, "--output=$OutDir", "--native-window"), env: Env)
            let tokens = []string{"goo-native-token-one", "goo-native-token-two"}
            var failed = true
            try {
                WaitFile(OutDir, "1.event", 30, pri, P(OutDir, "error"))
                var idx = 2
                for tok in tokens {
                    let env = Dictionary[string, string?](Env)
                    env["XDG_ACTIVATION_TOKEN"] = tok
                    Spawn(Cmd("activated", id, "--output=$OutDir", "--goo-open-uri",
                        "goo-token-test://route/$idx"), env: env).Complete(15)
                    let ls = RdL(WaitFile(OutDir, "$idx.event", 30, pri, P(OutDir, "error")))
                    Req(ls.SequenceEqual([]string{"OpenUri", "warm", "goo-token-test://route/$idx"}),
                        "Native token activation changed: ${Csv(ls)}")
                    idx++
                }
                Touch(P(OutDir, "stop"))
                pri.Complete(15)
                failed = false
            } finally {
                Stop(pri.Process, 10)
                let text = string.Concat(Kids.Select(c -> c.Text()))
                Wr(log, text)
                if failed { Err(text) }
            }
            let trace = Rd(log)
            for tok in tokens {
                if !Regex.IsMatch(trace, `xdg_activation_v1[#@]\d+\.activate\("` + tok + `", wl_surface[#@]\d+\)`) {
                    Err(trace)
                    throw Inv("Wayland did not receive token $tok. See $log")
                }
            }
            Out("Wayland activation: forwarded tokens reached the compositor on the owner-selected window")
        }

        func WaylandClipboard() {
            let text = "Goo copy before input λ"
            let app = Spawn(Cmd("clipboard", text, "--output=$OutDir"), env: Env)
            WaitFile(OutDir, "ready", 30, app)
            let paste = Spawn([]string{Exe("wl-paste"), "--no-newline"})
            paste.Complete(15)
            Req(paste.Text() == text, "Compositor selection changed: " + paste.Text())
            Touch(P(OutDir, "stop"))
            app.Complete(15)
            Out("Wayland clipboard: a copy made before input reached the compositor")
        }

        public func Dispose() { for c in Kids { c.Dispose() } }
    }

    shared {
        let Root string = Full(P(AppContext.BaseDirectory, "../../../../../"))
        let Active HashSet[Process] = HashSet[Process]()
        var Cancelled bool = false

        func Sp(s string)[]string -> s.Split(' ')
        func IsWin() bool -> OperatingSystem.IsWindows()
        func IsLin() bool -> OperatingSystem.IsLinux()
        func P(a string, b string) string -> Path.Combine(a, b)
        func Rd(p string) string -> File.ReadAllText(p)
        func RdL(p string)[]string -> File.ReadAllLines(p)
        func Wr(p string, s string) { File.WriteAllText(p, s) }
        func Out(s string) { Console.WriteLine(s) }
        func Err(s string) { Console.Error.WriteLine(s) }
        func Ex(p string) bool -> File.Exists(p)
        func DirEx(p string) bool -> Directory.Exists(p)
        func Full(p string) string -> Path.GetFullPath(p)
        func Fn(p string) string -> Path.GetFileName(p)
        func Csv(xs IEnumerable[string]) string -> string.Join(", ", xs)
        func Inv(m string) Exception -> InvalidOperationException(m)
        func S(n JsonNode, k string) string -> n[k]!!.GetValue[string]()
        func Mk(dir string) string {
            Directory.CreateDirectory(dir)
            return dir
        }

        func Req(ok bool, msg string) { if !ok { throw Inv(msg) } }
        func Ms(sec int32) int32 -> sec == 0 ? -1 : sec * 1000

        func Poll(sec int32, iv int32, step() -> bool, onTimeout() -> void) {
            let sw = Stopwatch.StartNew()
            while true {
                if step() { return }
                if sw.Elapsed.TotalSeconds >= sec {
                    onTimeout()
                    return
                }
                Thread.Sleep(iv)
            }
        }

        func Start(
            cmd[]string, env Dictionary[string, string?]? = nil, capture bool = true, dir string = ""
        ) Process {
            let psi = ProcessStartInfo(cmd[0]){
                UseShellExecute = false, RedirectStandardOutput = capture, RedirectStandardError = capture,
                WorkingDirectory = dir == "" ? Root : dir
            }
            for a in cmd[1 ..] { psi.ArgumentList.Add(a) }
            if env != nil {
                for kv in env {
                    if kv.Value == nil { psi.Environment.Remove(kv.Key) }
                    else { psi.Environment[kv.Key] = kv.Value }
                }
            }
            lock Active {
                if Cancelled { throw OperationCanceledException() }
                let p = Process.Start(psi)!!
                Active.Add(p)
                p.Disposed += (_, _) -> { lock Active { Active.Remove(p) } }
                return p
            }
        }

        func Stop(p Process, sec int32 = 0) {
            if !p.HasExited { p.Kill(entireProcessTree: true) }
            Req(p.WaitForExit(Ms(sec)), "process tree did not stop")
        }

        func Run(
            cmd[]string, sec int32 = 0, env Dictionary[string, string?]? = nil, req bool = true
        ) CmdResult {
            using let p = Start(cmd, env, capture: !req)
            let o = req ? default(Task[string]?) : p.StandardOutput.ReadToEndAsync()
            let e = req ? default(Task[string]?) : p.StandardError.ReadToEndAsync()
            try { Req(p.WaitForExit(Ms(sec)), "process timed out: " + cmd[0]) }
            finally { Stop(p) }
            if req { Req(p.ExitCode == 0, "command failed with exit ${p.ExitCode}: " + cmd[0]) }
            return CmdResult(p.ExitCode, o?.GetAwaiter().GetResult() ?? "", e?.GetAwaiter().GetResult() ?? "")
        }

        func StageMacApp(src string, app string, root string, exe string, plist string) {
            let rid = RuntimeInformation.ProcessArchitecture == Architecture.X64 ? "osx-x64" : "osx-arm64"
            Run([]string{
                "bash", ".github/scripts/stage-macos.sh",
                "--rid", rid, "--publish", src, "--app", app,
                "--symbols", P(root, "symbols"), "--executable", exe, "--plist", plist
            }, 60)
        }

        func PlistVal(d XElement, k string) XElement ->
            d.Elements("key").Single(x -> x.Value == k).ElementsAfterSelf().First()

        func SetPlist(d XElement, k string, val XElement) {
            if let x = d.Elements("key").FirstOrDefault(e -> e.Value == k) {
                x.ElementsAfterSelf().First().ReplaceWith(val)
            } else { d.Add(XElement("key", k), val) }
        }

        func SetBundleId(dict XElement, id string, exe string, disp string) {
            for (k, v) in [](string, string){
                ("CFBundleIdentifier", id), ("CFBundleExecutable", exe),
                ("CFBundleName", exe), ("CFBundleDisplayName", disp)
            } { SetPlist(dict, k, XElement("string", v)) }
        }

        func SavePlist(plist XDocument, path string) {
            if let d = plist.DocumentType {
                d.ReplaceWith(XDocumentType(d.Name, d.PublicId, d.SystemId, nil))
            }
            plist.Save(path)
        }

        func Cancel(_ object?, e ConsoleCancelEventArgs) {
            e.Cancel = true
            let list = List[Process]()
            lock Active {
                Cancelled = true
                list.AddRange(Active)
            }
            for p in list { try { Stop(p, 10) } catch (_ InvalidOperationException) { } }
        }

        func Main(args[]string) int32 {
            Console.CancelKeyPress += Cancel
            try {
                if args.Length == 0 || args.Any(a -> a is "--help" or "-h") {
                    Out("Usage: Goo.HostChecks <command>\n" +
                        "  app-host|desktop|macos-host|placement|wayland|wayland-clipboard PROGRAM OUTPUT\n" +
                        "  macos-notifications PUBLISH OUTPUT\n  wayland-notifications PROGRAM OUTPUT\n" +
                        "  macos-data-transfer APPLICATION OUTPUT\n" +
                        "  input-build svg|raster|wav|native-image|font|text|tree|pointer")
                    return 0
                }
                let (cmd, rest) = (args[0], args[1 ..])
                if cmd == "input-build" {
                    Req(rest.Length == 1 &&
                        Sp("svg raster wav native-image font text tree pointer").Contains(rest[0]),
                        "expected input-build svg|raster|wav|native-image|font|text|tree|pointer")
                } else {
                    Req(rest.Length == 2 && rest.All(a -> !a.StartsWith("-")), "expected two path arguments")
                }
                switch cmd {
                    case "macos-notifications" { MacOsNotifications(rest) }
                    case "wayland-notifications" { WaylandNotifications(rest) }
                    case "macos-data-transfer" { RunDataTransfer(rest) }
                    case "input-build" { RunInputBuild(rest) }
                    case "app-host", "desktop", "macos-host", "placement", "wayland", "wayland-clipboard" {
                        using let host = Host(rest[0], rest[1])
                        switch cmd {
                            case "app-host" { host.AppHost() }
                            case "desktop" { host.Desktop() }
                            case "macos-host" { host.MacosHost() }
                            case "placement" { host.Placement() }
                            case "wayland-clipboard" { host.WaylandClipboard() }
                            case _ { host.Wayland() }
                        }
                    }
                    case _ { throw ArgumentException("unknown check: $cmd") }
                }
                lock Active { return Cancelled ? 130 : 0 }
            } catch (err Exception) {
                Err(err.Message)
                lock Active { return Cancelled ? 130 : 1 }
            }
        }

        func MacOsNotifications(args[]string) {
            const exe = "Goo.PackageTests"
            let (pub, root) = (Full(args[0]), Full(args[1]))
            Req(DirEx(pub), "publish directory does not exist: $pub")
            Req(!Path.Exists(root), "output already exists: $root")
            Mk(root)
            Run([]string{P(pub, exe), "--notifications-test", "missing"}, 40)
            let plist = XDocument.Load(P(Root, "tests/Goo.PackageTests/Info.plist"))
            let dict = plist.Root!!.Element("dict")!!
            for key in Sp("CFBundleURLTypes CFBundleDocumentTypes UTExportedTypeDeclarations") {
                if let item = dict.Elements("key").FirstOrDefault(x -> x.Value == key) {
                    item.ElementsAfterSelf().First().Remove()
                    item.Remove()
                }
            }
            SetBundleId(dict, "org.goo.notifications.test", exe, "Goo notification test")
            let (plistPath, app) = (P(root, "Info.plist"), P(root, "$exe.app"))
            SavePlist(plist, plistPath)
            StageMacApp(pub, app, root, exe, plistPath)
            Run([]string{P(app, "Contents/MacOS/$exe"), "--notifications-test", "macos"}, 100)
            Out("macOS notifications: missing identity and native permission, " +
                "completion, presence and removal checks passed")
        }

        func WaylandNotifications(args[]string) {
            let (prog, root) = (Full(args[0]), Full(args[1]))
            Req(Ex(prog), "program does not exist: $prog")
            Req(!Path.Exists(root), "output already exists: $root")
            Mk(root)
            let env = Dictionary[string, string?]()
            for (k, d) in [](string, string){
                ("XDG_CACHE_HOME", "cache"), ("XDG_CONFIG_HOME", "config"), ("XDG_DATA_HOME", "data")
            } { env[k] = Mk(P(root, d)) }
            let cmd = Path.GetExtension(prog) == ".dll" ? []string{"dotnet", prog} : []string{prog}
            using let daemon = LoggedProc([]string{"mako", "--config", "/dev/null"}, P(root, "mako.log"), env: env)
            try {
                Poll(15, 50, () -> {
                    Req(!daemon.Process.HasExited, "The native Wayland notification daemon exited")
                    return Run([]string{"makoctl", "list"}, 3, env, false).Code == 0
                }, () -> throw Inv("The native notification daemon did not acquire its D-Bus service"))
                using let child = LoggedProc(
                    cmd.Concat([]string{"--notifications-test", "linux", root}).ToArray(),
                    P(root, "notifications.log"), env: env)
                Poll(40, 20, () -> {
                    if Ex(P(root, "ready")) { return true }
                    Req(!child.Process.HasExited, "Notification check exited ${child.Process.ExitCode}")
                    return false
                }, () -> throw Inv("Native notification submission timed out"))
                Run([]string{"makoctl", "invoke", "default"}, 10, env)
                child.Wait(40)
                Req(child.Process.ExitCode == 0, "Notification check exited ${child.Process.ExitCode}")
                Out(Rd(P(root, "notifications.log")))
                Out("Wayland notifications: native replacement, action, UI-thread activation and removal passed")
            } catch {
                Err(Rd(P(root, "mako.log")))
                let log = P(root, "notifications.log")
                if Ex(log) { Err(Rd(log)) }
                rethrow
            } finally {
                if !daemon.Process.HasExited {
                    Run([]string{"kill", "-TERM", daemon.Process.Id.ToString()}, req: false)
                    if !daemon.Process.WaitForExit(10000) { Stop(daemon.Process) }
                }
            }
        }

        func RunDataTransfer(args[]string) {
            let (app, output) = (Full(args[0]), Mk(Full(args[1])))
            let peer = P(output, "macos-data-transfer-peer")
            Run(Sp("nice -n 10 clang -fobjc-arc -mmacosx-version-min=14.0 -Wall -Wextra -Werror " +
                "-Wno-deprecated-declarations -framework Cocoa -framework CoreGraphics -framework CoreServices")
                .Concat([]string{P(Root, "tests/NativeWindow/macos_data_transfer_peer.m"), "-o", peer}).ToArray())
            let png = P(Path.GetDirectoryName(app)!!, "local-rgba.png")
            Req(Ex(png), "The native PNG fixture is missing")
            let cases = Sp("out-copy:source:1:mime:0:0 out-move:source:2:mime:0:0 " +
                "in-copy:target:1:mime:0:0 in-move:target:2:mime:0:0 final-reject:target:2:mime:1:0 " +
                "source-close:source:1:mime:0:1 legacy-files:target:1:legacy:0:0 " +
                "in-files-copy:target:1:files:0:0 in-files-move:target:2:files:0:0 " +
                "out-files-copy:source:1:files:0:0 out-files-move:source:2:files:0:0")
            for spec in cases {
                let ps = spec.Split(':')
                let (name, role, eff, kind, rej, can) = (ps[0], ps[1], ps[2], ps[3], ps[4] == "1", ps[5] == "1")
                let dir = P(output, name)
                let f = (n string) -> P(dir, n)
                for att in 0 ... 2 {
                    if DirEx(dir) { Directory.Delete(dir, true) }
                    Mk(dir)
                    for i in 0 ... 2 { Wr(f("source-$i.txt"), "native file $i") }
                    let title = "goo-transfer-${Environment.ProcessId}-$name-$att"
                    let cmd = List[string]{
                        app, "--case", "native-transfer", "--role", role, "--title", title,
                        "--dir", dir, "--effect", eff, "--kind", kind
                    }
                    if rej { cmd.Add("--reject") }
                    if can { cmd.Add("--cancel") }
                    try {
                        using let goo = StartFixture(cmd.ToArray(), f("goo"))
                        let src = role == "source"
                        using let nat = StartFixture([]string{
                            peer, src ? "target" : "source", "native-$title", eff, kind, dir, png
                        }, f("peer"))
                        let sPid = "${src ? goo.Process.Id : nat.Process.Id}"
                        let dPid = "${src ? nat.Process.Id : goo.Process.Id}"
                        let g = Run([]string{
                            peer, "input", sPid, dPid, can ? "1200" : "250",
                            f(src ? "goo.stdout" : "peer.stdout")
                        }, 25, req: false)
                        Wr(f("input.stdout"), g.Output)
                        Wr(f("input.stderr"), g.Error)
                        Req(g.Code == 0, g.Output + g.Error)
                        let close = (p LoggedProc) -> Run([]string{peer, "close", "${p.Process.Id}"})
                        if rej {
                            nat.Wait(15)
                            close(goo)
                        }
                        if can { close(nat) }
                        for p in []LoggedProc{goo, nat} {
                            p.Wait(15)
                            Req(p.Process.ExitCode == 0, "A native transfer process failed")
                        }
                        Req(Rd(f("goo.stdout")).Contains("transfer-pass"), "Goo transfer result is missing")
                        let nOut = Rd(f("peer.stdout"))
                        if !src {
                            Req(nOut.Contains(rej ? "source-end 1 0 0" : "source-end 0 $eff "),
                                "Native source result changed: $nOut")
                        } else if !can {
                            Req(nOut.Contains("drop-complete $eff"), "Native target result is missing")
                        }
                        Out("native-transfer: $name passed")
                        break
                    } catch {
                        if att == 0 && !Cancelled { Err("native-transfer: $name attempt 1 failed, retrying") }
                        for p in Sp("*.stdout *.stderr")
                            .SelectMany(ext -> Directory.GetFiles(dir, ext).Order(StringComparer.Ordinal)) {
                            Err("${Fn(p)}\n${Rd(p)}")
                        }
                        if att == 1 || Cancelled { rethrow }
                        Thread.Sleep(250)
                    }
                }
            }
        }

        func StartFixture(cmd[]string, pfx string) LoggedProc {
            let c = LoggedProc(cmd, "$pfx.stdout", "$pfx.stderr")
            try {
                Poll(20, 50, () -> {
                    if Rd("$pfx.stdout").Contains("ready") { return true }
                    if c.Process.HasExited {
                        c.Wait(1)
                        if Rd("$pfx.stdout").Contains("ready") { return true }
                        throw Inv("Fixture exited before ready: $pfx\n${Rd("$pfx.stderr")}")
                    }
                    return false
                }, () -> throw Inv("Fixture did not become ready: $pfx"))
                return c
            } catch {
                c.Dispose()
                rethrow
            }
        }

        func RunInputBuild(args[]string) {
            let (t, work, mfPath) = (args[0], P(Root, "artifacts/input-fuzz"),
                P(Root, "tools/Goo.TextNative/manifest.json"))
            let corpus = Mk(P(work, "corpus/$t"))
            let pats = switch t {
                case "svg": []string{"tests/Goo.CoreBehaviorTests/Assets/*.svg"}
                case "raster", "native-image":
                    Sp("png jpg gif webp").Select(e -> "tests/Shared/Assets/local-*.$e").ToArray()
                case "font": Sp("ttf ttc").Select(e -> "tests/Shared/Assets/Text/*.$e").ToArray()
                case "wav": []string{"tests/**/*.wav"}
                case _: Array.Empty[string]()
            }
            if pats.Length == 0 {
                let rng = Random(0)
                for i in 0 ... 8 {
                    let buf = [rng.Next(16, 1024)]uint8
                    rng.NextBytes(buf)
                    File.WriteAllBytes(P(corpus, "random-$i.bin"), buf)
                }
            } else {
                for pat in pats {
                    let dir = P(Root, Path.GetDirectoryName(pat.Replace("**/", ""))!!)
                    if !DirEx(dir) { continue }
                    let opt = pat.Contains("**/") ? SearchOption.AllDirectories : SearchOption.TopDirectoryOnly
                    for p in Directory.EnumerateFiles(dir, Fn(pat), opt) { File.Copy(p, P(corpus, Fn(p)), true) }
                }
                if t == "wav" && !Directory.EnumerateFileSystemEntries(corpus).Any() {
                    for ch in []int32{1, 2} {
                        for w in []int32{1, 2} { WriteWave(P(corpus, "pcm-$ch-$w.wav"), ch, w) }
                    }
                }
            }
            Req(Directory.EnumerateFileSystemEntries(corpus).Any(), "No seed fixtures for $t")
            if t == "native-image" {
                Run([]string{
                    "python3", "tools/Goo.TextNative/add-image-sources.py", "--manifest", mfPath,
                    "--source-root", P(work, "image-source"), "--fuzz-output", P(work, t)
                })
            } else if t == "font" {
                let hb = JsonNode.Parse(Rd(mfPath))!!["source"]!!["harfbuzz"]!!
                let (arc, url) = (P(work, "harfbuzz.tar.xz"), S(hb, "archiveUrl"))
                using let client = HttpClient(){Timeout = Timeout.InfiniteTimeSpan}
                let data = client.GetByteArrayAsync(url).GetAwaiter().GetResult()
                Req(Convert.ToHexStringLower(SHA256.HashData(data)) == S(hb, "archiveSha256"),
                    "SHA-256 mismatch: $url")
                File.WriteAllBytes(arc, data)
                using let unp = Start([]string{"xz", "-dc", arc})
                let err = unp.StandardError.ReadToEndAsync()
                try {
                    TarFile.ExtractToDirectory(unp.StandardOutput.BaseStream, work, true)
                    unp.WaitForExit()
                    Req(unp.ExitCode == 0, err.GetAwaiter().GetResult())
                } finally { Stop(unp) }
                let src = P(work, "harfbuzz-${S(hb, "version")}/src")
                Run(Sp("clang++ -std=c++17 -O1 -g -fno-omit-frame-pointer " +
                    "-fsanitize=fuzzer,address,undefined -fno-sanitize-recover=all").Concat([]string{
                    "-I$src", P(src, "harfbuzz.cc"), "tools/Goo.InputFuzz/font.cc", "-o", P(work, "font")
                }).ToArray())
            } else {
                Run(Sp("dotnet publish tools/Goo.InputFuzz/Goo.InputFuzz.gsproj -c Release -m:4 -o")
                    .Append(P(work, "managed-target")).ToArray())
            }
        }

        func WriteWave(path string, ch int32, width int32) {
            using let w = BinaryWriter(File.Create(path))
            let (len, bps) = (ch * width * 32, ch * width)
            let a = (s string) -> w.Write(Encoding.ASCII.GetBytes(s))
            a("RIFF")
            w.Write(36 + len)
            a("WAVEfmt ")
            w.Write(16)
            for v in []int16{1, int16(ch)} { w.Write(v) }
            for v in []int32{8000, 8000 * bps} { w.Write(v) }
            for v in []int16{int16(bps), int16(width * 8)} { w.Write(v) }
            a("data")
            w.Write(len)
            let buf = [len]byte
            if width == 1 { Array.Fill(buf, byte(128)) }
            w.Write(buf)
        }
    }
}
