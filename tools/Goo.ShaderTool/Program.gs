import System
import System.IO
import System.Linq
import System.Text.RegularExpressions

internal shared class Program {
    func Main(args[]string) int32 {
        try {
            if (args.Length == 2 || args.Length == 3) && args[0] == "validate" {
                Validate(args[1], ParseBoolArg(args, 2))
                return 0
            }
            if args.Length == 4 && args[0] == "compile" {
                Compile(args[1], args[2], args[3])
                return 0
            }
            if args.Length == 3 && args[0] == "compilecheck" {
                CompileCheck(args[1], args[2])
                return 0
            }
            Console.Error.WriteLine(
                "Usage: Goo.ShaderTool <compile SOURCE.slang AUTHORING_ROOT OUTPUT.gsp|compilecheck SOURCE.slang AUTHORING_ROOT|validate INPUT.spv [SOURCE_INDEPENDENT]>"
            )
            return 2
        } catch (error Exception) {
            Console.Error.WriteLine(error.Message)
            return 1
        }
    }

    private func ParseBoolArg(args[]string, index int32) bool -> args.Length > index && bool.Parse(
        if args[index].Length == 0 {
            "false"
        } else {
            args[index]
        }
    )

    private func DetectsReplacesBackdrop(sourcePath string) bool {
        let text = File.ReadAllText(sourcePath).Replace("\r\n", "\n")
        let noBlockComments = Regex.Replace(text, `/\*[\s\S]*?\*/`, "")
        let noComments = Regex.Replace(noBlockComments, `//[^\n]*`, "")
        return Regex.IsMatch(noComments, `^\s*#\s*define\s+GOO_REPLACES_BACKDROP\b`, RegexOptions.Multiline)
    }

    private func Compile(input string, authoringRoot string, outputProgram string) {
        let sourcePath = Path.GetFullPath(input)
        let includePath = Path.GetFullPath(authoringRoot)
        if !File.Exists(sourcePath) {
            throw FileNotFoundException("Shader source does not exist", sourcePath)
        }
        if !Directory.Exists(includePath) {
            throw DirectoryNotFoundException("Shader authoring root does not exist: $includePath")
        }
        if !Path.GetExtension(sourcePath).Equals(".slang", StringComparison.OrdinalIgnoreCase) {
            throw InvalidOperationException("Goo shader source extension must be .slang")
        }
        let authoringModule = Path.Combine(includePath, "goo.slang")
        if !File.Exists(authoringModule) {
            throw FileNotFoundException("Goo shader authoring module is missing", authoringModule)
        }
        let replacesBackdrop = DetectsReplacesBackdrop(sourcePath)
        let compiler = SlangCompiler.Find()
        let validator = SpirvValidator.TryFind()
        let temporary = Path.Combine(Path.GetTempPath(), "goo-shader-${Guid.NewGuid():N}.spv")
        let temporaryWgsl = Path.Combine(Path.GetTempPath(), "goo-shader-${Guid.NewGuid():N}.wgsl")
        try {
            compiler.Compile(sourcePath, includePath, temporary)
            if let activeValidator = validator {
                activeValidator.Validate(temporary)
            }
            let spirv = File.ReadAllBytes(temporary)
            let reflection = SpirvReflection.Read(spirv, true)
            let sourceIndependent = !reflection.Descriptors.Any(d -> d.Set < 2)
            EffectAbi.Validate(reflection, sourceIndependent)
            compiler.CompileWgsl(sourcePath, includePath, temporaryWgsl, sourceIndependent)
            compiler.TryValidateWgsl(temporaryWgsl)
            let wgsl = File.ReadAllBytes(temporaryWgsl)
            WriteAtomic(outputProgram, ShaderBundle.Create(spirv, wgsl, sourceIndependent, replacesBackdrop))
            Console.WriteLine("Compiled $input")
        } finally {
            if File.Exists(temporary) {
                File.Delete(temporary)
            }
            if File.Exists(temporaryWgsl) {
                File.Delete(temporaryWgsl)
            }
        }
    }

    private func CompileCheck(input string, authoringRoot string) {
        let directory = Path.Combine(Path.GetTempPath(), "goo-shader-compilecheck-${Guid.NewGuid():N}")
        Directory.CreateDirectory(directory)
        let firstProgram = Path.Combine(directory, "first.gsp")
        let secondProgram = Path.Combine(directory, "second.gsp")
        try {
            Compile(input, authoringRoot, firstProgram)
            Compile(input, authoringRoot, secondProgram)
            RequireEqual(firstProgram, secondProgram)
        } finally {
            Directory.Delete(directory, true)
        }
        Console.WriteLine("Compile check passed for $input")
    }

    private func Validate(input string, sourceIndependent bool) {
        let path = Path.GetFullPath(input)
        if !File.Exists(path) {
            throw FileNotFoundException("Shader SPIR-V input does not exist", path)
        }
        SpirvValidator.Find().Validate(path)
        let spirv = File.ReadAllBytes(path)
        let reflection = SpirvReflection.Read(spirv, true)
        EffectAbi.Validate(reflection, sourceIndependent)
        Console.WriteLine("Validated $input")
    }

    private func RequireEqual(first string, second string) {
        if !File.ReadAllBytes(first).AsSpan().SequenceEqual(File.ReadAllBytes(second)) {
            throw InvalidOperationException(
                "Shader compile output is not deterministic: ${Path.GetFileName(first)}"
            )
        }
    }

    private func WriteAtomic(output string, bytes[]uint8) {
        let path = Path.GetFullPath(output)
        let directory = Path.GetDirectoryName(path) ??
            throw InvalidOperationException("Shader output has no parent directory")
        Directory.CreateDirectory(directory)
        let temporary = Path.Combine(directory, ".${Path.GetFileName(path)}.${Guid.NewGuid():N}.tmp")
        try {
            File.WriteAllBytes(temporary, bytes)
            File.Move(temporary, path, true)
        } finally {
            if File.Exists(temporary) {
                File.Delete(temporary)
            }
        }
    }
}
