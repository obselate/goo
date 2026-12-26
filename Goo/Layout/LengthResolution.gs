package Goo

import System
import System.Collections.Generic

internal struct NodeLength {
  internal var Unit LengthUnit
  internal var Value float32
  internal prop Px float32 { get -> Unit == LengthUnit.Px ? Value : 0.0F }
  internal prop HasMagnitude bool { get -> Unit == LengthUnit.Px || Unit == LengthUnit.Percent }
  internal prop IsPercent bool { get -> Unit == LengthUnit.Percent }
  internal prop Magnitude float64 { get -> float64(Value) }
  public func operator implicit(v Length) NodeLength -> NodeLength{Unit: v.Unit, Value: v.Value}
  public func operator implicit(v int32) NodeLength -> NodeLength{Unit: LengthUnit.Px, Value: float32(v)}
  public func operator implicit(v float32) NodeLength -> NodeLength{Unit: LengthUnit.Px, Value: v}
  public func operator implicit(v float64) NodeLength -> NodeLength{Unit: LengthUnit.Px, Value: float32(v)}
  public func operator implicit(v NodeLength) Length -> Length{Unit: v.Unit, Value: v.Value}
}

internal class LengthDeclaration { internal var Value Length }

internal class ResolvedLength {
  internal var Field StyleField
  internal var Value Length
  internal var Pixels float32 = Single.NaN
}

internal class LengthNode {
  internal var Node Node
  internal var Resolver Resolver
  internal var Layout Layout?
  internal let Values List[ResolvedLength] = List[ResolvedLength]()
}

internal class LengthDeclarations {
  shared {
    private var count int32
    internal prop Active bool { get -> count > 0 }
    internal func Get(node Node) LengthNode? -> node.HasRelativeLengths ? node.RelativeLengths : nil
    internal func Revision(root Node) int64 -> root.LengthRevision

    private func rootOf(node Node) Node {
      var r = node
      while let p = r.Parent { r = p }
      return r
    }

    private func invalidate(node Node) {
      rootOf(node).LengthRevision++
      FlexLayoutEngine.Invalidate(node)
    }

    private func detach(node Node, state LengthNode) {
      state.Layout?.RemoveLengths(state)
      node.RelativeLengths = nil
      if count > 0 { count-- }
      node.HasRelativeLengths = false
    }

    internal func Remove(node Node) {
      if !node.HasRelativeLengths { return }
      if let state = node.RelativeLengths {
        detach(node, state)
        invalidate(node)
      } else { node.HasRelativeLengths = false }
    }

    internal func Set(node Node, entry StyleEntry, resolver Resolver) bool {
      let hasRel = isRelativeStyleLength(entry)
      var state = Get(node)
      if state == nil && !hasRel { return false }
      let nextVal = hasRel ? entryLength(entry) : Length{}
      if state == nil {
        state = LengthNode{Node: node, Resolver: resolver}
        node.RelativeLengths = state
        count++
        node.HasRelativeLengths = true
      }
      let list = state.Values
      var found = -1
      for i in 0 ... list.Count { if list[i].Field == entry.Field { found = i } }
      if !hasRel {
        if found < 0 { return false }
        list.RemoveAt(found)
        if list.Count == 0 { detach(node, state) }
      } else if found >= 0 {
        if sameLength(list[found].Value, nextVal) {
          // BorderRadius has just written its own value to every corner.
          if isBorderCorner(entry.Field) { list[found].Pixels = Single.NaN }
          return isBorderCorner(entry.Field)
        }
        list[found].Value = nextVal
        list[found].Pixels = Single.NaN
      } else { list.Add(ResolvedLength{Field: entry.Field, Value: nextVal}) }
      if hasRel && nextVal.IsIntrinsic {
        writeDirectWithInvalidation(node,
          StyleEntry{Field: entry.Field, A: nextVal.Value, B: float32(int32(nextVal.Unit))},
          nil, resolver.Owner)
      }
      invalidate(node)
      return true
    }

    internal func Pixels(value Length, node Node, width float32, height float32, fontSize bool) float32 {
      let scale = fontSize ? 1.0F : node.TextScaleFactor
      let r = value.Unit == LengthUnit.Rem ? rootOf(node) : node
      return switch value.Unit {
        case LengthUnit.Em: value.Value * (fontSize ? node.Parent?.FontSize.Px ?? 16.0F : node.FontSize.Px) * scale
        case LengthUnit.Rem: value.Value * (fontSize && r == node ? 16.0F : r.FontSize.Px) * scale
        case LengthUnit.Vw: value.Value * width / 100.0F
        case LengthUnit.Vh: value.Value * height / 100.0F
        case LengthUnit.Vmin: value.Value * MathF.Min(width, height) / 100.0F
        case LengthUnit.Vmax: value.Value * MathF.Max(width, height) / 100.0F
        case _: value.Value
      }
    }
  }
}

internal partial class Layout {
  private var lengthRevision int64 = -1L
  private var lengthRoot Node?
  private var lengthNodes List[LengthNode]?

  internal func RemoveLengths(state LengthNode) {
    lengthNodes?.Remove(state)
    state.Layout = nil
  }

  private func collectLengths(node Node) {
    if let state = LengthDeclarations.Get(node) {
      state.Layout = this
      lengthNodes ??= List[LengthNode]()
      if state.Values.Count > 0 { lengthNodes!!.Add(state) }
    }
    for i in 0 ... node.Children.Count { collectLengths(node.Children[i]) }
  }

  internal func resolveLengths(root Node, width float32, height float32) {
    if !LengthDeclarations.Active {
      lengthNodes?.Clear()
      lengthRoot = root
      return
    }
    let rev = LengthDeclarations.Revision(root)
    if lengthRevision != rev || lengthRoot != root {
      lengthNodes?.Clear()
      collectLengths(root)
      lengthRevision = rev
      lengthRoot = root
    }
    guard let nodes = lengthNodes else { return }
    for pass in 0 ... 2 {
      for state in nodes {
        for e in state.Values {
          let (isFont, u) = (e.Field == StyleField.FontSize, e.Value.Unit)
          if !(pass == 0 ? isFont : (!isFont && u != LengthUnit.MinContent && u != LengthUnit.MaxContent)) { continue }
          let (n, fit) = (state.Node, u == LengthUnit.FitContent)
          let px = fit ? e.Value.Value : LengthDeclarations.Pixels(e.Value, n, width, height, isFont)
          if px == e.Pixels { continue }
          e.Pixels = px
          let packed = StyleEntry{Field: e.Field, A: px, B: float32(int32(fit ? LengthUnit.FitContent : LengthUnit.Px))}
          let wrote = writeDirectWithInvalidation(n, packed, nil, state.Resolver.Owner)
          if fit { FlexLayoutEngine.Invalidate(n) }
          else if wrote && inheritable(e.Field) { state.Resolver.propagateInherited(n, e.Field) }
        }
      }
    }
  }
}
