package Goo

import System
import System.IO
import System.Reflection
import System.Runtime.CompilerServices
import System.Runtime.InteropServices

internal shared class GooNativeResolver {
  private let sync object = Object()
  private var registered bool
  private var sdlHandle nint
  private var harfbuzzHandle nint
  private var harfbuzzGpuHandle nint

  @ModuleInitializer
  internal func Initialize() {
    EnsureRegistered()
  }

  internal func EnsureRegistered() {
    if OperatingSystem.IsAndroid() || OperatingSystem.IsBrowser() {
      return
    }
    if OperatingSystem.IsLinux() && !RuntimeFeature.IsDynamicCodeSupported {
      return
    }
    lock (sync) {
      if registered {
        return
      }
      registered = true
      NativeLibrary.SetDllImportResolver(typeof(GooNativeResolver).Assembly, Resolve)
    }
  }

  internal func BaseDirectory() string {
    if RuntimeFeature.IsDynamicCodeSupported {
      let location = typeof(GooNativeResolver).Assembly.Location
      if !String.IsNullOrEmpty(location) {
        let dir = Path.GetDirectoryName(location)
        if !String.IsNullOrEmpty(dir) {
          return dir
        }
      }
    }
    return AppContext.BaseDirectory
  }

  internal func DesktopRid() string {
    let os = if OperatingSystem.IsWindows() { "win" }
      else if OperatingSystem.IsMacOS() { "osx" }
      else { "linux" }
    return os + "-" + RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant()
  }

  internal func PlatformFileName(logicalName string) string? {
    if logicalName == "SDL3" {
      return if OperatingSystem.IsWindows() { "SDL3.dll" }
        else if OperatingSystem.IsMacOS() { "libSDL3.dylib" }
        else { "libSDL3.so" }
    }
    if logicalName == "goo-harfbuzz" {
      return if OperatingSystem.IsWindows() { "goo-harfbuzz.dll" }
        else if OperatingSystem.IsMacOS() { "libgoo-harfbuzz.dylib" }
        else { "libgoo-harfbuzz.so" }
    }
    if logicalName == "goo-harfbuzz-gpu" {
      return if OperatingSystem.IsWindows() { "goo-harfbuzz-gpu.dll" }
        else if OperatingSystem.IsMacOS() { "libgoo-harfbuzz-gpu.dylib" }
        else { "libgoo-harfbuzz-gpu.so" }
    }
    if logicalName == "libMoltenVK.dylib" {
      return "libMoltenVK.dylib"
    }
    return nil
  }

  internal func TryFindLibraryPath(fileName string) string? {
    let directory = BaseDirectory()
    let rid = DesktopRid()
    let direct = Path.Combine(directory, fileName)
    if File.Exists(direct) {
      return direct
    }
    let nested = Path.Combine(directory, "runtimes", rid, "native", fileName)
    if File.Exists(nested) {
      return nested
    }
    let parentNested = Path.GetFullPath(Path.Combine(directory, "..", "runtimes", rid, "native", fileName))
    if File.Exists(parentNested) {
      return parentNested
    }
    let grandparentNested = Path.GetFullPath(Path.Combine(directory, "..", "..", "runtimes", rid, "native", fileName))
    if File.Exists(grandparentNested) {
      return grandparentNested
    }
    let nativeDirectories = ((AppContext.GetData("NATIVE_DLL_SEARCH_DIRECTORIES") as string?) ?? "")
      .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
    for nativeDirectory in nativeDirectories {
      let candidate = Path.Combine(nativeDirectory, fileName)
      if File.Exists(candidate) {
        return candidate
      }
    }
    return nil
  }

  internal func LoadRequiredSdl() nint {
    let loaded = TryLoadSdl()
    if loaded != nint(0) {
      return loaded
    }
    let directory = BaseDirectory()
    let rid = DesktopRid()
    let name = PlatformFileName("SDL3")!!
    let grandparent = Path.GetFullPath(Path.Combine(directory, "..", "..", "runtimes", rid, "native"))
    let nativeDirectories = ((AppContext.GetData("NATIVE_DLL_SEARCH_DIRECTORIES") as string?) ?? "")
      .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
    throw DllNotFoundException("Goo could not find its bundled SDL file '" + name
      + "'. Searched directories: " + directory + ", "
      + Path.Combine(directory, "runtimes", rid, "native") + ", "
      + Path.GetFullPath(Path.Combine(directory, "..", "runtimes", rid, "native")) + ", "
      + grandparent
      + (if nativeDirectories.Length == 0 { "" } else { ", " + String.Join(", ", nativeDirectories) })
      + ". In a Goo Linux source checkout, run: "
      + "bash .github/scripts/build-sdl-linux-x64.sh artifacts/native/libSDL3.so"
      + ". A NativeAOT source build must import Goo/Goo.targets.")
  }

  internal func RegisterSdlResolver(target Assembly) {
    let handle = TryLoadSdl()
    if handle == nint(0) {
      return
    }
    NativeLibrary.SetDllImportResolver(target,
      (libraryName, requestingAssembly, searchPath) -> if libraryName == "SDL3" { handle } else { nint(0) })
  }

  private func Resolve(libraryName string, requestingAssembly Assembly, searchPath DllImportSearchPath?) nint {
    if libraryName == "SDL3" {
      return TryLoadSdl()
    }
    if libraryName == "goo-harfbuzz" {
      return TryLoadHarfBuzz()
    }
    if libraryName == "goo-harfbuzz-gpu" {
      return TryLoadHarfBuzzGpu()
    }
    return nint(0)
  }

  private func TryLoadSdl() nint {
    lock (sync) {
      if sdlHandle != nint(0) {
        return sdlHandle
      }
      guard let fileName = PlatformFileName("SDL3"), let path = TryFindLibraryPath(fileName) else {
        return nint(0)
      }
      sdlHandle = NativeLibrary.Load(path)
      return sdlHandle
    }
  }

  private func TryLoadHarfBuzz() nint {
    lock (sync) {
      if harfbuzzHandle != nint(0) {
        return harfbuzzHandle
      }
      guard let fileName = PlatformFileName("goo-harfbuzz"), let path = TryFindLibraryPath(fileName) else {
        return nint(0)
      }
      harfbuzzHandle = NativeLibrary.Load(path)
      return harfbuzzHandle
    }
  }

  private func TryLoadHarfBuzzGpu() nint {
    lock (sync) {
      if harfbuzzGpuHandle != nint(0) {
        return harfbuzzGpuHandle
      }
      let _ = TryLoadHarfBuzz()
      guard let fileName = PlatformFileName("goo-harfbuzz-gpu"), let path = TryFindLibraryPath(fileName) else {
        return nint(0)
      }
      harfbuzzGpuHandle = NativeLibrary.Load(path)
      return harfbuzzGpuHandle
    }
  }
}
