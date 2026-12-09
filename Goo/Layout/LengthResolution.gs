package Goo

import System
import System.Collections.Generic

internal struct NodeLength {
    internal var Unit LengthUnit
    internal var Value float32
    internal prop Px float32 {
        get -> Unit == LengthUnit.Px ? Value : 0.0F
    }
    internal prop HasMagnitude bool {
        get -> Unit == LengthUnit.Px || Unit == LengthUnit.Percent
    }
    internal prop IsPercent bool {
        get -> Unit == LengthUnit.Percent
    }
    internal prop Magnitude float64 {
        get -> float64(Value)
    }
    public func operator implicit(value Length) NodeLength -> NodeLength{Unit: value.Unit, Value: value.Value}

    public func operator implicit(value int32) NodeLength -> NodeLength{Unit: LengthUnit.Px, Value: float32(value)}

    public func operator implicit(value float32) NodeLength -> NodeLength{Unit: LengthUnit.Px, Value: value}

    public func operator implicit(value float64) NodeLength -> NodeLength{Unit: LengthUnit.Px, Value: float32(value)}

    public func operator implicit(value NodeLength) Length -> Length{Unit: value.Unit, Value: value.Value}
}

internal class LengthDeclaration {
    internal var Value Length
}

internal class ResolvedLength {
    internal var Field StyleField
    internal var Value Length
    internal var Pixels float32 = Single.NaN
    internal var Percent float32 = Single.NaN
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
        internal prop Active bool {
            get -> count > 0
        }

        internal func Get(node Node) LengthNode? ->
        node.HasRelativeLengths ? node.RelativeLengths : nil

        private func Root(node Node) Node {
            var root = node
            while let parent = root.Parent {
                root = parent
            }
            return root
        }

        internal func Revision(root Node) int64 -> root.LengthRevision

        private func Invalidate(node Node) {
            Root(node).LengthRevision++
            FlexLayoutEngine.Invalidate(node)
        }

        internal func Remove(node Node) {
            if !node.HasRelativeLengths {
                return
            }
            guard let state = node.RelativeLengths else {
                node.HasRelativeLengths = false
                return
            }
            state.Layout?.RemoveLengths(state)
            node.RelativeLengths = nil
            if count > 0 {
                count--
            }
            node.HasRelativeLengths = false
            Invalidate(node)
        }

        internal func Set(node Node, entry StyleEntry, resolver Resolver) bool {
            let hasRel = isRelativeStyleLength(entry)
            var state = Get(node)
            if state == nil && !hasRel {
                return false
            }
            let nextVal = hasRel ? entryLength(entry) : Length{}
            if state == nil {
                state = LengthNode{Node: node, Resolver: resolver}
                node.RelativeLengths = state
                count++
                node.HasRelativeLengths = true
            }
            let list = state.Values
            for i in 0 ... list.Count {
                if list[i].Field != entry.Field {
                    continue
                }
                if hasRel {
                    if sameLength(list[i].Value, nextVal) {
                        return false
                    }
                    list[i].Value = nextVal
                    list[i].Pixels = Single.NaN
                    if nextVal.IsIntrinsic {
                        writeDirectWithInvalidation(
                            node,
                            StyleEntry{Field: entry.Field, A: nextVal.Value, B: float32(int32(nextVal.Unit))},
                            nil,
                            resolver.Owner
                        )
                    }
                } else {
                    list.RemoveAt(i)
                    if list.Count == 0 {
                        state.Layout?.RemoveLengths(state)
                        node.RelativeLengths = nil
                        if count > 0 {
                            count--
                        }
                        node.HasRelativeLengths = false
                    }
                }
                Invalidate(node)
                return true
            }
            if hasRel {
                list.Add(ResolvedLength{Field: entry.Field, Value: nextVal})
                if nextVal.IsIntrinsic {
                    writeDirectWithInvalidation(
                        node,
                        StyleEntry{Field: entry.Field, A: nextVal.Value, B: float32(int32(nextVal.Unit))},
                        nil,
                        resolver.Owner
                    )
                }
                Invalidate(node)
                return true
            }
            return false
        }

        internal func Pixels(value Length, node Node, width float32, height float32, fontSize bool) float32 {
            let font = (fontSize ? node.Parent?.FontSize.Px ?? 16.0F : node.FontSize.Px) *
            (fontSize ? 1.0F : node.TextScaleFactor)
            var root = node
            while let parent = root.Parent {
                root = parent
            }
            let rootFont = (fontSize && root == node ? 16.0F : root.FontSize.Px) *
            (fontSize ? 1.0F : node.TextScaleFactor)
            return switch value.Unit {
                case LengthUnit.Em: value.Value * font
                case LengthUnit.Rem: value.Value * rootFont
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
            if state.Values.Count > 0 {
                lengthNodes!!.Add(state)
            }
        }
        let children = node.Children
        for i in 0 ... children.Count {
            collectLengths(children[i])
        }
    }

    internal func resolveSubtreeLengths(node Node, width float32, height float32) {
        if !LengthDeclarations.Active {
            return
        }
        resolveSubtreeLengthsWalk(node, width, height)
    }

    private func resolveSubtreeLengthsWalk(node Node, width float32, height float32) {
        if let state = LengthDeclarations.Get(node) {
            for entry in state.Values {
                if entry.Field == StyleField.FontSize {
                    resolveLength(state, entry, width, height)
                }
            }
            for entry in state.Values {
                if entry.Field != StyleField.FontSize
                && entry.Value.Unit != LengthUnit.MinContent
                && entry.Value.Unit != LengthUnit.MaxContent {
                    resolveLength(state, entry, width, height)
                }
            }
        }
        let children = node.Children
        for i in 0 ... children.Count {
            resolveSubtreeLengthsWalk(children[i], width, height)
        }
    }

    internal func resolveLengths(root Node, width float32, height float32) {
        if !LengthDeclarations.Active {
            lengthNodes?.Clear()
            lengthRoot = root
            return
        }
        let revision = LengthDeclarations.Revision(root)
        let declarationsChanged = lengthRevision != revision || lengthRoot != root
        if declarationsChanged {
            lengthNodes?.Clear()
            collectLengths(root)
            lengthRevision = revision
            lengthRoot = root
        }
        guard let nodes = lengthNodes else {
            return
        }
        for state in nodes {
            for entry in state.Values {
                if entry.Field == StyleField.FontSize {
                    resolveLength(state, entry, width, height)
                }
            }
        }
        for state in nodes {
            for entry in state.Values {
                if entry.Field != StyleField.FontSize
                && entry.Value.Unit != LengthUnit.MinContent
                && entry.Value.Unit != LengthUnit.MaxContent {
                    resolveLength(state, entry, width, height)
                }
            }
        }
    }

    private func resolveLength(state LengthNode, entry ResolvedLength, width float32, height float32) {
        let node = state.Node
        if entry.Value.Unit == LengthUnit.FitContent {
            let pixels = entry.Value.Value
            if pixels == entry.Pixels {
                return
            }
            entry.Pixels = pixels
            writeDirectWithInvalidation(
                node,
                StyleEntry{Field: entry.Field, A: pixels, B: float32(int32(LengthUnit.FitContent))},
                nil,
                state.Resolver.Owner
            )
            FlexLayoutEngine.Invalidate(node)
            return
        }
        let pixels = LengthDeclarations.Pixels(entry.Value, node, width, height, entry.Field == StyleField.FontSize)
        if pixels == entry.Pixels {
            return
        }
        entry.Pixels = pixels
        let packed = StyleEntry{Field: entry.Field, A: pixels, B: float32(int32(LengthUnit.Px))}
        if writeDirectWithInvalidation(node, packed, nil, state.Resolver.Owner) && entry.Field == StyleField.FontSize {
            state.Resolver.propagateInherited(node, StyleField.FontSize)
        }
    }
}
