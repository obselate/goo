import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import System.Net.Http
import System.Security.Cryptography
import System.Text

internal data struct Rng[T](Start int32, End int32, Val T) : IEquatable[Rng[T]] { }
internal data struct GVal(Class string, InCB string, ExtPict bool) : IEquatable[GVal] { }

func Ord() StringComparison -> StringComparison.Ordinal
func Cmp() StringComparer -> StringComparer.Ordinal
func Fail(m string) Exception -> InvalidDataException(m)
func Arg(m string) Exception -> ArgumentException(m)
func Req(ok bool, m string) { if !ok { throw Fail(m) } }

func Strip(raw string) string {
    let s = raw.Trim().TrimStart('\uFEFF')
    let i = s.IndexOf('#')
    return i >= 0 ? s[.. i].Trim() : s
}

func Hex(s string) int32 -> int32.Parse(s.Trim(), NumberStyles.HexNumber, CultureInfo.InvariantCulture)

func Range(s string) (int32, int32) {
    let sep = s.IndexOf("..", Ord())
    let (lo, hi) = (Hex(sep < 0 ? s : s[.. sep]), Hex(sep < 0 ? s : s[(sep + 2) ..]))
    Req(hi >= lo, "Descending Unicode range: $s")
    return (lo, hi)
}

func Rows(src string, kind string) List[(int32, int32, string)] {
    let list = List[(int32, int32, string)]()
    for raw in src.Split('\n') {
        let l = Strip(raw)
        if l.Length == 0 { continue }
        let sep = l.IndexOf(';')
        Req(sep >= 0, "Malformed $kind row: $raw")
        let (lo, hi) = Range(l[.. sep].Trim())
        list.Add((lo, hi, l[(sep + 1) ..].Trim()))
    }
    return list
}

func Encode(write(BinaryWriter) -> void)[]uint8 {
    using let ms = MemoryStream()
    {
        using let w = BinaryWriter(ms, Encoding.UTF8, true)
        write(w)
    }
    return ms.ToArray()
}

func EncRanges[T](rs List[Rng[T]], wr(BinaryWriter, T) -> void)[]uint8 -> Encode(w -> {
    w.Write(rs.Count)
    for r in rs {
        w.Write(r.Start)
        w.Write(r.End)
        wr(w, r.Val)
    }
})

func AddBounds[T](set SortedSet[int32], rs IEnumerable[Rng[T]]) {
    for r in rs {
        set.Add(r.Start)
        if r.End < 0x10FFFF { set.Add(r.End + 1) }
    }
}

func Find[T](rs List[Rng[T]], cp int32, fb T) T {
    var (lo, hi) = (0, rs.Count - 1)
    while lo <= hi {
        let mid = lo + (hi - lo) / 2
        let r = rs[mid]
        if cp < r.Start { hi = mid - 1 }
        else if cp > r.End { lo = mid + 1 }
        else { return r.Val }
    }
    return fb
}

func AddMerged[T](dst List[Rng[T]], r Rng[T], sameOv bool, err string?) {
    if dst.Count != 0 {
        let (p, same) = (dst[^1], EqualityComparer[T].Default.Equals(dst[^1].Val, r.Val))
        if r.Start <= p.End { Req(sameOv && same, err ?? "Overlapping Unicode ranges.") }
        if r.Start <= p.End || (same && p.End + 1 == r.Start) {
            dst[^1] = p with{End = Math.Max(p.End, r.End)}
            return
        }
    }
    dst.Add(r)
}

func Norm[T](src List[Rng[T]], sameOv bool, err string = "") List[Rng[T]] {
    src.Sort((a, b) -> a.Start.CompareTo(b.Start))
    let dst = List[Rng[T]]()
    for r in src { AddMerged(dst, r, sameOv, err) }
    return dst
}

func ParseArgs(args[]string) Dictionary[string, string] {
    let valid = HashSet[string](
        ("input line-break-input output context-output east-asian-width-input emoji-data-input " +
            "unicode-data-input grapheme-break-input derived-core-properties-input grapheme-output " +
            "scripts-input script-extensions-input property-value-aliases-input scripts-only " +
            "scripts-output script-extensions-output").Split(' '), Cmp())
    let res = Dictionary[string, string](Cmp())
    for var i = 0; i < args.Length; i++ {
        let a = args[i]
        if !a.StartsWith("--", Ord()) { throw Arg("Unknown argument: $a") }
        let body = a[2 ..]
        let eq = body.IndexOf('=')
        if eq >= 0 {
            let n = body[.. eq]
            if n == "scripts-only" || eq + 1 == body.Length || !res.TryAdd(n, body[(eq + 1) ..]) {
                throw Arg("Invalid or duplicate option: --$n")
            }
        } else if body == "scripts-only" {
            if !res.TryAdd(body, "true") { throw Arg("Duplicate option: --$body") }
        } else {
            if i + 1 >= args.Length { throw Arg("Missing value for --$body") }
            let v = args[++i]
            if v.StartsWith("--") || !res.TryAdd(body, v) { throw Arg("Invalid or duplicate option: --$body") }
        }
    }
    for n in res.Keys { if !valid.Contains(n) { throw Arg("Unknown option: --$n") } }
    return res
}

func LoadUcd(opt Dictionary[string, string], key string, rel string, sha string) string {
    let url = "https://www.unicode.org/Public/16.0.0/ucd/$rel"
    let b = if opt.TryGetValue(key, out var p) { File.ReadAllBytes(Path.GetFullPath(p)) }
        else {
            using let c = HttpClient()
            c.GetByteArrayAsync(url).GetAwaiter().GetResult()
        }
    let act = Convert.ToHexStringLower(SHA256.HashData(b))
    Req(act == sha, "Unicode source SHA-256 mismatch for $url: $act")
    return Encoding.UTF8.GetString(b)
}

func Subtract(src List[Rng[bool]], excl List[Rng[bool]]) List[Rng[bool]] {
    let res = List[Rng[bool]]()
    var ei = 0
    for r in src {
        var cur = r.Start
        while ei < excl.Count && excl[ei].End < cur { ei++ }
        var i = ei
        while i < excl.Count && excl[i].Start <= r.End {
            let ex = excl[i++]
            if ex.Start > cur { res.Add(Rng[bool](cur, Math.Min(r.End, ex.Start - 1), true)) }
            if ex.End >= cur { cur = Math.Max(cur, ex.End + 1) }
            if cur > r.End { break }
        }
        if cur <= r.End { res.Add(Rng[bool](cur, r.End, true)) }
    }
    return Norm(res, true)
}

func ParseProps(src string, props ...string) List[Rng[bool]] {
    let ok = HashSet[string](props, Cmp())
    return Norm(Rows(src, "Unicode data").Where(r -> ok.Contains(r.Item3))
        .Select(r -> Rng[bool](r.Item1, r.Item2, true)).ToList(), true)
}

func ParseUd(src string) []List[Rng[bool]] {
    let ls = []List[Rng[bool]]{List[Rng[bool]](), List[Rng[bool]](), List[Rng[bool]](), List[Rng[bool]]()}
    let add = (lo int32, hi int32, c string) -> {
        let r = Rng[bool](lo, hi, true)
        ls[0].Add(r)
        if c is "Mn" or "Mc" { ls[1].Add(r) }
        if c == "Pi" { ls[2].Add(r) }
        if c == "Pf" { ls[3].Add(r) }
    }
    var (st, cat) = (-1, "")
    for raw in src.Split('\n') {
        let l = raw.Trim()
        if l.Length == 0 { continue }
        let f = l.Split(';')
        Req(f.Length >= 3, "Malformed UnicodeData row: $raw")
        let cp = Hex(f[0])
        if f[1].EndsWith(", First>", Ord()) {
            st = cp
            cat = f[2]
        } else if f[1].EndsWith(", Last>", Ord()) {
            Req(st >= 0 && cat == f[2], "Malformed UnicodeData range: $raw")
            add(st, cp, f[2])
            st = -1
            cat = ""
        } else { add(cp, cp, f[2]) }
    }
    Req(st < 0, "Unclosed UnicodeData range.")
    return ls.Select(x -> Norm(x, true)).ToArray()
}

func IdxByte(names[]string, val string, kind string) uint8 {
    let i = Array.IndexOf(names, val)
    Req(i >= 0, "Unsupported $kind class: $val")
    return uint8(i)
}

func ResolveTag(name string, aliases Dictionary[string, string]) uint32 {
    Req(aliases.TryGetValue(name, out var s), "Unknown Script value: $name")
    Req(s.Length == 4, "Invalid ISO 15924 Script tag: $s")
    return (uint32(uint8(s[0])) << 24) | (uint32(uint8(s[1])) << 16) |
        (uint32(uint8(s[2])) << 8) | uint32(uint8(s[3]))
}

if args.Any(a -> a is "--help" or "-h") {
    Console.WriteLine(
        "Usage: Goo.UnicodeGen [--scripts-only] [--OPTION PATH]\n" +
            "Downloads pinned Unicode inputs and rewrites binary tables by default.\n" +
            "Input options: input, line-break-input, east-asian-width-input, emoji-data-input,\n" +
            "unicode-data-input, scripts-input, script-extensions-input, property-value-aliases-input,\n" +
            "grapheme-break-input, derived-core-properties-input.\n" +
            "Output options: output, context-output, scripts-output, script-extensions-output, grapheme-output.")
    return
}

let opt = ParseArgs(args)
let hasG = "grapheme-break-input derived-core-properties-input grapheme-output"
    .Split(' ').Any(opt.ContainsKey)
if opt.ContainsKey("scripts-only") && hasG {
    throw Arg("--scripts-only cannot be combined with grapheme generation.")
}
var cur DirectoryInfo? = DirectoryInfo(Environment.CurrentDirectory)
while cur != nil && !File.Exists(Path.Combine(cur!!.FullName, "Goo", "Goo.gsproj")) { cur = cur!!.Parent }
let root = cur?.FullName ??
    throw DirectoryNotFoundException("Could not find the goo-gsharp repository root.")
let load = (k string, rel string, sha string) -> LoadUcd(opt, k, rel, sha)
let writeBin = (k string, file string, data[]uint8, cnt int32, lbl string) -> {
    let p = opt.TryGetValue(k, out var op) ? Path.GetFullPath(op)
        : Path.Combine(root, "Goo/Rendering/Text/Data", file)
    Directory.CreateDirectory(Path.GetDirectoryName(p)!!)
    File.WriteAllBytes(p, data)
    Console.WriteLine("Generated $cnt Unicode 16.0.0 $lbl ranges into $p.")
}
var emojiText = ""

if !opt.ContainsKey("scripts-only") {
    let lbSrc = load(opt.ContainsKey("input") ? "input" : "line-break-input", "LineBreak.txt",
        "e97e4259d0d20fab150b9c7b4b28abfae5cd78ca97e7f4ac6ed20d685d5f4a7c")
    let eaSrc = load("east-asian-width-input", "EastAsianWidth.txt",
        "43adc76c0686a42cb370764eb8cfe2b2a45b10b855e5572a2db4a0eecce15d5b")
    emojiText = load("emoji-data-input", "emoji/emoji-data.txt",
        "f1365a5173eee18e1f98b240cdc492e84a25f1ce7e0c9d1094eb29c41a22696a")
    let udSrc = load("unicode-data-input", "UnicodeData.txt",
        "ff58e5823bd095166564a006e47d111130813dcf8bf234ef79fa51a870edb48f")
    let lb = List[Rng[string]]()
    for (lo, hi, p) in Rows(lbSrc, "Unicode data") {
        AddMerged(lb, Rng[string](lo, hi, p), false, "Overlapping Unicode line-break data range.")
    }
    let (ud, ep) = (ParseUd(udSrc), ParseProps(emojiText, "Extended_Pictographic"))
    let sets = []List[Rng[bool]]{
        ParseProps(eaSrc, "F", "W", "H"), ud[2], ud[3], ep, Subtract(ep, ud[0]), ud[1]
    }
    let bnds = SortedSet[int32]{0, 0x110000}
    for s in sets { AddBounds(bnds, s) }
    let (bs, ctx) = (bnds.ToArray(), List[Rng[int32]]())
    for i in 0 ... (bs.Length - 1) {
        var f = 0
        for bit in 0 ... sets.Length { if Find(sets[bit], bs[i], false) { f |= 1 << bit } }
        if f != 0 { AddMerged(ctx, Rng[int32](bs[i], bs[i + 1] - 1, f), false, nil) }
    }
    let lbNames = ("AI AK AL AP AS B2 BA BB BK CB CJ CL CM CP CR EB EM EX GL H2 H3 HL HY ID IN IS JL " +
        "JT JV LF NL NS NU OP PO PR QU RI SA SG SP SY VF VI WJ XX ZW ZWJ").Split(' ')
    writeBin("output", "UnicodeLineBreakData.bin",
        EncRanges(lb, (w, v) -> w.Write(IdxByte(lbNames, v, "Line_Break"))), lb.Count, "line-break")
    writeBin("context-output", "UnicodeLineBreakContext.bin",
        EncRanges(ctx, (w, v) -> w.Write(uint8(v))), ctx.Count, "line-break context")
}

let scSrc = load("scripts-input", "Scripts.txt",
    "9e88f0a677df47311106340be8ede2ecdacd9c1c931831218d2be6d5508e0039")
let seSrc = load("script-extensions-input", "ScriptExtensions.txt",
    "049117ce26b9769fe2749b06eef51a50a89faef4a97764dd2d81daa715980700")
let alSrc = load("property-value-aliases-input", "PropertyValueAliases.txt",
    "440fd3e5460b9bfe31da67b6f923992e1989d31fe2ed91e091c4b8f8e2620bf9")
let aliases = Dictionary[string, string](Cmp())
for raw in alSrc.Split('\n') {
    let f = Strip(raw).Split(';', StringSplitOptions.TrimEntries)
    if f.Length < 3 || f[0] != "sc" { continue }
    for al in f[1 ..].Where(x -> x.Length > 0) {
        Req(!aliases.TryGetValue(al, out var p) || p == f[1], "Conflicting Script alias: $al")
        aliases[al] = f[1]
    }
}
let scripts = Norm(Rows(scSrc, "Scripts").Select(r ->
    Rng[uint32](r.Item1, r.Item2, ResolveTag(r.Item3, aliases))).ToList(), false, "Overlapping Scripts ranges.")
let (sets2, idxMap, extRs) = (List[[]uint32](), Dictionary[string, int32](Cmp()), List[Rng[int32]]())
for (lo, hi, p) in Rows(seSrc, "ScriptExtensions") {
    let tags = p.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        .Select(n -> ResolveTag(n, aliases)).Distinct().Order().ToArray()
    Req(tags.Length != 0, "Empty ScriptExtensions set: $lo..$hi; $p")
    let k = string.Join(",", tags.Select(v -> v.ToString(CultureInfo.InvariantCulture)))
    if !idxMap.TryGetValue(k, out var si) {
        si = sets2.Count
        idxMap.Add(k, si)
        sets2.Add(tags)
    }
    AddMerged(extRs, Rng[int32](lo, hi, si), false, "Overlapping ScriptExtensions ranges.")
}
let (offs, flat) = ([sets2.Count]int32, List[uint32]())
for i in 0 ... sets2.Count {
    offs[i] = flat.Count
    flat.AddRange(sets2[i])
}
writeBin("scripts-output", "UnicodeScriptsData.bin",
    EncRanges(scripts, (w, v) -> w.Write(v)), scripts.Count, "script")
writeBin("script-extensions-output", "UnicodeScriptExtensionsData.bin", Encode(w -> {
    w.Write(flat.Count)
    for t in flat { w.Write(t) }
    w.Write(extRs.Count)
    for r in extRs {
        w.Write(r.Start)
        w.Write(r.End)
        w.Write(offs[r.Val])
        w.Write(sets2[r.Val].Length)
    }
}), extRs.Count, "script-extension")

if hasG {
    let gbSrc = load("grapheme-break-input", "auxiliary/GraphemeBreakProperty.txt",
        "c29360bd6f7132811d701d29069541e827eb44bfc4c8fbde8c370d6982689dc1")
    let dcpSrc = load("derived-core-properties-input", "DerivedCoreProperties.txt",
        "39d35161f2954497f69e08bdb9e701493f476a3d30222de20028feda36c1dabd")
    let gb = Norm(Rows(gbSrc, "Unicode data").Where(r -> r.Item3 != "Other")
        .Select(r -> Rng[string](r.Item1, r.Item2, r.Item3)).ToList(), true, "Overlapping Unicode property ranges.")
    let icL = List[Rng[string]]()
    for raw in dcpSrc.Split('\n') {
        let f = Strip(raw).Split(';')
        if f.Length >= 3 && f[1].Trim() == "InCB" && f[2].Trim() != "None" {
            let (lo, hi) = Range(f[0].Trim())
            icL.Add(Rng[string](lo, hi, f[2].Trim()))
        }
    }
    let (incb, ep) = (Norm(icL, true, "Overlapping Unicode property ranges."),
        ParseProps(emojiText, "Extended_Pictographic"))
    let bnds = SortedSet[int32]{0, 0x110000}
    AddBounds(bnds, gb)
    AddBounds(bnds, incb)
    AddBounds(bnds, ep)
    let (bs, gr) = (bnds.ToArray(), List[Rng[GVal]]())
    for i in 0 ... (bs.Length - 1) {
        let (g, ic, isEp) = (Find(gb, bs[i], "Other"), Find(incb, bs[i], "None"), Find(ep, bs[i], false))
        if g != "Other" || ic != "None" || isEp {
            AddMerged(gr, Rng[GVal](bs[i], bs[i + 1] - 1, GVal(g, ic, isEp)), false, nil)
        }
    }
    let gcbNames = ("Other CR LF Control Extend ZWJ Regional_Indicator Prepend " +
        "SpacingMark L V T LV LVT").Split(' ')
    let incbNames = "None Consonant Extend Linker".Split(' ')
    writeBin("grapheme-output", "UnicodeGraphemeData.bin", EncRanges(gr, (w, v) -> {
        w.Write(IdxByte(gcbNames, v.Class, "Grapheme_Cluster_Break"))
        w.Write(IdxByte(incbNames, v.InCB, "Indic_Conjunct_Break"))
        w.Write(v.ExtPict)
    }), gr.Count, "grapheme")
}
