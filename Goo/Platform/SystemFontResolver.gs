package Goo

import Microsoft.Win32
import System
import System.Buffers.Binary
import System.Collections.Generic
import System.IO
import System.Text

internal sealed class FileSystemFontResolver {
  // Name is the whole normalized name, and Family is the same without its style words.
  private data struct FontEntry(File string, Face uint32, Name string, Family string, Weight int32, Slanted bool) { }

  private let gate object = Object()
  private let explicitFiles bool
  private let cache Dictionary[(string, int32, bool), SystemFontMatch?] =
    Dictionary[(string, int32, bool), SystemFontMatch?]()
  private var entries []FontEntry = []FontEntry{}

  internal init() { }

  internal init(fontFiles []string) {
    explicitFiles = true
    entries = [fontFiles.Length]FontEntry
    for i in 0 ... fontFiles.Length {
      entries[i] = CreateEntry(fontFiles[i], 0u, Path.GetFileNameWithoutExtension(fontFiles[i]))
    }
  }

  public func Find(family string, weight int32, italic bool) SystemFontMatch? {
    let req = Norm(family)
    let tw = Math.Clamp(weight, 100, 900)
    let key = (req, tw, italic)
    lock gate { if cache.TryGetValue(key, out var cached) { return cached } }
    if !explicitFiles {
      if let direct = TryDirect(req, tw, italic) {
        let found = SystemFontMatch(direct, 0u)
        lock gate { cache[key] = found }
        return found
      }
    }
    var best SystemFontMatch?
    var bestScore = Int32.MinValue
    var bestW = 0
    for e in FontEntries() {
      let fs = FamilyScore(e, req)
      if fs == 0 { continue }
      let score = fs * 1000 - Math.Abs(tw - e.Weight) - (italic == e.Slanted ? 0 : 1000)
      var take = best == nil || score > bestScore
      if !take && score == bestScore {
        take = e.Weight != bestW ? (tw <= 500 ? e.Weight < bestW : e.Weight > bestW)
          : String.CompareOrdinal(e.File, best!!.Path) < 0
      }
      if take {
        best = SystemFontMatch(e.File, e.Face)
        bestScore = score
        bestW = e.Weight
      }
    }
    lock gate { cache[key] = best }
    return best
  }

  private func FamilyScore(e FontEntry, req string) int32 {
    let stem = e.Name
    if req == "" || req == "sansserif" || req == "sans" || req == "systemui" {
      var s = !stem.Contains("mono") && (HasAny(stem, SansContains, false) || HasAny(stem, SansStarts, true))
        ? 50 : 0
      if e.Family == "sfns" || (PlatOs.Win && e.Family == "segoeui") { s = 80 }
      if PlatOs.Droid {
        if stem.StartsWith("roboto[") || Array.IndexOf(DroidRoboto, stem) >= 0 { s = 80 }
        if Array.IndexOf(DroidNoto, stem) >= 0 { s = 60 }
      }
      return s
    }
    if req == "monospace" || req == "mono" {
      if PlatOs.Win && e.Family == "consolas" { return 80 }
      return (stem.Contains("mono") && !stem.Contains("propo") && !stem.StartsWith("monotype"))
        || HasAny(stem, MonoStarts, true) ? 50 : 0
    }
    if req == "segoeuiemoji" { return stem == "seguiemj" || stem.Contains("segoeuiemoji") ? 100 : 0 }
    if req == "emoji" { return stem == "seguiemj" || HasAny(stem, EmojiContains, false) ? 100 : 0 }
    if e.Family == req { return 100 }
    if stem.Contains(req) { return 90 }
    for a in Aliases { if req == a.Item1 && stem.StartsWith(a.Item2) { return 100 } }
    return 0
  }

  private func TryDirect(req string, w int32, italic bool) string? {
    let sans = req == "" || req == "sansserif" || req == "sans" || req == "systemui"
    let mono = req == "monospace" || req == "mono"
    let emoji = req == "emoji"
    let reg = !italic && w >= 350 && w <= 500
    if PlatOs.Lin {
      if sans {
        let idx = italic && w >= 600 ? 0 : italic ? 1 : w >= 600 ? 2 : reg ? 3 : -1
        if idx < 0 { return nil }
        let dj = LinuxDjSans[idx]
        let lib = LinuxLibSans[idx]
        return FirstExisting(
          "/usr/share/fonts/truetype/dejavu/" + dj, "/usr/share/fonts/TTF/" + dj,
          "/usr/share/fonts/dejavu-sans-fonts/" + dj,
          reg ? "/usr/share/fonts/adwaita-sans-fonts/AdwaitaSans-Regular.ttf" : "",
          "/usr/share/fonts/liberation/" + lib, "/usr/share/fonts/truetype/liberation/" + lib)
      }
      if mono && !italic && (w >= 600 || reg) {
        let dj = w >= 600 ? "DejaVuSansMono-Bold.ttf" : "DejaVuSansMono.ttf"
        let lib = w >= 600 ? "LiberationMono-Bold.ttf" : "LiberationMono-Regular.ttf"
        return FirstExisting(
          "/usr/share/fonts/truetype/dejavu/" + dj, "/usr/share/fonts/TTF/" + dj,
          "/usr/share/fonts/dejavu-sans-mono-fonts/" + dj, "/usr/share/fonts/truetype/liberation/" + lib)
      }
      if emoji { return FirstExisting(LinuxEmoji) }
    } else if PlatOs.Win {
      let cut = w <= 325 ? 0 : w <= 375 ? 1 : w <= 500 ? 2 : w < 650 ? 3 : w < 800 ? 4 : 5
      let n = sans ? (italic ? WinSansItalic : WinSans)[cut]
        : mono ? (italic ? (w >= 550 ? "consolaz.ttf" : "consolai.ttf") : w >= 550 ? "consolab.ttf" : "consola.ttf")
        : emoji ? "seguiemj.ttf" : ""
      if n != "" { return FirstExisting(Path.Combine(WindowsFonts(), n)) }
    } else if PlatOs.Mac {
      if sans && reg {
        return FirstExisting("/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf")
      }
      if mono && reg { return FirstExisting("/System/Library/Fonts/Menlo.ttc") }
      if emoji { return FirstExisting("/System/Library/Fonts/Apple Color Emoji.ttc") }
    } else if PlatOs.Droid {
      if sans && reg { return FirstExisting("/system/fonts/Roboto-Regular.ttf") }
      if emoji { return FirstExisting("/system/fonts/NotoColorEmoji.ttf") }
    }
    return nil
  }

  private func FirstExisting(cands ...string) string? {
    for c in cands {
      if c.Length == 0 { continue }
      try { if File.Exists(c) && FileInfo(c).Length <= VulkanTextFont.MaxFontBytes { return c } }
      catch (_ Exception) { }
    }
    return nil
  }

  private func FontEntries() []FontEntry {
    lock gate {
      if explicitFiles || entries.Length != 0 { return entries }
      let res = List[FontEntry]()
      if PlatOs.Win {
        AddRegistered(Registry.LocalMachine, res)
        AddRegistered(Registry.CurrentUser, res)
        entries = res.ToArray()
        return entries
      }
      let home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
      let roots = PlatOs.Mac ? []string{
          "/System/Library/Fonts", "/System/Library/Fonts/Supplemental", "/Library/Fonts",
          home.Length != 0 ? Path.Combine(home, "Library", "Fonts") : "",
        } : PlatOs.Droid ? []string{ "/system/fonts", "/product/fonts" }
        : []string{
          "/usr/share/fonts", "/usr/local/share/fonts",
          home.Length != 0 ? Path.Combine(home, ".fonts") : "",
          home.Length != 0 ? Path.Combine(home, ".local", "share", "fonts") : "",
        }
      let seen = HashSet[string](StringComparer.Ordinal)
      let opts = EnumerationOptions{ RecurseSubdirectories: true, IgnoreInaccessible: true }
      for root in roots {
        if root.Length == 0 { continue }
        let norm = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root))
        if !seen.Add(norm) || !Directory.Exists(norm) { continue }
        try {
          for file in Directory.EnumerateFiles(norm, "*.*", opts) {
            if IsUsable(file) { res.Add(CreateEntry(file, 0u, Path.GetFileNameWithoutExtension(file))) }
          }
        } catch (err Exception) when (err is IOException || err is UnauthorizedAccessException) { }
      }
      entries = res.ToArray()
      return entries
    }
  }

  shared {
    private let SansContains []string = "dejavusans adwaitasans liberationsans".Split(' ')
    private let SansStarts []string = "segoeui sfpro sfns arial".Split(' ')
    private let MonoStarts []string =
      "consola couriernew menlo monaco lucidaconsole sourcecodepro".Split(' ')
    private let EmojiContains []string = "notocoloremoji segoeuiemoji applecoloremoji".Split(' ')
    private let DroidRoboto []string =
      "roboto robotoregular robotobold robotoitalic robotobolditalic".Split(' ')
    private let DroidNoto []string =
      "notosans notosansregular notosansbold notosansitalic notosansbolditalic".Split(' ')
    // Segoe UI at 300, 350, 400, 600, 700, and 900
    private let WinSans []string =
      "segoeuil.ttf segoeuisl.ttf segoeui.ttf seguisb.ttf segoeuib.ttf seguibl.ttf".Split(' ')
    private let WinSansItalic []string =
      "seguili.ttf seguisli.ttf segoeuii.ttf seguisbi.ttf segoeuiz.ttf seguibli.ttf".Split(' ')
    // Windows font files copied to another system keep their short names.
    private let ShortNames [](string, string) = [](string, string){
      ("arialbd", "arialbold"), ("ariali", "arialitalic"), ("arialbi", "arialbolditalic"),
      ("segoeuib", "segoeuibold"), ("segoeuii", "segoeuiitalic"), ("segoeuiz", "segoeuibolditalic"),
      ("consola", "consolas"), ("consolab", "consolasbold"), ("consolai", "consolasitalic"),
      ("consolaz", "consolasbolditalic"),
    }
    private let Aliases [](string, string) = [](string, string){
      ("yugothic", "yugoth"), ("malgungothic", "malgun"),
      ("microsoftyahei", "msyh"), ("microsoftjhenghei", "msjh"),
    }
    private let LinuxDjSans []string =
      "DejaVuSans-BoldOblique.ttf DejaVuSans-Oblique.ttf DejaVuSans-Bold.ttf DejaVuSans.ttf".Split(' ')
    private let LinuxLibSans []string =
      "LiberationSans-BoldItalic.ttf LiberationSans-Italic.ttf LiberationSans-Bold.ttf LiberationSans-Regular.ttf"
        .Split(' ')
    private let LinuxEmoji []string = []string{
      "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
      "/usr/share/fonts/noto/NotoColorEmoji.ttf",
      "/usr/share/fonts/google-noto-emoji/NotoColorEmoji.ttf",
    }
    private let Weights [](string, int32) = [](string, int32){
      ("thin", 100), ("hairline", 100), ("extralight", 200), ("ultralight", 200), ("demilight", 350),
      ("semilight", 350), ("light", 300), ("black", 900), ("heavy", 900), ("extrabold", 800), ("ultrabold", 800),
      ("semibold", 600), ("demibold", 600), ("bold", 700), ("medium", 500),
    }

    private func HasAny(s string, list []string, starts bool) bool {
      for x in list { if starts ? s.StartsWith(x) : s.Contains(x) { return true } }
      return false
    }

    private func Norm(v string) string ->
      v.ToLowerInvariant().Replace(" ", "").Replace("-", "").Replace("_", "")

    private func WindowsFonts() string {
      let dir = Environment.GetFolderPath(Environment.SpecialFolder.Fonts)
      return dir.Length != 0 ? dir : "C:\\Windows\\Fonts"
    }

    // Windows shortens font file names, such as seguisb.ttf for Segoe UI Semibold, and lists the full names here.
    private func AddRegistered(root RegistryKey, res List[FontEntry]) {
      using let key = root.OpenSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts")
      if key == nil { return }
      for value in key.GetValueNames() {
        guard let name = key.GetValue(value) as string else { continue }
        let file = Path.Combine(WindowsFonts(), name)
        if !IsUsable(file) { continue }
        let ext = Path.GetExtension(file).ToLowerInvariant()
        if ext == ".ttc" || ext == ".otc" {
          AddCollection(file, res)
          continue
        }
        let end = value.LastIndexOf(" (")
        res.Add(CreateEntry(file, 0u, end > 0 ? value[.. end] : value))
      }
    }

    // The list can name the fonts of a collection in another order than the file, so read their names from the file.
    private func AddCollection(file string, res List[FontEntry]) {
      try {
        using let src = File.OpenRead(file)
        let head = ReadAt(src, 0L, 12)
        if Encoding.ASCII.GetString(head, 0, 4) != "ttcf" { return }
        let count = int32(BigEndian32(head, 8))
        let faces = ReadAt(src, 12L, count * 4)
        for i in 0 ... count {
          if let name = FullName(src, int64(BigEndian32(faces, i * 4))) { res.Add(CreateEntry(file, uint32(i), name)) }
        }
      } catch (err Exception) when (err is IOException || err is UnauthorizedAccessException
        || err is ArgumentException || err is OverflowException) { }
    }

    private func FullName(src FileStream, face int64) string? {
      let tables = int32(BigEndian16(ReadAt(src, face + 4L, 2), 0))
      let dir = ReadAt(src, face + 12L, tables * 16)
      for t in 0 ... tables {
        if Encoding.ASCII.GetString(dir, t * 16, 4) != "name" { continue }
        let names = ReadAt(src, int64(BigEndian32(dir, t * 16 + 8)), int32(BigEndian32(dir, t * 16 + 12)))
        let text = int32(BigEndian16(names, 4))
        for i in 0 ... int32(BigEndian16(names, 2)) {
          // Windows platform, US English, full font name
          let rec = 6 + i * 12
          if BigEndian16(names, rec) != 3 || BigEndian16(names, rec + 4) != 0x409
            || BigEndian16(names, rec + 6) != 4 { continue }
          return Encoding.BigEndianUnicode.GetString(names,
            text + int32(BigEndian16(names, rec + 10)), int32(BigEndian16(names, rec + 8)))
        }
      }
      return nil
    }

    private func ReadAt(src FileStream, at int64, count int32) []uint8 {
      if count > src.Length - at { throw EndOfStreamException() }
      let bytes = [count]uint8
      src.Position = at
      src.ReadExactly(bytes)
      return bytes
    }

    private func BigEndian16(b []uint8, at int32) uint16 ->
      BinaryPrimitives.ReadUInt16BigEndian(ReadOnlySpan[uint8](b, at, 2))
    private func BigEndian32(b []uint8, at int32) uint32 ->
      BinaryPrimitives.ReadUInt32BigEndian(ReadOnlySpan[uint8](b, at, 4))

    private func IsUsable(file string) bool {
      let ext = Path.GetExtension(file).ToLowerInvariant()
      if ext != ".ttf" && ext != ".otf" && ext != ".ttc" && ext != ".otc" { return false }
      try { return FileInfo(file).Length <= VulkanTextFont.MaxFontBytes }
      catch (err Exception) when (err is IOException || err is UnauthorizedAccessException) { return false }
    }

    private func CreateEntry(file string, face uint32, name string) FontEntry {
      var stem = Norm(name)
      for s in ShortNames { if stem == s.Item1 { stem = s.Item2 } }
      let slanted = stem.Contains("italic") || stem.Contains("oblique")
      var family = stem.Replace("italic", "").Replace("oblique", "").Replace("regular", "")
      var w = 400
      for p in Weights {
        if stem.Contains(p.Item1) {
          w = p.Item2
          family = family.Replace(p.Item1, "")
          break
        }
      }
      return FontEntry(file, face, stem, family, w, slanted)
    }
  }
}

internal data struct SystemFontMatch(Path string, FaceIndex uint32) { }

internal interface IPlatformSystemFontResolver {
  func Find(family string, weight int32, italic bool) SystemFontMatch?;
  func MatchFallback(text ReadOnlySpan[char], family string, weight int32, italic bool,
    language string) SystemFontMatch?;
}

internal shared class SystemFontResolvers {
  private let current FileSystemFontResolver = FileSystemFontResolver()
  private var testOverride FileSystemFontResolver?
  internal var PlatformResolver IPlatformSystemFontResolver?
  internal func Current() FileSystemFontResolver -> testOverride ?? current
  internal func ActivePlatformResolver() IPlatformSystemFontResolver? ->
    testOverride == nil ? PlatformResolver : nil
  internal func SetTestOverride(resolver FileSystemFontResolver?) { testOverride = resolver }
}
