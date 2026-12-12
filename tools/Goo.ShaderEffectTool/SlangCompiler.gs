import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Threading.Tasks

internal class SlangCompiler {
    private let path string

    private init(path string) {
        this.path = path
    }

    func Compile(
        language string,
        input string,
        authoringRoot string,
        output string,
        sourceIndependent bool = false
    ) {
        if !((language == "slang" || language == "glsl")) {
            throw InvalidOperationException("Unsupported Slang compiler input language: $language")
        }
        let arguments = List[string]{
            "-lang",
            language,
            input,
            "-I",
            authoringRoot,
            "-entry",
            "main",
            "-stage",
            "fragment",
            "-target",
            "spirv",
            "-capability",
            "SPIRV_1_5",
            "-matrix-layout-row-major",
            "-fp-mode",
            "default",
            "-O2",
            "-Wall",
            "-Wpedantic",
            "-warnings-as-errors",
            "all",
            "-restrictive-capability-check",
            "-diagnostic-color",
            "never"
        }
        if language == "slang" {
            arguments.AddRange([]string{"-std", "2026"})
        } else {
            arguments.Insert(0, "-allow-glsl")
        }
        if sourceIndependent {
            arguments.AddRange([]string{"-D", "GOO_SOURCE_INDEPENDENT=1"})
        }
        arguments.AddRange([]string{"-o", output})
        let result = Run(path, arguments)
        RequireSuccess(path, result)
    }

    func CompileWgsl(
        language string,
        input string,
        authoringRoot string,
        output string,
        sourceIndependent bool = false
    ) {
        if !((language == "slang" || language == "glsl")) {
            throw InvalidOperationException("Unsupported Slang compiler input language: $language")
        }
        let arguments = List[string]{
            "-lang",
            language,
            input,
            "-I",
            authoringRoot,
            "-entry",
            "main",
            "-stage",
            "fragment",
            "-target",
            "wgsl",
            "-D",
            "GOO_WEBGPU=1",
            "-matrix-layout-row-major",
            "-fp-mode",
            "default",
            "-O2",
            "-Wall",
            "-Wpedantic",
            "-warnings-as-errors",
            "all",
            "-diagnostic-color",
            "never"
        }
        if language == "slang" {
            arguments.AddRange([]string{"-std", "2026"})
        } else {
            arguments.Insert(0, "-allow-glsl")
        }
        if sourceIndependent {
            arguments.AddRange([]string{"-D", "GOO_SOURCE_INDEPENDENT=1"})
        }
        arguments.AddRange([]string{"-o", output})
        let result = Run(path, arguments)
        RequireSuccess(path, result)
    }

    func TryValidateWgsl(wgslPath string) {
        let validator = TryFindOptionalTool("naga", "NAGA_SDK")
        if validator == nil {
            return
        }
        let result = Run(validator, []string{wgslPath})
        RequireSuccess(validator, result)
    }

    private func TryFindOptionalTool(executable string, envVar string) string? {
        let name = if OperatingSystem.IsWindows() {
            executable + ".exe"
        } else {
            executable
        }
        let sdk string? = Environment.GetEnvironmentVariable(envVar)
        if !string.IsNullOrWhiteSpace(sdk) {
            let candidate = Path.Combine(sdk, "bin", name)
            if File.Exists(candidate) {
                return Path.GetFullPath(candidate)
            }
        }
        let environmentPath string? = Environment.GetEnvironmentVariable("PATH")
        if !string.IsNullOrWhiteSpace(environmentPath) {
            for directory in environmentPath.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries) {
                let candidate = Path.Combine(directory, name)
                if File.Exists(candidate) {
                    return Path.GetFullPath(candidate)
                }
            }
        }
        return nil
    }

    private data struct ToolResult(ExitCode int32, StandardOutput string, StandardError string) : IEquatable[
        SlangCompiler.ToolResult
    ] { }

    shared {
        func Find() SlangCompiler {
            let path = FindTool("slangc")
            let version = Run(path, []string{"-version"})
            RequireSuccess(path, version)
            return SlangCompiler(path)
        }

        private func FindTool(executable string) string {
            let name = if OperatingSystem.IsWindows() {
                executable + ".exe"
            } else {
                executable
            }
            let sdk string? = Environment.GetEnvironmentVariable("SLANG_SDK")
            if !string.IsNullOrWhiteSpace(sdk) {
                let candidate = Path.Combine(sdk, "bin", name)
                if File.Exists(candidate) {
                    return Path.GetFullPath(candidate)
                }
            }
            let environmentPath string? = Environment.GetEnvironmentVariable("PATH")
            if !string.IsNullOrWhiteSpace(environmentPath) {
                for directory in environmentPath.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries) {
                    let candidate = Path.Combine(directory, name)
                    if File.Exists(candidate) {
                        return Path.GetFullPath(candidate)
                    }
                }
            }
            throw InvalidOperationException(
                "Could not find $name in SLANG_SDK or PATH. Install Slang from https://github.com/shader-slang/slang/releases"
            )
        }

        private func Run(executable string, arguments IEnumerable[string]) SlangCompiler.ToolResult {
            let start = ProcessStartInfo{
                FileName: executable,
                UseShellExecute: false,
                RedirectStandardOutput: true,
                RedirectStandardError: true,
                CreateNoWindow: true
            }
            for argument in arguments {
                start.ArgumentList.Add(argument)
            }
            using let process = Process.Start(start) ?? throw InvalidOperationException("Could not start $executable")
            let outputTask = process.StandardOutput.ReadToEndAsync()
            let errorTask = process.StandardError.ReadToEndAsync()
            process.WaitForExit()
            Task.WaitAll(outputTask, errorTask)
            return SlangCompiler.ToolResult(process.ExitCode, outputTask.Result, errorTask.Result)
        }

        private func RequireSuccess(executable string, result SlangCompiler.ToolResult) {
            if result.ExitCode == 0 {
                return
            }
            let detail = (result.StandardError + result.StandardOutput).Trim()
            throw InvalidOperationException(
                "${Path.GetFileName(executable)} failed with exit code ${result.ExitCode}: $detail"
            )
        }
    }
}
