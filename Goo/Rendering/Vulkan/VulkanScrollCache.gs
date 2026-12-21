package Goo

import System
import System.Collections.Generic

internal struct VulkanScrollBlitPlan {
  internal var CopyRect PrimitiveClip
  internal var BlitSrc PrimitiveClip
  internal var BlitDst PrimitiveClip
  internal var DirtyRects []VulkanDamageRegion
  internal var DirtyCount int32
  internal var DirtyUnion VulkanDamageRegion
  internal var CacheUpdateUnion VulkanDamageRegion
}

private struct ScrollOwnerOffset {
  internal var OwnerId uint64
  internal var TX float32
  internal var TY float32
  internal var VerticalOnly bool
}

private struct ScrollChunkSnap {
  internal var OwnerId uint64
  internal var SubIdx int32
  internal var ScrollBits uint64
  internal var Digest uint64
  internal var WorldClip PrimitiveClip
}

private sealed class ScrollFrameSnapshot {
  internal var SceneVersion uint64
  internal let Scrolls List[ScrollOwnerOffset] = List[ScrollOwnerOffset](8)
  internal let Chunks List[ScrollChunkSnap] = List[ScrollChunkSnap](128)
  internal let PostOverlays List[PrimitiveClip] = List[PrimitiveClip](16)
  internal var ScrollOwnerId uint64

  internal func Clear() {
    SceneVersion = 0uL
    Scrolls.Clear()
    Chunks.Clear()
    PostOverlays.Clear()
    ScrollOwnerId = 0uL
  }
}

internal unsafe sealed class VulkanScrollCache : IDisposable {
  private const MaxDirtyRects int32 = 12
  private const HashBasis uint64 = 14695981039346656037uL
  private const HashPrime uint64 = 1099511628211uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let accounting VulkanObjectAccounting?
  private let extent VkExtent2D
  private let preTransform uint32
  private var image VkImage
  private var imageView VkImageView
  private var allocation VulkanMemoryAllocation? = nil
  private var layout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
  private var committed ScrollFrameSnapshot = ScrollFrameSnapshot()
  private var staged ScrollFrameSnapshot = ScrollFrameSnapshot()
  private var hasStaged bool
  private var stagedLayout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
  private var disposed bool

  private let rawDirty List[PrimitiveClip] = List[PrimitiveClip](32)
  private let disjointDirty List[PrimitiveClip] = List[PrimitiveClip](16)
  private let workPieces List[PrimitiveClip] = List[PrimitiveClip](16)
  private let nextPieces List[PrimitiveClip] = List[PrimitiveClip](16)
  private let dirtyOut []VulkanDamageRegion = [MaxDirtyRects]VulkanDamageRegion
  private let prevIndex Dictionary[uint64, int32] = Dictionary[uint64, int32](128)
  private let ownerCounts Dictionary[uint64, int32] = Dictionary[uint64, int32](128)
  private var matchedPrev []bool = [128]bool
  private var clipStack []int32 = [16]int32
  private var dpiScaleX float32 = 1.0F
  private var dpiScaleY float32 = 1.0F
  internal var HitCount int32
  internal var MissCount int32
  internal var LastReject int32

  internal func SetDisplayScale(sx float32, sy float32) {
    dpiScaleX = sx
    dpiScaleY = sy
  }

  private func Reject(code int32) bool {
    LastReject = code
    MissCount++
    return false
  }

  internal prop HasValidSnapshot bool {
    get -> !disposed && committed.SceneVersion != 0uL
      && layout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, memoryAllocator VulkanMemoryAllocator,
    nativeAccounting VulkanObjectAccounting?, targetExtent VkExtent2D, format VkFormat,
    memoryOwnerId uint64 = 0uL, preTransformCode uint32 = 0u) {
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = memoryAllocator
    accounting = nativeAccounting
    extent = targetExtent
    preTransform = preTransformCode
    let usage = uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)
      | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)
    let c = VulkanImageFactory.Create2D(device, dispatch, allocator, accounting,
      VulkanPreTransform.SwapExtent(extent, preTransform), format, usage,
      uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), VulkanMemoryPolicy.DeviceLocalRequired,
      ownerKind: VulkanMemoryOwnerKind.LayerTarget, forceDedicated: false, ownerId: memoryOwnerId)
    image = c.Image
    imageView = c.ImageView
    allocation = c.Allocation
  }

  shared {
    internal func IsFrameEligible(cur VulkanSwapchainGeneration, frame SceneFrame) bool {
      if cur.IsTransparent || cur.Composition != nil || cur.UsesPersistentTarget
        || !cur.SupportsTransferSource || !cur.SupportsTransferDestination
        || frame.BackdropBlurCount > 0 || frame.TransformCount <= 0 { return false }
      let badFlags = uint32(LayerRecordFlags.SamplesBackdrop)
        | uint32(LayerRecordFlags.BorrowsParentBackdrop)
        | uint32(LayerRecordFlags.PreservesBackdrop)
      for i in 0 ... frame.LayerCount {
        let l = frame.Layer(i)
        if l.EffectIndex >= 0 || l.BlendMode != 0u || (l.Flags & badFlags) != 0u { return false }
      }
      for i in 0 ... frame.TransformCount {
        if frame.Transforms[i].Kind == SceneTransformKind.ScrollPlacement { return true }
      }
      return false
    }

    private func Mix(h uint64, v uint64) uint64 -> (h ^ v) * HashPrime
    private func MixF(h uint64, v float32) uint64 ->
      Mix(h, uint64(uint32(BitConverter.SingleToInt32Bits(v == 0.0F ? 0.0F : v))))

    private func Empty(c PrimitiveClip) bool -> c.Right <= c.Left || c.Bottom <= c.Top
    private func Area(c PrimitiveClip) int64 ->
      Empty(c) ? 0L : int64(c.Right - c.Left) * int64(c.Bottom - c.Top)
    private func Same(a PrimitiveClip, b PrimitiveClip) bool ->
      a.Left == b.Left && a.Top == b.Top && a.Right == b.Right && a.Bottom == b.Bottom

    private func Inter(a PrimitiveClip, b PrimitiveClip) PrimitiveClip {
      let (l, t) = (Math.Max(a.Left, b.Left), Math.Max(a.Top, b.Top))
      return PrimitiveClip{
        Left: l, Top: t,
        Right: Math.Max(l, Math.Min(a.Right, b.Right)),
        Bottom: Math.Max(t, Math.Min(a.Bottom, b.Bottom)),
      }
    }

    private func Union(a PrimitiveClip, b PrimitiveClip) PrimitiveClip {
      if Empty(a) { return b }
      if Empty(b) { return a }
      return PrimitiveClip{
        Left: Math.Min(a.Left, b.Left), Top: Math.Min(a.Top, b.Top),
        Right: Math.Max(a.Right, b.Right), Bottom: Math.Max(a.Bottom, b.Bottom),
      }
    }

    private func ToDmg(c PrimitiveClip) VulkanDamageRegion -> VulkanDamageRegion{
      X: c.Left, Y: c.Top, Width: Math.Max(0, c.Right - c.Left), Height: Math.Max(0, c.Bottom - c.Top),
    }

    private func ClampClip(l float32, t float32, r float32, b float32, w int32, h int32) PrimitiveClip {
      let cl = Math.Clamp(int32(MathF.Floor(l)), 0, w)
      let ct = Math.Clamp(int32(MathF.Floor(t)), 0, h)
      return PrimitiveClip{
        Left: cl, Top: ct,
        Right: Math.Clamp(int32(MathF.Ceiling(r)), cl, w),
        Bottom: Math.Clamp(int32(MathF.Ceiling(b)), ct, h),
      }
    }

    private func DescendsFrom(frame SceneFrame, tIdx int32, target int32) bool {
      if target < 0 { return false }
      var (cur, steps) = (tIdx, 0)
      while cur >= 0 && steps <= frame.TransformCount {
        if cur == target { return true }
        cur = frame.Transforms[cur].ParentIndex
        steps++
      }
      return false
    }

    private func ResolveTr(frame SceneFrame, tIdx int32, skipScrolls bool) PrimitiveTransform {
      var content = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      var (sx, sy) = (0.0F, 0.0F)
      var (cur, steps) = (tIdx, 0)
      while cur >= 0 && steps <= frame.TransformCount {
        let v = frame.Transforms[cur]
        if v.IsScrollPlacement {
          if !skipScrolls {
            sx += v.TX
            sy += v.TY
          }
        } else {
          content = PrimitiveTransform{
            A: v.A * content.A + v.C * content.B, B: v.B * content.A + v.D * content.B,
            C: v.A * content.C + v.C * content.D, D: v.B * content.C + v.D * content.D,
            TX: v.A * content.TX + v.C * content.TY + v.TX,
            TY: v.B * content.TX + v.D * content.TY + v.TY,
          }
        }
        cur = v.ParentIndex
        steps++
      }
      content.TX -= sx
      content.TY -= sy
      return content
    }

    private func ResolveScrollSum(frame SceneFrame, tIdx int32, out nearestOwner uint64) (float32, float32) {
      nearestOwner = 0uL
      var (sx, sy) = (0.0F, 0.0F)
      var (cur, steps) = (tIdx, 0)
      while cur >= 0 && steps <= frame.TransformCount {
        let v = frame.Transforms[cur]
        if v.IsScrollPlacement {
          sx += v.TX
          sy += v.TY
          if nearestOwner == 0uL && v.ScrollOwnerId != 0uL { nearestOwner = v.ScrollOwnerId }
        }
        cur = v.ParentIndex
        steps++
      }
      return (sx, sy)
    }

    private func XformClip(
      frame SceneFrame, b ConservativeBounds, tIdx int32, pad float32, w int32, h int32) PrimitiveClip {
      if b.IsEmpty { return PrimitiveClip{} }
      let t = ResolveTr(frame, tIdx, false)
      let (l, tp, r, bt) = (b.X, b.Y, b.Right, b.Bottom)
      let (x0, y0) = (t.A * l + t.C * tp + t.TX, t.B * l + t.D * tp + t.TY)
      let (x1, y1) = (t.A * r + t.C * tp + t.TX, t.B * r + t.D * tp + t.TY)
      let (x2, y2) = (t.A * l + t.C * bt + t.TX, t.B * l + t.D * bt + t.TY)
      let (x3, y3) = (t.A * r + t.C * bt + t.TX, t.B * r + t.D * bt + t.TY)
      return ClampClip(
        MathF.Min(MathF.Min(x0, x1), MathF.Min(x2, x3)) - pad,
        MathF.Min(MathF.Min(y0, y1), MathF.Min(y2, y3)) - pad,
        MathF.Max(MathF.Max(x0, x1), MathF.Max(x2, x3)) + pad,
        MathF.Max(MathF.Max(y0, y1), MathF.Max(y2, y3)) + pad, w, h)
    }

    private func RectClipClip(frame SceneFrame, rcIdx int32, w int32, h int32) PrimitiveClip {
      var clip = PrimitiveClip{ Left: 0, Top: 0, Right: w, Bottom: h }
      var (cur, steps) = (rcIdx, 0)
      while cur >= 0 && steps <= frame.RectClipCount && !Empty(clip) {
        let v = frame.RectClips[cur]
        let t = ResolveTr(frame, v.TransformIndex, false)
        if t.B != 0.0F || t.C != 0.0F || t.A <= 0.0F || t.D <= 0.0F { return PrimitiveClip{} }
        let l = Math.Clamp(int32(MathF.Ceiling(t.A * v.Bounds.X + t.TX)), 0, w)
        let tp = Math.Clamp(int32(MathF.Ceiling(t.D * v.Bounds.Y + t.TY)), 0, h)
        let r = Math.Clamp(int32(MathF.Floor(t.A * v.Bounds.Right + t.TX)), l, w)
        let b = Math.Clamp(int32(MathF.Floor(t.D * v.Bounds.Bottom + t.TY)), tp, h)
        clip = Inter(clip, PrimitiveClip{ Left: l, Top: tp, Right: r, Bottom: b })
        cur = v.ParentIndex
        steps++
      }
      return clip
    }

    private func DrawTransformIdx(frame SceneFrame, r DrawRef) int32 -> switch r.Kind {
      case SceneDrawKind.SolidBox: frame.SolidBoxes[r.Index].TransformIndex
      case SceneDrawKind.RoundedBox: frame.RoundedBoxes[r.Index].TransformIndex
      case SceneDrawKind.PerEdgeBorder: frame.PerEdgeBorders[r.Index].TransformIndex
      case SceneDrawKind.LinearGradient: frame.LinearGradients[r.Index].TransformIndex
      case SceneDrawKind.RadialGradient: frame.RadialGradients[r.Index].TransformIndex
      case SceneDrawKind.CachedImage: frame.CachedImages[r.Index].TransformIndex
      case SceneDrawKind.CachedTextSegment: frame.CachedTextSegments[r.Index].TransformIndex
      case SceneDrawKind.AnalyticPathBand: frame.AnalyticPathBands[r.Index].TransformIndex
      case SceneDrawKind.Shadow: frame.Shadows[r.Index].TransformIndex
      case SceneDrawKind.Underline: frame.Underlines[r.Index].TransformIndex
      case SceneDrawKind.LayerBegin, SceneDrawKind.LayerEnd: frame.Layer(r.Index).TransformIndex
      default: -2
    }

    private func ResolveScrollBits(frame SceneFrame, tIdx int32, scrolls List[ScrollOwnerOffset]) uint64 {
      var bits = 0uL
      var (cur, steps) = (tIdx, 0)
      let limit = Math.Min(scrolls.Count, 64)
      while cur >= 0 && steps <= frame.TransformCount {
        let v = frame.Transforms[cur]
        if v.Kind == SceneTransformKind.ScrollPlacement && v.ScrollOwnerId != 0uL {
          for si in 0 ... limit {
            let s = scrolls[si]
            if !s.VerticalOnly && s.OwnerId == v.ScrollOwnerId {
              bits |= (1uL << si)
              break
            }
          }
        }
        cur = v.ParentIndex
        steps++
      }
      return bits
    }

    private func TryResolveClipChainBounds(
      frame SceneFrame, chainId int32, w int32, h int32, out clip PrimitiveClip, out maxCorner float32) bool {
      clip = PrimitiveClip{ Left: 0, Top: 0, Right: w, Bottom: h }
      maxCorner = 0.0F
      if chainId <= 0 { return true }
      if chainId >= frame.ClipChainCount { return false }
      var ch = chainId
      var steps = 0
      while ch > 0 && steps <= frame.ClipChainCount {
        let cc = frame.ClipChains[ch]
        if (cc.Flags & uint32(SceneClipChainFlags.Zero)) != 0u || cc.MaskIndex < 0 { return false }
        let m = frame.ClipMasks[cc.MaskIndex]
        if !m.AnalyticBox { return false }
        let mt = ResolveTr(frame, m.TransformIndex, false)
        if mt.B != 0.0F || mt.C != 0.0F || mt.A <= 0.0F || mt.D <= 0.0F { return false }
        let l = Math.Clamp(int32(MathF.Ceiling(mt.A * m.Bounds.X + mt.TX)), 0, w)
        let tp = Math.Clamp(int32(MathF.Ceiling(mt.D * m.Bounds.Y + mt.TY)), 0, h)
        let r = Math.Clamp(int32(MathF.Floor(mt.A * m.Bounds.Right + mt.TX)), l, w)
        let b = Math.Clamp(int32(MathF.Floor(mt.D * m.Bounds.Bottom + mt.TY)), tp, h)
        clip = Inter(clip, PrimitiveClip{ Left: l, Top: tp, Right: r, Bottom: b })
        let rad = MathF.Max(MathF.Max(m.RadiusTopLeft, m.RadiusTopRight),
          MathF.Max(m.RadiusBottomRight, m.RadiusBottomLeft)) * MathF.Max(mt.A, mt.D)
        if rad > maxCorner { maxCorner = rad }
        ch = cc.ParentIndex
        steps++
      }
      return !Empty(clip)
    }

    private func DrawBounds(
      frame SceneFrame, r DrawRef, chunkB ConservativeBounds, w int32, h int32, sx float32, sy float32) PrimitiveClip {
      let i = r.Index
      switch r.Kind {
        case SceneDrawKind.SolidBox {
          return XformClip(frame, frame.SolidBoxes[i].Bounds, frame.SolidBoxes[i].TransformIndex, 1.0F, w, h)
        }
        case SceneDrawKind.RoundedBox {
          return XformClip(frame, frame.RoundedBoxes[i].Bounds, frame.RoundedBoxes[i].TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.PerEdgeBorder {
          return XformClip(frame, frame.PerEdgeBorders[i].Bounds, frame.PerEdgeBorders[i].TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.LinearGradient {
          return XformClip(frame, frame.LinearGradients[i].Bounds, frame.LinearGradients[i].TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.RadialGradient {
          return XformClip(frame, frame.RadialGradients[i].Bounds, frame.RadialGradients[i].TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.CachedImage {
          return XformClip(frame, frame.CachedImages[i].Bounds, frame.CachedImages[i].TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.AnalyticPathBand {
          return XformClip(frame, frame.AnalyticPathBands[i].Bounds, frame.AnalyticPathBands[i].TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.Underline {
          return XformClip(frame, frame.Underlines[i].Bounds, frame.Underlines[i].TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.CachedTextSegment {
          let ts = frame.CachedTextSegments[i]
          let (scx, scy) = ResolveScrollSum(frame, ts.TransformIndex, out _)
          var tb = ts.Bounds.IsEmpty ? PrimitiveClip{}
            : ClampClip(ts.Bounds.X * sx - scx - 2.0F, ts.Bounds.Y * sy - scy - 2.0F,
                ts.Bounds.Right * sx - scx + 2.0F, ts.Bounds.Bottom * sy - scy + 2.0F, w, h)
          if !chunkB.IsEmpty {
            tb = Union(tb, XformClip(frame, chunkB, ts.TransformIndex, 2.0F, w, h))
          }
          return tb
        }
        case SceneDrawKind.Shadow {
          let v = frame.Shadows[i]
          let be = v.Blur > 0.0F ? v.Blur * 2.0F + 2.0F : 0.0F
          let ex = v.Inset ? MathF.Max(be, MathF.Max(MathF.Abs(v.OffsetX), MathF.Abs(v.OffsetY)))
            : be + MathF.Max(v.Spread, 0.0F)
          let sb = ConservativeBounds{
            X: v.Bounds.X + v.OffsetX - ex, Y: v.Bounds.Y + v.OffsetY - ex,
            Width: v.Bounds.Width + ex + ex, Height: v.Bounds.Height + ex + ex,
          }
          return XformClip(frame, sb, v.TransformIndex, 2.0F, w, h)
        }
        case SceneDrawKind.LayerBegin, SceneDrawKind.LayerEnd {
          let b = frame.Layer(i).Bounds
          return ClampClip(b.X - 2.0F, b.Y - 2.0F, b.Right + 2.0F, b.Bottom + 2.0F, w, h)
        }
        default {
          if chunkB.IsEmpty { return PrimitiveClip{} }
          let tIdx = DrawTransformIdx(frame, r)
          return tIdx >= -1 ? XformClip(frame, chunkB, tIdx, 2.0F, w, h)
            : ClampClip(chunkB.X - 2.0F, chunkB.Y - 2.0F, chunkB.Right + 2.0F, chunkB.Bottom + 2.0F, w, h)
        }
      }
    }

    private func OpaqueBoxCovers(frame SceneFrame, r DrawRef, rcIdx int32, target PrimitiveClip) bool {
      if r.ClipChainId > 0 { return false }
      var b ConservativeBounds
      var col uint32 = 0u
      var op float32 = 0.0F
      var tIdx int32 = -1
      var rad float32 = 0.0F
      if r.Kind == SceneDrawKind.SolidBox {
        let v = frame.SolidBoxes[r.Index]
        b = v.Bounds
        col = v.Color
        op = v.Opacity
        tIdx = v.TransformIndex
      } else if r.Kind == SceneDrawKind.RoundedBox {
        let v = frame.RoundedBoxes[r.Index]
        b = v.Bounds
        col = v.Color
        op = v.Opacity
        tIdx = v.TransformIndex
        rad = MathF.Max(MathF.Max(v.RadiusTopLeft, v.RadiusTopRight),
          MathF.Max(v.RadiusBottomRight, v.RadiusBottomLeft))
      } else { return false }
      if (col & 255u) != 255u || op < 1.0F || b.IsEmpty { return false }
      let t = ResolveTr(frame, tIdx, false)
      if t.B != 0.0F || t.C != 0.0F || t.A <= 0.0F || t.D <= 0.0F { return false }
      let margin = rad > 0.0F ? 2.0F : 0.0F
      let pr = rad * MathF.Max(t.A, t.D)
      let ins = pr > margin ? pr - (pr - margin) * 0.70710677F + 1.0F : margin
      let intr = PrimitiveClip{
        Left: int32(MathF.Ceiling(t.A * b.X + t.TX + ins)),
        Top: int32(MathF.Ceiling(t.D * b.Y + t.TY + ins)),
        Right: int32(MathF.Floor(t.A * b.Right + t.TX - ins)),
        Bottom: int32(MathF.Floor(t.D * b.Bottom + t.TY - ins)),
      }
      if intr.Left > target.Left || intr.Top > target.Top
        || intr.Right < target.Right || intr.Bottom < target.Bottom { return false }
      if rcIdx < 0 { return true }
      var (cur, steps) = (rcIdx, 0)
      while cur >= 0 && steps <= frame.RectClipCount {
        let rv = frame.RectClips[cur]
        let rt = ResolveTr(frame, rv.TransformIndex, false)
        if rt.B != 0.0F || rt.C != 0.0F || rt.A <= 0.0F || rt.D <= 0.0F { return false }
        if int32(MathF.Ceiling(rt.A * rv.Bounds.X + rt.TX)) > target.Left
          || int32(MathF.Ceiling(rt.D * rv.Bounds.Y + rt.TY)) > target.Top
          || int32(MathF.Floor(rt.A * rv.Bounds.Right + rt.TX)) < target.Right
          || int32(MathF.Floor(rt.D * rv.Bounds.Bottom + rt.TY)) < target.Bottom { return false }
        cur = rv.ParentIndex
        steps++
      }
      return true
    }

    private func EdgeTrim(ref copy PrimitiveClip, obs PrimitiveClip) bool {
      let ov = Inter(copy, obs)
      if Empty(ov) { return true }
      let cutL = ov.Right - copy.Left
      let cutR = copy.Right - ov.Left
      let cutT = ov.Bottom - copy.Top
      let cutB = copy.Bottom - ov.Top
      let w = copy.Right - copy.Left
      let h = copy.Bottom - copy.Top
      let aL = int64(cutL) * int64(h)
      let aR = int64(cutR) * int64(h)
      let aT = int64(cutT) * int64(w)
      let aB = int64(cutB) * int64(w)
      var best = aL
      var side = 0
      if aR < best {
        best = aR
        side = 1
      }
      if aT < best {
        best = aT
        side = 2
      }
      if aB < best {
        best = aB
        side = 3
      }
      if side == 0 { copy.Left = ov.Right }
      else if side == 1 { copy.Right = ov.Left }
      else if side == 2 { copy.Top = ov.Bottom }
      else { copy.Bottom = ov.Top }
      return !Empty(copy)
    }

    private func AddEdgeStrips(dst List[PrimitiveClip], outer PrimitiveClip, inner PrimitiveClip) {
      let (mt, mb) = (Math.Max(inner.Top, outer.Top), Math.Min(inner.Bottom, outer.Bottom))
      let s0 = PrimitiveClip{ Left: outer.Left, Top: outer.Top, Right: outer.Right, Bottom: Math.Min(inner.Top, outer.Bottom) }
      let s1 = PrimitiveClip{ Left: outer.Left, Top: Math.Max(inner.Bottom, outer.Top), Right: outer.Right, Bottom: outer.Bottom }
      let s2 = PrimitiveClip{ Left: outer.Left, Top: mt, Right: Math.Min(inner.Left, outer.Right), Bottom: mb }
      let s3 = PrimitiveClip{ Left: Math.Max(inner.Right, outer.Left), Top: mt, Right: outer.Right, Bottom: mb }
      if !Empty(s0) { dst.Add(s0) }
      if !Empty(s1) { dst.Add(s1) }
      if !Empty(s2) { dst.Add(s2) }
      if !Empty(s3) { dst.Add(s3) }
    }
  }

  internal func CanUpdatePartial(appliedVer uint64) bool ->
    HasValidSnapshot && appliedVer != 0uL && appliedVer <= committed.SceneVersion

  internal func Reset() {
    committed.Clear()
    staged.Clear()
    hasStaged = false
  }

  internal func Invalidate() {
    staged.Clear()
    hasStaged = false
    committed.Clear()
  }

  internal func AbandonRecorded() {
    hasStaged = false
    staged.Clear()
  }

  internal func CommitSubmitted() {
    if !hasStaged { return }
    let prev = committed
    committed = staged
    staged = prev
    staged.Clear()
    layout = stagedLayout
    hasStaged = false
  }

  private func CaptureSnapshot(
    dst ScrollFrameSnapshot, frame SceneFrame, sceneVer uint64,
    activeScrollTr int32, scrollOwnerId uint64, scrollClip PrimitiveClip) {
    dst.Clear()
    dst.SceneVersion = sceneVer
    dst.ScrollOwnerId = scrollOwnerId
    let (w, h) = (int32(extent.width), int32(extent.height))
    var activeScrollBit = 0uL
    for i in 0 ... frame.TransformCount {
      let t = frame.Transforms[i]
      if t.ScrollOwnerId == 0uL { continue }
      if t.Kind == SceneTransformKind.ScrollPlacement {
        let si = dst.Scrolls.Count
        dst.Scrolls.Add(ScrollOwnerOffset{ OwnerId: t.ScrollOwnerId, TX: t.TX, TY: t.TY, VerticalOnly: false })
        if scrollOwnerId != 0uL && t.ScrollOwnerId == scrollOwnerId && si < 64 {
          activeScrollBit = 1uL << si
        }
      } else if t.Kind == SceneTransformKind.VerticalScrollPlacement {
        dst.Scrolls.Add(ScrollOwnerOffset{ OwnerId: t.ScrollOwnerId, TX: t.TX, TY: t.TY, VerticalOnly: true })
      }
    }
    ownerCounts.Clear()
    var rDepth = 0
    var lDepth = 0
    for cIdx in 0 ... frame.ChunkCount {
      let ch = frame.Chunks[cIdx]
      if ch.DrawCount <= 0 { continue }
      var hasVis = false
      var chunkScrollBits = 0uL
      var wc = PrimitiveClip{}
      var hVal = Mix(Mix(HashBasis, ch.OwnerId), ch.ContentKey)
      hVal = Mix(hVal, uint64(ch.DrawCount))
      for j in ch.FirstDraw ... ch.FirstDraw + ch.DrawCount {
        let dr = frame.DrawRefs[j]
        let k = dr.Kind
        if k == SceneDrawKind.RectClipBegin {
          if rDepth >= clipStack.Length { clipStack = GrowArray(clipStack, rDepth, rDepth + 1, 16) }
          clipStack[rDepth] = dr.Index
          rDepth++
          continue
        }
        if k == SceneDrawKind.RectClipEnd {
          if rDepth > 0 { rDepth-- }
          continue
        }
        if k == SceneDrawKind.Transform { continue }
        let preLDepth = lDepth
        if k == SceneDrawKind.LayerBegin { lDepth++ }
        else if k == SceneDrawKind.LayerEnd && lDepth > 0 { lDepth-- }
        hasVis = true
        let tIdx = DrawTransformIdx(frame, dr)
        let (sx, sy) = tIdx >= 0 ? ResolveScrollSum(frame, tIdx, out _) : (0.0F, 0.0F)
        if tIdx >= 0 {
          chunkScrollBits |= ResolveScrollBits(frame, tIdx, dst.Scrolls)
          if activeScrollTr >= 0 && activeScrollBit != 0uL && DescendsFrom(frame, tIdx, activeScrollTr) {
            chunkScrollBits |= activeScrollBit
          }
        }
        var db = DrawBounds(frame, dr, ch.Bounds, w, h, dpiScaleX, dpiScaleY)
        let activeRc = preLDepth == 0 && rDepth > 0 ? clipStack[rDepth - 1] : -1
        if activeRc >= 0 { db = Inter(db, RectClipClip(frame, activeRc, w, h)) }
        wc = Union(wc, db)
        hVal = Mix(Mix(hVal, uint64(int32(k))), uint64(dr.Flags))
        if dr.ClipChainId > 0 && dr.ClipChainId < frame.ClipChainCount {
          let cc = frame.ClipChains[dr.ClipChainId]
          hVal = Mix(hVal, cc.ContentKey)
          if cc.MaskIndex >= 0 && cc.MaskIndex < frame.ClipMaskCount {
            let m = frame.ClipMasks[cc.MaskIndex]
            let mt = ResolveTr(frame, m.TransformIndex, true)
            hVal = MixF(MixF(MixF(MixF(MixF(MixF(hVal, mt.A), mt.B), mt.C), mt.D), mt.TX), mt.TY)
          }
        }
        if tIdx >= -1 {
          let t = ResolveTr(frame, tIdx, true)
          hVal = MixF(MixF(MixF(MixF(MixF(MixF(hVal, t.A), t.B), t.C), t.D), t.TX), t.TY)
        }
        switch k {
          case SceneDrawKind.LayerBegin, SceneDrawKind.LayerEnd {
            let l = frame.Layer(dr.Index)
            hVal = Mix(Mix(Mix(hVal, uint64(l.ExtentWidth)), uint64(l.ExtentHeight)), uint64(l.Flags))
            hVal = MixF(MixF(MixF(hVal, l.Opacity), l.OriginX + sx), l.OriginY + sy)
          }
          case SceneDrawKind.CachedTextSegment {
            let ts = frame.CachedTextSegments[dr.Index]
            hVal = Mix(Mix(Mix(hVal, ts.SegmentId), ts.SegmentVersion), uint64(ts.GlyphCount))
          }
          case SceneDrawKind.CachedImage {
            let ci = frame.CachedImages[dr.Index]
            hVal = Mix(Mix(Mix(Mix(hVal, ci.ImageId.LogicalId), ci.ImageId.Version),
              ci.SamplerId.LogicalId), uint64(ci.Sampling))
            hVal = MixF(MixF(MixF(MixF(MixF(hVal, ci.Opacity), ci.SourceX), ci.SourceY),
              ci.SourceWidth), ci.SourceHeight)
          }
          case SceneDrawKind.AnalyticPathBand {
            let p = frame.AnalyticPathBands[dr.Index]
            hVal = Mix(Mix(Mix(Mix(hVal, p.GeometryRevision), uint64(p.AtlasWordCount)),
              uint64(p.CurveCount)), uint64(p.FillColor))
            hVal = MixF(MixF(MixF(MixF(MixF(MixF(hVal, p.Opacity), p.ScaleX), p.ScaleY),
              p.TranslateX), p.TranslateY), p.Stroke.Width)
          }
          default { }
        }
      }
      if !hasVis { continue }
      let sub = ownerCounts.TryGetValue(ch.OwnerId, out var seen) ? seen : 0
      ownerCounts[ch.OwnerId] = sub + 1
      if activeScrollBit != 0uL && (chunkScrollBits & activeScrollBit) != 0uL && !Empty(scrollClip) {
        wc = Inter(wc, scrollClip)
      }
      if !Empty(wc) {
        dst.Chunks.Add(ScrollChunkSnap{
          OwnerId: ch.OwnerId, SubIdx: sub, ScrollBits: chunkScrollBits, Digest: hVal, WorldClip: wc,
        })
      }
    }
  }

  private func AddPostOverlay(
    dst List[PrimitiveClip], frame SceneFrame, r DrawRef, chunkB ConservativeBounds,
    rcIdx int32, scrollR PrimitiveClip, w int32, h int32) {
    if r.Kind == SceneDrawKind.PerEdgeBorder {
      let b = frame.PerEdgeBorders[r.Index]
      let t = ResolveTr(frame, b.TransformIndex, false)
      if t.B == 0.0F && t.C == 0.0F && t.A > 0.0F && t.D > 0.0F {
        let rc = rcIdx >= 0 ? RectClipClip(frame, rcIdx, w, h)
          : PrimitiveClip{ Left: 0, Top: 0, Right: w, Bottom: h }
        let x0 = t.A * b.Bounds.X + t.TX
        let y0 = t.D * b.Bounds.Y + t.TY
        let x1 = t.A * b.Bounds.Right + t.TX
        let y1 = t.D * b.Bounds.Bottom + t.TY
        let rMax = MathF.Max(MathF.Max(b.RadiusTopLeft, b.RadiusTopRight),
          MathF.Max(b.RadiusBottomRight, b.RadiusBottomLeft)) * MathF.Max(t.A, t.D)
        let tw = MathF.Max(b.TopWidth * t.D, rMax) + 2.0F
        let bw = MathF.Max(b.BottomWidth * t.D, rMax) + 2.0F
        let lw = MathF.Max(b.LeftWidth * t.A, rMax) + 2.0F
        let rw = MathF.Max(b.RightWidth * t.A, rMax) + 2.0F
        let e0 = Inter(Inter(ClampClip(x0 - 2.0F, y0 - 2.0F, x1 + 2.0F, y0 + tw, w, h), rc), scrollR)
        let e1 = Inter(Inter(ClampClip(x0 - 2.0F, y1 - bw, x1 + 2.0F, y1 + 2.0F, w, h), rc), scrollR)
        let e2 = Inter(Inter(ClampClip(x0 - 2.0F, y0 - 2.0F, x0 + lw, y1 + 2.0F, w, h), rc), scrollR)
        let e3 = Inter(Inter(ClampClip(x1 - rw, y0 - 2.0F, x1 + 2.0F, y1 + 2.0F, w, h), rc), scrollR)
        if !Empty(e0) { dst.Add(e0) }
        if !Empty(e1) { dst.Add(e1) }
        if !Empty(e2) { dst.Add(e2) }
        if !Empty(e3) { dst.Add(e3) }
        return
      }
    }
    var db = DrawBounds(frame, r, chunkB, w, h, dpiScaleX, dpiScaleY)
    if rcIdx >= 0 { db = Inter(db, RectClipClip(frame, rcIdx, w, h)) }
    db = Inter(db, scrollR)
    if !Empty(db) { dst.Add(db) }
  }

  private func ChunkLookupKey(ownerId uint64, subIdx int32) uint64 ->
    Mix(Mix(HashBasis, ownerId), uint64(uint32(subIdx)))

  private func DecomposeDisjoint(w int32, h int32) bool {
    disjointDirty.Clear()
    let full = PrimitiveClip{ Left: 0, Top: 0, Right: w, Bottom: h }
    for raw in rawDirty {
      let clamped = Inter(raw, full)
      if Empty(clamped) { continue }
      workPieces.Clear()
      workPieces.Add(clamped)
      for ex in disjointDirty {
        nextPieces.Clear()
        for p in workPieces {
          let ov = Inter(p, ex)
          if Empty(ov) {
            nextPieces.Add(p)
            continue
          }
          AddEdgeStrips(nextPieces, p, ov)
        }
        workPieces.Clear()
        for np in nextPieces { workPieces.Add(np) }
        if workPieces.Count == 0 { break }
      }
      for p in workPieces {
        if disjointDirty.Count >= MaxDirtyRects { return false }
        disjointDirty.Add(p)
      }
    }
    return disjointDirty.Count > 0
  }

  internal func TryPlan(
    frame SceneFrame, sceneVer uint64, targetExt VkExtent2D, out plan VulkanScrollBlitPlan) bool {
    plan = VulkanScrollBlitPlan{}
    if !HasValidSnapshot || committed.SceneVersion >= sceneVer
      || targetExt.width != extent.width || targetExt.height != extent.height { return Reject(1) }
    if committed.Scrolls.Count > 64 { return Reject(2) }
    let (w, h) = (int32(extent.width), int32(extent.height))
    var scrollTrIdx = -1
    var scrollOwner = 0uL
    var prevScrollBit = 0uL
    var (dx, dy) = (0, 0)
    for i in 0 ... frame.TransformCount {
      let t = frame.Transforms[i]
      if t.ScrollOwnerId == 0uL { continue }
      if t.Kind == SceneTransformKind.VerticalScrollPlacement {
        var vFound = false
        var (vPrevX, vPrevY) = (0.0F, 0.0F)
        for ps in committed.Scrolls {
          if ps.VerticalOnly && ps.OwnerId == t.ScrollOwnerId {
            vFound = true
            vPrevX = ps.TX
            vPrevY = ps.TY
            break
          }
        }
        if !vFound || t.TX != vPrevX || t.TY != vPrevY { return Reject(3) }
        continue
      }
      if t.Kind != SceneTransformKind.ScrollPlacement { continue }
      var foundIdx = -1
      var (prevX, prevY) = (0.0F, 0.0F)
      for si in 0 ... committed.Scrolls.Count {
        let ps = committed.Scrolls[si]
        if !ps.VerticalOnly && ps.OwnerId == t.ScrollOwnerId {
          foundIdx = si
          prevX = ps.TX
          prevY = ps.TY
          break
        }
      }
      if foundIdx < 0 { return Reject(4) }
      let fdx = t.TX - prevX
      let fdy = t.TY - prevY
      if fdx == 0.0F && fdy == 0.0F { continue }
      if scrollTrIdx >= 0 { return Reject(5) }
      let idx = int32(MathF.Round(fdx))
      let idy = int32(MathF.Round(fdy))
      if MathF.Abs(float32(idx) - fdx) != 0.0F || MathF.Abs(float32(idy) - fdy) != 0.0F { return Reject(6) }
      if (idx == 0) == (idy == 0) { return Reject(7) }
      scrollTrIdx = i
      scrollOwner = t.ScrollOwnerId
      prevScrollBit = 1uL << foundIdx
      dx = idx
      dy = idy
    }
    if scrollTrIdx < 0 { return Reject(8) }
    var anc = frame.Transforms[scrollTrIdx].ParentIndex
    var ancSteps = 0
    while anc >= 0 && ancSteps <= frame.TransformCount {
      let at = frame.Transforms[anc]
      if !at.IsScrollPlacement && (at.A != 1.0F || at.B != 0.0F || at.C != 0.0F || at.D != 1.0F) {
        return Reject(9)
      }
      anc = at.ParentIndex
      ancSteps++
    }
    var firstScroll = -1
    var lastScroll = -1
    var scrollClipIdx = -1
    var scrollClipChain = 0
    var scrollContainerBounds = PrimitiveClip{}
    var curMovedU = PrimitiveClip{}
    var rDepth = 0
    var lDepth = 0
    var cIdx = 0
    var inScrollLayer = false
    for i in 0 ... frame.DrawRefCount {
      while cIdx < frame.ChunkCount && i >= frame.Chunks[cIdx].FirstDraw + frame.Chunks[cIdx].DrawCount {
        cIdx++
      }
      let dr = frame.DrawRefs[i]
      let k = dr.Kind
      if k == SceneDrawKind.RectClipBegin {
        if rDepth >= clipStack.Length { clipStack = GrowArray(clipStack, rDepth, rDepth + 1, 16) }
        clipStack[rDepth] = dr.Index
        rDepth++
        continue
      }
      if k == SceneDrawKind.RectClipEnd {
        if rDepth > 0 { rDepth-- }
        continue
      }
      if k == SceneDrawKind.Transform {
        if dr.Index == scrollTrIdx {
          scrollClipIdx = rDepth > 0 ? clipStack[rDepth - 1] : -1
          scrollClipChain = dr.ClipChainId
          if cIdx < frame.ChunkCount && !frame.Chunks[cIdx].Bounds.IsEmpty {
            scrollContainerBounds = XformClip(
              frame, frame.Chunks[cIdx].Bounds, frame.Transforms[scrollTrIdx].ParentIndex, 0.0F, w, h)
          }
        }
        continue
      }
      let cb = cIdx < frame.ChunkCount ? frame.Chunks[cIdx].Bounds : ConservativeBounds{}
      if k == SceneDrawKind.LayerBegin {
        if lDepth == 0 {
          let tIdx = frame.Layer(dr.Index).TransformIndex
          inScrollLayer = DescendsFrom(frame, tIdx, scrollTrIdx)
          if inScrollLayer {
            if firstScroll < 0 { firstScroll = i }
            lastScroll = i
            curMovedU = Union(curMovedU, DrawBounds(frame, dr, cb, w, h, dpiScaleX, dpiScaleY))
          }
        }
        lDepth++
        continue
      }
      if k == SceneDrawKind.LayerEnd {
        if lDepth > 0 { lDepth-- }
        if lDepth == 0 && inScrollLayer {
          lastScroll = i
          inScrollLayer = false
        }
        continue
      }
      if lDepth > 0 { continue }
      let tIdx = DrawTransformIdx(frame, dr)
      let isScr = tIdx >= 0 && DescendsFrom(frame, tIdx, scrollTrIdx)
      if isScr {
        if firstScroll < 0 { firstScroll = i }
        lastScroll = i
        curMovedU = Union(curMovedU, DrawBounds(frame, dr, cb, w, h, dpiScaleX, dpiScaleY))
      }
    }
    if firstScroll < 0 || lastScroll < firstScroll || (scrollClipIdx < 0 && scrollClipChain <= 0) {
      return Reject(10)
    }
    // Verify no stationary draw is interleaved inside [firstScroll .. lastScroll]
    lDepth = 0
    for i in firstScroll ... lastScroll + 1 {
      let dr = frame.DrawRefs[i]
      let k = dr.Kind
      if k == SceneDrawKind.LayerBegin {
        if lDepth == 0 && !DescendsFrom(frame, frame.Layer(dr.Index).TransformIndex, scrollTrIdx) {
          return Reject(11)
        }
        lDepth++
        continue
      }
      if k == SceneDrawKind.LayerEnd {
        if lDepth > 0 { lDepth-- }
        continue
      }
      if lDepth > 0 || k == SceneDrawKind.Transform || k == SceneDrawKind.RectClipBegin
        || k == SceneDrawKind.RectClipEnd { continue }
      let tIdx = DrawTransformIdx(frame, dr)
      if tIdx < 0 || !DescendsFrom(frame, tIdx, scrollTrIdx) { return Reject(12) }
    }
    if !TryResolveClipChainBounds(frame, scrollClipChain, w, h, out var chainClip, out var maxCorner) {
      return Reject(13)
    }
    let clipR = Inter(RectClipClip(frame, scrollClipIdx, w, h), chainClip)
    if Empty(clipR) { return Reject(14) }
    var movedU = Union(scrollContainerBounds, curMovedU)
    for pc in committed.Chunks {
      if (pc.ScrollBits & prevScrollBit) != 0uL { movedU = Union(movedU, pc.WorldClip) }
    }
    let scrollR = Inter(clipR, movedU)
    if Empty(scrollR) { return Reject(14) }
    var copyRect = scrollR
    if maxCorner > 0.0F {
      let pad = int32(MathF.Ceiling(maxCorner)) + 2
      if dy != 0 {
        copyRect.Top = Math.Min(copyRect.Bottom, copyRect.Top + pad)
        copyRect.Bottom = Math.Max(copyRect.Top, copyRect.Bottom - pad)
      } else {
        copyRect.Left = Math.Min(copyRect.Right, copyRect.Left + pad)
        copyRect.Right = Math.Max(copyRect.Left, copyRect.Right - pad)
      }
      if Empty(copyRect) { return Reject(14) }
    }
    // Phase 1 (< firstScroll): verify uniform opaque background across copyRect
    var bgUniform = true
    cIdx = 0
    rDepth = 0
    lDepth = 0
    for i in 0 ... firstScroll {
      while cIdx < frame.ChunkCount && i >= frame.Chunks[cIdx].FirstDraw + frame.Chunks[cIdx].DrawCount {
        cIdx++
      }
      let dr = frame.DrawRefs[i]
      let k = dr.Kind
      if k == SceneDrawKind.RectClipBegin {
        if rDepth >= clipStack.Length { clipStack = GrowArray(clipStack, rDepth, rDepth + 1, 16) }
        clipStack[rDepth] = dr.Index
        rDepth++
        continue
      }
      if k == SceneDrawKind.RectClipEnd {
        if rDepth > 0 { rDepth-- }
        continue
      }
      if k == SceneDrawKind.LayerBegin {
        lDepth++
        continue
      }
      if k == SceneDrawKind.LayerEnd {
        if lDepth > 0 { lDepth-- }
        continue
      }
      if lDepth > 0 || k == SceneDrawKind.Transform { continue }
      let rc = rDepth > 0 ? clipStack[rDepth - 1] : -1
      let cb = cIdx < frame.ChunkCount ? frame.Chunks[cIdx].Bounds : ConservativeBounds{}
      var db = DrawBounds(frame, dr, cb, w, h, dpiScaleX, dpiScaleY)
      if rc >= 0 { db = Inter(db, RectClipClip(frame, rc, w, h)) }
      if Empty(Inter(db, copyRect)) { continue }
      if OpaqueBoxCovers(frame, dr, rc, copyRect) { bgUniform = true }
      else if !EdgeTrim(ref copyRect, db) { return Reject(15) }
    }
    if !bgUniform || Empty(copyRect) { return Reject(15) }
    // Collect Phase 3 (> lastScroll) post-scroll overlays and trim copyRect against BOTH prev and cur
    staged.PostOverlays.Clear()
    rDepth = 0
    lDepth = 0
    cIdx = 0
    for i in 0 ... frame.DrawRefCount {
      while cIdx < frame.ChunkCount && i >= frame.Chunks[cIdx].FirstDraw + frame.Chunks[cIdx].DrawCount {
        cIdx++
      }
      let dr = frame.DrawRefs[i]
      let k = dr.Kind
      if k == SceneDrawKind.RectClipBegin {
        if rDepth >= clipStack.Length { clipStack = GrowArray(clipStack, rDepth, rDepth + 1, 16) }
        clipStack[rDepth] = dr.Index
        rDepth++
        continue
      }
      if k == SceneDrawKind.RectClipEnd {
        if rDepth > 0 { rDepth-- }
        continue
      }
      if k == SceneDrawKind.LayerBegin {
        lDepth++
        continue
      }
      if k == SceneDrawKind.LayerEnd {
        if lDepth > 0 { lDepth-- }
        continue
      }
      if i <= lastScroll || lDepth > 0 || k == SceneDrawKind.Transform { continue }
      let rc = rDepth > 0 ? clipStack[rDepth - 1] : -1
      let cb = cIdx < frame.ChunkCount ? frame.Chunks[cIdx].Bounds : ConservativeBounds{}
      AddPostOverlay(staged.PostOverlays, frame, dr, cb, rc, scrollR, w, h)
    }
    for ov in staged.PostOverlays {
      if !EdgeTrim(ref copyRect, ov) { return Reject(16) }
    }
    if committed.ScrollOwnerId == scrollOwner {
      for ov in committed.PostOverlays {
        if !EdgeTrim(ref copyRect, ov) { return Reject(16) }
      }
    }
    let copyW = copyRect.Right - copyRect.Left
    let copyH = copyRect.Bottom - copyRect.Top
    if Area(copyRect) * 2L < Area(scrollR)
      || Math.Abs(dx) * 2 >= copyW || Math.Abs(dy) * 2 >= copyH { return Reject(17) }
    // Compute blitSrc -> blitDst inside copyRect
    let blitSrc = PrimitiveClip{
      Left: dx > 0 ? copyRect.Left + dx : copyRect.Left,
      Top: dy > 0 ? copyRect.Top + dy : copyRect.Top,
      Right: dx < 0 ? copyRect.Right + dx : copyRect.Right,
      Bottom: dy < 0 ? copyRect.Bottom + dy : copyRect.Bottom,
    }
    let blitDst = PrimitiveClip{
      Left: blitSrc.Left - dx, Top: blitSrc.Top - dy,
      Right: blitSrc.Right - dx, Bottom: blitSrc.Bottom - dy,
    }
    if Empty(blitSrc) || Empty(blitDst) { return Reject(17) }
    // Snapshot current chunks (preserving staged.PostOverlays)
    let savedOverlays = List[PrimitiveClip](staged.PostOverlays.Count)
    for ov in staged.PostOverlays { savedOverlays.Add(ov) }
    CaptureSnapshot(staged, frame, sceneVer, scrollTrIdx, scrollOwner, scrollR)
    for ov in savedOverlays { staged.PostOverlays.Add(ov) }
    if staged.Scrolls.Count > 64 { return Reject(2) }
    var curScrollBit = 0uL
    for si in 0 ... staged.Scrolls.Count {
      let s = staged.Scrolls[si]
      if !s.VerticalOnly && s.OwnerId == scrollOwner {
        curScrollBit = 1uL << si
        break
      }
    }
    if curScrollBit == 0uL { return Reject(18) }
    // Build rawDirty: R \ copyRect + exposed strip (copyRect \ blitDst) + chunk diffs
    rawDirty.Clear()
    AddEdgeStrips(rawDirty, scrollR, copyRect)
    AddEdgeStrips(rawDirty, copyRect, blitDst)
    prevIndex.Clear()
    if matchedPrev.Length < committed.Chunks.Count { matchedPrev = [Math.Max(128, committed.Chunks.Count * 2)]bool }
    Array.Clear(matchedPrev, 0, committed.Chunks.Count)
    for i in 0 ... committed.Chunks.Count {
      let pc = committed.Chunks[i]
      let key = ChunkLookupKey(pc.OwnerId, pc.SubIdx)
      if !prevIndex.ContainsKey(key) { prevIndex[key] = i }
    }
    for i in 0 ... staged.Chunks.Count {
      let cc = staged.Chunks[i]
      let ccMoved = (cc.ScrollBits & curScrollBit) != 0uL
      let key = ChunkLookupKey(cc.OwnerId, cc.SubIdx)
      if prevIndex.TryGetValue(key, out var pi) {
        matchedPrev[pi] = true
        let pc = committed.Chunks[pi]
        let pcMoved = (pc.ScrollBits & prevScrollBit) != 0uL
        if ccMoved {
          if !pcMoved || pc.Digest != cc.Digest {
            if !pcMoved && !Empty(pc.WorldClip) { rawDirty.Add(pc.WorldClip) }
            let oldShifted = Inter(PrimitiveClip{
              Left: pc.WorldClip.Left - dx, Top: pc.WorldClip.Top - dy,
              Right: pc.WorldClip.Right - dx, Bottom: pc.WorldClip.Bottom - dy,
            }, blitDst)
            let newIn = Inter(cc.WorldClip, blitDst)
            if !Empty(oldShifted) { rawDirty.Add(oldShifted) }
            if !Empty(newIn) { rawDirty.Add(newIn) }
          }
        } else {
          if pcMoved || pc.Digest != cc.Digest || !Same(pc.WorldClip, cc.WorldClip) {
            if !Empty(pc.WorldClip) { rawDirty.Add(pc.WorldClip) }
            if !Empty(cc.WorldClip) { rawDirty.Add(cc.WorldClip) }
          }
        }
      } else {
        if ccMoved {
          let newIn = Inter(cc.WorldClip, blitDst)
          if !Empty(newIn) { rawDirty.Add(newIn) }
        } else if !Empty(cc.WorldClip) { rawDirty.Add(cc.WorldClip) }
      }
    }
    for i in 0 ... committed.Chunks.Count {
      if matchedPrev[i] { continue }
      let pc = committed.Chunks[i]
      if (pc.ScrollBits & prevScrollBit) != 0uL {
        let oldShifted = Inter(PrimitiveClip{
          Left: pc.WorldClip.Left - dx, Top: pc.WorldClip.Top - dy,
          Right: pc.WorldClip.Right - dx, Bottom: pc.WorldClip.Bottom - dy,
        }, blitDst)
        if !Empty(oldShifted) { rawDirty.Add(oldShifted) }
      } else if !Empty(pc.WorldClip) { rawDirty.Add(pc.WorldClip) }
    }
    if !DecomposeDisjoint(w, h) { return Reject(19) }
    var totalDirty = 0L
    var dirtyU = PrimitiveClip{}
    for i in 0 ... disjointDirty.Count {
      let d = disjointDirty[i]
      totalDirty += Area(d)
      dirtyU = Union(dirtyU, d)
      dirtyOut[i] = ToDmg(d)
    }
    if totalDirty * 5L >= Area(scrollR) * 3L { return Reject(20) }
    let cacheU = Union(copyRect, dirtyU)
    plan = VulkanScrollBlitPlan{
      CopyRect: copyRect, BlitSrc: blitSrc, BlitDst: blitDst,
      DirtyRects: dirtyOut, DirtyCount: disjointDirty.Count,
      DirtyUnion: ToDmg(dirtyU), CacheUpdateUnion: ToDmg(cacheU),
    }
    LastReject = 0
    HitCount++
    return true
  }

  internal func RecordBlitToSwapchain(
    cmd VkCommandBuffer, swapImg VkImage, swapOldLayout VkImageLayout, plan VulkanScrollBlitPlan) {
    let xSrc = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
    let xDst = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
    let srcS = swapOldLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      ? VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT : VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT
    VulkanTransitions.RecordImage(cmd, dispatch.vkCmdPipelineBarrier2, swapImg,
      VulkanTransitions.ColorSubresourceRange(), swapOldLayout, xDst,
      srcS, VkConstants.VK_ACCESS_2_NONE,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
    let sub = VkImageSubresourceLayers{
      aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
    }
    let regs *VkImageCopy = stackalloc[5]VkImageCopy
    var count = 0u
    let (w, h) = (int32(extent.width), int32(extent.height))
    let full = PrimitiveClip{ Left: 0, Top: 0, Right: w, Bottom: h }
    let c = plan.CopyRect
    let (mt, mb) = (Math.Max(c.Top, 0), Math.Min(c.Bottom, h))
    let e0 = PrimitiveClip{ Left: 0, Top: 0, Right: w, Bottom: c.Top }
    let e1 = PrimitiveClip{ Left: 0, Top: c.Bottom, Right: w, Bottom: h }
    let e2 = PrimitiveClip{ Left: 0, Top: mt, Right: c.Left, Bottom: mb }
    let e3 = PrimitiveClip{ Left: c.Right, Top: mt, Right: w, Bottom: mb }
    for s in 0 ... 4 {
      let r = s == 0 ? e0 : (s == 1 ? e1 : (s == 2 ? e2 : e3))
      if Empty(Inter(r, full)) { continue }
      let tr = VulkanPreTransform.TransformRect(VkRect2D{
        offset: VkOffset2D{ x: r.Left, y: r.Top },
        extent: VkExtent2D{ width: uint32(r.Right - r.Left), height: uint32(r.Bottom - r.Top) },
      }, extent, preTransform)
      regs[int32(count)] = VkImageCopy{
        srcSubresource: sub, srcOffset: VkOffset3D{ x: tr.offset.x, y: tr.offset.y },
        dstSubresource: sub, dstOffset: VkOffset3D{ x: tr.offset.x, y: tr.offset.y },
        extent: VkExtent3D{ width: tr.extent.width, height: tr.extent.height, depth: 1u },
      }
      count++
    }
    let bSrc = VulkanPreTransform.TransformRect(VkRect2D{
      offset: VkOffset2D{ x: plan.BlitSrc.Left, y: plan.BlitSrc.Top },
      extent: VkExtent2D{ width: uint32(plan.BlitDst.Right - plan.BlitDst.Left), height: uint32(plan.BlitDst.Bottom - plan.BlitDst.Top) },
    }, extent, preTransform)
    let bDst = VulkanPreTransform.TransformRect(VkRect2D{
      offset: VkOffset2D{ x: plan.BlitDst.Left, y: plan.BlitDst.Top },
      extent: VkExtent2D{ width: uint32(plan.BlitDst.Right - plan.BlitDst.Left), height: uint32(plan.BlitDst.Bottom - plan.BlitDst.Top) },
    }, extent, preTransform)
    regs[int32(count)] = VkImageCopy{
      srcSubresource: sub, srcOffset: VkOffset3D{ x: bSrc.offset.x, y: bSrc.offset.y },
      dstSubresource: sub, dstOffset: VkOffset3D{ x: bDst.offset.x, y: bDst.offset.y },
      extent: VkExtent3D{ width: bDst.extent.width, height: bDst.extent.height, depth: 1u },
    }
    count++
    dispatch.vkCmdCopyImage(cmd, image, xSrc, swapImg, xDst, count, regs)
    VulkanTransitions.RecordImage(cmd, dispatch.vkCmdPipelineBarrier2, swapImg,
      VulkanTransitions.ColorSubresourceRange(), xDst, VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT | VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT)
  }

  internal func RecordCaptureFromSwapchain(
    cmd VkCommandBuffer, swapImg VkImage, updateRect VulkanDamageRegion,
    sceneVer uint64, frame SceneFrame, alreadyStaged bool) {
    let xSrc = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
    let xDst = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
    let col = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
    let pres = VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR
    let xfer = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
    let colS = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
    let cacheSrcStage = layout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      ? VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT : xfer
    let cacheSrcAccess = layout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      ? VkConstants.VK_ACCESS_2_NONE : VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
    let pre *VkImageMemoryBarrier2 = stackalloc[2]VkImageMemoryBarrier2{
      vkMakeColorBarrier(image, layout, xDst, cacheSrcStage, cacheSrcAccess, xfer, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT),
      vkMakeColorBarrier(swapImg, col, xSrc, colS, VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
        xfer, VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT),
    }
    vkSubmitImageBarriers(cmd, dispatch, pre, 2u)
    if !updateRect.IsEmpty {
      let sub = VkImageSubresourceLayers{
        aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
      }
      let ur = VulkanPreTransform.TransformDamage(updateRect, extent, preTransform)
      var reg = VkImageCopy{
        srcSubresource: sub, srcOffset: VkOffset3D{ x: ur.offset.x, y: ur.offset.y },
        dstSubresource: sub, dstOffset: VkOffset3D{ x: ur.offset.x, y: ur.offset.y },
        extent: VkExtent3D{ width: ur.extent.width, height: ur.extent.height, depth: 1u },
      }
      dispatch.vkCmdCopyImage(cmd, swapImg, xSrc, image, xDst, 1u, &reg)
    }
    let post *VkImageMemoryBarrier2 = stackalloc[2]VkImageMemoryBarrier2{
      vkMakeColorBarrier(image, xDst, xSrc, xfer, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
        xfer, VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT),
      vkMakeColorBarrier(swapImg, xSrc, pres, xfer, VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT,
        VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE),
    }
    vkSubmitImageBarriers(cmd, dispatch, post, 2u)
    if !alreadyStaged {
      CaptureSnapshot(staged, frame, sceneVer, -1, 0uL, PrimitiveClip{})
    }
    stagedLayout = xSrc
    hasStaged = true
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    vkDestroyImageBundle(device, dispatch, allocator, accounting, ref imageView, ref image, ref allocation, false)
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed { return }
    disposed = true
    try {
      vkDestroyImageBundle(device, dispatch, allocator, accounting, ref imageView, ref image, ref allocation, true)
    } catch (_ Exception) { }
  }
}
