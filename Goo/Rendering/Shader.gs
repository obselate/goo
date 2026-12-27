package Goo

import System
import System.Collections.Concurrent
import System.Diagnostics
import System.IO
import System.Numerics
import System.Reflection
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Security.Cryptography
import System.Text
import System.Threading

private func nextPositiveId(ref seq int64, msg string) uint64 {
  let id = Interlocked.Increment(ref seq)
  return id <= 0L ? throw OverflowException(msg) : uint64(id)
}

internal func RenderSubModAction(gate object, ref target Action?, cb Action, add bool) {
  lock gate {
    target = cast[Action?](add ? Delegate.Combine(target, cb) : Delegate.Remove(target, cb))
  }
}

private func copyBytes(bytes ReadOnlySpan[uint8]) []uint8 {
  if bytes.Length <= 0 || bytes.Length > ShaderData.MaximumBytes { throw ArgumentOutOfRangeException("values") }
  return bytes.ToArray()
}

internal sealed class ShaderProgram {
  internal const MaximumProgramByteCount int32 = 8388608
  private const ResourcePrefix = "Goo.Shaders."
  private const BuiltInPrefix = "Goo.Shaders.Internal."

  internal let ProgramId uint64
  internal let SourceIndependent bool
  internal let ReplacesBackdrop bool
  internal let IsBuiltIn bool
  internal let VulkanSpirv []uint8
  internal let VulkanSpirvDigest []uint8
  internal let WebGpuWgsl string
  internal let MetalMsl string?
  internal let MetalEntryPoint string
  internal var CachedRgbaPipelineEntry VulkanShaderEffectPipelineEntry?
  internal var CachedBgraPipelineEntry VulkanShaderEffectPipelineEntry?

  shared {
    private var nextProgramId int64
    private var replacesCount int32
    private let asmCache ConditionalWeakTable[Assembly, ConcurrentDictionary[string, ShaderProgram]] =
      ConditionalWeakTable[Assembly, ConcurrentDictionary[string, ShaderProgram]]()
    private let builtInCache ConcurrentDictionary[string, ShaderProgram] =
      ConcurrentDictionary[string, ShaderProgram](StringComparer.Ordinal)

    internal prop HasReplacesBackdropPrograms bool {
      get -> Interlocked.CompareExchange(ref replacesCount, 0, 0) != 0
    }

    internal func TryCanonicalizeName(name string, out canonical string) bool {
      canonical = ""
      if String.IsNullOrWhiteSpace(name) { return false }
      var n = name.Trim().Replace('\\', '/')
      while n.StartsWith("./", StringComparison.Ordinal) { n = n.Substring(2) }
      if n.Length == 0 || n[0] == '/' || (n.Length >= 2 && n[1] == ':')
        || ("/" + n + "/").Contains("/../", StringComparison.Ordinal) { return false }
      if n.EndsWith(".slang", StringComparison.OrdinalIgnoreCase) { n = n.Substring(0, n.Length - 6) }
      else if n.EndsWith(".gsp", StringComparison.OrdinalIgnoreCase) { n = n.Substring(0, n.Length - 4) }
      if n.EndsWith(".frag", StringComparison.OrdinalIgnoreCase) { n = n.Substring(0, n.Length - 5) }
      if n.Length == 0 || n.EndsWith("/", StringComparison.Ordinal) { return false }
      canonical = n
      return true
    }

    internal func HasEmbeddedResource(assembly Assembly, canonicalName string) bool ->
      assembly.GetManifestResourceInfo(ResourcePrefix + canonicalName) != nil

    private func loadRes(asm Assembly, res string, key string, builtIn bool, msg string) ShaderProgram {
      using let s = asm.GetManifestResourceStream(res) ?? throw FileNotFoundException(msg, key)
      return ShaderProgram(BoundedInput.ReadAll(s, MaximumProgramByteCount, "Shader program"), nil, builtIn)
    }

    internal func LoadFromAssembly(assembly Assembly, canonicalName string) ShaderProgram ->
      asmCache.GetOrCreateValue(assembly).GetOrAdd(canonicalName, k ->
        loadRes(assembly, ResourcePrefix + k, k, false, "Compiled Goo shader resource is missing: " + k))

    internal func LoadBuiltIn(name string) ShaderProgram ->
      builtInCache.GetOrAdd(name, k ->
        loadRes(typeof(ShaderProgram).Assembly, BuiltInPrefix + k, k, true, "Built-in Goo shader is missing"))
  }

  private func bad(msg string) { throw ArgumentException(msg, "program") }

  internal init(program []uint8, replacesBackdropOverride bool?, isBuiltIn bool) {
    ArgumentNullException.ThrowIfNull(program)
    if program.Length < 16 || program.Length > MaximumProgramByteCount || word(program, 0) != 0x52444853u {
      bad("Shader program header is invalid, recompile with Goo.ShaderTool")
    }
    let flags = word(program, 4)
    if (flags & ~7u) != 0u { bad("Shader program flags are invalid") }
    let hasMetal = (flags & 4u) != 0u
    let hdrBytes = hasMetal ? 24 : 16
    if program.Length < hdrBytes { bad("Shader program header is truncated, recompile with Goo.ShaderTool") }
    let (sLen, wLen) = (word(program, 8), word(program, 12))
    let (mLen, eLen) = hasMetal ? (word(program, 16), word(program, 20)) : (0u, 0u)
    if sLen == 0u || sLen > 4194304u || wLen == 0u || wLen > 4194304u
      || (hasMetal && (mLen == 0u || mLen > 4194304u || eLen == 0u || eLen > 255u))
      || int64(hdrBytes) + int64(sLen) + int64(wLen) + int64(mLen) + int64(eLen) != int64(program.Length) {
      bad("Shader program lengths are invalid, recompile with Goo.ShaderTool")
    }
    let spirv = program.AsSpan(hdrBytes, int32(sLen)).ToArray()
    validateSpirv(spirv)
    WebGpuWgsl = validateWgsl(program.AsSpan(hdrBytes + spirv.Length, int32(wLen)).ToArray())
    if hasMetal {
      let mOff = hdrBytes + spirv.Length + int32(wLen)
      MetalMsl = validateMsl(program.AsSpan(mOff, int32(mLen)).ToArray())
      MetalEntryPoint = validateEntry(program.AsSpan(mOff + int32(mLen), int32(eLen)).ToArray())
    } else {
      MetalMsl = nil
      MetalEntryPoint = "main_0"
    }
    VulkanSpirv = spirv
    VulkanSpirvDigest = SHA256.HashData(spirv)
    SourceIndependent = (flags & 1u) != 0u
    ReplacesBackdrop = replacesBackdropOverride ?? ((flags & 2u) != 0u)
    if ReplacesBackdrop && !isBuiltIn { Interlocked.Increment(ref replacesCount) }
    IsBuiltIn = isBuiltIn
    ProgramId = nextPositiveId(ref nextProgramId, "Shader program identity overflow")
  }

  private func word(b []uint8, o int32) uint32 ->
    uint32(b[o]) | (uint32(b[o + 1]) << 8) | (uint32(b[o + 2]) << 16) | (uint32(b[o + 3]) << 24)

  private func validateSpirv(b []uint8) {
    if b.Length < 20 || (b.Length & 3) != 0 || word(b, 0) != 0x07230203u {
      bad("Shader Vulkan SPIR-V artifact is invalid")
    }
    let ver = word(b, 4)
    if ver < 0x00010000u || ver > 0x00010600u || word(b, 12) == 0u || word(b, 16) != 0u {
      bad("Shader Vulkan SPIR-V header is invalid")
    }
    var off int32 = 20
    while off + 4 <= b.Length {
      let hdr = word(b, off)
      let (words, op) = (int32(hdr >> 16), hdr & 0xFFFFu)
      if words <= 0 || off + words * 4 > b.Length { bad("Shader Vulkan SPIR-V instruction is truncated") }
      if op == 54u { break }
      if op == 71u && words >= 4 && word(b, off + 8) == 34u && word(b, off + 12) > 2u {
        bad("Shader program uses a legacy descriptor set, recompile with Goo.ShaderTool")
      }
      off += words * 4
    }
  }

  private func validateWgsl(b []uint8) string {
    let msg = "Shader WebGPU WGSL artifact is invalid"
    if b.Length == 0 || Array.IndexOf[uint8](b, uint8(0)) >= 0 { bad(msg) }
    var text = ""
    try { text = UTF8Encoding(false, true).GetString(b) }
    catch (_ DecoderFallbackException) { bad(msg) }
    if !text.Contains("@fragment", StringComparison.Ordinal) { bad(msg) }
    return text
  }

  private func validateMsl(b []uint8) string {
    let msg = "Shader Metal MSL artifact is invalid"
    if b.Length == 0 || Array.IndexOf[uint8](b, uint8(0)) >= 0 { bad(msg) }
    var text = ""
    try { text = UTF8Encoding(false, true).GetString(b) }
    catch (_ DecoderFallbackException) { bad(msg) }
    if !text.Contains("#include <metal_stdlib>", StringComparison.Ordinal)
      || !text.Contains("[[fragment]]", StringComparison.Ordinal) { bad(msg) }
    return text
  }

  private func validateEntry(b []uint8) string {
    let msg = "Shader Metal entry point is invalid"
    if b.Length == 0 || Array.IndexOf[uint8](b, uint8(0)) >= 0 { bad(msg) }
    var text = ""
    try { text = UTF8Encoding(false, true).GetString(b) }
    catch (_ DecoderFallbackException) { bad(msg) }
    if String.IsNullOrWhiteSpace(text) { bad(msg) }
    return text
  }
}

internal sealed class ShaderEffectDataGeneration(source []uint8, copy bool, released Action?) {
  private let gate object = Object()
  private var bytes ([]uint8)? = copy ? source.AsSpan().ToArray() : source
  private var refs int32 = 1

  internal prop ByteLength int32 { get { lock gate { return bytes?.Length ?? 0 } } }

  internal func Retain() bool {
    lock gate {
      if bytes == nil || refs <= 0 { return false }
      refs++
      return true
    }
  }

  internal func CopyTo(dest []uint8, off int32) {
    lock gate {
      guard let src = bytes else { throw ObjectDisposedException("ShaderEffectDataGeneration") }
      Array.Copy(src, 0, dest, off, src.Length)
    }
  }

  internal func Release() {
    var cb Action?
    lock gate {
      if refs <= 0 { return }
      refs--
      if refs == 0 {
        bytes = nil
        cb = released
      }
    }
    if let cur = cb { try { cur.Invoke() } catch (_ Exception) { } }
  }
}

internal data struct ShaderEffectDataCapture(Generation ShaderEffectDataGeneration?,
  Identity uint64, Version uint64, ByteLength int32) {
  internal func CopyTo(destination []uint8, offset int32) { Generation?.CopyTo(destination, offset) }
  internal func Release() { Generation?.Release() }
}

/// Owns one retained byte sequence for Shader data inputs.
public class ShaderData : IDisposable {
  internal const MaximumBytes int32 = 16777216
  private let gate object = Object()
  private let identity uint64
  private var current ShaderEffectDataGeneration?
  private var changed Action?
  private var version int64 = 1L
  private var disposed bool

  shared {
    private var nextId int64

    /// Creates a source that takes ownership of bytes without copying them.
    /// @param bytes The non-empty byte sequence transferred to Goo.
    /// @param released Called once Goo no longer reads the transferred array.
    /// @returns The retained data source.
    public func Transfer(bytes []uint8, released Action) ShaderData ->
      ShaderData(bytes, false, released ?? throw ArgumentNullException("released"))

    private func validate(bytes []uint8) {
      ArgumentNullException.ThrowIfNull(bytes)
      if bytes.Length <= 0 || bytes.Length > MaximumBytes { throw ArgumentOutOfRangeException("bytes") }
    }
  }

  /// Copies bytes into the initial retained publication.
  public convenience init(bytes []uint8) { init(bytes, true, nil) }
  internal convenience init(bytes []uint8, copy bool) { init(bytes, copy, nil) }

  private init(bytes []uint8, copy bool, released Action?) {
    validate(bytes)
    identity = nextPositiveId(ref nextId, "Shader data identity overflow")
    current = ShaderEffectDataGeneration(bytes, copy, released)
  }

  /// Gets the current publication byte length, or zero after disposal.
  public prop ByteLength int32 { get { lock gate { return current?.ByteLength ?? 0 } } }
  /// Gets the monotonically increasing publication version.
  public prop ContentVersion int64 { get { lock gate { return version } } }
  /// Gets whether this source has released its current publication.
  public prop IsDisposed bool { get { lock gate { return disposed } } }
  internal prop Identity uint64 { get -> identity }

  /// Copies and publishes a complete replacement byte sequence.
  /// @param bytes The non-empty replacement byte sequence.
  /// @returns False when this source is disposed.
  public func Publish(bytes []uint8) bool -> replace(bytes, true, nil)

  /// Copies unmanaged values into a complete replacement publication using their native memory layout.
  /// The caller must match the shader's element layout and alignment.
  /// @typeparam T The unmanaged element type copied into the publication.
  /// @param values The non-empty replacement values.
  /// @returns False when this source is disposed.
  public func Publish[T unmanaged](values ReadOnlySpan[T]) bool ->
    replace(copyBytes(MemoryMarshal.AsBytes[T](values)), false, nil)

  /// Publishes a complete replacement by taking ownership of its array.
  /// @param bytes The non-empty replacement byte sequence transferred to Goo.
  /// @param released Called once Goo no longer reads the transferred array.
  /// @returns False when this source is disposed. Goo then releases the array at once.
  public func PublishTransferred(bytes []uint8, released Action) bool ->
    replace(bytes, false, released ?? throw ArgumentNullException("released"))

  /// Releases the current owner reference. Captured publications remain valid until released.
  public func Dispose() {
    var (prev, cbs) = (cast[ShaderEffectDataGeneration?](nil), cast[Action?](nil))
    lock gate {
      if disposed { return }
      disposed = true
      prev = current
      current = nil
      cbs = changed
      changed = nil
    }
    prev?.Release()
    cbs?.Invoke()
  }

  internal func Capture() ShaderEffectDataCapture {
    lock gate {
      return if let g = current && g.Retain() {
        ShaderEffectDataCapture(g, identity, uint64(version), g.ByteLength)
      } else { ShaderEffectDataCapture{ Identity: identity, Version: uint64(version) } }
    }
  }

  internal func SetChanged(cb Action, add bool) -> RenderSubModAction(gate, ref changed, cb, add)

  private func replace(bytes []uint8, copy bool, released Action?) bool {
    validate(bytes)
    let next = ShaderEffectDataGeneration(bytes, copy, released)
    var (prev, cbs) = (cast[ShaderEffectDataGeneration?](next), cast[Action?](nil))
    lock gate {
      if !disposed {
        if version == Int64.MaxValue { throw OverflowException("Shader data version overflow") }
        prev = current
        current = next
        version++
        cbs = changed
      }
    }
    prev?.Release()
    cbs?.Invoke()
    return prev != next
  }
}

/// Owns retained parameter, data, and backdrop configuration for one compiled Slang fragment shader.
public class Shader {
  private let gate object = Object()
  private let program ShaderProgram?
  private let parameters []Vector4 = [8]Vector4
  private let dataSources []ShaderData? = [4]ShaderData?
  private let dataChanged Action
  private var changed Action?
  private var samplesBackdrop bool
  private var backdropOutset float64
  private var backdropBlur float64
  private var version uint64 = 1uL
  private var playing bool
  private var elapsedSeconds float64
  private var playbackTimestamp int64

  shared {
    private let none Shader = Shader()
    /// Gets a shader that draws nothing and removes an inherited shader.
    public prop None Shader { get -> none }

    private func loadFile(path string) ShaderProgram -> ShaderProgram(
      BoundedInput.ReadFile(path, ShaderProgram.MaximumProgramByteCount, "Shader program"), nil, false)
    /// Loads a compiled shader bundle (.gsp) from disk.
    /// @param path The compiled shader file path.
    /// @returns A retained shader instance.
    public func FromFile(path string) Shader -> Shader(loadFile(path))
    /// Creates a retained shader from raw compiled shader bundle bytes.
    /// @param program The compiled shader bundle bytes.
    /// @returns A retained shader instance.
    public func FromBytes(program []uint8) Shader -> Shader(ShaderProgram(program, nil, false))
    /// Creates a retained shader from raw compiled shader bundle bytes with an explicit backdrop replacement override.
    /// @param program The compiled shader bundle bytes.
    /// @param replacesBackdrop Whether the shader replaces the target instead of source-over compositing.
    /// @returns A retained shader instance.
    public func FromBytes(program []uint8, replacesBackdrop bool) Shader ->
      Shader(ShaderProgram(program, replacesBackdrop, false))

    private func resolveProgram(name string, assembly Assembly?) ShaderProgram {
      if String.IsNullOrWhiteSpace(name ?? throw ArgumentNullException("name")) {
        throw ArgumentException("Shader name is required", "name")
      }
      if ShaderProgram.TryCanonicalizeName(name, out var can) {
        if let exp = assembly { return ShaderProgram.LoadFromAssembly(exp, can) }
        if let e = Assembly.GetEntryAssembly() && ShaderProgram.HasEmbeddedResource(e, can) {
          return ShaderProgram.LoadFromAssembly(e, can)
        }
        let ex = Assembly.GetExecutingAssembly()
        if ShaderProgram.HasEmbeddedResource(ex, can) { return ShaderProgram.LoadFromAssembly(ex, can) }
      }
      throw FileNotFoundException("The shader '$name' is not embedded in the assembly. Load a file with Shader.FromFile.", name)
    }
  }

  /// Creates a retained shader from the compiled shader that is embedded in an assembly under a project-relative name.
  public convenience init(name string, assembly Assembly? = nil) { init(resolveProgram(name, assembly)) }

  private init() { dataChanged = () -> { } }

  internal init(program ShaderProgram) {
    ArgumentNullException.ThrowIfNull(program)
    this.program = program
    dataChanged = () -> { let _ = commitChange(true, () -> true) }
  }

  private func commitChange(bump bool, mutate Func[bool]) bool {
    if program == nil { throw InvalidOperationException("Shader.None cannot be changed") }
    var cbs Action?
    var ok bool
    lock gate {
      ok = mutate()
      if ok {
        if bump { version = version == UInt64.MaxValue ? 1uL : version + 1uL }
        cbs = changed
      }
    }
    cbs?.Invoke()
    return ok
  }

  private func requireBackdrop(v bool) {
    if v && program?.SourceIndependent == true {
      throw ArgumentException("Source-independent shaders cannot sample the backdrop", "value")
    }
  }

  private func setBackdropMetric(isBlur bool, v float64) {
    if !Double.IsFinite(v) || v < 0.0 || v > (isBlur ? 256.0 / 3.0 : 256.0) {
      throw ArgumentOutOfRangeException("value")
    }
    requireBackdrop(v > 0.0)
    let _ = commitChange(true, () -> {
      let next = samplesBackdrop || v > 0.0
      if (isBlur ? backdropBlur : backdropOutset) == v && samplesBackdrop == next { return false }
      if isBlur { backdropBlur = v } else { backdropOutset = v }
      samplesBackdrop = next
      return true
    })
  }

  /// Gets or sets whether Goo captures the existing target behind the element for shader backdrop sampling.
  public prop SamplesBackdrop bool {
    get { lock gate { return samplesBackdrop } }
    set(v) {
      requireBackdrop(v)
      let _ = commitChange(true, () -> {
        if !v && (backdropOutset > 0.0 || backdropBlur > 0.0) {
          throw ArgumentException(
            "Cannot disable backdrop sampling while BackdropOutset or BackdropBlur is positive", "value")
        }
        if samplesBackdrop == v { return false }
        samplesBackdrop = v
        return true
      })
    }
  }

  /// Gets or sets the finite nonnegative distance captured around the element in layout units, up to 256.
  /// Setting a positive value automatically enables SamplesBackdrop.
  public prop BackdropOutset float64 {
    get { lock gate { return backdropOutset } }
    set(v) { setBackdropMetric(false, v) }
  }

  /// Gets or sets the finite Gaussian backdrop prefilter standard deviation in layout units, from 0 through 256/3.
  /// Setting a positive value automatically enables SamplesBackdrop and captures at least three standard deviations.
  public prop BackdropBlur float64 {
    get { lock gate { return backdropBlur } }
    set(v) { setBackdropMetric(true, v) }
  }

  /// Gets whether the compiled shader replaces the backdrop instead of source-over compositing.
  public prop ReplacesBackdrop bool { get -> program?.ReplacesBackdrop == true }

  private func requireSlot(slot int32, count int32) int32 ->
    if slot < 0 || slot >= count { throw ArgumentOutOfRangeException("slot") } else { slot }

  /// Updates one retained shader parameter slot without allocating on the warm path.
  /// @param slot The parameter slot from 0 through 7.
  /// @param value The four finite parameter values.
  /// @returns True when the retained value changed.
  public func SetParameter(slot int32, value Vector4) bool {
    let _ = requireSlot(slot, 8)
    if !Single.IsFinite(value.X) || !Single.IsFinite(value.Y)
      || !Single.IsFinite(value.Z) || !Single.IsFinite(value.W) {
      throw ArgumentOutOfRangeException("value")
    }
    return commitChange(true, () -> {
      if parameters[slot] == value { return false }
      parameters[slot] = value
      return true
    })
  }

  /// Updates one retained shader parameter slot from scalar coordinates.
  public func SetParameter(slot int32, x float64, y float64 = 0.0, z float64 = 0.0,
    w float64 = 0.0) bool -> SetParameter(slot, Vector4(float32(x), float32(y), float32(z), float32(w)))

  /// Updates one retained shader parameter slot from a 2D vector and optional Z and W components.
  /// @param slot The parameter slot from 0 through 7.
  /// @param value The finite X and Y components.
  /// @param z The finite Z component.
  /// @param w The finite W component.
  /// @returns True when the retained value changed.
  public func SetParameter(slot int32, value Vector2, z float64 = 0.0, w float64 = 0.0) bool ->
    SetParameter(slot, Vector4(value.X, value.Y, float32(z), float32(w)))

  /// Updates one retained shader parameter slot from a color and premultiplies its RGB by alpha.
  /// @param slot The parameter slot from 0 through 7.
  /// @param color The straight-alpha color. Do not premultiply it first.
  /// @returns True when the retained value changed.
  public func SetParameter(slot int32, color Color) bool {
    let a = float32(color.A) / 255.0F
    return SetParameter(slot, Vector4(float32(color.R) / 255.0F * a,
      float32(color.G) / 255.0F * a, float32(color.B) / 255.0F * a, a))
  }

  /// Gets the retained parameter value stored at one shader parameter slot.
  /// @param slot The parameter slot from 0 through 7.
  /// @returns The current parameter vector.
  public func GetParameter(slot int32) Vector4 { lock gate { return parameters[requireSlot(slot, 8)] } }

  /// Gets the retained data source bound to one fixed shader input slot.
  /// @param slot The data slot from 0 through 3.
  /// @returns The bound data source, or nil when unbound.
  public func GetData(slot int32) ShaderData? { lock gate { return dataSources[requireSlot(slot, 4)] } }

  /// Binds one retained data source to a fixed shader input slot.
  /// @param slot The data slot from 0 through 3.
  /// @param value The retained source, or nil to unbind the slot.
  /// @returns True when the binding changed.
  public func SetData(slot int32, value ShaderData?) bool {
    let _ = requireSlot(slot, 4)
    return commitChange(true, () -> {
      let prev = dataSources[slot]
      if Object.ReferenceEquals(prev, value) { return false }
      let (prevUsed, valUsed) = (containsData(prev, slot), containsData(value, slot))
      dataSources[slot] = value
      if let p = prev && !prevUsed { p.SetChanged(dataChanged, false) }
      if let n = value && !valUsed { n.SetChanged(dataChanged, true) }
      return true
    })
  }

  /// Copies raw bytes into a retained data source and binds it to one shader input slot.
  /// @param slot The data slot from 0 through 3.
  /// @param bytes The non-empty byte array to copy.
  /// @returns True when the binding changed.
  public func SetData(slot int32, bytes []uint8) bool -> SetData(requireSlot(slot, 4), ShaderData(bytes))

  /// Copies unmanaged values into a retained data source and binds it to one shader input slot.
  /// @typeparam T The unmanaged element type copied into the data buffer.
  /// @param slot The data slot from 0 through 3.
  /// @param values The non-empty values to copy using native memory layout.
  /// @returns True when the binding changed.
  public func SetData[T unmanaged](slot int32, values ReadOnlySpan[T]) bool ->
    SetData(requireSlot(slot, 4), ShaderData(copyBytes(MemoryMarshal.AsBytes[T](values)), false))

  /// Gets or sets whether Goo advances Elapsed and renders attached shaders continuously.
  /// Playback is disabled by default.
  public prop Playing bool {
    get { lock gate { return playing } }
    set(v) {
      let _ = commitChange(false, () -> {
        if playing == v { return false }
        if playing { elapsedSeconds = elapsedAt(Stopwatch.GetTimestamp()) }
        playing = v
        playbackTimestamp = v ? Stopwatch.GetTimestamp() : 0L
        return true
      })
    }
  }

  /// Gets or sets the elapsed playback position.
  public prop Elapsed TimeSpan {
    get { lock gate { return TimeSpan.FromSeconds(elapsedAt(Stopwatch.GetTimestamp())) } }
    set(v) {
      let s = v.TotalSeconds
      if !Double.IsFinite(s) || !Single.IsFinite(float32(s)) || s < 0.0 {
        throw ArgumentOutOfRangeException("value")
      }
      let _ = commitChange(false, () -> {
        if elapsedAt(Stopwatch.GetTimestamp()) == s { return false }
        elapsedSeconds = s
        playbackTimestamp = playing ? Stopwatch.GetTimestamp() : 0L
        return true
      })
    }
  }

  internal func SetChanged(cb Action, add bool) -> RenderSubModAction(gate, ref changed, cb, add)
  internal prop ProgramId uint64 { get -> Program.ProgramId }
  internal prop SourceIndependent bool { get -> Program.SourceIndependent }
  internal prop Program ShaderProgram { get -> program!! }
  internal prop EffectiveBackdropOutset float32 {
    get { lock gate { return float32(Math.Max(backdropOutset, backdropBlur * 3.0)) } }
  }
  internal prop PlaybackActive bool { get { lock gate { return playing } } }

  internal func CopySnapshot(out snapshot ShaderEffectSnapshot) {
    lock gate {
      snapshot = ShaderEffectSnapshot(this, ProgramId, version, samplesBackdrop,
        float32(Math.Max(backdropOutset, backdropBlur * 3.0)), float32(backdropBlur),
        float32(elapsedAt(Stopwatch.GetTimestamp())),
        parameters[0], parameters[1], parameters[2], parameters[3],
        parameters[4], parameters[5], parameters[6], parameters[7],
        capData(0), capData(1), capData(2), capData(3))
    }
  }

  private func containsData(value ShaderData?, exceptSlot int32) bool {
    if value == nil { return false }
    for i in 0 ... dataSources.Length {
      if i != exceptSlot && Object.ReferenceEquals(dataSources[i], value) { return true }
    }
    return false
  }

  private func capData(slot int32) ShaderEffectDataCapture ->
    dataSources[slot]?.Capture() ?? ShaderEffectDataCapture{}

  private func elapsedAt(ts int64) float64 ->
    playing ? elapsedSeconds + float64(ts - playbackTimestamp) / float64(Stopwatch.Frequency) : elapsedSeconds
}

internal data struct ShaderEffectSnapshot(Program Shader?, ProgramId uint64, Version uint64,
  SamplesBackdrop bool, BackdropOutset float32, BackdropBlur float32, ElapsedSeconds float32,
  Parameter0 Vector4, Parameter1 Vector4, Parameter2 Vector4, Parameter3 Vector4,
  Parameter4 Vector4, Parameter5 Vector4, Parameter6 Vector4, Parameter7 Vector4,
  Data0 ShaderEffectDataCapture, Data1 ShaderEffectDataCapture,
  Data2 ShaderEffectDataCapture, Data3 ShaderEffectDataCapture)

internal class ShaderEffectStyles {
  shared {
    internal func Get(n Node) Shader? -> n.RareStyle?.ShaderEffect?.Effect

    internal func Set(n Node, effect Shader?, invalidated Action?) {
      if let v = n.RareStyle?.ShaderEffect {
        if Object.ReferenceEquals(v.Effect, effect) {
          v.Invalidated = invalidated
          return
        }
        Dispose(n)
      }
      if effect != nil { NodeRareStyle.Ensure(n).ShaderEffect = ShaderEffectBinding(n, effect, invalidated) }
    }

    internal func Dispose(n Node) {
      guard let rare = n.RareStyle, let v = rare.ShaderEffect else { return }
      rare.ShaderEffect = nil
      NodeRareStyle.Prune(n)
      v.Dispose()
    }
  }
}

internal sealed class ShaderEffectBinding : IDisposable {
  internal let Effect Shader
  internal var Invalidated Action?
  private let changed Action
  private var disposed bool

  internal init(n Node, effect Shader, invalidated Action?) {
    Effect = effect
    Invalidated = invalidated
    changed = () -> { if !disposed && !n.Retired { Invalidated?.Invoke() } }
    effect.SetChanged(changed, true)
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    try { Effect.SetChanged(changed, false) } catch (_ Exception) { }
    Invalidated = nil
  }
}
