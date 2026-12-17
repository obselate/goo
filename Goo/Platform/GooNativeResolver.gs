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
  internal func Initialize() -> EnsureRegistered()

  internal func EnsureRegistered() {
    if PlatOs.Droid || OperatingSystem.IsBrowser() || (PlatOs.Lin && !RuntimeFeature.IsDynamicCodeSupported) {
      return
    }
    lock (sync) {
      if registered { return }
      registered = true
      NativeLibrary.SetDllImportResolver(
        typeof(GooNativeResolver).Assembly, (n, a, s) -> Resolve(n, a, s))
    }
  }

  internal func BaseDirectory() string {
    if RuntimeFeature.IsDynamicCodeSupported {
      let dir = Path.GetDirectoryName(typeof(GooNativeResolver).Assembly.Location)
      if !String.IsNullOrEmpty(dir) { return dir }
    }
    return AppContext.BaseDirectory
  }

  internal func DesktopRid() string ->
    (PlatOs.Win ? "win" : PlatOs.Mac ? "osx" : "linux") + "-"
      + RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant()

  internal func PlatformFileName(logicalName string) string? ->
    logicalName == "libMoltenVK.dylib" ? logicalName
      : logicalName != "SDL3" && logicalName != "goo-harfbuzz" && logicalName != "goo-harfbuzz-gpu" ? nil
      : PlatOs.Win ? logicalName + ".dll"
      : PlatOs.Mac ? "lib" + logicalName + ".dylib" : "lib" + logicalName + ".so"

  private func SearchDirs() []string {
    let dir = BaseDirectory()
    let rid = DesktopRid()
    let extra = ((AppContext.GetData("NATIVE_DLL_SEARCH_DIRECTORIES") as string?) ?? "")
      .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
    let dirs = [4 + extra.Length]string
    dirs[0] = dir
    dirs[1] = Path.Combine(dir, "runtimes", rid, "native")
    dirs[2] = Path.GetFullPath(Path.Combine(dir, "..", "runtimes", rid, "native"))
    dirs[3] = Path.GetFullPath(Path.Combine(dir, "..", "..", "runtimes", rid, "native"))
    Array.Copy(extra, 0, dirs, 4, extra.Length)
    return dirs
  }

  internal func TryFindLibraryPath(fileName string) string? {
    for dir in SearchDirs() {
      let p = Path.Combine(dir, fileName)
      if File.Exists(p) { return p }
    }
    return nil
  }

  internal func LoadRequiredSdl() nint {
    let loaded = TryLoad("SDL3", ref sdlHandle)
    if loaded != nint(0) { return loaded }
    let name = PlatformFileName("SDL3")!!
    throw DllNotFoundException("Goo could not find its bundled SDL file '" + name
      + "'. Searched directories: " + String.Join(", ", SearchDirs())
      + ". In a Goo Linux source checkout, run: "
      + "bash .github/scripts/build-sdl-linux-x64.sh artifacts/native/libSDL3.so"
      + ". A NativeAOT source build must import Goo/Goo.targets.")
  }

  internal func RegisterSdlResolver(target Assembly) {
    let handle = TryLoad("SDL3", ref sdlHandle)
    if handle != nint(0) {
      NativeLibrary.SetDllImportResolver(target, (name, _, _) -> name == "SDL3" ? handle : nint(0))
    }
  }

  private func Resolve(name string, requesting Assembly, searchPath DllImportSearchPath?) nint {
    if name == "SDL3" { return TryLoad("SDL3", ref sdlHandle) }
    if name == "goo-harfbuzz" { return TryLoad("goo-harfbuzz", ref harfbuzzHandle) }
    if name == "goo-harfbuzz-gpu" {
      let _ = TryLoad("goo-harfbuzz", ref harfbuzzHandle)
      return TryLoad("goo-harfbuzz-gpu", ref harfbuzzGpuHandle)
    }
    return nint(0)
  }

  private func TryLoad(logical string, ref slot nint) nint {
    lock (sync) {
      if slot != nint(0) { return slot }
      guard let file = PlatformFileName(logical), let path = TryFindLibraryPath(file) else { return nint(0) }
      slot = NativeLibrary.Load(path)
      return slot
    }
  }
}
