package Goo

import System
import System.Collections.Generic
import System.IO

internal sealed class FileSystemFontResolver {
  private data struct FontEntry(File string, Stem string, Weight int32, Slanted bool) { }

  private let gate object = Object()
  private let explicitFiles bool
  private let queryCache Dictionary[(string, int32, bool), string?] = Dictionary[(string, int32, bool), string?]()
  private var entries []FontEntry = []FontEntry{}

  internal init() { }

  internal init(fontFiles []string) {
    explicitFiles = true
    entries = BuildEntries(fontFiles)
  }

  public func Find(family string, weight int32, italic bool) string? {
    let requested = normalize(family)
    let targetWeight = Math.Clamp(weight, 100, 900)
    let key = (requested, targetWeight, italic)
    lock gate {
      if queryCache.TryGetValue(key, out var cached) { return cached }
    }
    if !explicitFiles && entries.Length == 0 {
      if let direct = TryDirectLookup(requested, targetWeight, italic) {
        lock gate { queryCache[key] = direct }
        return direct
      }
    }
    let sansAliases = requested == "" || requested == "sansserif" || requested == "sans"
      || requested == "systemui"
    let monoAliases = requested == "monospace" || requested == "mono"
    let segoeEmojiAlias = requested == "segoeuiemoji"
    let emojiAlias = requested == "emoji"
    var best string?
    var bestScore int32 = Int32.MinValue
    var bestWeight int32
    for entry in FontEntries() {
      let stem = entry.Stem
      var familyScore int32
      if sansAliases {
        if !stem.Contains("mono") && (stem.Contains("dejavusans") || stem.Contains("adwaitasans")
          || stem.Contains("liberationsans") || stem.StartsWith("segoeui")
          || stem.StartsWith("sfpro") || stem.StartsWith("sfns")
          || stem.StartsWith("arial")) { familyScore = 50 }
        if OperatingSystem.IsAndroid() {
          if stem == "roboto" || stem == "robotoregular" || stem == "robotobold"
            || stem == "robotoitalic" || stem == "robotobolditalic"
            || stem.StartsWith("roboto[") { familyScore = 80 }
          if stem == "notosans" || stem == "notosansregular" || stem == "notosansbold"
            || stem == "notosansitalic" || stem == "notosansbolditalic" { familyScore = 60 }
        }
      } else if monoAliases {
        if (stem.Contains("mono") && !stem.Contains("propo") && !stem.StartsWith("monotype"))
          || stem.StartsWith("consola") || stem.StartsWith("couriernew")
          || stem.StartsWith("menlo") || stem.StartsWith("monaco")
          || stem.StartsWith("lucidaconsole") || stem.StartsWith("sourcecodepro") {
            familyScore = 50
          }
      } else if segoeEmojiAlias {
        if stem == "seguiemj" || stem.Contains("segoeuiemoji") {
          familyScore = 100
        }
      } else if emojiAlias {
        if stem.Contains("notocoloremoji") || stem == "seguiemj"
          || stem.Contains("segoeuiemoji") || stem.Contains("applecoloremoji") {
            familyScore = 100
          }
      } else if stem.Contains(requested)
        || (requested == "consolas" && stem.StartsWith("consola"))
        || (requested == "yugothic" && stem.StartsWith("yugoth"))
        || (requested == "malgungothic" && stem.StartsWith("malgun"))
        || (requested == "microsoftyahei" && stem.StartsWith("msyh"))
        || (requested == "microsoftjhenghei" && stem.StartsWith("msjh")) {
        familyScore = 100
      }
      if familyScore == 0 { continue }
      let faceWeight = entry.Weight
      let stylePenalty = if italic == entry.Slanted { 0 } else { 1000 }
      let score = familyScore * 1000 - Math.Abs(targetWeight - faceWeight)
        - stylePenalty
      var shouldReplace = best == nil || score > bestScore
      if !shouldReplace && score == bestScore {
        if faceWeight != bestWeight {
          shouldReplace = if targetWeight <= 500 { faceWeight < bestWeight }
            else { faceWeight > bestWeight }
        } else if let current = best {
          shouldReplace = String.CompareOrdinal(entry.File, current) < 0
        }
      }
      if shouldReplace {
        best = entry.File
        bestScore = score
        bestWeight = faceWeight
      }
    }
    lock gate { queryCache[key] = best }
    return best
  }

  private func TryDirectLookup(requested string, weight int32, italic bool) string? {
    let sans = requested == "" || requested == "sansserif" || requested == "sans" || requested == "systemui"
    let mono = requested == "monospace" || requested == "mono"
    let emoji = requested == "emoji"
    if OperatingSystem.IsLinux() {
      if sans {
        let candidates = if italic && weight >= 600 {
          []string{
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf",
            "/usr/share/fonts/TTF/DejaVuSans-BoldOblique.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-BoldOblique.ttf",
            "/usr/share/fonts/liberation/LiberationSans-BoldItalic.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf",
          }
        } else if italic {
          []string{
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
            "/usr/share/fonts/TTF/DejaVuSans-Oblique.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Oblique.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Italic.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf",
          }
        } else if weight >= 600 {
          []string{
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
          }
        } else if weight >= 350 && weight <= 500 {
          []string{
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/TTF/DejaVuSans.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",
            "/usr/share/fonts/adwaita-sans-fonts/AdwaitaSans-Regular.ttf",
            "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
          }
        } else {
          Array.Empty[string]()
        }
        return FirstExistingFont(candidates)
      }
      if mono && !italic {
        let candidates = if weight >= 600 {
          []string{
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
            "/usr/share/fonts/TTF/DejaVuSansMono-Bold.ttf",
            "/usr/share/fonts/dejavu-sans-mono-fonts/DejaVuSansMono-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
          }
        } else if weight >= 350 && weight <= 500 {
          []string{
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
            "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
            "/usr/share/fonts/dejavu-sans-mono-fonts/DejaVuSansMono.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
          }
        } else {
          Array.Empty[string]()
        }
        return FirstExistingFont(candidates)
      }
      if emoji {
        return FirstExistingFont([]string{
          "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
          "/usr/share/fonts/noto/NotoColorEmoji.ttf",
          "/usr/share/fonts/google-noto-emoji/NotoColorEmoji.ttf",
        })
      }
    } else if OperatingSystem.IsWindows() {
      var fontsDir = Environment.GetFolderPath(Environment.SpecialFolder.Fonts)
      if fontsDir.Length == 0 { fontsDir = "C:\\Windows\\Fonts" }
      if sans {
        let name = if italic && weight >= 600 { "segoeuiz.ttf" }
          else if italic { "segoeuii.ttf" }
          else if weight >= 650 { "segoeuib.ttf" }
          else if weight >= 550 { "segoeuisb.ttf" }
          else if weight <= 350 { "segoeuil.ttf" }
          else { "segoeui.ttf" }
        return FirstExistingFont([]string{Path.Combine(fontsDir, name)})
      }
      if mono || requested == "consolas" {
        let name = if italic && weight >= 600 { "consolaz.ttf" }
          else if italic { "consolai.ttf" }
          else if weight >= 600 { "consolab.ttf" }
          else { "consola.ttf" }
        return FirstExistingFont([]string{Path.Combine(fontsDir, name)})
      }
      if emoji || requested == "segoeuiemoji" {
        return FirstExistingFont([]string{Path.Combine(fontsDir, "seguiemj.ttf")})
      }
    } else if OperatingSystem.IsMacOS() {
      if sans && !italic && weight >= 350 && weight <= 500 {
        return FirstExistingFont([]string{
          "/System/Library/Fonts/SFNS.ttf",
          "/System/Library/Fonts/Supplemental/Arial.ttf",
        })
      }
      if mono && !italic && weight >= 350 && weight <= 500 {
        return FirstExistingFont([]string{"/System/Library/Fonts/Menlo.ttc"})
      }
      if emoji {
        return FirstExistingFont([]string{"/System/Library/Fonts/Apple Color Emoji.ttc"})
      }
    } else if OperatingSystem.IsAndroid() {
      if sans && !italic && weight >= 350 && weight <= 500 {
        return FirstExistingFont([]string{"/system/fonts/Roboto-Regular.ttf"})
      }
      if emoji {
        return FirstExistingFont([]string{"/system/fonts/NotoColorEmoji.ttf"})
      }
    }
    return nil
  }

  private func FirstExistingFont(candidates []string) string? {
    for candidate in candidates {
      try {
        if File.Exists(candidate) && FileInfo(candidate).Length <= VulkanTextFont.MaxFontBytes {
          return candidate
        }
      } catch (error Exception) { }
    }
    return nil
  }

  private func FontEntries() []FontEntry {
    lock gate {
      if explicitFiles || entries.Length != 0 { return entries }
      let result = List[FontEntry]()
      let profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
      let roots = List[string]()
      if OperatingSystem.IsWindows() {
        roots.Add(Environment.GetFolderPath(Environment.SpecialFolder.Fonts))
        roots.Add("C:\\Windows\\Fonts")
        if profile.Length != 0 {
          roots.Add(Path.Combine(profile, "AppData", "Local", "Microsoft", "Windows", "Fonts"))
        }
      } else if OperatingSystem.IsMacOS() {
        roots.Add("/System/Library/Fonts")
        roots.Add("/System/Library/Fonts/Supplemental")
        roots.Add("/Library/Fonts")
        if profile.Length != 0 { roots.Add(Path.Combine(profile, "Library", "Fonts")) }
      } else if OperatingSystem.IsAndroid() {
        roots.Add("/system/fonts")
        roots.Add("/product/fonts")
      } else {
        roots.Add("/usr/share/fonts")
        roots.Add("/usr/local/share/fonts")
        if profile.Length != 0 {
          roots.Add(Path.Combine(profile, ".fonts"))
          roots.Add(Path.Combine(profile, ".local", "share", "fonts"))
        }
      }
      let comparer = if OperatingSystem.IsWindows() { StringComparer.OrdinalIgnoreCase } else { StringComparer.Ordinal }
      let seenRoots = HashSet[string](comparer)
      for root in roots {
        if root.Length == 0 { continue }
        let normalizedRoot = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root))
        if !seenRoots.Add(normalizedRoot) || !Directory.Exists(normalizedRoot) { continue }
        try {
          let options = EnumerationOptions{ RecurseSubdirectories: true, IgnoreInaccessible: true }
          for file in Directory.EnumerateFiles(normalizedRoot, "*.*", options) {
            if !IsFontExtension(file) { continue }
            try {
              if FileInfo(file).Length <= VulkanTextFont.MaxFontBytes {
                result.Add(CreateEntry(file))
              }
            } catch (_ IOException) { } catch (_ UnauthorizedAccessException) { }
          }
        } catch (_ IOException) { } catch (_ UnauthorizedAccessException) { }
      }
      entries = result.ToArray()
      return entries
    }
  }

  private func BuildEntries(fontFiles []string) []FontEntry {
    let built = [fontFiles.Length]FontEntry
    for i in 0 ... fontFiles.Length { built[i] = CreateEntry(fontFiles[i]) }
    return built
  }

  private func CreateEntry(file string) FontEntry {
    let stem = normalize(Path.GetFileNameWithoutExtension(file))
    let slanted = stem.Contains("italic") || stem.Contains("oblique")
      || stem == "ariali" || stem == "arialbi" || stem == "segoeuii"
      || stem == "segoeuili" || stem == "segoeuisli" || stem == "segoeuiz"
      || stem == "consolai" || stem == "consolaz"
    return FontEntry(file, stem, FontWeight(stem), slanted)
  }

  private func IsFontExtension(file string) bool {
    let ext = Path.GetExtension(file)
    return ext.Equals(".ttf", StringComparison.OrdinalIgnoreCase)
      || ext.Equals(".otf", StringComparison.OrdinalIgnoreCase)
      || ext.Equals(".ttc", StringComparison.OrdinalIgnoreCase)
      || ext.Equals(".otc", StringComparison.OrdinalIgnoreCase)
  }

  private func normalize(value string) string ->
  value.ToLowerInvariant().Replace(" ", "").Replace("-", "").Replace("_", "")

  private func FontWeight(stem string) int32 {
    if stem.Contains("thin") || stem.Contains("hairline") { return 100 }
    if stem.Contains("extralight") || stem.Contains("ultralight") { return 200 }
    if stem.Contains("demilight") { return 350 }
    if stem.Contains("light") { return 300 }
    if stem.Contains("black") || stem.Contains("heavy") { return 900 }
    if stem.Contains("extrabold") || stem.Contains("ultrabold") { return 800 }
    if stem.Contains("semibold") || stem.Contains("demibold") || stem == "segoeuisb" {
      return 600
    }
    if stem.Contains("bold") || stem == "arialbd" || stem == "arialbi"
      || stem == "segoeuib" || stem == "segoeuibl" || stem == "segoeuiz"
      || stem == "consolab" || stem == "consolaz" {
        return 700
      }
    if stem.Contains("medium") { return 500 }
    return 400
  }
}

internal class SystemFontResolvers {
  shared {
    private let current FileSystemFontResolver = FileSystemFontResolver()
    private var testOverride FileSystemFontResolver?

    internal func Current() FileSystemFontResolver -> testOverride ?? current

    internal func SetTestOverride(resolver FileSystemFontResolver?) {
      testOverride = resolver
    }
  }
}
