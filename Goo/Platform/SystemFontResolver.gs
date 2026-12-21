package Goo

import System
import System.Collections.Generic
import System.IO

internal sealed class FileSystemFontResolver {
  private data struct FontEntry(File string, Stem string, Weight int32, Slanted bool) { }

  private let gate object = Object()
  private let explicitFiles bool
  private let cache Dictionary[(string, int32, bool), string?] = Dictionary[(string, int32, bool), string?]()
  private var entries []FontEntry = []FontEntry{}

  internal init() { }

  internal init(fontFiles []string) {
    explicitFiles = true
    entries = [fontFiles.Length]FontEntry
    for i in 0 ... fontFiles.Length { entries[i] = CreateEntry(fontFiles[i]) }
  }

  public func Find(family string, weight int32, italic bool) string? {
    let req = Norm(family)
    let tw = Math.Clamp(weight, 100, 900)
    let key = (req, tw, italic)
    lock gate { if cache.TryGetValue(key, out var cached) { return cached } }
    if !explicitFiles && entries.Length == 0 {
      if let direct = TryDirect(req, tw, italic) {
        lock gate { cache[key] = direct }
        return direct
      }
    }
    var best string?
    var bestScore = Int32.MinValue
    var bestW = 0
    for e in FontEntries() {
      let fs = FamilyScore(e.Stem, req)
      if fs == 0 { continue }
      let score = fs * 1000 - Math.Abs(tw - e.Weight) - (italic == e.Slanted ? 0 : 1000)
      var take = best == nil || score > bestScore
      if !take && score == bestScore {
        take = e.Weight != bestW ? (tw <= 500 ? e.Weight < bestW : e.Weight > bestW)
          : String.CompareOrdinal(e.File, best!!) < 0
      }
      if take {
        best = e.File
        bestScore = score
        bestW = e.Weight
      }
    }
    lock gate { cache[key] = best }
    return best
  }

  private func FamilyScore(stem string, req string) int32 {
    if req == "" || req == "sansserif" || req == "sans" || req == "systemui" {
      var s = !stem.Contains("mono") && (HasAny(stem, SansContains, false) || HasAny(stem, SansStarts, true))
        ? 50 : 0
      if PlatOs.Droid {
        if stem.StartsWith("roboto[") || Array.IndexOf(DroidRoboto, stem) >= 0 { s = 80 }
        if Array.IndexOf(DroidNoto, stem) >= 0 { s = 60 }
      }
      return s
    }
    if req == "monospace" || req == "mono" {
      return (stem.Contains("mono") && !stem.Contains("propo") && !stem.StartsWith("monotype"))
        || HasAny(stem, MonoStarts, true) ? 50 : 0
    }
    if req == "segoeuiemoji" { return stem == "seguiemj" || stem.Contains("segoeuiemoji") ? 100 : 0 }
    if req == "emoji" { return stem == "seguiemj" || HasAny(stem, EmojiContains, false) ? 100 : 0 }
    if stem.Contains(req) { return 100 }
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
      var dir = Environment.GetFolderPath(Environment.SpecialFolder.Fonts)
      if dir.Length == 0 { dir = "C:\\Windows\\Fonts" }
      let n = sans ? (italic && w >= 600 ? "segoeuiz.ttf" : italic ? "segoeuii.ttf"
          : w >= 650 ? "segoeuib.ttf" : w >= 550 ? "segoeuisb.ttf"
          : w <= 350 ? "segoeuil.ttf" : "segoeui.ttf")
        : mono || req == "consolas" ? (italic && w >= 600 ? "consolaz.ttf"
          : italic ? "consolai.ttf" : w >= 600 ? "consolab.ttf" : "consola.ttf")
        : emoji || req == "segoeuiemoji" ? "seguiemj.ttf" : ""
      if n != "" { return FirstExisting(Path.Combine(dir, n)) }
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
      let home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
      let roots = PlatOs.Win ? []string{
          Environment.GetFolderPath(Environment.SpecialFolder.Fonts), "C:\\Windows\\Fonts",
          home.Length != 0 ? Path.Combine(home, "AppData", "Local", "Microsoft", "Windows", "Fonts") : "",
        } : PlatOs.Mac ? []string{
          "/System/Library/Fonts", "/System/Library/Fonts/Supplemental", "/Library/Fonts",
          home.Length != 0 ? Path.Combine(home, "Library", "Fonts") : "",
        } : PlatOs.Droid ? []string{ "/system/fonts", "/product/fonts" }
        : []string{
          "/usr/share/fonts", "/usr/local/share/fonts",
          home.Length != 0 ? Path.Combine(home, ".fonts") : "",
          home.Length != 0 ? Path.Combine(home, ".local", "share", "fonts") : "",
        }
      let seen = HashSet[string](PlatOs.Win ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal)
      let opts = EnumerationOptions{ RecurseSubdirectories: true, IgnoreInaccessible: true }
      for root in roots {
        if root.Length == 0 { continue }
        let norm = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root))
        if !seen.Add(norm) || !Directory.Exists(norm) { continue }
        try {
          for file in Directory.EnumerateFiles(norm, "*.*", opts) {
            let ext = Path.GetExtension(file).ToLowerInvariant()
            if ext != ".ttf" && ext != ".otf" && ext != ".ttc" && ext != ".otc" { continue }
            try { if FileInfo(file).Length <= VulkanTextFont.MaxFontBytes { res.Add(CreateEntry(file)) } }
            catch (err Exception) when (err is IOException || err is UnauthorizedAccessException) { }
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
    private let SlantedExact []string =
      "ariali arialbi segoeuii segoeuili segoeuisli segoeuiz consolai consolaz".Split(' ')
    private let BoldExact []string =
      "arialbd arialbi segoeuib segoeuibl segoeuiz consolab consolaz".Split(' ')
    private let Aliases [](string, string) = [](string, string){
      ("consolas", "consola"), ("yugothic", "yugoth"), ("malgungothic", "malgun"),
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
      ("light", 300), ("black", 900), ("heavy", 900), ("extrabold", 800), ("ultrabold", 800),
      ("semibold", 600), ("demibold", 600), ("bold", 700), ("medium", 500),
    }

    private func HasAny(s string, list []string, starts bool) bool {
      for x in list { if starts ? s.StartsWith(x) : s.Contains(x) { return true } }
      return false
    }

    private func Norm(v string) string ->
      v.ToLowerInvariant().Replace(" ", "").Replace("-", "").Replace("_", "")

    private func CreateEntry(file string) FontEntry {
      let stem = Norm(Path.GetFileNameWithoutExtension(file))
      let slanted = stem.Contains("italic") || stem.Contains("oblique")
        || Array.IndexOf(SlantedExact, stem) >= 0
      var w = 400
      for p in Weights {
        if stem.Contains(p.Item1) {
          w = p.Item2
          break
        }
      }
      if w == 400 { w = stem == "segoeuisb" ? 600 : Array.IndexOf(BoldExact, stem) >= 0 ? 700 : 400 }
      return FontEntry(file, stem, w, slanted)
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
