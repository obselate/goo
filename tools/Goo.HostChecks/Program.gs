import System
import System.Collections.Generic
import System.Diagnostics
import System.Formats.Tar
import System.IO
import System.Linq
import System.Net.Http
import System.Security.Cryptography
import System.Text
import System.Text.Json.Nodes
import System.Threading

internal class HostChecks {
    shared {
        let Root string = Full(P(AppContext.BaseDirectory, "../../../../../"))
        let Active HashSet[Process] = HashSet[Process]()
        var Cancelled bool = false

        func Sp(s string)[]string -> s.Split(' ')
        func P(a string, b string) string -> Path.Combine(a, b)
        func Rd(p string) string -> File.ReadAllText(p)
        func Out(s string) { Console.WriteLine(s) }
        func Err(s string) { Console.Error.WriteLine(s) }
        func DirEx(p string) bool -> Directory.Exists(p)
        func Full(p string) string -> Path.GetFullPath(p)
        func Fn(p string) string -> Path.GetFileName(p)
        func Inv(m string) Exception -> InvalidOperationException(m)
        func S(n JsonNode, k string) string -> n[k]!!.GetValue[string]()
        func Mk(dir string) string {
            Directory.CreateDirectory(dir)
            return dir
        }

        func Req(ok bool, msg string) { if !ok { throw Inv(msg) } }
        func Ms(sec int32) int32 -> sec == 0 ? -1 : sec * 1000

        func Start(cmd[]string, capture bool = true) Process {
            let psi = ProcessStartInfo(cmd[0]){
                UseShellExecute = false, RedirectStandardOutput = capture, RedirectStandardError = capture,
                WorkingDirectory = Root
            }
            for a in cmd[1 ..] { psi.ArgumentList.Add(a) }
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

        func Run(cmd[]string, sec int32 = 0) {
            using let p = Start(cmd, capture: false)
            try { Req(p.WaitForExit(Ms(sec)), "process timed out: " + cmd[0]) }
            finally { Stop(p) }
            Req(p.ExitCode == 0, "command failed with exit ${p.ExitCode}: " + cmd[0])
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
                    Out("Usage: Goo.HostChecks input-build svg|raster|wav|native-image|font|text|tree|pointer")
                    return 0
                }
                let (cmd, rest) = (args[0], args[1 ..])
                Req(cmd == "input-build", "unknown check: $cmd")
                Req(rest.Length == 1 &&
                    Sp("svg raster wav native-image font text tree pointer").Contains(rest[0]),
                    "expected input-build svg|raster|wav|native-image|font|text|tree|pointer")
                RunInputBuild(rest[0])
                lock Active { return Cancelled ? 130 : 0 }
            } catch (err Exception) {
                Err(err.Message)
                lock Active { return Cancelled ? 130 : 1 }
            }
        }

        func RunInputBuild(t string) {
            let (work, mfPath) = (P(Root, "artifacts/input-fuzz"), P(Root, "tools/Goo.TextNative/manifest.json"))
            let corpus = Mk(P(work, "corpus/$t"))
            let pats = switch t {
                case "svg": []string{"tests/Goo.Tests/Assets/*.svg"}
                case "raster", "native-image":
                    Sp("png jpg gif webp").Select(e -> "tests/Goo.Tests/Assets/local-*.$e").ToArray()
                case "font": Sp("ttf ttc").Select(e -> "tests/Goo.Tests/Assets/*.$e").ToArray()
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
                if t == "svg" && !Directory.EnumerateFileSystemEntries(corpus).Any() {
                    File.WriteAllText(P(corpus, "seed.svg"),
                        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M2 2h20v20H2z\" fill=\"#3366ff\"/></svg>")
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
