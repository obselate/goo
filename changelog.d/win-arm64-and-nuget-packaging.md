### Added
- Added native Windows ARM64 (`win-arm64`) runtime payloads (`SDL3.dll`, `goo-harfbuzz.dll`, `goo-harfbuzz-gpu.dll`), `goo package --target windows` ARM64 installer support, and native `windows-11-arm` CI verification.

### Fixed
- Centralized desktop native library resolution in `Goo` (`SDL3`, `goo-harfbuzz`, `goo-harfbuzz-gpu`, and `libMoltenVK.dylib`), fixing `dotnet run` and portable `dotnet publish` on clean `osx-arm64` hosts and `Goo.DevTools` (`goo diff` and `goo inspector`) across `linux-x64`, `win-x64`, `win-arm64`, and `osx-arm64`.
- Fixed `Goo.targets` to use `$(DOTNET_HOST_PATH)` when invoking `Goo.ShaderEffectTool` and to evaluate `<GooShaderEffect>` items inside a target.
- Rebuilt `Goo.Accessibility` Windows runtimes without `VCRUNTIME140.dll`, removed unused `osx-x64` AccessKit binaries, and stripped `lib/` and `ref/` stub assemblies from `Goo.Accessibility` and `Goo.Templates`.
- Fixed `Goo.Templates` `NativeAot.pubxml` and `Trimmed.pubxml` to default `RuntimeIdentifier` to `$(NETCoreSdkRuntimeIdentifier)` instead of hardcoding `linux-x64`.
