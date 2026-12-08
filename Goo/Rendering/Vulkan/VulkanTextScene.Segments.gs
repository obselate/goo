package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

internal unsafe sealed partial class VulkanTextScene {
  private func IsSegmentBaseHit(
    segment VulkanRetainedTextSegment,
    frame SceneFrame,
    shape ShapedText,
    fontSize float32,
    lineX float32,
    baseline float32,
    color uint32,
    effectMode uint32,
    effectRadiusPixels float32,
    effectOffsetX float32,
    effectOffsetY float32) bool{
      if segment.Version == 0uL
        || segment.RecordCount <= 0
        || !Object.ReferenceEquals(segment.Shape, shape)
        || segment.AtlasGeneration != ResourceGeneration
        || segment.ClipChainId != frame.ActiveClipChainId
        || segment.Color != color
        || segment.EffectMode != effectMode
        || segment.Unfitted
        || segment.HasExternalColorGlyphs{
          return false
        }
      return SameTextFloat(segment.FontSize, fontSize)
        && SameTextFloat(segment.LineX, lineX)
        && SameTextFloat(segment.Baseline, baseline)
        && SameTextFloat(segment.EffectRadiusPixels, effectRadiusPixels)
        && SameTextFloat(segment.EffectOffsetX, effectOffsetX)
        && SameTextFloat(segment.EffectOffsetY, effectOffsetY)
    }

  private func IsExactSegmentHit(
    segment VulkanRetainedTextSegment,
    frame SceneFrame,
    shape ShapedText,
    fontSize float32,
    lineX float32,
    baseline float32,
    color uint32,
    effectMode uint32,
    effectRadiusPixels float32,
    effectOffsetX float32,
    effectOffsetY float32,
    parentTransform PrimitiveTransform) bool ->
      IsSegmentBaseHit(segment, frame, shape, fontSize, lineX, baseline, color,
        effectMode, effectRadiusPixels, effectOffsetX, effectOffsetY)
        && SameTextFloat(segment.ParentTransform.A, parentTransform.A)
        && SameTextFloat(segment.ParentTransform.B, parentTransform.B)
        && SameTextFloat(segment.ParentTransform.C, parentTransform.C)
        && SameTextFloat(segment.ParentTransform.D, parentTransform.D)
        && SameTextFloat(segment.ParentTransform.TX, parentTransform.TX)
        && SameTextFloat(segment.ParentTransform.TY, parentTransform.TY)

  private func RetransformSegment(
    segment VulkanRetainedTextSegment,
    parentTransform PrimitiveTransform,
    parentTransformIndex int32) bool {
    if segment.Version == uint64.MaxValue { return false }
    let prev = segment.ParentTransform
    let pureTranslation = SameTextFloat(prev.A, parentTransform.A)
      && SameTextFloat(prev.B, parentTransform.B)
      && SameTextFloat(prev.C, parentTransform.C)
      && SameTextFloat(prev.D, parentTransform.D)
    if !pureTranslation && segment.EffectMode != TextEffectFill { return false }
    let validated = segment.SceneValidationVersion == segment.Version
    if pureTranslation {
      let dx = parentTransform.TX - prev.TX
      let dy = parentTransform.TY - prev.TY
      let nextX = segment.Bounds.X + dx
      let nextY = segment.Bounds.Y + dy
      if !FiniteValue(dx) || !FiniteValue(dy) || !FiniteValue(nextX) || !FiniteValue(nextY) { return false }
      for index in 0 ... segment.RecordCount {
        let tx = segment.Records[index].transform_m30 + dx
        let ty = segment.Records[index].transform_m31 + dy
        let rx = segment.Records[index].runOrigin_x + dx
        let ry = segment.Records[index].runOrigin_y + dy
        if !FiniteValue(tx) || !FiniteValue(ty) || !FiniteValue(rx) || !FiniteValue(ry) {
          segment.Shape = nil
          return false
        }
        segment.Records[index].transform_m30 = tx
        segment.Records[index].transform_m31 = ty
        segment.Records[index].runOrigin_x = rx
        segment.Records[index].runOrigin_y = ry
      }
      segment.Bounds = ConservativeBounds{
        X: nextX,
        Y: nextY,
        Width: segment.Bounds.Width,
        Height: segment.Bounds.Height,
      }
    } else {
      let baseline = segment.Baseline
      var bounds ConservativeBounds
      var hasBounds = false
      for index in 0 ... segment.RecordCount {
        let local = segment.GlyphLocals[index]
        let originX = local.OriginX
        let originY = baseline - local.PointY
        let scale = local.Scale
        let composed = PrimitiveTransform{
          A: parentTransform.A * scale,
          B: parentTransform.B * scale,
          C: -parentTransform.C * scale,
          D: -parentTransform.D * scale,
          TX: parentTransform.A * originX + parentTransform.C * originY + parentTransform.TX,
          TY: parentTransform.B * originX + parentTransform.D * originY + parentTransform.TY,
        }
        let runOriginX = parentTransform.A * local.RunX + parentTransform.C * baseline + parentTransform.TX
        let runOriginY = parentTransform.B * local.RunX + parentTransform.D * baseline + parentTransform.TY
        if !FiniteValue(composed.TX) || !FiniteValue(composed.TY)
          || !FiniteValue(runOriginX) || !FiniteValue(runOriginY) {
          segment.Shape = nil
          return false
        }
        let record = segment.Records[index]
        var glyphBounds ConservativeBounds
        if !TransformGlyphBounds(composed, record.glyphBounds_x, record.glyphBounds_y,
          record.glyphBounds_z, record.glyphBounds_w, out glyphBounds) {
          segment.Shape = nil
          return false
        }
        segment.Records[index].transform_m00 = composed.A
        segment.Records[index].transform_m01 = composed.B
        segment.Records[index].transform_m10 = composed.C
        segment.Records[index].transform_m11 = composed.D
        segment.Records[index].transform_m30 = composed.TX
        segment.Records[index].transform_m31 = composed.TY
        segment.Records[index].runOrigin_x = runOriginX
        segment.Records[index].runOrigin_y = runOriginY
        if !hasBounds {
          hasBounds = true
          bounds = glyphBounds
        } else {
          bounds = UnionBounds(bounds, glyphBounds)
        }
      }
      if !hasBounds { return false }
      segment.Bounds = bounds
    }
    segment.ParentTransform = parentTransform
    segment.BaselineReusable = parentTransformIndex == -1
    segment.Version += 1uL
    if validated { segment.SceneValidationVersion = segment.Version }
    return true
  }

  private func MoveSegmentBaseline(
    segment VulkanRetainedTextSegment,
    baseline float32) bool {
    if !FiniteValue(baseline) || segment.Version == uint64.MaxValue { return false }
    let validated = segment.SceneValidationVersion == segment.Version
    var bounds = segment.Bounds
    for index in 0 ... segment.RecordCount {
      let record = segment.Records[index]
      let originY = baseline - segment.GlyphLocals[index].PointY
      let y0 = record.transform_m01 * record.glyphBounds_x
        + record.transform_m11 * record.glyphBounds_y + originY
      let y1 = record.transform_m01 * record.glyphBounds_z
        + record.transform_m11 * record.glyphBounds_y + originY
      let y2 = record.transform_m01 * record.glyphBounds_x
        + record.transform_m11 * record.glyphBounds_w + originY
      let y3 = record.transform_m01 * record.glyphBounds_z
        + record.transform_m11 * record.glyphBounds_w + originY
      let top = MathF.Min(MathF.Min(y0, y1), MathF.Min(y2, y3))
      let bottom = MathF.Max(MathF.Max(y0, y1), MathF.Max(y2, y3))
      if !FiniteValue(originY) || !FiniteValue(top)
        || !FiniteValue(bottom) || bottom <= top {
        segment.Shape = nil
        return false
      }
      let glyphTop = top - 1.0F
      let glyphHeight = bottom - top + 2.0F
      if index == 0 {
        bounds.Y = glyphTop
        bounds.Height = glyphHeight
      } else {
        let nextTop = MathF.Min(bounds.Y, glyphTop)
        let nextBottom = MathF.Max(bounds.Bottom, glyphTop + glyphHeight)
        bounds.Y = nextTop
        bounds.Height = nextBottom - nextTop
      }
      segment.Records[index].transform_m31 = originY
      segment.Records[index].runOrigin_y = baseline
    }
    segment.Bounds = bounds
    segment.Baseline = baseline
    segment.Version += 1uL
    if validated { segment.SceneValidationVersion = segment.Version }
    return true
  }

  private func GetNodeSegmentCache(node Node, gutter bool = false) VulkanTextNodeSegmentCache {
    var primary VulkanTextNodeSegmentCache? = nil
    if !CacheAtNode {
      let table = ephemeralNodeSegments ?? Dictionary[Node, VulkanTextNodeSegmentCache](ReferenceEqualityComparer.Instance)
      ephemeralNodeSegments = table
      if table.TryGetValue(node, out var existing) {
        primary = existing
      } else {
        let created = VulkanTextNodeSegmentCache()
        created.Generation = node.MountGeneration
        created.SceneEpoch = segmentEpoch
        table[node] = created
        primary = created
      }
    } else if Object.ReferenceEquals(node.VulkanTextCacheOwner, this) {
      primary = node.VulkanTextSegmentCache as VulkanTextNodeSegmentCache?
    } else if let head = node.VulkanTextSegmentCache as VulkanTextNodeSegmentCache? {
      var cur VulkanTextNodeSegmentCache? = head
      while let entry = cur {
        if Object.ReferenceEquals(entry.NextOwner, this) {
          primary = entry.NextCache
          break
        }
        cur = entry.NextCache
      }
    }
    if primary == nil {
      let created = VulkanTextNodeSegmentCache()
      created.Generation = node.MountGeneration
      created.SceneEpoch = segmentEpoch
      if let prevOwner = node.VulkanTextCacheOwner {
        if let prevCache = node.VulkanTextSegmentCache as VulkanTextNodeSegmentCache? {
          created.NextOwner = prevOwner
          created.NextCache = prevCache
        }
      }
      node.VulkanTextCacheOwner = this
      node.VulkanTextSegmentCache = created
      node.HasVulkanSceneState = true
      primary = created
    }
    let resolved = primary
    if resolved.Generation != node.MountGeneration || resolved.SceneEpoch != segmentEpoch {
      RecycleSegmentCache(resolved)
      resolved.Generation = node.MountGeneration
      resolved.SceneEpoch = segmentEpoch
      if let existingGutter = resolved.Gutter {
        RecycleSegmentCache(existingGutter)
        existingGutter.Generation = node.MountGeneration
        existingGutter.SceneEpoch = segmentEpoch
      }
    }
    if !gutter { return resolved }
    if let existingGutter = resolved.Gutter { return existingGutter }
    let createdGutter = VulkanTextNodeSegmentCache()
    createdGutter.Generation = node.MountGeneration
    createdGutter.SceneEpoch = segmentEpoch
    resolved.Gutter = createdGutter
    return createdGutter
  }

  internal func ForgetNode(node Node) {
    var removed VulkanTextNodeSegmentCache? = nil
    if Object.ReferenceEquals(node.VulkanTextCacheOwner, this) {
      if let head = node.VulkanTextSegmentCache as VulkanTextNodeSegmentCache? {
        removed = head
        node.VulkanTextCacheOwner = head.NextOwner
        node.VulkanTextSegmentCache = head.NextCache
        head.NextOwner = nil
        head.NextCache = nil
      } else {
        node.VulkanTextCacheOwner = nil
        node.VulkanTextSegmentCache = nil
      }
    } else if let head = node.VulkanTextSegmentCache as VulkanTextNodeSegmentCache? {
      var cur = head
      while let next = cur.NextCache {
        if Object.ReferenceEquals(cur.NextOwner, this) {
          removed = next
          cur.NextOwner = next.NextOwner
          cur.NextCache = next.NextCache
          next.NextOwner = nil
          next.NextCache = nil
          break
        }
        cur = next
      }
    }
    if let found = removed {
      RecycleSegmentCache(found)
      if let g = found.Gutter {
        RecycleSegmentCache(g)
        found.Gutter = nil
      }
    }
  }

  private func SegmentBucketIndex(capacity int32) int32 {
    var size int32 = 4
    var bucket int32 = 0
    while size < capacity && bucket < TextSegmentPoolBucketCount - 1 {
      size = size * 2
      bucket = bucket + 1
    }
    return bucket
  }

  private func BucketCapacity(bucket int32) int32 -> 4 << bucket

  private func ReturnSegmentToPool(segment VulkanRetainedTextSegment) {
    let capacity = segment.Records.Length
    segment.ResetForReuse()
    if pooledSegmentCount >= MaxPooledTextSegments || capacity > MaxPooledSegmentCapacity {
      return
    }
    var bucket = SegmentBucketIndex(capacity)
    if capacity < BucketCapacity(bucket) {
      if bucket == 0 { return }
      bucket = bucket - 1
    }
    var list = segmentPool[bucket]
    if list == nil {
      let created = List[VulkanRetainedTextSegment](8)
      segmentPool[bucket] = created
      created.Add(segment)
    } else {
      list.Add(segment)
    }
    pooledSegmentCount = pooledSegmentCount + 1
  }

  private func AcquireSegmentFromPoolOrNew(capacity int32) VulkanRetainedTextSegment {
    let resolved = capacity <= 0 ? 1 : capacity
    if resolved <= MaxPooledSegmentCapacity {
      let bucket = SegmentBucketIndex(resolved)
      let maxSearch = Math.Min(bucket + 2, TextSegmentPoolBucketCount - 1)
      var probe = bucket
      while probe <= maxSearch {
        if let list = segmentPool[probe] {
          if list.Count > 0 {
            let last = list.Count - 1
            let reused = list[last]
            list.RemoveAt(last)
            pooledSegmentCount = pooledSegmentCount - 1
            reused.EnsureRecordCapacity(resolved)
            return reused
          }
        }
        probe = probe + 1
      }
      var smaller = bucket - 1
      while smaller >= 0 {
        if let list = segmentPool[smaller] {
          if list.Count > 0 {
            let last = list.Count - 1
            let reused = list[last]
            list.RemoveAt(last)
            pooledSegmentCount = pooledSegmentCount - 1
            reused.EnsureRecordCapacity(BucketCapacity(bucket))
            return reused
          }
        }
        smaller = smaller - 1
      }
      return VulkanRetainedTextSegment(BucketCapacity(bucket))
    }
    return VulkanRetainedTextSegment(resolved)
  }

  private func RecycleSegmentCache(cache VulkanTextNodeSegmentCache) {
    var index int32 = 0
    while index < cache.Segments.Length {
      if let seg = cache.Segments[index] {
        cache.Segments[index] = nil
        ReturnSegmentToPool(seg)
      }
      index = index + 1
    }
    cache.Cursor = 0
    cache.ClearPaintCache()
  }

  private func PeekSegment(frame SceneFrame) VulkanRetainedTextSegment? {
    guard let cache = activeNodeSegments else {
      throw InvalidOperationException("Vulkan text segment cache is not active")
    }
    if frame.ActiveClipChainId < 0 {
      throw InvalidOperationException("Vulkan text clip chain is invalid")
    }
    return if cache.Cursor < cache.Segments.Length { cache.Segments[cache.Cursor] } else { nil }
  }

  private func AdvanceSegmentCursor() {
    guard let cache = activeNodeSegments else {
      throw InvalidOperationException("Vulkan text segment cache is not active")
    }
    cache.Cursor = cache.Cursor + 1
  }

  private func CommitSegmentSlot(segment VulkanRetainedTextSegment) {
    guard let cache = activeNodeSegments else {
      throw InvalidOperationException("Vulkan text segment cache is not active")
    }
    let index = cache.Cursor
    cache.EnsureCapacity(index + 1)
    cache.Segments[index] = segment
    cache.Cursor = index + 1
  }

  private func AllocateSegmentId() uint64 {
    if nextSegmentId == 0uL {
      throw InvalidOperationException("Vulkan text segment identity overflow")
    }
    let id = nextSegmentId
    nextSegmentId = nextSegmentId + 1uL
    return id
  }

  private func CommitSegment(segment VulkanRetainedTextSegment) {
    if segment.Id == 0uL {
      segment.Id = AllocateSegmentId()
    }
    let workspace = buildWorkspace
    if segment.Version != 0uL && SameSegmentContent(segment, workspace) {
      Array.Copy(workspace.GlyphLocals, segment.GlyphLocals, workspace.RecordCount)
      return
    }
    if segment.Version == uint64.MaxValue {
      throw InvalidOperationException("cached text segment version overflow")
    }
    segment.EnsureRecordCapacity(workspace.RecordCount)
    segment.EnsureRunCapacity(workspace.RunCount)
    Array.Copy(workspace.Records, segment.Records, workspace.RecordCount)
    Array.Copy(workspace.GlyphLocals, segment.GlyphLocals, workspace.RecordCount)
    Array.Copy(workspace.Runs, segment.Runs, workspace.RunCount)
    segment.Bounds = workspace.Bounds
    segment.GlyphCount = workspace.GlyphCount
    segment.ClipChainId = workspace.ClipChainId
    segment.RecordCount = workspace.RecordCount
    segment.RunCount = workspace.RunCount
    segment.AtlasGeneration = workspace.AtlasGeneration
    segment.Version = segment.Version + 1uL
  }

  private func SameSegmentContent(
    segment VulkanRetainedTextSegment,
    workspace VulkanTextSegmentBuildWorkspace) bool{
      if segment.RecordCount != workspace.RecordCount
        || segment.RunCount != workspace.RunCount
        || segment.GlyphCount != workspace.GlyphCount{
          return false
        }
      if !SameTextFloat(segment.Bounds.X, workspace.Bounds.X)
        || !SameTextFloat(segment.Bounds.Y, workspace.Bounds.Y)
        || !SameTextFloat(segment.Bounds.Width, workspace.Bounds.Width)
        || !SameTextFloat(segment.Bounds.Height, workspace.Bounds.Height) {
          return false
        }
      if segment.ClipChainId != workspace.ClipChainId
        || segment.AtlasGeneration != workspace.AtlasGeneration{
          return false
        }
      var index int32 = 0
      while index < workspace.RecordCount {
        if !SameTextRecord(segment.Records[index], workspace.Records[index]) {
          return false
        }
        index = index + 1
      }
      index = 0
      while index < workspace.RunCount {
        let left = segment.Runs[index]
        let right = workspace.Runs[index]
        if left.FirstInstance != right.FirstInstance
          || left.InstanceCount != right.InstanceCount
          || !SameIdentity(left.AtlasId, right.AtlasId)
          || left.PipelineKind != right.PipelineKind
          || left.ByteRangeEnd != right.ByteRangeEnd{
            return false
          }
        index = index + 1
      }
      return true
    }

  private func SameTextRecord(
    left HbGpuTextInstanceRecord,
    right HbGpuTextInstanceRecord) bool -> SameTextFloat(left.transform_m00, right.transform_m00)
    && SameTextFloat(left.transform_m01, right.transform_m01)
    && SameTextFloat(left.transform_m02, right.transform_m02)
    && SameTextFloat(left.transform_m03, right.transform_m03)
    && SameTextFloat(left.transform_m10, right.transform_m10)
    && SameTextFloat(left.transform_m11, right.transform_m11)
    && SameTextFloat(left.transform_m12, right.transform_m12)
    && SameTextFloat(left.transform_m13, right.transform_m13)
    && SameTextFloat(left.transform_m20, right.transform_m20)
    && SameTextFloat(left.transform_m21, right.transform_m21)
    && SameTextFloat(left.transform_m22, right.transform_m22)
    && SameTextFloat(left.transform_m23, right.transform_m23)
    && SameTextFloat(left.transform_m30, right.transform_m30)
    && SameTextFloat(left.transform_m31, right.transform_m31)
    && SameTextFloat(left.transform_m32, right.transform_m32)
    && SameTextFloat(left.transform_m33, right.transform_m33)
    && SameTextFloat(left.glyphBounds_x, right.glyphBounds_x)
    && SameTextFloat(left.glyphBounds_y, right.glyphBounds_y)
    && SameTextFloat(left.glyphBounds_z, right.glyphBounds_z)
    && SameTextFloat(left.glyphBounds_w, right.glyphBounds_w)
    && left.glyphInput_x == right.glyphInput_x
    && left.glyphInput_y == right.glyphInput_y
    && left.glyphInput_z == right.glyphInput_z
    && left.glyphInput_w == right.glyphInput_w
    && SameTextFloat(left.foreground_x, right.foreground_x)
    && SameTextFloat(left.foreground_y, right.foreground_y)
    && SameTextFloat(left.foreground_z, right.foreground_z)
    && SameTextFloat(left.foreground_w, right.foreground_w)
    && SameTextFloat(left.runOrigin_x, right.runOrigin_x)
    && SameTextFloat(left.runOrigin_y, right.runOrigin_y)

  private func SameTextFloat(left float32, right float32) bool -> BitConverter.SingleToInt32Bits(left)
  == BitConverter.SingleToInt32Bits(right)

  private func AddSegmentRun(
    storage VulkanTextSegmentStorage,
    firstInstance int32,
    atlasId ResourceId,
    pipelineKind uint32,
    byteRangeEnd uint64,
    atlasSlotHint int32 = -1) {
      if storage.RunCount > 0 {
        let lastIndex = storage.RunCount - 1
        var last = storage.Runs[lastIndex]
        if last.AtlasId.Kind == atlasId.Kind
          && last.AtlasId.LogicalId == atlasId.LogicalId
          && last.AtlasId.Version == atlasId.Version
          && last.PipelineKind == pipelineKind{
            if last.InstanceCount == Int32.MaxValue {
              throw InvalidOperationException("Vulkan text segment run overflow")
            }
            last.InstanceCount = last.InstanceCount + 1
            if byteRangeEnd > last.ByteRangeEnd {
              last.ByteRangeEnd = byteRangeEnd
            }
            storage.Runs[lastIndex] = last
            return
          }
      }
      let runIndex = storage.RunCount
      if runIndex < 0 || runIndex == Int32.MaxValue
        || firstInstance < 0 || firstInstance >= storage.RecordCount{
          throw InvalidOperationException("Vulkan text segment run overflow")
        }
      storage.EnsureRunCapacity(runIndex + 1)
      storage.Runs[runIndex] = VulkanTextSegmentRun{
        FirstInstance: firstInstance,
        InstanceCount: 1,
        AtlasId: atlasId,
        PipelineKind: pipelineKind,
        ByteRangeEnd: byteRangeEnd,
        AtlasSlotHint: atlasSlotHint,
      }
      storage.RunCount = runIndex + 1
    }

  private func ComposeLogicalTransform(
    frame SceneFrame,
    parentIndex int32,
    inner PrimitiveTransform,
    out result PrimitiveTransform) bool{
      var a = inner.A
      var b = inner.B
      var c = inner.C
      var d = inner.D
      var tx = inner.TX
      var ty = inner.TY
      var current = parentIndex
      var steps int32 = 0
      while current >= 0 {
        if current >= frame.TransformCount || steps >= frame.TransformCount {
          result = PrimitiveTransform{}
          return false
        }
        let outer = frame.Transforms[current]
        if outer.IsScrollPlacement {
          current = outer.ParentIndex
          steps++
          continue
        }
        let nextA = outer.A * a + outer.C * b
        let nextB = outer.B * a + outer.D * b
        let nextC = outer.A * c + outer.C * d
        let nextD = outer.B * c + outer.D * d
        let nextTX = outer.A * tx + outer.C * ty + outer.TX
        let nextTY = outer.B * tx + outer.D * ty + outer.TY
        a = nextA
        b = nextB
        c = nextC
        d = nextD
        tx = nextTX
        ty = nextTY
        current = outer.ParentIndex
        steps = steps + 1
      }
      if !FiniteValue(a) || !FiniteValue(b) || !FiniteValue(c)
        || !FiniteValue(d) || !FiniteValue(tx) || !FiniteValue(ty) {
          result = PrimitiveTransform{}
          return false
        }
      result = PrimitiveTransform{
        A: a,
        B: b,
        C: c,
        D: d,
        TX: tx,
        TY: ty,
      }
      return true
    }

  private func TransformGlyphBounds(
    transform PrimitiveTransform,
    minX float32,
    minY float32,
    maxX float32,
    maxY float32,
    out result ConservativeBounds) bool{
      let x0 = transform.A * minX + transform.C * minY + transform.TX
      let y0 = transform.B * minX + transform.D * minY + transform.TY
      let x1 = transform.A * maxX + transform.C * minY + transform.TX
      let y1 = transform.B * maxX + transform.D * minY + transform.TY
      let x2 = transform.A * minX + transform.C * maxY + transform.TX
      let y2 = transform.B * minX + transform.D * maxY + transform.TY
      let x3 = transform.A * maxX + transform.C * maxY + transform.TX
      let y3 = transform.B * maxX + transform.D * maxY + transform.TY
      let left = MathF.Min(MathF.Min(x0, x1), MathF.Min(x2, x3))
      let right = MathF.Max(MathF.Max(x0, x1), MathF.Max(x2, x3))
      let top = MathF.Min(MathF.Min(y0, y1), MathF.Min(y2, y3))
      let bottom = MathF.Max(MathF.Max(y0, y1), MathF.Max(y2, y3))
      if !FiniteValue(left) || !FiniteValue(top) || !FiniteValue(right)
        || !FiniteValue(bottom) || right <= left || bottom <= top{
          result = ConservativeBounds{}
          return false
        }
      result = ConservativeBounds{
        X: left - 1.0F,
        Y: top - 1.0F,
        Width: right - left + 2.0F,
        Height: bottom - top + 2.0F,
      }
      return true
    }

  private func UnionBounds(
    left ConservativeBounds,
    right ConservativeBounds) ConservativeBounds{
      let minX = left.X < right.X ? left.X : right.X
      let minY = left.Y < right.Y ? left.Y : right.Y
      let maxX = left.Right > right.Right ? left.Right : right.Right
      let maxY = left.Bottom > right.Bottom ? left.Bottom : right.Bottom
      return ConservativeBounds{
        X: minX,
        Y: minY,
        Width: maxX - minX,
        Height: maxY - minY,
      }
    }

  private func EncodedForeground(
    color uint32,
    pipelineKind uint32,
    effectMode uint32,
    out red float32,
    out green float32,
    out blue float32,
    out alpha float32) {
      let packed = int32(color)
      let redByte = (packed >> int32(24)) & int32(255)
      let greenByte = (packed >> int32(16)) & int32(255)
      let blueByte = (packed >> int32(8)) & int32(255)
      alpha = float32(packed & int32(255)) / 255.0F
      red = float32(redByte) / 255.0F
      green = float32(greenByte) / 255.0F
      blue = float32(blueByte) / 255.0F
      if pipelineKind == 0u || effectMode != TextEffectFill {
        red = red * alpha
        green = green * alpha
        blue = blue * alpha
      }
    }

  private func MinimumTransformScale(a float32, b float32, c float32, d float32) float32 {
    let determinant = MathF.Abs(a * d - b * c)
    let firstLength = MathF.Sqrt(a * a + b * b)
    let secondLength = MathF.Sqrt(c * c + d * d)
    let maximum = firstLength > secondLength ? firstLength : secondLength
    if determinant <= 0.0001F || maximum <= 0.0001F {
      return 0.0001F
    }
    let result = determinant / maximum
    return result > 0.0001F ? result : 0.0001F
  }

  private func ParentTransformMinimumScale(frame SceneFrame, parentIndex int32) float32 {
    var a = 1.0F
    var b = 0.0F
    var c = 0.0F
    var d = 1.0F
    var current = parentIndex
    var steps int32 = 0
    while current >= 0 {
      if current >= frame.TransformCount || steps >= frame.TransformCount {
        return 1.0F
      }
      let value = frame.Transforms[current]
      let nextA = value.A * a + value.C * b
      let nextB = value.B * a + value.D * b
      let nextC = value.A * c + value.C * d
      let nextD = value.B * c + value.D * d
      a = nextA
      b = nextB
      c = nextC
      d = nextD
      current = value.ParentIndex
      steps = steps + 1
    }
    return MinimumTransformScale(a, b, c, d)
  }

  private func BeginContentClip(frame SceneFrame, node Node, transformIndex int32) bool {
    let bounds = ContentBounds(node)
    if bounds.IsEmpty { return false }
    frame.AddRectClipBegin(RectClipRecord{
      Bounds: bounds,
      TransformIndex: transformIndex,
      ParentIndex: -1,
    })
    return true
  }

  private func EndContentClip(frame SceneFrame, node Node, transformIndex int32) {
    frame.AddRectClipEnd(RectClipRecord{
      Bounds: ContentBounds(node),
      TransformIndex: transformIndex,
      ParentIndex: -1,
    })
  }

  private func ContentBounds(node Node) ConservativeBounds -> ConservativeBounds {
    X: BoxGeometry.ContentLeft(node),
    Y: BoxGeometry.ContentTop(node),
    Width: BoxGeometry.ContentWidth(node),
    Height: BoxGeometry.ContentHeight(node),
  }

  private func AddSelectionBoxes(
    frame SceneFrame,
    values IReadOnlyList[float32],
    originX float32,
    y float32,
    height float32,
    color Color,
    opacity float32,
    transformIndex int32) {
      if color.A <= 0.0F || opacity <= 0.0F { return }
      var index int32 = 0
      while index + 1 < values.Count {
        let left = values[index]
        let right = values[index + 1]
        if right > left {
          AddSolid(frame, ConservativeBounds{
            X: originX + left,
            Y: y,
            Width: right - left,
            Height: height,
          }, color, opacity, transformIndex, true)
        }
        index = index + 2
      }
    }

  private func AddSolid(
    frame SceneFrame,
    bounds ConservativeBounds,
    color Color,
    opacity float32,
    transformIndex int32, snapToPixels bool = false) {
      if color.A <= 0.0F || opacity <= 0.0F || bounds.IsEmpty { return }
      frame.AddSolidBox(SolidBoxRecord{
        Bounds: bounds,
        Color: PackedColor(color, opacity),
        Opacity: 1.0F,
        TransformIndex: transformIndex,
        SnapToPixels: snapToPixels,
      })
    }

  private func PackedColor(color Color, opacity float32) uint32 -> Color.FromNormalized(color.R01, color.G01, color.B01, color.A01 * opacity).ToPackedRgba()

  private func BlinkVisible(value float64) bool {
    let phase = value - Math.Floor(value)
    return phase < 0.5
  }

}
