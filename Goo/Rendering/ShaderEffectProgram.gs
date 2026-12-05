package Goo

import System
import System.Collections.Generic
import System.IO
import System.Reflection
import System.Security.Cryptography
import System.Threading

internal data struct ShaderEffectProgramArtifact(Kind uint32, Bytes []uint8) { }

/// Owns one immutable compiled shader effect program with backend-specific artifacts.
public class ShaderEffectProgram {
  private const Magic uint32 = 0x46464547u
  private const VulkanSpirvKind uint32 = 0x56505356u
  private const VulkanGeneratorSpirvKind uint32 = 0x47505356u
  private const HeaderBytes int32 = 8
  private const RecordBytes int32 = 8
  private const MaximumArtifactCount int32 = 8
  private const MaximumArtifactByteCount int32 = 4194304
  internal const MaximumProgramByteCount int32 = 8388608
  private let artifacts []ShaderEffectProgramArtifact
  private let vulkanSpirv([]uint8)?
  private let vulkanSpirvDigest([]uint8)?
  private let programId uint64
  private let sourceIndependent bool
  internal let ReplacesBackdrop bool
  internal let IsBuiltIn bool
  internal var CachedRgbaPipelineEntry VulkanShaderEffectPipelineEntry?
  internal var CachedBgraPipelineEntry VulkanShaderEffectPipelineEntry?

  shared {
    private var nextProgramId int64
    private var replacesBackdropProgramCount int32

    internal prop HasReplacesBackdropPrograms bool {
      get -> Interlocked.CompareExchange(ref replacesBackdropProgramCount, 0, 0) != 0
    }

    private func allocateProgramId() uint64 {
      let value = Interlocked.Increment(ref nextProgramId)
      if value <= 0L { throw OverflowException("Shader effect program identity overflow") }
      return uint64(value)
    }

    /// Loads and validates a compiled shader effect program from a file.
    /// @param path The program file path.
    /// @returns The immutable compiled program.
    public func Load(path string) ShaderEffectProgram ->
    ShaderEffectProgram(BoundedInput.ReadFile(path, MaximumProgramByteCount, "Shader effect program"))

    /// Loads a compiled effect by asset name without the .goo-effect extension.
    public func Load(assembly Assembly, name string) ShaderEffectProgram {
      using let stream = Assets.Open(assembly, name + ".goo-effect")
      return ShaderEffectProgram(BoundedInput.ReadAll(stream, MaximumProgramByteCount, "Shader effect program"))
    }

    internal func LoadEmbedded(fileName string, replacesBackdrop bool = false) ShaderEffectProgram {
      let name = "Goo.Effects." + fileName
      using let program = typeof(ShaderEffectProgram).Assembly.GetManifestResourceStream(name)
      if program == nil { throw FileNotFoundException("Goo shader effect is missing", fileName) }
      return ShaderEffectProgram(
        BoundedInput.ReadAll(program, MaximumProgramByteCount, "Shader effect program"), replacesBackdrop, true)
    }
  }

  /// Loads and validates a compiled shader effect program from memory.
  /// @param program The complete Goo shader effect program bytes.
  /// @param replacesBackdrop Whether the shader replaces the target instead of source-over compositing. Use GOO_REPLACES_BACKDROP in the shader to retain clip coverage when replacing a transparent backdrop.
  public convenience init(program []uint8, replacesBackdrop bool = false) {
    init(program, replacesBackdrop, false)
  }

  internal init(program []uint8, replacesBackdrop bool, isBuiltIn bool) {
    if Object.ReferenceEquals(program, nil) { throw ArgumentNullException("program") }
    if program.Length < HeaderBytes || program.Length > MaximumProgramByteCount
      || readWord(program, 0) != Magic {
        throw ArgumentException("Shader effect program header is invalid; recompile with Goo.ShaderEffectTool", "program")
      }
    let countWord = readWord(program, 4)
    if countWord == 0u || countWord > uint32(MaximumArtifactCount) {
      throw ArgumentException("Shader effect program artifact count is invalid", "program")
    }
    let values = List[ShaderEffectProgramArtifact](int32(countWord))
    var cursor = HeaderBytes
    var index int32
    while index < int32(countWord) {
      if cursor > program.Length - RecordBytes {
        throw ArgumentException("Shader effect program artifact table is truncated", "program")
      }
      let kind = readWord(program, cursor)
      let byteCountWord = readWord(program, cursor + 4)
      cursor = cursor + RecordBytes
      if kind == 0u || byteCountWord == 0u
        || byteCountWord > uint32(MaximumArtifactByteCount)
        || cursor > program.Length - int32(byteCountWord) {
          throw ArgumentException("Shader effect program header is invalid; recompile with Goo.ShaderEffectTool", "program")
        }
      for value in values {
        if value.Kind == kind {
          throw ArgumentException("Shader effect program contains a duplicate artifact", "program")
        }
      }
      let bytes = [int32(byteCountWord)]uint8
      Array.Copy(program, cursor, bytes, 0, bytes.Length)
      if kind == VulkanSpirvKind || kind == VulkanGeneratorSpirvKind {
        validateVulkanSpirv(bytes)
      }
      values.Add(ShaderEffectProgramArtifact(kind, bytes))
      cursor = cursor + bytes.Length
      index++
    }
    if cursor != program.Length {
      throw ArgumentException("Shader effect program has trailing data", "program")
    }
    artifacts = values.ToArray()
    var selectedVulkanSpirv([]uint8)?
    var generator bool
    for artifact in artifacts {
      if artifact.Kind == VulkanSpirvKind || artifact.Kind == VulkanGeneratorSpirvKind {
        selectedVulkanSpirv = artifact.Bytes
        generator = artifact.Kind == VulkanGeneratorSpirvKind
        break
      }
    }
    vulkanSpirv = selectedVulkanSpirv
    sourceIndependent = generator
    ReplacesBackdrop = replacesBackdrop
    if replacesBackdrop && !isBuiltIn {
      Interlocked.Increment(ref replacesBackdropProgramCount)
    }
    IsBuiltIn = isBuiltIn
    vulkanSpirvDigest = if let bytes = selectedVulkanSpirv {
      SHA256.HashData(bytes)
    } else {
      nil
    }
    programId = allocateProgramId()
  }

  internal prop ProgramId uint64{ get -> programId }
  internal prop SourceIndependent bool{ get -> sourceIndependent }

  internal prop VulkanSpirv []uint8{
    get {
      if let bytes = vulkanSpirv { return bytes }
      throw NotSupportedException("Shader effect program has no Vulkan SPIR-V artifact")
    }
  }

  internal prop VulkanSpirvDigest []uint8{
    get {
      if let digest = vulkanSpirvDigest { return digest }
      throw NotSupportedException("Shader effect program has no Vulkan SPIR-V artifact")
    }
  }

  private func readWord(bytes []uint8, offset int32) uint32 -> uint32(bytes[offset])
  | (uint32(bytes[offset + 1]) << 8)
  | (uint32(bytes[offset + 2]) << 16)
  | (uint32(bytes[offset + 3]) << 24)

  private func validateVulkanSpirv(bytes []uint8) {
    if bytes.Length < 20 || (bytes.Length & 3) != 0 || readWord(bytes, 0) != 0x07230203u {
      throw ArgumentException("Shader effect Vulkan SPIR-V artifact is invalid", "program")
    }
    let version = readWord(bytes, 4)
    if version < 0x00010000u || version > 0x00010600u
      || readWord(bytes, 12) == 0u || readWord(bytes, 16) != 0u {
        throw ArgumentException("Shader effect Vulkan SPIR-V header is invalid", "program")
      }
    var offset int32 = 20
    while offset + 4 <= bytes.Length {
      let header = readWord(bytes, offset)
      let wordCount = int32(header >> 16)
      let opcode = header & 0xFFFFu
      if wordCount <= 0 || offset + wordCount * 4 > bytes.Length {
        throw ArgumentException("Shader effect Vulkan SPIR-V instruction is truncated", "program")
      }
      if opcode == 54u { break }
      if opcode == 71u && wordCount >= 4 && readWord(bytes, offset + 8) == 34u && readWord(bytes, offset + 12) > 2u {
        throw ArgumentException("Shader effect program uses a legacy descriptor set; recompile with Goo.ShaderEffectTool", "program")
      }
      offset = offset + wordCount * 4
    }
  }
}
