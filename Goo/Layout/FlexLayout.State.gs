// Adapted from Sandbox.Layout (1e551e0), LayoutResults.cs and Layout/MeasurementCache.cs.
// Copyright (c) 2025 Facepunch Studios Ltd
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
package Goo

import System

internal enum LayoutSolverMode {
  Flex;
  Virtual;
  Custom;
  Sized;
}

internal enum FlexMeasureMode {
  Unbounded;
  Exactly;
  AtMost;
  MinContent
}

internal enum FlexOverride {
  None;
  WidthIntrinsic;
  HeightIntrinsic;
  AssignedBox;
  Viewport;
  Capped;
  BothIntrinsic
}

internal data struct FlexConstraint(Mode FlexMeasureMode = default(FlexMeasureMode), Size float32 = 0.0F) {
  shared {
    internal func Exact(size float32) FlexConstraint -> FlexConstraint(FlexMeasureMode.Exactly, MathF.Max(0.0F, size))
    internal func Cap(size float32) FlexConstraint ->
      Single.IsFinite(size) ? FlexConstraint(FlexMeasureMode.AtMost, MathF.Max(0.0F, size)) : FlexConstraint{}
    internal func Minimum() FlexConstraint -> FlexConstraint(FlexMeasureMode.MinContent, 0.0F)
  }
}

internal struct FlexRequest {
  internal var Width FlexConstraint
  internal var Height FlexConstraint
  internal var OwnerWidth float32 = Single.NaN
  internal var OwnerHeight float32 = Single.NaN
  internal var Direction Direction
  internal var Density float32
  internal var Override FlexOverride
  internal var Root bool
  internal var Baseline bool

  internal func CacheKey(ownerInd bool, contentMain int32 = 0) FlexKey -> FlexKey(
    Width.Size, Height.Size, ownerInd ? Single.NaN : OwnerWidth, ownerInd ? Single.NaN : OwnerHeight, Density,
    int32(Width.Mode) | (int32(Height.Mode) << 2) | (int32(Direction) << 4)
      | (int32(Override) << 6) | (Root ? 512 : 0) | (Baseline ? 1024 : 0) | (contentMain << 11))
}

internal data struct FlexKey(
  Width float32 = 0.0F, Height float32 = 0.0F, OwnerWidth float32 = 0.0F,
  OwnerHeight float32 = 0.0F, Density float32 = 0.0F, Flags int32 = 0) {
  /// Compares the bits, because an unknown size is NaN.
  internal func Matches(in o FlexKey) bool -> Flags == o.Flags && Density == o.Density
    && same(Width, o.Width) && same(Height, o.Height)
    && same(OwnerWidth, o.OwnerWidth) && same(OwnerHeight, o.OwnerHeight)

  private func same(a float32, b float32) bool -> BitConverter.SingleToInt32Bits(a) == BitConverter.SingleToInt32Bits(b)
}

internal struct FlexSize {
  internal var Width float32
  internal var Height float32
  internal var Baseline float32
  internal var TextBaseline bool
  internal var ContentAxes uint8
}

internal data struct FlexInsets(
  Left float32 = 0.0F, Top float32 = 0.0F, Right float32 = 0.0F, Bottom float32 = 0.0F) {
  internal func Get(e PhysicalEdge) float32 -> e == PhysicalEdge.Left ? Left : e == PhysicalEdge.Top ? Top : e == PhysicalEdge.Right ? Right : Bottom
  internal func Sum(h bool) float32 -> h ? Left + Right : Top + Bottom
  internal func Start(ax FlexAxis) float32 ->
    ax.Horizontal ? (ax.Reversed ? Right : Left) : (ax.Reversed ? Bottom : Top)
}

internal struct LayoutResult {
  internal var Raw Rect
  internal var Snapped Rect
  internal var Margin FlexInsets
  internal var Padding FlexInsets
  internal var Border FlexInsets
  internal var Baseline float32
  internal var Density float32
  internal var Generation uint64
  private var flags uint16

  private func bit(m int32) bool -> (flags & uint16(m)) != uint16(0)
  private func setBit(m int32, v bool) { flags = v ? flags | uint16(m) : flags & ~uint16(m) }
  private func sb(s int32, m int32, v int32) { flags = (flags & ~uint16(m << s)) | (uint16(v & m) << s) }

  internal prop Direction Direction { get -> Direction(int32(flags & uint16(3))) set -> sb(0, 3, int32(value)) }
  internal prop Valid bool { get -> bit(4) set -> setBit(4, value) }
  internal prop TextBaseline bool { get -> bit(8) set -> setBit(8, value) }
  internal prop ContentAxes uint8 { get -> uint8((flags >> 4) & uint16(3)) set -> sb(4, 3, int32(value)) }
  internal prop Finalized bool { get -> bit(64) set -> setBit(64, value) }
  internal prop RawMoved bool { get -> bit(128) set -> setBit(128, value) }
  internal prop HasAbsoluteDescendant bool { get -> bit(256) set -> setBit(256, value) }
  internal prop RectSynced bool { get -> bit(512) set -> setBit(512, value) }
}

internal data struct FlexCachedMeasure(
  Key FlexKey = default(FlexKey), Size FlexSize = default(FlexSize))

internal struct FlexCache {
  internal var Committed FlexKey
  internal var MeasureEpoch uint64
  internal var MeasureSlot int32
  private var flags uint8

  internal prop HasCommitted bool {
    get -> (flags & uint8(1)) != uint8(0) set -> flags = value ? flags | uint8(1) : flags & ~uint8(1)
  }
  internal prop HasMeasures bool { get -> MeasureSlot != 0 }
  internal prop OwnerIndependent uint8 {
    get -> (flags >> 1) & uint8(3) set -> flags = (flags & ~uint8(6)) | ((value & uint8(3)) << 1)
  }

  internal func Clear() {
    MeasureSlot = 0
    MeasureEpoch = 0uL
    flags = uint8(0)
  }
}

internal struct FlexMeasureBucket {
  internal var Epoch uint64
  internal var EngineId uint32
  internal var Count uint8
  internal var Next uint8
  internal var P0 FlexCachedMeasure
  internal var P1 FlexCachedMeasure
  internal var P2 FlexCachedMeasure
  internal var P3 FlexCachedMeasure
}

internal sealed class FlexMeasureCache {
  private const MaxCap int32 = 16384
  private var buckets []FlexMeasureBucket = [256]FlexMeasureBucket
  private var nextSlot int32
  private var passSlots int32
  private var nextEpoch uint64 = 1uL

  internal func BeginPass() { passSlots = 0 }

  private func activeIndex(node Node, engineId uint32) int32 {
    let slot = node.FlexMeasures.MeasureSlot
    if slot <= 0 || slot > buckets.Length { return -1 }
    let i = slot - 1
    return buckets[i].Epoch == node.FlexMeasures.MeasureEpoch && buckets[i].EngineId == engineId ? i : -1
  }

  private func matchSlot(in m FlexCachedMeasure, in key FlexKey, ref size FlexSize) bool {
    if !m.Key.Matches(in key) { return false }
    size = m.Size
    return true
  }

  internal func TryMeasure(node Node, engineId uint32, in key FlexKey, out size FlexSize) bool {
    size = FlexSize{}
    let i = activeIndex(node, engineId)
    if i < 0 { return false }
    let c = int32(buckets[i].Count)
    return (c > 0 && matchSlot(in buckets[i].P0, in key, ref size))
      || (c > 1 && matchSlot(in buckets[i].P1, in key, ref size))
      || (c > 2 && matchSlot(in buckets[i].P2, in key, ref size))
      || (c > 3 && matchSlot(in buckets[i].P3, in key, ref size))
  }

  internal func Store(node Node, engineId uint32, in key FlexKey, size FlexSize) {
    let v = FlexCachedMeasure(key, size)
    let ex = activeIndex(node, engineId)
    if ex >= 0 {
      let next = int32(buckets[ex].Next)
      if next == 0 { buckets[ex].P0 = v }
      else if next == 1 { buckets[ex].P1 = v }
      else if next == 2 { buckets[ex].P2 = v }
      else { buckets[ex].P3 = v }
      buckets[ex].Next = uint8((next + 1) & 3)
      if buckets[ex].Count < uint8(4) { buckets[ex].Count = uint8(int32(buckets[ex].Count) + 1) }
      return
    }
    if passSlots >= buckets.Length && buckets.Length < MaxCap {
      let oldLen = buckets.Length
      Array.Resize[FlexMeasureBucket](ref buckets, oldLen * 2)
      nextSlot = oldLen
    }
    let idx = nextSlot & (buckets.Length - 1)
    nextSlot = (nextSlot + 1) & (buckets.Length - 1)
    passSlots++
    let epoch = nextEpoch == 0uL ? 1uL : nextEpoch
    nextEpoch = epoch + 1uL
    buckets[idx] = FlexMeasureBucket{EngineId: engineId, Epoch: epoch, Count: uint8(1), Next: uint8(1), P0: v}
    node.FlexMeasures.MeasureSlot = idx + 1
    node.FlexMeasures.MeasureEpoch = epoch
  }

  internal func Count(node Node, engineId uint32) int32 {
    let i = activeIndex(node, engineId)
    return i < 0 ? 0 : int32(buckets[i].Count)
  }
}

internal struct FlexItem {
  internal var ChildIndex int32
  internal var Base float32
  internal var Decoration float32
  internal var Hypothetical float32
  internal var Minimum float32
  internal var Maximum float32
  internal var PolicyMinimum float32
  internal var Main float32
  internal var CrossRequest FlexConstraint
  internal var Margin FlexInsets
  internal var AutoMargins int32
  internal var Align AlignSelf
  internal var Stretch bool
  internal var Frozen bool
  internal var IntrinsicBasis bool
  internal var NeedsAutoMin bool
  internal var AutoMinCap float32
  internal var Violation int32
  internal var End int32
  internal var Occupied float32
  internal var LineCross float32
  internal var Ascent float32
}

internal sealed class FlexScratchArena {
  internal var Items []FlexItem = [256]FlexItem
  internal var Top int32

  internal func Reserve(count int32) int32 {
    let start = Top
    let needed = start + count
    if needed > Items.Length {
      var cap = Items.Length * 2
      while cap < needed { cap *= 2 }
      Array.Resize[FlexItem](ref Items, cap)
    }
    Top = needed
    return start
  }

  internal func Release(savedTop int32) { Top = savedTop }
}

internal sealed class FlexThreadState {
  shared {
    @ThreadStatic private var current FlexThreadState?
    internal func Current() FlexThreadState -> current ??= FlexThreadState()
  }

  internal let Measures FlexMeasureCache = FlexMeasureCache()
  internal let Arena FlexScratchArena = FlexScratchArena()
}
