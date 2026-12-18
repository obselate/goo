package Goo

import System
import System.Collections.Generic

private data struct PathStrokeMetricKey(
  Id uint64, Revision uint64, A float32, B float32, C float32, D float32) { }
private data struct PackedDashEntry(Offset int32, Total float32) { }

internal sealed class VulkanPathStrokeEncoder {
  private const InitialWords int32 = 256
  private const InitialReqs int32 = 16
  private const MaxWords int32 = 65536
  private const MaxReqs int32 = 1024

  private let metrics Dictionary[PathStrokeMetricKey, int32] = Dictionary[PathStrokeMetricKey, int32]()
  private let frameDashes Dictionary[DashPattern, PackedDashEntry] =
    Dictionary[DashPattern, PackedDashEntry]()
  private var words []uint32 = [InitialWords]uint32
  private var requests []int32 = [InitialReqs]int32
  private var requestEncodings []PathBandEncoding? = [InitialReqs]PathBandEncoding?
  private var pathStyles []uint32 = [InitialReqs]uint32
  private var maskStyles []uint32 = [InitialReqs]uint32
  private var wordCount int32
  private var requestCount int32

  internal prop HasStrokes bool { get -> requestCount > 0 }

  private func ResizeStyles(cur []uint32, needed int32) []uint32 ->
    cur.Length > MaxReqs && needed <= MaxReqs
      ? [Math.Max(InitialReqs, needed)]uint32 : GrowArray(cur, 0, needed, InitialReqs)

  internal func Begin(pathCount int32, maskCount int32) {
    if requestCount > 0 { Array.Clear(requestEncodings, 0, Math.Min(requestCount, requestEncodings.Length)) }
    wordCount = 0
    requestCount = 0
    metrics.Clear()
    frameDashes.Clear()
    if words.Length > MaxWords { words = [InitialWords]uint32 }
    if requests.Length > MaxReqs {
      requests = [InitialReqs]int32
      requestEncodings = [InitialReqs]PathBandEncoding?
    }
    pathStyles = ResizeStyles(pathStyles, pathCount)
    maskStyles = ResizeStyles(maskStyles, maskCount)
  }

  internal func Add(
    index int32, mask bool, encoding PathBandEncoding, baseWord uint32,
    curves uint32, scaleX float32, scaleY float32, style PathStrokeStyle,
    transform PrimitiveTransform, dpiX float32, dpiY float32,
    maxBytes uint64 = uint64(Int32.MaxValue) * 4uL) {
    let key = PathStrokeMetricKey(encoding.EncodingId, encoding.GeometryRevision,
      transform.A * scaleX / dpiX, transform.C * scaleY / dpiX,
      transform.B * scaleX / dpiY, transform.D * scaleY / dpiY)
    let req = if metrics.TryGetValue(key, out var existing) { existing } else {
      let off = Reserve(8, maxBytes)
      let xx = float64(key.A) * float64(key.A) + float64(key.C) * float64(key.C)
      let yy = float64(key.B) * float64(key.B) + float64(key.D) * float64(key.D)
      let xy = float64(key.A) * float64(key.B) + float64(key.C) * float64(key.D)
      let iso = xx == yy && xy == 0.0 ? float32(Math.Sqrt(xx)) : 0.0F
      WriteWords(off, baseWord, 0u, 0u, Bits(iso), Bits(key.A), Bits(key.B), Bits(key.C), Bits(key.D))
      requests = GrowArray(requests, requestCount, requestCount + 1, InitialReqs)
      requestEncodings = GrowArray(requestEncodings, requestCount, requestCount + 1, InitialReqs)
      requests[requestCount] = off
      requestEncodings[requestCount++] = encoding
      metrics.Add(key, off)
      off
    }
    if (style.Start != 0.0F || style.End != 1.0F || (style.Dashes?.Intervals.Count ?? 0) != 0)
      && words[req + 3] == 0u && words[req + 1] == 0u { words[req + 1] = curves }
    let off = Reserve(11, maxBytes)
    var dOff = 0u
    var dCnt = 0u
    var dPhase = 0u
    var dTot = 0u
    if let pattern = style.Dashes {
      let packed = PackDashes(pattern, maxBytes)
      dOff = uint32(packed.Offset)
      dCnt = uint32(pattern.Intervals.Count)
      dPhase = Bits(float32(pattern.Offset))
      dTot = Bits(packed.Total)
    }
    WriteWords(off, uint32(req), dOff, dCnt, uint32(int32(style.Cap)),
      Bits(style.Width), Bits(style.MiterLimit), Bits(style.Start), Bits(style.End))
    words[off + 8] = dPhase
    words[off + 9] = dTot
    words[off + 10] = uint32(int32(style.Join))
    if mask { maskStyles[index] = uint32(off + 1) } else { pathStyles[index] = uint32(off + 1) }
  }

  private func WriteWords(
    o int32, w0 uint32, w1 uint32, w2 uint32, w3 uint32, w4 uint32, w5 uint32, w6 uint32, w7 uint32) {
    words[o] = w0
    words[o + 1] = w1
    words[o + 2] = w2
    words[o + 3] = w3
    words[o + 4] = w4
    words[o + 5] = w5
    words[o + 6] = w6
    words[o + 7] = w7
  }

  internal func FinishWords(maxBytes uint64, out totalWords int32) []uint32 {
    if requestCount == 0 {
      totalWords = 0
      return words
    }
    var total = uint64(wordCount)
    for i in 0 ... requestCount {
      let off = requests[i]
      words[off + 2] = uint32(total)
      if words[off + 1] != 0u { total += uint64(words[off + 1]) * 2uL + 1uL }
    }
    vkCheck(total <= maxBytes / 4uL && total <= uint64(Int32.MaxValue), "Stroke frame exceeds capacity")
    if int32(total) > words.Length { words = GrowArray(words, wordCount, int32(total), InitialWords) }
    for i in 0 ... requestCount {
      let off = requests[i]
      let count = int32(words[off + 1])
      if count <= 0 { continue }
      let enc = requestEncodings[i]!!
      let dst = int32(words[off + 2])
      let m0 = F64(words[off + 4])
      let m1 = F64(words[off + 5])
      let m2 = F64(words[off + 6])
      let m3 = F64(words[off + 7])
      var prefix = 0.0F
      for c in 0 ... count {
        enc.GetCurve(c, out var x0, out var y0, out var cx, out var cy, out var x1, out var y1, out var flags)
        let dist = if (flags & PathBandEncoding.CurveFlagSyntheticClose) == 0u {
          let dcx = float64(cx - x0)
          let dcy = float64(cy - y0)
          let dx1 = float64(x1 - x0)
          let dy1 = float64(y1 - y0)
          float32(PathCurves.QuadraticArcLength(
            0.0, 0.0, m0 * dcx + m1 * dcy, m2 * dcx + m3 * dcy, m0 * dx1 + m1 * dy1, m2 * dx1 + m3 * dy1))
        } else { 0.0F }
        words[dst + c * 2] = Bits(prefix)
        words[dst + c * 2 + 1] = Bits(dist)
        prefix += dist
      }
      words[dst + count * 2] = Bits(prefix)
      VulkanPathStrokeFrameData.MetricBuildCount++
    }
    totalWords = int32(total)
    return words
  }

  internal func StyleOffset(index int32, mask bool) uint32 -> mask ? maskStyles[index] : pathStyles[index]

  private func PackDashes(pattern DashPattern, maxBytes uint64) PackedDashEntry {
    if frameDashes.TryGetValue(pattern, out var found) { return found }
    let cached = pattern.ResolveStrokeWords()
    let off = Reserve(cached.Words.Length, maxBytes)
    Array.Copy(cached.Words, 0, words, off, cached.Words.Length)
    let entry = PackedDashEntry(off, cached.Total)
    frameDashes.Add(pattern, entry)
    return entry
  }

  private func Reserve(count int32, maxBytes uint64) int32 {
    vkCheck(count >= 0 && uint64(wordCount) + uint64(count) <= maxBytes / 4uL, "Stroke constants overflow")
    let off = wordCount
    words = GrowArray(words, wordCount, wordCount + count, InitialWords)
    wordCount += count
    return off
  }

  private func Bits(v float32) uint32 -> uint32(BitConverter.SingleToInt32Bits(v))
  private func F64(bits uint32) float64 -> float64(BitConverter.Int32BitsToSingle(int32(bits)))
}

internal unsafe class VulkanPathStrokeFrameData : VulkanResidentFrameBase {
  shared {
    internal var MetricBuildCount uint64
  }

  private let shared VulkanSharedPrimitiveState
  private let encoder VulkanPathStrokeEncoder = VulkanPathStrokeEncoder()

  internal prop HasStrokes bool { get -> encoder.HasStrokes }
  internal prop Encoder VulkanPathStrokeEncoder { get -> encoder }

  internal init(
    device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
    shared VulkanSharedPrimitiveState, slotCount int32, maxBytes uint64,
    accounting VulkanObjectAccounting?, ownerId uint64 = 0uL)
    : base(device, dispatch, allocator, maxBytes, slotCount, accounting, 4096uL, ownerId,
      "VulkanPathStrokeFrameData", "stroke constants", 1uL, slotCount) {
    this.shared = shared
  }

  internal func Begin(pathCount int32, maskCount int32) -> encoder.Begin(pathCount, maskCount)

  internal func Add(
    index int32, mask bool, encoding PathBandEncoding, baseWord uint32,
    curves uint32, scaleX float32, scaleY float32, style PathStrokeStyle,
    transform PrimitiveTransform, dpiX float32, dpiY float32) ->
    encoder.Add(
      index, mask, encoding, baseWord, curves, scaleX, scaleY, style, transform, dpiX, dpiY, maxRange)

  internal func FinishPrepare(slotIndex int32, completed uint64) {
    if !encoder.HasStrokes { return }
    let words = encoder.FinishWords(maxRange, out var totalWords)
    let _ = buffer.BeginPrepare(
      slotIndex, uint64(totalWords) * 4uL, completed, VkDeviceSize(history.WordCount) * 4uL)
    if descriptors.Pool == VkDescriptorPool.Null {
      descriptors.InitStoragePool(shared.StrokeDescriptorSetLayout)
    }
    SyncSingleDescriptor(slotIndex)
    let _ = history.Stage(buffer, slotIndex, words, totalWords)
    buffer.FlushOrThrow(slotIndex, "stroke constants")
    activeSlot = slotIndex
  }

  internal func Record(commandBuffer VkCommandBuffer) {
    if activeSlot < 0 || buffer.SlotLifecycle(activeSlot).Recorded { return }
    let _ = buffer.RecordUpload(
      commandBuffer, activeSlot, VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT)
  }

  internal func StyleOffset(index int32, mask bool) uint32 -> encoder.StyleOffset(index, mask)

  internal func Bind(commandBuffer VkCommandBuffer, layout VkPipelineLayout, set uint32) {
    vkCheck(activeSlot >= 0, "Stroke constants not prepared")
    descriptors.Bind(activeSlot, commandBuffer, layout, set)
  }

  internal func ValidateSubmission(serial uint64) {
    if activeSlot >= 0 { buffer.ValidateSubmission(activeSlot, serial) }
  }

  private func CompleteSubmit(slotIndex int32, serial uint64, reconcile bool) {
    if activeSlot == slotIndex && buffer.SlotLifecycle(slotIndex).Prepared {
      if reconcile { buffer.ReconcileSubmitted(slotIndex, serial) }
      else { buffer.MarkSubmitted(slotIndex, serial) }
      activeSlot = -1
    }
  }

  internal override func MarkSubmitted(slotIndex int32, serial uint64) ->
    CompleteSubmit(slotIndex, serial, false)
  internal override func ReconcileSubmitted(slotIndex int32, serial uint64) ->
    CompleteSubmit(slotIndex, serial, true)

  public override func Dispose() {
    if disposed { return }
    if activeSlot >= 0 { Abort(activeSlot) }
    buffer.EnsureIdleForDispose("stroke frame data", includePrepared: true)
    base.Dispose()
  }
}
