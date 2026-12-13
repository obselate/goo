import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Threading.Tasks

internal class SpirvValidator {
    private let path string

    private init(path string) {
        this.path = path
    }

    func Validate(input string) {
        let result = Run(path, []string{"--target-env", "vulkan1.3", input})
        RequireSuccess(path, result)
    }

    private data struct ToolResult(ExitCode int32, StandardOutput string, StandardError string) : IEquatable[
        SpirvValidator.ToolResult
    ] { }

    shared {
        func TryFind() SpirvValidator? {
            let path = TryFindTool("spirv-val")
            if path == nil {
                return nil
            }
            return SpirvValidator(path)
        }

        func Find() SpirvValidator {
            let found = TryFind()
            if found == nil {
                throw InvalidOperationException("Could not find spirv-val in VULKAN_SDK or PATH.")
            }
            return found
        }

        private func TryFindTool(executable string) string? {
            let names = if OperatingSystem.IsWindows() {
                []string{executable, executable + ".exe"}
            } else {
                []string{executable}
            }
            let sdk string? = Environment.GetEnvironmentVariable("VULKAN_SDK")
            if !string.IsNullOrWhiteSpace(sdk) {
                for directory in[]string{"bin", "Bin"} {
                    for name in names {
                        let candidate = Path.Combine(sdk, directory, name)
                        if File.Exists(candidate) {
                            return candidate
                        }
                    }
                }
            }
            let path string? = Environment.GetEnvironmentVariable("PATH")
            if !string.IsNullOrWhiteSpace(path) {
                for directory in path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries) {
                    for name in names {
                        let candidate = Path.Combine(directory, name)
                        if File.Exists(candidate) {
                            return candidate
                        }
                    }
                }
            }
            return nil
        }

        private func Run(path string, arguments IEnumerable[string]) SpirvValidator.ToolResult {
            let start = ProcessStartInfo{
                FileName: path,
                UseShellExecute: false,
                RedirectStandardOutput: true,
                RedirectStandardError: true,
                CreateNoWindow: true
            }
            for argument in arguments {
                start.ArgumentList.Add(argument)
            }
            using let process = Process.Start(start) ?? throw InvalidOperationException("Could not start $path")
            let outputTask = process.StandardOutput.ReadToEndAsync()
            let errorTask = process.StandardError.ReadToEndAsync()
            process.WaitForExit()
            Task.WaitAll(outputTask, errorTask)
            return SpirvValidator.ToolResult(process.ExitCode, outputTask.Result, errorTask.Result)
        }

        private func RequireSuccess(path string, result SpirvValidator.ToolResult) {
            if result.ExitCode == 0 {
                return
            }
            let detail = (result.StandardError + result.StandardOutput).Trim()
            throw InvalidOperationException(
                "${Path.GetFileName(path)} failed with exit code ${result.ExitCode}: $detail"
            )
        }
    }
}
