package Goo

import System

private data struct SceneSubPhysKey(SX int32, SY int32, W uint32, H uint32)

private struct SceneSubDamageEntry {
  internal var Version uint64
  internal var Bounds ConservativeBounds
  internal var HasDamage bool
  internal var FullRedraw bool
  internal var Phys SceneSubPhysKey
}

internal class VulkanSceneDamageJournal {
  private let entries []SceneSubDamageEntry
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
    let next = hasOld && hasNew ? SceneSubUnionBounds(oldB, newB) : hasOld ? oldB : newB
    entries[activeIndex].Bounds = entries[activeIndex].HasDamage
      ? SceneSubUnionBounds(entries[activeIndex].Bounds, next) : next
    entries[activeIndex].HasDamage = true
  }

  internal func EndVersion() {
    RequireOpen()
    activeIndex = -1
  }

  internal func BuildSince(
    appliedVersion uint64, currentVersion uint64,
    scaleX float32, scaleY float32, extentWidth uint32, extentHeight uint32,
    out region VulkanDamageRegion, out fullRedraw bool) bool {
    region = VulkanDamageRegion{}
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
      && !(cmpIdx >= 0 && entries[cmpIdx].Phys == key)
    if curIdx >= 0 {
      if entries[curIdx].Phys.W != 0u && entries[curIdx].Phys != key { transition = true }
      entries[curIdx].Phys = key
    }
    if transition { return FailFull(extentWidth, extentHeight, out region, out fullRedraw) }
    if appliedVersion == currentVersion { return false }
    if appliedVersion == 0uL || currentVersion < appliedVersion || entryCount == 0
      || activeIndex >= 0 || appliedVersion < entries[0].Version {
      return FailFull(extentWidth, extentHeight, out region, out fullRedraw)
    }
    var expected = SceneSubNextVersion(appliedVersion)
    var hasDamage = false
    var bounds = ConservativeBounds{}
    for i in 0 ... entryCount {
      let e = entries[i]
      if e.Version < expected { continue }
      if e.Version != expected || e.Version > currentVersion { break }
      if e.FullRedraw { fullRedraw = true }
      if e.HasDamage {
        bounds = hasDamage ? SceneSubUnionBounds(bounds, e.Bounds) : e.Bounds
        hasDamage = true
      }
      if expected == uint64.MaxValue {
        fullRedraw = true
        break
      }
      expected++
    }
    if fullRedraw || expected != currentVersion + 1uL {
      return FailFull(extentWidth, extentHeight, out region, out fullRedraw)
    }
    if !hasDamage || bounds.IsEmpty || !Single.IsFinite(scaleX) || !Single.IsFinite(scaleY)
      || scaleX <= 0.0F || scaleY <= 0.0F { return false }
    let l = Math.Max(0, int32(MathF.Floor(bounds.X * scaleX)))
    let t = Math.Max(0, int32(MathF.Floor(bounds.Y * scaleY)))
    let r = Math.Min(int32(extentWidth), int32(MathF.Ceiling(bounds.Right * scaleX)))
    let bot = Math.Min(int32(extentHeight), int32(MathF.Ceiling(bounds.Bottom * scaleY)))
    if r <= l || bot <= t { return false }
    region = VulkanDamageRegion{ X: l, Y: t, Width: r - l, Height: bot - t }
    return true
  }

  private func FailFull(w uint32, h uint32, out region VulkanDamageRegion, out fullRedraw bool) bool {
    fullRedraw = true
    region = VulkanDamageRegion{ Width: int32(w), Height: int32(h) }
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
