import System
import System.IO

internal shared class Program {
    func Main(args[]string) int32 {
        try {
            if (args.Length == 2 || args.Length == 3) && args[0] == "validate" {
                Validate(args[1], SourceIndependent(args, 2))
                return 0
            }
            if (args.Length == 4 || args.Length == 5) && args[0] == "compile" {
                Compile(args[1], args[2], args[3], SourceIndependent(args, 4))
                return 0
            }
            if (args.Length == 3 || args.Length == 4) && args[0] == "compilecheck" {
                CompileCheck(args[1], args[2], SourceIndependent(args, 3))
                return 0
            }
            Console.Error.WriteLine(
                "Usage: Goo.ShaderEffectTool <compile SOURCE AUTHORING_ROOT OUTPUT.goo-effect [SOURCE_INDEPENDENT]|compilecheck SOURCE AUTHORING_ROOT [SOURCE_INDEPENDENT]|validate INPUT.spv [SOURCE_INDEPENDENT]>"
            )
            return 2
        } catch (error Exception) {
            Console.Error.WriteLine(error.Message)
            return 1
        }
    }

    private func SourceIndependent(args[]string, index int32) bool -> args.Length > index && bool.Parse(
        if args[index].Length == 0 {
            "false"
        } else {
            args[index]
        }
    )

    private func ValidateSpirv(input string, validator SpirvValidator?, sourceIndependent bool = false)[]uint8 {
        let path = Path.GetFullPath(input)
        if !File.Exists(path) {
            throw FileNotFoundException("ShaderEffect SPIR-V input does not exist", path)
        }
        if let activeValidator = validator {
            activeValidator.Validate(path)
        }
        let spirv = File.ReadAllBytes(path)
        let reflection = SpirvReflection.Read(spirv, true)
        EffectAbi.Validate(reflection, sourceIndependent)
        return spirv
    }

    private func Compile(
        input string,
        authoringRoot string,
        outputProgram string,
        sourceIndependent bool = false
    ) {
        let sourcePath = Path.GetFullPath(input)
        let includePath = Path.GetFullPath(authoringRoot)
        if !File.Exists(sourcePath) {
            throw FileNotFoundException("ShaderEffect source does not exist", sourcePath)
        }
        if !Directory.Exists(includePath) {
            throw DirectoryNotFoundException("ShaderEffect authoring root does not exist: $includePath")
        }
        let language = SourceLanguage(sourcePath)
        let authoringName = if language == "glsl" {
            "goo_effect.glsl"
        } else {
            "goo_effect.slang"
        }
        let authoringModule = Path.Combine(includePath, authoringName)
        if !File.Exists(authoringModule) {
            throw FileNotFoundException("Goo authoring module is missing", authoringModule)
        }
        let compiler = SlangCompiler.Find()
        let validator = SpirvValidator.TryFind()
        let temporary = Path.Combine(Path.GetTempPath(), "goo-shader-effect-${Guid.NewGuid():N}.spv")
        let temporaryWgsl = Path.Combine(Path.GetTempPath(), "goo-shader-effect-${Guid.NewGuid():N}.wgsl")
        try {
            compiler.Compile(language, sourcePath, includePath, temporary, sourceIndependent)
            let spirv = ValidateSpirv(temporary, validator, sourceIndependent)
            compiler.CompileWgsl(language, sourcePath, includePath, temporaryWgsl, sourceIndependent)
            compiler.TryValidateWgsl(temporaryWgsl)
            let wgsl = File.ReadAllBytes(temporaryWgsl)
            WriteAtomic(outputProgram, EffectProgramBundle.Create(spirv, wgsl, sourceIndependent))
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

    private func CompileCheck(input string, authoringRoot string, sourceIndependent bool) {
        let directory = Path.Combine(Path.GetTempPath(), "goo-shader-effect-compilecheck-${Guid.NewGuid():N}")
        Directory.CreateDirectory(directory)
        let firstProgram = Path.Combine(directory, "first.goo-effect")
        let secondProgram = Path.Combine(directory, "second.goo-effect")
        try {
            Compile(input, authoringRoot, firstProgram, sourceIndependent)
            Compile(input, authoringRoot, secondProgram, sourceIndependent)
            RequireEqual(firstProgram, secondProgram)
        } finally {
            Directory.Delete(directory, true)
        }
        Console.WriteLine("Compile check passed for $input")
    }

    private func Validate(input string, sourceIndependent bool) {
        ValidateSpirv(input, SpirvValidator.Find(), sourceIndependent)
        Console.WriteLine("Validated $input")
    }

    private func SourceLanguage(input string) string {
        let extension = Path.GetExtension(input).ToLowerInvariant()
        if extension == ".slang" {
            return "slang"
        }
        if extension == ".glsl" {
            return "glsl"
        }
        throw InvalidOperationException("ShaderEffect source extension must be .slang or .glsl")
    }

    private func RequireEqual(first string, second string) {
        if !File.ReadAllBytes(first).AsSpan().SequenceEqual(File.ReadAllBytes(second)) {
            throw InvalidOperationException(
                "ShaderEffect compile output is not deterministic: ${Path.GetFileName(first)}"
            )
        }
    }

    private func WriteAtomic(output string, bytes[]uint8) {
        let path = Path.GetFullPath(output)
        let directory = Path.GetDirectoryName(path) ??
            throw InvalidOperationException("ShaderEffect output has no parent directory")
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
