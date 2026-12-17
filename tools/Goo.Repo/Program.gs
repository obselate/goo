import System
import System.Diagnostics
import System.IO
import System.Linq
import System.Text.Json.Nodes

try { Repo.Execute(Environment.GetCommandLineArgs()[1 ..]) }
catch (err Exception) {
    Console.Error.WriteLine(err.Message)
    Environment.ExitCode = 1
}

internal shared class Repo {
    const Nat string = "artifacts/native/"
    const SdlSc string = ".github/scripts/build-sdl-"
    const Flg string = "-p:TreatWarningsAsErrors=true"
    let Root string = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../.."))
    let Lanes[]string = Sp("lint api gestures metadata core image devtools")

    func Sp(s string)[]string -> s.Split(' ')
    func P(a string, b string) string -> Path.Combine(a, b)
    func Out(s string) { Console.WriteLine(s) }
    func Ex(p string) bool -> File.Exists(p)
    func Env(n string) string -> Environment.GetEnvironmentVariable(n) ?? ""
    func Rel(p string) string -> P(Root, p)
    func Proj(n string) string -> "$n/${Path.GetFileName(n)}.gsproj"
    func FmtPath() string -> File.ReadAllText(P(AppContext.BaseDirectory, "formatter.path")).Trim()
    func Dotnet(args ...string) -> Run("dotnet", args)
    func Build(p string) -> Dotnet("build", Proj(p), "-c", "Release", Flg)
    func Test(n string) -> Dotnet("test", Proj("tests/$n"), "-c", "Release", Flg)
    func OnPath(n string) bool -> Env("PATH").Split(Path.PathSeparator).Any(d -> Ex(P(d, n)))
    func ReqLin(msg string) { if !OperatingSystem.IsLinux() { throw PlatformNotSupportedException(msg) } }

    func Execute(args[]string) {
        let verb = args.Length == 0 ? "help" : args[0]
        if !Sp("help --help -h doctor build check pack").Contains(verb) {
            throw ArgumentException("Unknown command: $verb. Use --help.")
        }
        if (verb is "help" or "--help" or "-h") || args[1 ..].Any(a -> a is "--help" or "-h") {
            Out("Usage: dotnet run --project tools/Goo.Repo -- <command>\n" +
                "  doctor                 Check tools and print fix commands\n" +
                "  build                  Build the desktop framework\n" +
                "  check --list           List CI check lanes\n" +
                "  check <lane>           Run one CI check lane\n" +
                "  pack                   Build pinned SDL inputs and pack Goo\n" +
                "Every command accepts --help. On Linux, GOO_BUILD_LOCK enables a shared flock build lock.")
            return
        }
        let rest = args[1 ..]
        if verb == "check" {
            if rest.Length != 1 || (rest[0] != "--list" && !Lanes.Contains(rest[0])) {
                throw ArgumentException("Expected check <lane> or check --list.")
            }
            if rest[0] == "--list" {
                Out(string.Join("\n", Lanes))
                return
            }
        } else if rest.Length != 0 { throw ArgumentException("$verb does not accept arguments.") }
        Directory.SetCurrentDirectory(Root)
        if verb == "doctor" {
            Doctor()
            return
        }
        let lockPath = Env("GOO_BUILD_LOCK")
        if OperatingSystem.IsLinux() && lockPath.Length != 0 && Env("GOO_REPO_BUILD_LOCK") != "1" {
            Environment.SetEnvironmentVariable("GOO_REPO_BUILD_LOCK", "1")
            Run("flock", []string{"--close", lockPath, "dotnet", typeof(Repo).Assembly.Location}
                .Concat(args).ToArray())
            return
        }
        let tmp = Rel("artifacts/repo-run-${Guid.NewGuid():N}")
        Directory.CreateDirectory(tmp)
        Environment.SetEnvironmentVariable("GOO_REPO_TEMP", tmp)
        try {
            if verb == "build" { Build("Goo") }
            else if verb == "check" { Check(rest[0]) }
            else if verb == "pack" { Pack() }
        } finally { Directory.Delete(tmp, true) }
    }

    func Run(exe string, args[]string) {
        Out("+ $exe " + string.Join(" ", args))
        let psi = ProcessStartInfo(exe){WorkingDirectory = Root}
        if exe == "bash" && args.Length != 0 &&
            (args[0] is "${SdlSc}linux-x64.sh" or "${SdlSc}windows.sh") {
            psi.Environment["TMPDIR"] = Env("GOO_REPO_TEMP")
        }
        for a in args { psi.ArgumentList.Add(a) }
        using let p = Process.Start(psi) ?? throw IOException("Could not start $exe")
        p.WaitForExit()
        if p.ExitCode != 0 { throw InvalidOperationException("$exe exited with code ${p.ExitCode}") }
    }

    func EnsureSdl(rel string, sc string, arch string? = nil) {
        let t = Nat + rel
        if !Ex(t) { Run("bash", arch != nil ? []string{SdlSc + sc, arch, t} : []string{SdlSc + sc, t}) }
    }

    func Check(lane string) {
        switch lane {
            case "lint" { Dotnet(FmtPath(), "--check", "apps", "templates") }
            case "api" {
                let (android, java) = (Env("ANDROID_HOME"), Env("JAVA_HOME"))
                if android.Length == 0 || java.Length == 0 {
                    throw InvalidOperationException(
                        "Android checks need ANDROID_HOME and JAVA_HOME. Run doctor for setup commands.")
                }
                Dotnet("build", Proj("Goo.Android"), "-c", "Release", Flg,
                    "-p:AndroidSdkDirectory=$android", "-p:JavaSdkDirectory=$java")
                Build("Goo.Wasm")
                Test("Goo.ApiContractTests")
            }
            case "gestures" {
                Dotnet("test", Proj("tests/Goo.CoreBehaviorTests"), "-c", "Release", Flg,
                    "--filter", "FullyQualifiedName~GestureFixtures")
            }
            case "metadata" {
                Dotnet("run", "--project", "tools/Goo.RepositoryChecks", "-c", "Release", "--", "onboarding")
            }
            case "image" { Test("Goo.ImageLoadingTests") }
            case "devtools" {
                Build("tools/Goo.DevTools.Cli")
                Test("Goo.DevTools.Cli.Tests")
            }
            case "core" {
                ReqLin("The core CI lane needs Linux. Use check gestures on this host.")
                EnsureSdl("libSDL3.so", "linux-x64.sh")
                Run("bash", []string{
                    ".github/scripts/with-headless-wayland.sh", "env", "SDL_VIDEODRIVER=wayland",
                    "LIBGL_ALWAYS_SOFTWARE=1", "VK_INSTANCE_LAYERS=VK_LAYER_KHRONOS_validation",
                    "LD_LIBRARY_PATH=${Rel("artifacts/native")}:${Env("LD_LIBRARY_PATH")}",
                    "dotnet", "test", Proj("tests/Goo.CoreBehaviorTests"), "-c", "Release", Flg,
                    "-p:GooLinuxSdlPath=${Rel("${Nat}libSDL3.so")}"
                })
            }
            case _ { }
        }
    }

    func Pack() {
        ReqLin("The Goo package needs Linux x64 to build its pinned SDL payload. Run pack on Linux x64.")
        EnsureSdl("libSDL3.so", "linux-x64.sh")
        EnsureSdl("win-x64/SDL3.dll", "windows.sh", "x64")
        EnsureSdl("win-arm64/SDL3.dll", "windows.sh", "arm64")
        Dotnet("pack", Proj("Goo"), "-c", "Release", "-o", "artifacts/packages",
            "-p:GooLinuxSdlPath=${Rel("${Nat}libSDL3.so")}",
            "-p:GooWindowsSdlPath=${Rel("${Nat}win-x64/SDL3.dll")}",
            "-p:GooWindowsArm64SdlPath=${Rel("${Nat}win-arm64/SDL3.dll")}")
    }

    func Doctor() {
        Out("Read-only prerequisite checks. Optional Android tools are separate from desktop docs.")
        var miss = 0
        const apt = "Ubuntu 24.04: sudo apt-get install -y "
        const dl = "mkdir -p artifacts && curl -fsSL https://dot.net/v1/dotnet-install.sh " +
            "-o artifacts/dotnet-install.sh && bash artifacts/dotnet-install.sh "
        let sdk = ReadCmd("dotnet", "--version").Trim()
        let reqSdk = JsonNode.Parse(File.ReadAllText("global.json"))!!["sdk"]!!["version"]!!.GetValue[string]()
        let rep = (n string, ok bool, fix string) -> {
            Out((ok ? "OK   " : "MISS ") + n)
            if !ok { Out("     Fix: $fix") }
            return ok ? 0 : 1
        }
        miss += rep(sdk.Length == 0 ? ".NET SDK $reqSdk or newer" : ".NET SDK $sdk",
            Version.TryParse(sdk, out var ver) && ver >= Version.Parse(reqSdk), "$dl--version $reqSdk")
        miss += rep("Microsoft.NETCore.App 10.0 runtime (required by the G# compiler)",
            ReadCmd("dotnet", "--list-runtimes").Split('\n')
                .Any(l -> l.StartsWith("Microsoft.NETCore.App 10.0.")),
            "$dl--runtime dotnet --channel 10.0")
        miss += rep("G# compiler and formatter", Ex(FmtPath()), "dotnet restore tools/Goo.Repo")
        if OperatingSystem.IsLinux() {
            const ld = "/usr/share/vulkan/explicit_layer.d"
            let font = ReadCmd("fc-match", "sans-serif")
            for (n, ok, fix) in [](string, bool, string){
                ("Native build tools",
                    Sp("cmake meson ninja cc pkg-config patch python3 readelf").All(OnPath),
                    apt + "build-essential cmake meson ninja-build pkg-config patch python3 binutils " +
                        "libxml2-dev libexpat1-dev libffi-dev libwayland-dev libxkbcommon-dev " +
                        "libdecor-0-dev libdbus-1-dev libibus-1.0-dev libgl1-mesa-dev libegl1"),
                ("Private display", (OnPath("kwin_wayland") || OnPath("weston")) && OnPath("dbus-run-session"),
                    apt + "kwin-wayland weston dbus-daemon"),
                ("Vulkan driver", ReadCmd("vulkaninfo", "--summary").Contains("deviceName"),
                    apt + "mesa-vulkan-drivers vulkan-tools"),
                ("Vulkan validation layer",
                    Directory.Exists(ld) && Directory.GetFiles(ld, "*validation*.json").Length != 0,
                    apt + "vulkan-validationlayers"),
                ("Fonts", font.Contains(".ttf") || font.Contains(".otf"),
                    apt + "fontconfig fonts-dejavu-core fonts-noto-color-emoji"),
                ("Pinned Linux SDL", Ex("${Nat}libSDL3.so"),
                    "bash ${SdlSc}linux-x64.sh ${Nat}libSDL3.so")
            } { miss += rep(n, ok, fix) }
        } else {
            Out("INFO Native desktop drivers: install the current vendor Vulkan driver. " +
                "Core CI checks run on Linux.")
        }
        let (tc, andr, java) = (Rel("artifacts/shader-toolchain"), Env("ANDROID_HOME"), Env("JAVA_HOME"))
        let jExe = P(P(java, "bin"), OperatingSystem.IsWindows() ? "java.exe" : "java")
        for (n, ok, fix) in [](string, bool, string){
            ("Shader tools (Gallery)", OnPath("slangc") && OnPath("spirv-val"),
                "bash .github/scripts/install-shader-toolchain-linux-x64.sh artifacts/shader-toolchain && " +
                    "export SLANG_SDK=${P(tc, "slang-2026.16")} VULKAN_SDK=${P(tc, "vulkan-sdk-1.4.357.0")}"),
            ("Android workload (optional)", ReadCmd("dotnet", "workload", "list").Contains("android"),
                "dotnet workload install android"),
            ("Android SDK (optional)", andr.Length != 0 && Directory.Exists(P(andr, "platforms")),
                "sdkmanager 'platform-tools' 'platforms;android-36' 'platforms;android-37.0' " +
                    "'build-tools;36.0.0' 'build-tools;37.0.0' && export ANDROID_HOME=~/Android/Sdk"),
            ("Java 21 (optional)", java.Length != 0 && ReadCmd(jExe, "-version").Contains("version \"21"),
                apt + "openjdk-21-jdk && export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64")
        } { rep(n, ok, fix) }
        Out(miss == 0 ? "Desktop prerequisites are ready."
            : "$miss desktop prerequisite checks need attention.")
        Environment.ExitCode = miss == 0 ? 0 : 1
    }

    func ReadCmd(exe string, args ...string) string {
        try {
            let psi = ProcessStartInfo(exe){RedirectStandardOutput = true, RedirectStandardError = true}
            for a in args { psi.ArgumentList.Add(a) }
            using let p = Process.Start(psi) ?? throw IOException(exe)
            let (o, e) = (p.StandardOutput.ReadToEndAsync(), p.StandardError.ReadToEndAsync())
            if !p.WaitForExit(15000) {
                p.Kill(true)
                return ""
            }
            return o.Result + e.Result
        } catch { return "" }
    }
}
