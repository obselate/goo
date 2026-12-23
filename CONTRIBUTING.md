# Contributing

```sh
git clone https://github.com/obselate/goo.git
cd goo
dotnet run --project tools/Goo.Repo -- doctor
dotnet run --project tools/Goo.Repo -- build
dotnet run --project tools/Goo.Repo -- check --list
dotnet run --project tools/Goo.Repo -- check tests
```

## Source setup

Install Git, the .NET 11 SDK selected by `global.json`, and the .NET 10 runtime. The G# SDK restores its compiler and formatter from NuGet. No bootstrap or global tool is needed. Package consumers and templates have their own SDK pins.

`doctor` checks prerequisites without changing the machine and prints fix commands. `build` uses checked-in SPIR-V and native text payloads. Gallery and custom shaders need the pinned [shader tools](docs/requirements.md#custom-shaders).

`check tests` uses the software renderer. `check gpu` uses the GPU renderer and, on Windows, opens native windows. CI runs it on Linux with software Vulkan and on macOS with Metal. Software Vulkan is not hardware performance evidence. Run native checks on their target OS.

Isolate outputs for parallel builds. Set `GOO_BUILD_LOCK` to serialize shared outputs. Goo.Repo owns `flock --close` for that lock. Do not wrap it in the same lock. Run Linux GUI apps through `.github/scripts/with-headless-wayland.sh`, never on the user's desktop. Set `GOO_WAYLAND_COMPOSITOR` to `kwin` or `sway` to choose its compositor.

For application publishing, NativeAOT prerequisites and supported trimmed JIT output, see [Shipping](docs/shipping.md).

## Checks

```sh
dotnet run --project tools/Goo.Repo -- check tests
dotnet run --project tools/Goo.Repo -- check lint
```

| Command | Work |
| --- | --- |
| `doctor` | Read-only prerequisite checks and fix commands |
| `build` | Release framework build |
| `check --list` | Named CI lanes |
| `check <lane>` | Focused CI command and environment |
| `pack` | On Linux x64, build pinned Linux x64 and Windows SDL inputs, then pack Goo. The static Linux, Linux ARM64, and macOS payloads must already be in `artifacts/native`. |

| Lane | Checks |
| --- | --- |
| `lint` | G# formatter check of `apps` and `templates` |
| `api` | Android and Wasm builds, then the public API contract |
| `metadata` | Onboarding metadata, release versions, and local Markdown links |
| `tests` | API, behavior, and software golden tests |
| `gpu` | GPU golden parity and native Windows window tests |
| `vulkan` | Alias of `gpu` |

Run only checks affected by the change. Each command accepts `--help`. The `api` lane needs the Android workload, `ANDROID_HOME`, and Java 21 in `JAVA_HOME`. The [CI workflow](.github/workflows/ci.yml) owns the full native, package, rendering, Android, Wasm, and macOS matrix.

To run part of the suite, build `tests/Goo.Tests` and pass `--mode=all|api|behavior|goldens|gpu` or `--filter=<substring>`:

```sh
dotnet build tests/Goo.Tests/Goo.Tests.gsproj -c Release
dotnet tests/Goo.Tests/bin/Release/net10.0/Goo.Tests.dll --mode=behavior --filter=Wheel
```

| Change | Local check |
| --- | --- |
| Changelog or metadata | `dotnet run --project tools/Goo.Repo -- check metadata` |
| Public API | Update `tests/Goo.Tests/PublicApiSnapshot.txt`, then `dotnet run --project tools/Goo.Repo -- check api` |
| G# source | `dotnet run --project tools/Goo.Repo -- check lint`, then build each touched project |
| Release preparation | Follow [Releasing Goo](.github/RELEASING.md) |

Limit formatting to changed files. Do not bulk-format core source. See [code conventions](CONVENTIONS.md).

### Android checks

Build pinned Android text payloads with NDK `27.2.12479018`, Meson, Ninja,
Python 3 and archive tools:

```sh
bash .github/scripts/build-text-native-android.sh android-arm64 Goo/Runtime/Vulkan/android-arm64 "$ANDROID_NDK_HOME"
bash .github/scripts/build-text-native-android.sh android-arm Goo/Runtime/Vulkan/android-arm "$ANDROID_NDK_HOME"
bash .github/scripts/build-text-native-android.sh android-x64 Goo/Runtime/Vulkan/android-x64 "$ANDROID_NDK_HOME"
```

The `targets-wasm-android` job in the [CI workflow](.github/workflows/ci.yml) builds the Android starter template against the source projects. Do the same locally, then check the APK or AAB:

```sh
dotnet run --project tools/Goo.RepositoryChecks -c Release -- android path/to/App-Signed.apk
"$ANDROID_HOME/build-tools/36.0.0/zipalign" -c -P 16 -v 4 path/to/App-Signed.apk
```

The package checker verifies payload provenance, ABI, dependencies and page alignment.
For one ABI, pass `--abi arm64-v8a`, `--abi armeabi-v7a`, or `--abi x86_64`. APK alignment is separate from AAB checks.

Package and ABI checks do not prove device behavior. On a compatible Vulkan device, also check first-frame
text/images, taps, touch scrolling, selection/composition, password privacy, rotation, background/resume and
Surface replacement. Increment the counter before replacing only the Surface and check that its value remains.
Record device model, API level, ABI, package revision, and result, plus any untested combinations.

## DevTools and plugin

```sh
dotnet build tools/Goo.DevTools.Cli -c Release
```

The CLI build includes the inspector. For a source inspector, use the target flags from `goo inspector`. `--help` and `--version` exit before window creation. With no matching app, it opens disconnected for trace import.

| Setting | Use |
| --- | --- |
| `GOO_CLI` | CLI command used by the plugin host. Point it at the built CLI for source work. |
| `GOO_SOURCE_ROOT` | Standalone Goo checkout used by plugin source tools when `repository` is omitted. Defaults to bundled references. |
| `GOO_DEVTOOLS_SAMPLE=1` | Inspector fixture data without a target. |
| `GOO_DEVTOOLS_DIR` | Custom runtime descriptor directory. Set it for both the app and plugin server. |
| `GOO_DEVTOOLS_INSPECTOR` | Custom inspector executable or DLL. The CLI uses the bundled inspector by default. |

Verify the plugin in private headless Wayland:

```sh
.github/scripts/with-headless-wayland.sh dotnet run --project tools/Goo.DevTools.Cli -c Release -- mcp --plugin-root plugins/goo --verify
```

| Source | Responsibility |
| --- | --- |
| `tools/Goo.DevTools.Cli/CommandLine.gs` | Options, parser, help and CLI reference |
| `tools/Goo.DevTools.Cli/Discovery.gs` | Discovery and target selection |
| `tools/Goo.DevTools.Cli/CliApplication.gs` | Launch and runtime commands |
| `apps/Goo.DevTools/Program.gs` | Inspector validation and startup |
| `apps/Goo.DevTools/DiagnosticWire.gs` | Inspector transport |


## Submitting changes

- Agree on behavior, API or architecture changes in an issue. Small docs-only changes can use a focused PR.
- Link the issue and use the pull request template.
- Keep the diff focused and check changed behavior. Include required API docs and generated output.
- Add a `changelog.d/<branch-or-pr>.md` fragment for release-note changes. Use lowercase names with hyphens. CI does not check for a missing fragment, and `check metadata` does not validate fragments.
- Do not edit `CHANGELOG.md` for pending changes. Breaking changes and exact adaptation steps go in the fragment. Do not create migration pages.

```md
## Fixed

- Keep queued diagnostics connections alive when a client disconnects.
```

Use one `## Added`, `## Changed`, `## Fixed` or `## Removed` heading per fragment and one line per bullet. `release --write` validates and joins fragments, then deletes them. Release PRs consume fragments instead of adding one.

AI-generated code is accepted. Write the issue in your own words and explain the behavior you understand.
