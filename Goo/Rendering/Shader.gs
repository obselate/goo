package Goo

import System
import System.Diagnostics
import System.IO
import System.Numerics
import System.Reflection
import System.Runtime.InteropServices

/// Owns retained parameter, data, and backdrop configuration for one compiled Slang fragment shader.
public class Shader {
  private const MaximumBackdropOutset float64 = 256.0
  private const ParameterCount int32 = 8
  private const DataInputCount int32 = 4

  private let gate object
  private let program ShaderProgram
  private let parameters []Vector4
  private let dataSources []ShaderData?
  private let dataChanged Action
  private let changedObservers ShaderEffectObservers
  private let programId uint64
  private var samplesBackdrop bool
  private var backdropOutset float64
  private var backdropBlur float64
  private var version uint64
  private var playing bool
  private var elapsedSeconds float64
  private var playbackTimestamp int64

  shared {
    /// Loads a compiled shader bundle (.gsp) from disk.
    /// @param path The compiled shader file path.
    /// @returns A retained shader instance.
    public func FromFile(path string) Shader ->
      Shader(ShaderProgram(
        BoundedInput.ReadFile(path, ShaderProgram.MaximumProgramByteCount, "Shader program"), nil, false))

    /// Creates a retained shader from raw compiled shader bundle bytes.
    /// @param program The compiled shader bundle bytes.
    /// @returns A retained shader instance.
    public func FromBytes(program []uint8) Shader ->
      Shader(ShaderProgram(program, nil, false))

    /// Creates a retained shader from raw compiled shader bundle bytes with an explicit backdrop replacement override.
    /// @param program The compiled shader bundle bytes.
    /// @param replacesBackdrop Whether the shader replaces the target instead of source-over compositing.
    /// @returns A retained shader instance.
    public func FromBytes(program []uint8, replacesBackdrop bool) Shader ->
      Shader(ShaderProgram(program, replacesBackdrop, false))

    private func resolveProgram(name string, assembly Assembly?) ShaderProgram {
      if Object.ReferenceEquals(name, nil) { throw ArgumentNullException("name") }
      if String.IsNullOrWhiteSpace(name) { throw ArgumentException("Shader name is required", "name") }
      if ShaderProgram.TryCanonicalizeName(name, out var canonical) {
        if let explicitAssembly = assembly {
          return ShaderProgram.LoadFromAssembly(explicitAssembly, canonical)
        }
        if let entry = Assembly.GetEntryAssembly() {
          if ShaderProgram.HasEmbeddedResource(entry, canonical) {
            return ShaderProgram.LoadFromAssembly(entry, canonical)
          }
        }
        let executing = Assembly.GetExecutingAssembly()
        if ShaderProgram.HasEmbeddedResource(executing, canonical) {
          return ShaderProgram.LoadFromAssembly(executing, canonical)
        }
      } else if assembly != nil {
        throw FileNotFoundException("Compiled Goo shader resource was not found: " + name, name)
      }
      if assembly == nil && File.Exists(name) {
        return ShaderProgram(
          BoundedInput.ReadFile(name, ShaderProgram.MaximumProgramByteCount, "Shader program"), nil, false)
      }
      throw FileNotFoundException("Compiled Goo shader resource was not found: " + name, name)
    }
  }

  /// Creates a retained shader by project-relative name (for example "Shaders/glass.slang") from embedded assembly resources or disk.
  /// @param name The shader path or logical name, with or without the .slang extension.
  /// @param assembly Optional assembly containing the embedded shader resource. Defaults to the entry assembly.
  public convenience init(name string, assembly Assembly? = nil) {
    init(resolveProgram(name, assembly))
  }

  internal init(program ShaderProgram) {
    if Object.ReferenceEquals(program, nil) { throw ArgumentNullException("program") }
    gate = Object()
    changedObservers = ShaderEffectObservers()
    this.program = program
    parameters = [ParameterCount]Vector4
    dataSources = [DataInputCount]ShaderData?
    dataChanged = () -> { OnDataChanged() }
    programId = program.ProgramId
    version = 1uL
  }

  /// Gets or sets whether Goo captures the existing target behind the element for shader backdrop sampling.
  public prop SamplesBackdrop bool {
    get { lock gate { return samplesBackdrop } }
    set(v) {
      if v && program.SourceIndependent {
        throw ArgumentException("Source-independent shaders cannot sample the backdrop", "value")
      }
      var callbacks([]Action)?
      lock gate {
        if !v && (backdropOutset > 0.0 || backdropBlur > 0.0) {
          throw ArgumentException("Cannot disable backdrop sampling while BackdropOutset or BackdropBlur is positive", "value")
        }
        if samplesBackdrop == v { return }
        samplesBackdrop = v
        AdvanceVersion()
        callbacks = changedObservers.Snapshot()
      }
      changedObservers.Notify(callbacks)
    }
  }

  /// Gets or sets the finite nonnegative distance captured around the element in layout units, up to 256.
  /// Setting a positive value automatically enables SamplesBackdrop.
  public prop BackdropOutset float64 {
    get { lock gate { return backdropOutset } }
    set(v) {
      if !Double.IsFinite(v) || v < 0.0 || v > MaximumBackdropOutset {
        throw ArgumentOutOfRangeException("value")
      }
      if v > 0.0 && program.SourceIndependent {
        throw ArgumentException("Source-independent shaders cannot sample the backdrop", "value")
      }
      var callbacks([]Action)?
      lock gate {
        let nextSamples = samplesBackdrop || v > 0.0
        if backdropOutset == v && samplesBackdrop == nextSamples { return }
        backdropOutset = v
        samplesBackdrop = nextSamples
        AdvanceVersion()
        callbacks = changedObservers.Snapshot()
      }
      changedObservers.Notify(callbacks)
    }
  }

  /// Gets or sets the finite Gaussian backdrop prefilter standard deviation in layout units, from 0 through 256/3.
  /// Setting a positive value automatically enables SamplesBackdrop and captures at least three standard deviations.
  public prop BackdropBlur float64 {
    get { lock gate { return backdropBlur } }
    set(v) {
      if !Double.IsFinite(v) || v < 0.0 || v > MaximumBackdropOutset / 3.0 {
        throw ArgumentOutOfRangeException("value")
      }
      if v > 0.0 && program.SourceIndependent {
        throw ArgumentException("Source-independent shaders cannot sample the backdrop", "value")
      }
      var callbacks([]Action)?
      lock gate {
        let nextSamples = samplesBackdrop || v > 0.0
        if backdropBlur == v && samplesBackdrop == nextSamples { return }
        backdropBlur = v
        samplesBackdrop = nextSamples
        AdvanceVersion()
        callbacks = changedObservers.Snapshot()
      }
      changedObservers.Notify(callbacks)
    }
  }

  /// Gets whether the compiled shader replaces the backdrop instead of source-over compositing.
  public prop ReplacesBackdrop bool { get -> program.ReplacesBackdrop }

  /// Updates one retained shader parameter slot without allocating on the warm path.
  /// @param slot The parameter slot from 0 through 7.
  /// @param value The four finite parameter values.
  /// @returns True when the retained value changed.
  public func SetParameter(slot int32, value Vector4) bool {
    if slot < 0 || slot >= ParameterCount {
      throw ArgumentOutOfRangeException("slot")
    }
    if !finite(value.X) || !finite(value.Y) || !finite(value.Z) || !finite(value.W) {
      throw ArgumentOutOfRangeException("value")
    }
    var changed bool
    var callbacks([]Action)?
    lock gate {
      if parameters[slot] != value {
        parameters[slot] = value
        AdvanceVersion()
        changed = true
        callbacks = changedObservers.Snapshot()
      }
    }
    changedObservers.Notify(callbacks)
    return changed
  }

  /// Updates one retained shader parameter slot from scalar coordinates.
  /// @param slot The parameter slot from 0 through 7.
  /// @param x The finite X component.
  /// @param y The finite Y component.
  /// @param z The finite Z component.
  /// @param w The finite W component.
  /// @returns True when the retained value changed.
  public func SetParameter(slot int32, x float64, y float64 = 0.0, z float64 = 0.0, w float64 = 0.0) bool {
    if slot < 0 || slot >= ParameterCount {
      throw ArgumentOutOfRangeException("slot")
    }
    if !Double.IsFinite(x) || !Double.IsFinite(y) || !Double.IsFinite(z) || !Double.IsFinite(w) {
      throw ArgumentOutOfRangeException("value")
    }
    return SetParameter(slot, Vector4(float32(x), float32(y), float32(z), float32(w)))
  }

  /// Updates one retained shader parameter slot from a 2D vector and optional Z and W components.
  /// @param slot The parameter slot from 0 through 7.
  /// @param value The finite X and Y components.
  /// @param z The finite Z component.
  /// @param w The finite W component.
  /// @returns True when the retained value changed.
  public func SetParameter(slot int32, value Vector2, z float64 = 0.0, w float64 = 0.0) bool {
    if slot < 0 || slot >= ParameterCount {
      throw ArgumentOutOfRangeException("slot")
    }
    if !finite(value.X) || !finite(value.Y) || !Double.IsFinite(z) || !Double.IsFinite(w) {
      throw ArgumentOutOfRangeException("value")
    }
    return SetParameter(slot, Vector4(value.X, value.Y, float32(z), float32(w)))
  }

  /// Updates one retained shader parameter slot from a premultiplied display-encoded sRGB color.
  /// @param slot The parameter slot from 0 through 7.
  /// @param color The color converted to premultiplied 0..1 sRGB channels.
  /// @returns True when the retained value changed.
  public func SetParameter(slot int32, color Color) bool {
    let a = float32(color.A) / 255.0F
    return SetParameter(slot, Vector4(
      float32(color.R) / 255.0F * a,
      float32(color.G) / 255.0F * a,
      float32(color.B) / 255.0F * a,
      a))
  }

  /// Gets the retained parameter value stored at one shader parameter slot.
  /// @param slot The parameter slot from 0 through 7.
  /// @returns The current parameter vector.
  public func GetParameter(slot int32) Vector4 {
    if slot < 0 || slot >= ParameterCount {
      throw ArgumentOutOfRangeException("slot")
    }
    lock gate { return parameters[slot] }
  }

  /// Gets the retained data source bound to one fixed shader input slot.
  /// @param slot The data slot from 0 through 3.
  /// @returns The bound data source, or nil when unbound.
  public func GetData(slot int32) ShaderData? {
    if slot < 0 || slot >= DataInputCount {
      throw ArgumentOutOfRangeException("slot")
    }
    lock gate { return dataSources[slot] }
  }

  /// Binds one retained data source to a fixed shader input slot.
  /// @param slot The data slot from 0 through 3.
  /// @param value The retained source, or nil to unbind the slot.
  /// @returns True when the binding changed.
  public func SetData(slot int32, value ShaderData?) bool {
    if slot < 0 || slot >= DataInputCount {
      throw ArgumentOutOfRangeException("slot")
    }
    var callbacks([]Action)?
    lock gate {
      let previous = dataSources[slot]
      if Object.ReferenceEquals(previous, value) { return false }
      let previousUsedElsewhere = ContainsDataSource(previous, slot)
      let valueAlreadyUsed = ContainsDataSource(value, slot)
      dataSources[slot] = value
      if let previousSource = previous {
        if !previousUsedElsewhere { previousSource.RemoveChanged(dataChanged) }
      }
      if let nextSource = value {
        if !valueAlreadyUsed { nextSource.AddChanged(dataChanged) }
      }
      AdvanceVersion()
      callbacks = changedObservers.Snapshot()
    }
    changedObservers.Notify(callbacks)
    return true
  }

  /// Copies a byte sequence into a retained data source and binds it to one shader input slot.
  /// @param slot The data slot from 0 through 3.
  /// @param bytes The non-empty byte sequence to copy.
  /// @returns True when the binding changed.
  public func SetData(slot int32, bytes []uint8) bool {
    if slot < 0 || slot >= DataInputCount {
      throw ArgumentOutOfRangeException("slot")
    }
    return SetData(slot, ShaderData(bytes))
  }

  /// Copies unmanaged values into a retained data source and binds it to one shader input slot.
  /// @typeparam T The unmanaged element type copied into the data buffer.
  /// @param slot The data slot from 0 through 3.
  /// @param values The non-empty values to copy using native memory layout.
  /// @returns True when the binding changed.
  public func SetData[T unmanaged](slot int32, values ReadOnlySpan[T]) bool {
    if slot < 0 || slot >= DataInputCount {
      throw ArgumentOutOfRangeException("slot")
    }
    let bytes = MemoryMarshal.AsBytes[T](values)
    if bytes.Length <= 0 || bytes.Length > ShaderData.MaximumBytes {
      throw ArgumentOutOfRangeException("values")
    }
    return SetData(slot, ShaderData(bytes.ToArray(), false))
  }

  /// Gets or sets whether Goo advances Elapsed and renders attached shaders continuously.
  /// Playback is disabled by default.
  public prop Playing bool {
    get {
      lock gate { return playing }
    }
    set(v) {
      var callbacks([]Action)?
      lock gate {
        if playing == v { return }
        if playing {
          elapsedSeconds = elapsedAt(Stopwatch.GetTimestamp())
        }
        playing = v
        playbackTimestamp = v ? Stopwatch.GetTimestamp() : 0L
        callbacks = changedObservers.Snapshot()
      }
      changedObservers.Notify(callbacks)
    }
  }

  /// Gets or sets the elapsed playback position.
  public prop Elapsed TimeSpan {
    get {
      lock gate { return TimeSpan.FromSeconds(elapsedAt(Stopwatch.GetTimestamp())) }
    }
    set(v) {
      let seconds = v.TotalSeconds
      if Double.IsNaN(seconds) || Double.IsInfinity(seconds) || !finite(float32(seconds)) || seconds < 0.0 {
        throw ArgumentOutOfRangeException("value")
      }
      var callbacks([]Action)?
      lock gate {
        if elapsedAt(Stopwatch.GetTimestamp()) == seconds { return }
        elapsedSeconds = seconds
        playbackTimestamp = playing ? Stopwatch.GetTimestamp() : 0L
        callbacks = changedObservers.Snapshot()
      }
      changedObservers.Notify(callbacks)
    }
  }

  internal func AddChanged(callback Action) {
    lock gate { changedObservers.Add(callback) }
  }

  internal func RemoveChanged(callback Action) {
    lock gate { changedObservers.Remove(callback) }
  }

  internal prop ProgramId uint64 { get -> programId }
  internal prop SourceIndependent bool { get -> program.SourceIndependent }
  internal prop Program ShaderProgram { get -> program }
  internal prop EffectiveBackdropOutset float32 {
    get { lock gate { return float32(Math.Max(backdropOutset, backdropBlur * 3.0)) } }
  }

  internal prop PlaybackActive bool {
    get { lock gate { return playing } }
  }

  internal func CopySnapshot(out snapshot ShaderEffectSnapshot) {
    lock gate {
      snapshot = ShaderEffectSnapshot{
        Program: this,
        ProgramId: programId,
        Version: version,
        SamplesBackdrop: samplesBackdrop,
        BackdropOutset: float32(Math.Max(backdropOutset, backdropBlur * 3.0)),
        BackdropBlur: float32(backdropBlur),
        ElapsedSeconds: float32(elapsedAt(Stopwatch.GetTimestamp())),
        Parameter0: parameters[0],
        Parameter1: parameters[1],
        Parameter2: parameters[2],
        Parameter3: parameters[3],
        Parameter4: parameters[4],
        Parameter5: parameters[5],
        Parameter6: parameters[6],
        Parameter7: parameters[7],
        Data0: CaptureData(0),
        Data1: CaptureData(1),
        Data2: CaptureData(2),
        Data3: CaptureData(3),
      }
    }
  }

  private func OnDataChanged() {
    var callbacks([]Action)?
    lock gate {
      AdvanceVersion()
      callbacks = changedObservers.Snapshot()
    }
    changedObservers.Notify(callbacks)
  }

  private func ContainsDataSource(value ShaderData?, exceptSlot int32) bool {
    if value == nil { return false }
    var index int32
    while index < dataSources.Length {
      if index != exceptSlot && Object.ReferenceEquals(dataSources[index], value) {
        return true
      }
      index++
    }
    return false
  }

  private func CaptureData(slot int32) ShaderEffectDataCapture {
    if let source = dataSources[slot] { return source.Capture() }
    return ShaderEffectDataCapture{}
  }

  private func AdvanceVersion() {
    if version == UInt64.MaxValue {
      version = 1uL
    } else {
      version++
    }
  }

  private func elapsedAt(timestamp int64) float64 -> if !playing { elapsedSeconds } else { elapsedSeconds + float64(timestamp - playbackTimestamp) / float64(Stopwatch.Frequency) }

  private func finite(value float32) bool -> !Single.IsNaN(value) && !Single.IsInfinity(value)
}

internal data struct ShaderEffectSnapshot {
  internal var Program Shader?
  internal var ProgramId uint64
  internal var Version uint64
  internal var SamplesBackdrop bool
  internal var BackdropOutset float32
  internal var BackdropBlur float32
  internal var ElapsedSeconds float32
  internal var Parameter0 Vector4
  internal var Parameter1 Vector4
  internal var Parameter2 Vector4
  internal var Parameter3 Vector4
  internal var Parameter4 Vector4
  internal var Parameter5 Vector4
  internal var Parameter6 Vector4
  internal var Parameter7 Vector4
  internal var Data0 ShaderEffectDataCapture
  internal var Data1 ShaderEffectDataCapture
  internal var Data2 ShaderEffectDataCapture
  internal var Data3 ShaderEffectDataCapture
}

internal class ShaderEffectStyles {
  shared {
    internal func Get(n Node) Shader? -> n.RareStyle?.ShaderEffect?.Effect

    internal func Set(n Node, effect Shader?, invalidated Action?) {
      if let value = n.RareStyle?.ShaderEffect {
        if Object.ReferenceEquals(value.Effect, effect) {
          value.Invalidated = invalidated
          return
        }
        n.RareStyle!!.ShaderEffect = nil
        NodeRareStyle.Prune(n)
        value.Dispose()
      }
      if effect == nil { return }
      NodeRareStyle.Ensure(n).ShaderEffect = ShaderEffectBinding(n, effect, invalidated)
    }

    internal func Dispose(n Node) {
      guard let rare = n.RareStyle, let value = rare.ShaderEffect else { return }
      rare.ShaderEffect = nil
      NodeRareStyle.Prune(n)
      value.Dispose()
    }
  }
}

internal sealed class ShaderEffectBinding : IDisposable {
  internal let Effect Shader
  internal var Invalidated Action?
  private let node Node
  private let changed Action
  private var disposed bool

  internal init(n Node, effect Shader, invalidated Action?) {
    node = n
    Effect = effect
    Invalidated = invalidated
    changed = () -> {
      if !disposed && !node.Retired { Invalidated?.Invoke() }
    }
    effect.AddChanged(changed)
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    try { Effect.RemoveChanged(changed) } catch (error Exception) { }
    Invalidated = nil
  }
}
