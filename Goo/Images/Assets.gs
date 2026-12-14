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
    if String.IsNullOrWhiteSpace(name) { throw ArgumentException("An asset name is required", "name") }
    let normalized = name.Replace('\\', '/')
    if Path.IsPathRooted(normalized) || (normalized.Length >= 2 && normalized[1] == ':')
      || ("/" + normalized + "/").Contains("/../") {
      throw ArgumentException("Asset names must be application-relative without parent segments", "name")
    }
    let resolved = assembly ?? Assembly.GetEntryAssembly()
    if let asm = resolved {
      if let resource = asm.GetManifestResourceStream(normalized) { return resource }
    }
    let path = Path.Combine(AppContext.BaseDirectory, normalized)
    if File.Exists(path) { return File.OpenRead(path) }
    let asmName = resolved?.FullName ?? "<none>"
    throw FileNotFoundException("Asset not found in assembly '" + asmName
      + "' as '" + name + "' or at '" + path + "'.", path)
  }

  /// Reads an application-relative resource from assembly (defaulting to the entry assembly) or file under AppContext.BaseDirectory.
  /// @param name The application-relative asset path.
  /// @param assembly Optional resource assembly, or nil to search Assembly.GetEntryAssembly.
  /// @returns The complete asset bytes.
  public func ReadAllBytes(name string, assembly Assembly? = nil) []uint8 {
    using let stream = Open(name, assembly)
    using let bytes = MemoryStream()
    stream.CopyTo(bytes)
    return bytes.ToArray()
  }
}
