package Goo

import System
import System.IO
import System.Reflection

/// Resolves embedded assets before files beside the application. Results are not cached.
public shared class Assets {
  /// Opens a manifest resource from assembly (defaulting to the entry assembly), then a file under AppContext.BaseDirectory.
  /// The caller disposes the stream. Rooted names and parent segments throw ArgumentException.
  /// @param name The application-relative asset path.
  /// @param assembly Optional resource assembly, or nil to search Assembly.GetEntryAssembly.
  /// @returns A readable stream for the asset.
  public func Open(name string, assembly Assembly? = nil) Stream {
    if String.IsNullOrWhiteSpace(name) { throw ArgumentException("Asset name required", "name") }
    let norm = name.Replace('\\', '/')
    if Path.IsPathRooted(norm) || (norm.Length >= 2 && norm[1] == ':') || "/$norm/".Contains("/../") {
      throw ArgumentException("Asset names must be relative without parent segments", "name")
    }
    let asm = assembly ?? Assembly.GetEntryAssembly()
    if let res = asm?.GetManifestResourceStream(norm) { return res }
    let path = Path.Combine(AppContext.BaseDirectory, norm)
    if File.Exists(path) { return File.OpenRead(path) }
    let asmName = asm?.FullName ?? "<none>"
    throw FileNotFoundException("Asset not found in '$asmName' as '$name' or '$path'.", path)
  }

  /// Reads an application-relative resource from assembly (defaulting to the entry assembly) or file under AppContext.BaseDirectory.
  /// @param name The application-relative asset path.
  /// @param assembly Optional resource assembly, or nil to search Assembly.GetEntryAssembly.
  /// @returns The complete asset bytes.
  public func ReadAllBytes(name string, assembly Assembly? = nil) []uint8 {
    using let s = Open(name, assembly)
    using let ms = MemoryStream()
    s.CopyTo(ms)
    return ms.ToArray()
  }
}
