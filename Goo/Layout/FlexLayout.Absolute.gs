// Adapted from Sandbox.Layout (1e551e0), Layout/AbsoluteLayout.cs.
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
// THE SOFTWARE IS PROVIDED "AlignSelf IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
package Goo

import System

internal data struct AbsoluteBlock(
  X float64 = 0.0, Y float64 = 0.0, Width float32 = 0.0F,
  Height float32 = 0.0F, Direction Direction = default(Direction))

internal partial class FlexLayoutEngine {
  private func PlaceAbsolute(
    node Node, child Node, parentX float64, parentY float64,
    in block AbsoluteBlock, density float32, frame uint64, state FlexThreadState) {
    let dir = node.LogicalLayout.Direction
    var key = FlexRequest{OwnerWidth: block.Width, OwnerHeight: block.Height, Direction: dir, Density: density}
    var box = ResolveBox(child, in key)
    if child.HasRelativeLengths { ResolveIntrinsicBox(ref box, child, in key, frame, state) }
    let (l, r) = (LengthValue(child.Left, block.Width), LengthValue(child.Right, block.Width))
    let (t, b) = (LengthValue(child.Top, block.Height), LengthValue(child.Bottom, block.Height))
    let aw = block.Width - Zero(l) - Zero(r) - box.Margin.Sum(true)
    let ah = block.Height - Zero(t) - Zero(b) - box.Margin.Sum(false)
    key.Width = !Known(box.Width) && Known(l) && Known(r) ? FlexConstraint.Exact(aw) : FlexConstraint.Cap(aw)
    key.Height = !Known(box.Height) && Known(t) && Known(b) ? FlexConstraint.Exact(ah) : FlexConstraint{}
    let m = Solve(child, ref key, true, frame, state)
    let main = MainAxis(node, dir)
    let cross = CrossAxis(node, main, dir)
    let x = absPos(node, child, main, cross, in box, true, l, r, block.X, parentX, block.Width, m.Width,
      block.Direction == Direction.RightToLeft)
    let y = absPos(node, child, main, cross, in box, false, t, b, block.Y, parentY, block.Height, m.Height, false)
    setRawPos(child, x, y)
  }

  private func absPos(
    node Node, child Node, main FlexAxis, cross FlexAxis, in box FlexBox, horiz bool,
    start float32, end float32, bOrig float64, pOrig float64, bLen float32, size float32, rev bool) float32 {
    if Known(start) || Known(end) {
      let off = AbsoluteOffset(start, end, bLen, size,
        horiz ? box.Margin.Left : box.Margin.Top, horiz ? box.Margin.Right : box.Margin.Bottom,
        (box.AutoMargins & (horiz ? 1 : 2)) != 0, (box.AutoMargins & (horiz ? 4 : 8)) != 0, rev)
      return float32(bOrig - pOrig + off)
    }
    return StaticOffset(node, child, box.Margin, main, cross, horiz,
      horiz ? node.LogicalLayout.Raw.W : node.LogicalLayout.Raw.H, size)
  }

  internal func AbsoluteOffset(
    start float32, end float32, extent float32, size float32,
    mStart float32, mEnd float32, autoStart bool, autoEnd bool, rev bool) float32 {
    if Known(start) && Known(end) {
      let free = extent - start - end - size - mStart - mEnd
      if autoStart && autoEnd && free >= 0.0F { return start + mStart + free * 0.5F }
      if autoStart && (!autoEnd || rev) { return start + mStart + free }
      if autoEnd || !rev { return start + mStart }
    } else if Known(start) { return start + mStart }
    return extent - end - size - mEnd
  }

  internal func StaticOffset(
    node Node, child Node, margin FlexInsets, main FlexAxis, cross FlexAxis,
    horiz bool, parentSize float32, childSize float32) float32 {
    let isMain = main.Horizontal == horiz
    let axis = isMain ? main : cross
    let (pad, bdr) = (node.LogicalLayout.Padding, node.LogicalLayout.Border)
    let free = parentSize - pad.Sum(horiz) - bdr.Sum(horiz) - childSize - margin.Sum(horiz)
    let off = if isMain {
      let j = node.JustifyContent
      j == JustifyContent.Center || j == JustifyContent.SpaceAround || j == JustifyContent.SpaceEvenly ? free * 0.5F
        : (j == JustifyContent.End ? free : 0.0F)
    } else {
      let a = Alignment(node, child, main)
      a == AlignSelf.Center ? free * 0.5F : (a == AlignSelf.End ? free : 0.0F)
    }
    return axis.Offset(parentSize, pad.Start(axis) + bdr.Start(axis) + margin.Start(axis) + off, childSize)
  }
}
