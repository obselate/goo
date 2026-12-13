package Goo

import System
import System.Collections.Concurrent
import System.IO
import System.Reflection
import System.Runtime.CompilerServices
import System.Security.Cryptography
import System.Text
import System.Threading

internal sealed class ShaderProgram {
  private const Magic uint32 = 0x52444853u
  private const FlagSourceIndependent uint32 = 1u
  private const FlagReplacesBackdrop uint32 = 2u
  private const HeaderBytes int32 = 16
  private const MaximumArtifactByteCount int32 = 4194304
  internal const MaximumProgramByteCount int32 = 8388608
  private const ResourcePrefix string = "Goo.Shaders."
  private const BuiltInPrefix string = "Goo.Shaders.Internal."

  private let vulkanSpirv []uint8
  private let vulkanSpirvDigest []uint8
  private let webGpuWgsl string
  private let webGpuWgslDigest []uint8
  private let programId uint64
  private let sourceIndependent bool
  internal let ReplacesBackdrop bool
  internal let IsBuiltIn bool
  internal var CachedRgbaPipelineEntry VulkanShaderEffectPipelineEntry?
  internal var CachedBgraPipelineEntry VulkanShaderEffectPipelineEntry?

  shared {
    private var nextProgramId int64
    private var replacesBackdropProgramCount int32
    private let assemblyCache ConditionalWeakTable[Assembly, ConcurrentDictionary[string, ShaderProgram]] =
      ConditionalWeakTable[Assembly, ConcurrentDictionary[string, ShaderProgram]]()
    private let builtInCache ConcurrentDictionary[string, ShaderProgram] =
      ConcurrentDictionary[string, ShaderProgram](StringComparer.Ordinal)

    internal prop HasReplacesBackdropPrograms bool {
      get -> Interlocked.CompareExchange(ref replacesBackdropProgramCount, 0, 0) != 0
    }

    private func allocateProgramId() uint64 {
      let value = Interlocked.Increment(ref nextProgramId)
      if value <= 0L { throw OverflowException("Shader program identity overflow") }
      return uint64(value)
    }

    internal func TryCanonicalizeName(name string, out canonical string) bool {
      canonical = ""
      if String.IsNullOrWhiteSpace(name) { return false }
      var normalized = name.Trim().Replace('\\', '/')
      while normalized.StartsWith("./", StringComparison.Ordinal) {
        normalized = normalized.Substring(2)
      }
      if normalized.Length == 0 || normalized[0] == '/'
        || (normalized.Length >= 2 && normalized[1] == ':')
        || ("/" + normalized + "/").Contains("/../", StringComparison.Ordinal) {
          return false
        }
      if normalized.EndsWith(".slang", StringComparison.OrdinalIgnoreCase) {
        normalized = normalized.Substring(0, normalized.Length - 6)
      } else if normalized.EndsWith(".gsp", StringComparison.OrdinalIgnoreCase) {
        normalized = normalized.Substring(0, normalized.Length - 4)
      }
      if normalized.EndsWith(".frag", StringComparison.OrdinalIgnoreCase) {
        normalized = normalized.Substring(0, normalized.Length - 5)
      }
      if normalized.Length == 0 || normalized.EndsWith("/", StringComparison.Ordinal) {
        return false
      }
      canonical = normalized
      return true
    }

    internal func HasEmbeddedResource(assembly Assembly, canonicalName string) bool ->
      assembly.GetManifestResourceInfo(ResourcePrefix + canonicalName) != nil

    internal func LoadFromAssembly(assembly Assembly, canonicalName string) ShaderProgram {
      let entries = assemblyCache.GetOrCreateValue(assembly)
      return entries.GetOrAdd(canonicalName, key -> {
        let resourceName = ResourcePrefix + key
        using let stream = assembly.GetManifestResourceStream(resourceName)
        if stream == nil {
          throw FileNotFoundException("Compiled Goo shader resource is missing: " + key, key)
        }
        return ShaderProgram(
          BoundedInput.ReadAll(stream, MaximumProgramByteCount, "Shader program"), nil, false)
      })
    }

    internal func LoadBuiltIn(name string) ShaderProgram ->
      builtInCache.GetOrAdd(name, key -> {
        let resourceName = BuiltInPrefix + key
        using let stream = typeof(ShaderProgram).Assembly.GetManifestResourceStream(resourceName)
        if stream == nil {
          throw FileNotFoundException("Built-in Goo shader is missing", key)
        }
        return ShaderProgram(
          BoundedInput.ReadAll(stream, MaximumProgramByteCount, "Shader program"), nil, true)
      })
  }

  internal init(program []uint8, replacesBackdropOverride bool?, isBuiltIn bool) {
    if Object.ReferenceEquals(program, nil) { throw ArgumentNullException("program") }
    if program.Length < HeaderBytes || program.Length > MaximumProgramByteCount
      || readWord(program, 0) != Magic {
        throw ArgumentException("Shader program header is invalid, recompile with Goo.ShaderTool", "program")
      }
    let flags = readWord(program, 4)
    if (flags & ~(FlagSourceIndependent | FlagReplacesBackdrop)) != 0u {
      throw ArgumentException("Shader program flags are invalid", "program")
    }
    let spirvLength = readWord(program, 8)
    let wgslLength = readWord(program, 12)
    if spirvLength == 0u || spirvLength > uint32(MaximumArtifactByteCount)
      || wgslLength == 0u || wgslLength > uint32(MaximumArtifactByteCount)
      || int64(HeaderBytes) + int64(spirvLength) + int64(wgslLength) != int64(program.Length) {
        throw ArgumentException("Shader program lengths are invalid, recompile with Goo.ShaderTool", "program")
      }
    let spirvBytes = [int32(spirvLength)]uint8
    Array.Copy(program, HeaderBytes, spirvBytes, 0, spirvBytes.Length)
    validateVulkanSpirv(spirvBytes)
    let wgslBytes = [int32(wgslLength)]uint8
    Array.Copy(program, HeaderBytes + spirvBytes.Length, wgslBytes, 0, wgslBytes.Length)
    let wgslText = validateWebGpuWgsl(wgslBytes)
    vulkanSpirv = spirvBytes
    vulkanSpirvDigest = SHA256.HashData(spirvBytes)
    webGpuWgsl = wgslText
    webGpuWgslDigest = SHA256.HashData(wgslBytes)
    sourceIndependent = (flags & FlagSourceIndependent) != 0u
    let effectiveReplaces = replacesBackdropOverride ?? ((flags & FlagReplacesBackdrop) != 0u)
    ReplacesBackdrop = effectiveReplaces
    if effectiveReplaces && !isBuiltIn {
      Interlocked.Increment(ref replacesBackdropProgramCount)
    }
    IsBuiltIn = isBuiltIn
    programId = allocateProgramId()
  }

  internal prop ProgramId uint64 { get -> programId }
  internal prop SourceIndependent bool { get -> sourceIndependent }
  internal prop VulkanSpirv []uint8 { get -> vulkanSpirv }
  internal prop VulkanSpirvDigest []uint8 { get -> vulkanSpirvDigest }
  internal prop WebGpuWgsl string { get -> webGpuWgsl }
  internal prop WebGpuWgslDigest []uint8 { get -> webGpuWgslDigest }

  private func readWord(bytes []uint8, offset int32) uint32 -> uint32(bytes[offset])
    | (uint32(bytes[offset + 1]) << 8)
    | (uint32(bytes[offset + 2]) << 16)
    | (uint32(bytes[offset + 3]) << 24)

  private func validateVulkanSpirv(bytes []uint8) {
    if bytes.Length < 20 || (bytes.Length & 3) != 0 || readWord(bytes, 0) != 0x07230203u {
      throw ArgumentException("Shader Vulkan SPIR-V artifact is invalid", "program")
    }
    let version = readWord(bytes, 4)
    if version < 0x00010000u || version > 0x00010600u
      || readWord(bytes, 12) == 0u || readWord(bytes, 16) != 0u {
        throw ArgumentException("Shader Vulkan SPIR-V header is invalid", "program")
      }
    var offset int32 = 20
    while offset + 4 <= bytes.Length {
      let header = readWord(bytes, offset)
      let wordCount = int32(header >> 16)
      let opcode = header & 0xFFFFu
      if wordCount <= 0 || offset + wordCount * 4 > bytes.Length {
        throw ArgumentException("Shader Vulkan SPIR-V instruction is truncated", "program")
      }
      if opcode == 54u { break }
      if opcode == 71u && wordCount >= 4 && readWord(bytes, offset + 8) == 34u && readWord(bytes, offset + 12) > 2u {
        throw ArgumentException("Shader program uses a legacy descriptor set, recompile with Goo.ShaderTool", "program")
      }
      offset = offset + wordCount * 4
    }
  }

  private func validateWebGpuWgsl(bytes []uint8) string {
    if bytes.Length == 0 || Array.IndexOf[uint8](bytes, uint8(0)) >= 0 {
      throw ArgumentException("Shader WebGPU WGSL artifact is invalid", "program")
    }
    var text string
    try {
      let encoding = UTF8Encoding(false, true)
      text = encoding.GetString(bytes)
    } catch (_ DecoderFallbackException) {
      throw ArgumentException("Shader WebGPU WGSL artifact is invalid", "program")
    }
    if !text.Contains("@fragment", StringComparison.Ordinal) {
      throw ArgumentException("Shader WebGPU WGSL artifact is invalid", "program")
    }
    return text
  }
}
