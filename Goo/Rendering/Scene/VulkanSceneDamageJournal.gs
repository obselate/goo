package Goo

import System

private func samePhys(a SceneSubPhysKey, b SceneSubPhysKey) bool ->
  a.SX == b.SX && a.SY == b.SY && a.W == b.W && a.H == b.H

private data struct SceneSubPhysKey(SX int32, SY int32, W uint32, H uint32)

private struct SceneSubDamageRects {
  internal const MaxRects int32 = 4
  private const MergeSlack float32 = 2048.0F

  internal var R0 ConservativeBounds
  internal var R1 ConservativeBounds
  internal var R2 ConservativeBounds
  internal var R3 ConservativeBounds
  internal var Count int32

  internal func Get(i int32) ConservativeBounds -> switch i {
    case 0: R0
    case 1: R1
    case 2: R2
    default: R3
  }

  internal func Set(i int32, v ConservativeBounds) {
    switch i {
      case 0 { R0 = v }
      case 1 { R1 = v }
      case 2 { R2 = v }
      default { R3 = v }
    }
  }

  private func Area(b ConservativeBounds) float32 -> b.Width * b.Height

  private func Overlaps(a ConservativeBounds, b ConservativeBounds) bool ->
    a.X <= b.Right && b.X <= a.Right && a.Y <= b.Bottom && b.Y <= a.Bottom

  private func ShouldMerge(a ConservativeBounds, b ConservativeBounds) bool {
    if Overlaps(a, b) { return true }
    let u = SceneSubUnionBounds(a, b)
    return Area(u) <= Area(a) + Area(b) + MergeSlack
  }

  private func RemoveAt(idx int32) {
    var i = idx
    while i + 1 < Count {
      Set(i, Get(i + 1))
      i++
    }
    Count--
  }

  private func CoalesceFrom(idx int32) {
    var cur = idx
    var merged = true
    while merged {
      merged = false
      let a = Get(cur)
      var j = 0
      while j < Count {
        if j != cur && ShouldMerge(a, Get(j)) {
          let u = SceneSubUnionBounds(a, Get(j))
          let lo = Math.Min(cur, j)
          let hi = Math.Max(cur, j)
          Set(lo, u)
          RemoveAt(hi)
          cur = lo
          merged = true
          break
        }
        j++
      }
    }
  }

  internal func Add(b ConservativeBounds) {
    if b.IsEmpty { return }
    for i in 0 ... Count {
      let cur = Get(i)
      if ShouldMerge(cur, b) {
        Set(i, SceneSubUnionBounds(cur, b))
        CoalesceFrom(i)
        return
      }
    }
    if Count < MaxRects {
      Set(Count, b)
      Count++
      return
    }
    // All 4 slots occupied: merge the pair among (R0..R3, b) with minimum area waste.
    var bestWaste = float32.PositiveInfinity
    var bestI = 0
    var bestJ = MaxRects
    for i in 0 ... MaxRects {
      let a = Get(i)
      let areaA = Area(a)
      for j in (i + 1) ... (MaxRects + 1) {
        let c = j == MaxRects ? b : Get(j)
        let u = SceneSubUnionBounds(a, c)
        let waste = Area(u) - areaA - Area(c)
        if waste < bestWaste {
          bestWaste = waste
          bestI = i
          bestJ = j
        }
      }
    }
    if bestJ == MaxRects {
      Set(bestI, SceneSubUnionBounds(Get(bestI), b))
      CoalesceFrom(bestI)
    } else {
      Set(bestI, SceneSubUnionBounds(Get(bestI), Get(bestJ)))
      Set(bestJ, b)
      CoalesceFrom(bestI)
    }
  }

  internal func UnionAll() ConservativeBounds {
    if Count == 0 { return ConservativeBounds{} }
    var u = R0
    for i in 1 ... Count { u = SceneSubUnionBounds(u, Get(i)) }
    return u
  }
}

private struct SceneSubDamageEntry {
  internal var Version uint64
  internal var Rects SceneSubDamageRects
  internal var HasDamage bool
  internal var FullRedraw bool
  internal var Phys SceneSubPhysKey
}

internal class VulkanSceneDamageJournal {
  internal const MaxDamageRects int32 = SceneSubDamageRects.MaxRects
  private const PhysMergeSlack int64 = 16384L

  private let entries []SceneSubDamageEntry
  private let scratchRects []VulkanDamageRegion = [MaxDamageRects]VulkanDamageRegion
  private var entryCount int32
  private var activeIndex int32 = -1

  internal init(capacity int32) {
    if capacity <= 0 { throw ArgumentOutOfRangeException("capacity") }
    entries = [capacity]SceneSubDamageEntry
  }

  internal prop Count int32 { get -> entryCount }
  internal prop LatestVersion uint64 { get -> entryCount == 0 ? 0uL : entries[entryCount - 1].Version }

  internal func Reset() {
    entryCount = 0
    activeIndex = -1
  }

  internal func BeginVersion(version uint64) {
    if version == 0uL { throw ArgumentOutOfRangeException("version") }
    if activeIndex >= 0 { throw InvalidOperationException("Vulkan scene damage journal version is open") }
    if entryCount == entries.Length { Array.Copy(entries, 1, entries, 0, --entryCount) }
    entries[entryCount] = SceneSubDamageEntry{ Version: version }
    activeIndex = entryCount++
  }

  internal func MarkFullRedraw() {
    RequireOpen()
    entries[activeIndex].FullRedraw = true
  }

  internal func AddChange(oldB ConservativeBounds, hasOld bool, newB ConservativeBounds, hasNew bool) {
    RequireOpen()
    if !hasOld && !hasNew { return }
    if hasOld && !oldB.IsEmpty {
      entries[activeIndex].Rects.Add(oldB)
      entries[activeIndex].HasDamage = true
    }
    if hasNew && !newB.IsEmpty {
      entries[activeIndex].Rects.Add(newB)
      entries[activeIndex].HasDamage = true
    }
  }

  internal func EndVersion() {
    RequireOpen()
    activeIndex = -1
  }

  internal func BuildSince(
    appliedVersion uint64, currentVersion uint64,
    scaleX float32, scaleY float32, extentWidth uint32, extentHeight uint32,
    out region VulkanDamageRegion, out fullRedraw bool) bool ->
    BuildSinceMulti(appliedVersion, currentVersion, scaleX, scaleY, extentWidth, extentHeight,
      out region, scratchRects, out _, out fullRedraw)

  internal func BuildSinceMulti(
    appliedVersion uint64, currentVersion uint64,
    scaleX float32, scaleY float32, extentWidth uint32, extentHeight uint32,
    out region VulkanDamageRegion, rects []VulkanDamageRegion,
    out rectCount int32, out fullRedraw bool) bool {
    region = VulkanDamageRegion{}
    rectCount = 0
    fullRedraw = false
    if currentVersion == 0uL || extentWidth == 0u || extentHeight == 0u {
      fullRedraw = true
      return false
    }
    let key = SceneSubPhysKey(
      BitConverter.SingleToInt32Bits(scaleX), BitConverter.SingleToInt32Bits(scaleY),
      extentWidth, extentHeight)
    let curIdx = FindEntry(currentVersion)
    let cmpIdx = appliedVersion == currentVersion ? curIdx : FindEntry(appliedVersion)
    var transition = (appliedVersion == currentVersion || appliedVersion != 0uL)
      && !(cmpIdx >= 0 && samePhys(entries[cmpIdx].Phys, key))
    if curIdx >= 0 {
      if entries[curIdx].Phys.W != 0u && !samePhys(entries[curIdx].Phys, key) { transition = true }
      entries[curIdx].Phys = key
    }
    if transition { return FailFullMulti(extentWidth, extentHeight, out region, rects, out rectCount, out fullRedraw) }
    if appliedVersion == currentVersion { return false }
    if appliedVersion == 0uL || currentVersion < appliedVersion || entryCount == 0
      || activeIndex >= 0 || appliedVersion < entries[0].Version {
      return FailFullMulti(extentWidth, extentHeight, out region, rects, out rectCount, out fullRedraw)
    }
    var expected = SceneSubNextVersion(appliedVersion)
    var hasDamage = false
    var acc = SceneSubDamageRects{}
    for i in 0 ... entryCount {
      let e = entries[i]
      if e.Version < expected { continue }
      if e.Version != expected || e.Version > currentVersion { break }
      if e.FullRedraw { fullRedraw = true }
      if e.HasDamage {
        for r in 0 ... e.Rects.Count { acc.Add(e.Rects.Get(r)) }
        hasDamage = true
      }
      if expected == uint64.MaxValue {
        fullRedraw = true
        break
      }
      expected++
    }
    if fullRedraw || expected != currentVersion + 1uL {
      return FailFullMulti(extentWidth, extentHeight, out region, rects, out rectCount, out fullRedraw)
    }
    if !hasDamage || acc.Count == 0 || !Single.IsFinite(scaleX) || !Single.IsFinite(scaleY)
      || scaleX <= 0.0F || scaleY <= 0.0F { return false }
    let cap = Math.Min(rects.Length, MaxDamageRects)
    var n = 0
    for i in 0 ... acc.Count {
      let b = acc.Get(i)
      let l = Math.Max(0, int32(MathF.Floor(b.X * scaleX)))
      let t = Math.Max(0, int32(MathF.Floor(b.Y * scaleY)))
      let r = Math.Min(int32(extentWidth), int32(MathF.Ceiling(b.Right * scaleX)))
      let bot = Math.Min(int32(extentHeight), int32(MathF.Ceiling(b.Bottom * scaleY)))
      if r <= l || bot <= t { continue }
      let pr = VulkanDamageRegion{ X: l, Y: t, Width: r - l, Height: bot - t }
      if n < cap { rects[n++] = pr }
      else if n > 0 { rects[n - 1] = UnionPhys(rects[n - 1], pr) }
    }
    if n == 0 { return false }
    // Ensure pixel rects are strictly non-overlapping (LOAD_OP_CLEAR per pass requires disjoint rects).
    var merged = true
    while merged && n > 1 {
      merged = false
      var i = 0
      while i < n && !merged {
        var j = i + 1
        while j < n {
          let a = rects[i]
          let b = rects[j]
          let u = UnionPhys(a, b)
          let overlap = a.X < b.X + b.Width && b.X < a.X + a.Width
            && a.Y < b.Y + b.Height && b.Y < a.Y + a.Height
          let cheap = int64(u.Width) * int64(u.Height)
            <= int64(a.Width) * int64(a.Height) + int64(b.Width) * int64(b.Height) + PhysMergeSlack
          if overlap || cheap {
            rects[i] = u
            var k = j
            while k + 1 < n {
              rects[k] = rects[k + 1]
              k++
            }
            n--
            merged = true
            break
          }
          j++
        }
        i++
      }
    }
    var uAll = rects[0]
    var sumArea = int64(uAll.Width) * int64(uAll.Height)
    for i in 1 ... n {
      uAll = UnionPhys(uAll, rects[i])
      sumArea += int64(rects[i].Width) * int64(rects[i].Height)
    }
    // Collapse to single pass unless multi-rect saves at least 20% pixel area over the bounding union.
    if n > 1 && sumArea * 10L >= int64(uAll.Width) * int64(uAll.Height) * 8L {
      rects[0] = uAll
      n = 1
    }
    region = uAll
    rectCount = n
    return true
  }

  private func UnionPhys(a VulkanDamageRegion, b VulkanDamageRegion) VulkanDamageRegion {
    let l = Math.Min(a.X, b.X)
    let t = Math.Min(a.Y, b.Y)
    let r = Math.Max(a.X + a.Width, b.X + b.Width)
    let bot = Math.Max(a.Y + a.Height, b.Y + b.Height)
    return VulkanDamageRegion{ X: l, Y: t, Width: r - l, Height: bot - t }
  }

  private func FailFullMulti(
    w uint32, h uint32, out region VulkanDamageRegion,
    rects []VulkanDamageRegion, out rectCount int32, out fullRedraw bool) bool {
    fullRedraw = true
    region = VulkanDamageRegion{ Width: int32(w), Height: int32(h) }
    if rects.Length > 0 { rects[0] = region }
    rectCount = rects.Length > 0 ? 1 : 0
    return true
  }

  private func FindEntry(version uint64) int32 {
    for i in 0 ... entryCount {
      let idx = entryCount - 1 - i
      if entries[idx].Version == version { return idx }
    }
    return -1
  }

  private func RequireOpen() {
    if activeIndex < 0 || activeIndex >= entryCount {
      throw InvalidOperationException("Vulkan scene damage journal has no open version")
    }
  }
}
