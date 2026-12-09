package Goo

import System

internal data struct VectorViewport {
    internal var NativeWidth float64
    internal var NativeHeight float64
    internal var Fit ContentFit
}

internal class Transforming {
    shared {
        private func clearRectSyncedUp(n Node) {
            var curr Node? = n
            while let item = curr {
                item.LogicalLayout.RectSynced = false
                curr = item.Parent
            }
        }

        internal func Remove(n Node) {
            if let rare = n.RareStyle {
                rare.Transform = nil
                NodeRareStyle.Prune(n)
            }
            n.HasTransformState = false
            if n.HasVisualTransform {
                n.HasVisualTransform = false
                n.SubtreeCullable = false
                clearRectSyncedUp(n)
            }
        }

        internal func Get(n Node) TransformValue? ->
        if n.HasTransformState {
            n.RareStyle?.Transform
        } else {
            nil
        }

        internal func TranslateX(n Node) Length -> if let v = Get(n) {
            v.TranslateX
        } else {
            Length{Unit: LengthUnit.Px}
        }

        internal func TranslateY(n Node) Length -> if let v = Get(n) {
            v.TranslateY
        } else {
            Length{Unit: LengthUnit.Px}
        }

        internal func Rotate(n Node) float32 -> if let v = Get(n) {
            v.Rotate
        } else {
            0.0F
        }

        internal func Scale(n Node) float32 -> if let v = Get(n) {
            v.Scale
        } else {
            1.0F
        }

        internal func ScaleX(n Node) float32 -> if let v = Get(n) {
            v.ScaleX
        } else {
            1.0F
        }

        internal func ScaleY(n Node) float32 -> if let v = Get(n) {
            v.ScaleY
        } else {
            1.0F
        }

        internal func SkewX(n Node) float32 -> if let v = Get(n) {
            v.SkewX
        } else {
            0.0F
        }

        internal func SkewY(n Node) float32 -> if let v = Get(n) {
            v.SkewY
        } else {
            0.0F
        }

        internal func OriginX(n Node) Length -> if let v = Get(n) {
            v.OriginX
        } else {
            Length.Percent(50.0)
        }

        internal func OriginY(n Node) Length -> if let v = Get(n) {
            v.OriginY
        } else {
            Length.Percent(50.0)
        }

        internal func GetVectorViewport(n Node) VectorViewport? -> Get(n)?.Viewport

        internal func SameVectorViewport(left VectorViewport?, right VectorViewport?) bool {
            if let l = left, let r = right {
                return l.NativeWidth == r.NativeWidth && l.NativeHeight == r.NativeHeight && l.Fit == r.Fit
            }
            return left == nil && right == nil
        }

        internal func SetVectorViewport(n Node, next VectorViewport?) {
            if let viewport = next {
                validateViewport(viewport)
                if let value = getOrAdd(n, false) {
                    value.Viewport = next
                    update(n, value)
                }
                return
            }
            if let value = Get(n) {
                value.Viewport = nil
                update(n, value)
            }
        }

        internal func SetTranslateX(n Node, next Length) {
            if let v = getOrAdd(n, isDefaultTranslation(next)) {
                v.TranslateX = next
                update(n, v)
            }
        }

        internal func SetTranslateY(n Node, next Length) {
            if let v = getOrAdd(n, isDefaultTranslation(next)) {
                v.TranslateY = next
                update(n, v)
            }
        }

        internal func SetRotate(n Node, next float32) {
            if let v = getOrAdd(n, next == 0.0F) {
                v.Rotate = next
                let radians = (next % 360.0F) * MathF.PI / 180.0F
                v.Cos = MathF.Cos(radians)
                v.Sin = MathF.Sin(radians)
                update(n, v)
            }
        }

        internal func SetScale(n Node, next float32) {
            if let v = getOrAdd(n, next == 1.0F) {
                v.Scale = next
                update(n, v)
            }
        }

        internal func SetScaleX(n Node, next float32) {
            if let v = getOrAdd(n, next == 1.0F) {
                v.ScaleX = next
                update(n, v)
            }
        }

        internal func SetScaleY(n Node, next float32) {
            if let v = getOrAdd(n, next == 1.0F) {
                v.ScaleY = next
                update(n, v)
            }
        }

        internal func SetSkewX(n Node, next float32) {
            if let v = getOrAdd(n, next == 0.0F) {
                v.SkewX = next
                v.TanX = MathF.Tan((next % 360.0F) * MathF.PI / 180.0F)
                update(n, v)
            }
        }

        internal func SetSkewY(n Node, next float32) {
            if let v = getOrAdd(n, next == 0.0F) {
                v.SkewY = next
                v.TanY = MathF.Tan((next % 360.0F) * MathF.PI / 180.0F)
                update(n, v)
            }
        }

        internal func SetOriginX(n Node, next Length) {
            if let v = getOrAdd(n, isDefaultOrigin(next)) {
                v.OriginX = next
                update(n, v)
            }
        }

        internal func SetOriginY(n Node, next Length) {
            if let v = getOrAdd(n, isDefaultOrigin(next)) {
                v.OriginY = next
                update(n, v)
            }
        }

        private func getOrAdd(n Node, settingDefault bool) TransformValue? {
            if let value = Get(n) {
                return value
            }
            if settingDefault {
                return nil
            }
            let value = TransformValue()
            NodeRareStyle.Ensure(n).Transform = value
            n.HasTransformState = true
            return value
        }

        private func update(n Node, state TransformValue) {
            let visual = state.TranslateX.Value != 0.0F || state.TranslateY.Value != 0.0F
            || state.Rotate != 0.0F || state.Scale != 1.0F
            || state.ScaleX != 1.0F || state.ScaleY != 1.0F
            || state.SkewX != 0.0F || state.SkewY != 0.0F || state.Viewport != nil
            if n.HasVisualTransform != visual {
                n.HasVisualTransform = visual
                if visual {
                    n.HitContained = false
                    n.PaintContained = false
                }
                n.SubtreeCullable = false
                clearRectSyncedUp(n)
            }
            if visual || !isDefaultTranslation(state.TranslateX) || !isDefaultTranslation(state.TranslateY)
            || !isDefaultOrigin(state.OriginX) || !isDefaultOrigin(state.OriginY) {
                return
            }
            if let rare = n.RareStyle {
                rare.Transform = nil
                NodeRareStyle.Prune(n)
            }
            n.HasTransformState = false
        }

        private func isDefaultTranslation(value Length) bool -> value.Unit == LengthUnit.Px && value.Value == 0.0F

        private func isDefaultOrigin(value Length) bool -> value.Unit == LengthUnit.Percent && value.Value == 50.0F

        private func validateViewport(value VectorViewport) {
            if Double.IsNaN(value.NativeWidth) || Double.IsInfinity(value.NativeWidth) || value.NativeWidth <= 0.0 {
                throw ArgumentOutOfRangeException("VectorViewport.NativeWidth")
            }
            if Double.IsNaN(value.NativeHeight) || Double.IsInfinity(value.NativeHeight) || value.NativeHeight <= 0.0 {
                throw ArgumentOutOfRangeException("VectorViewport.NativeHeight")
            }
            let fit = int32(value.Fit)
            if fit < int32(ContentFit.Contain) || fit > int32(ContentFit.None) {
                throw ArgumentOutOfRangeException("VectorViewport.Fit")
            }
        }
    }
}

internal class TransformValue {
    internal var TranslateX Length = Length{Unit: LengthUnit.Px}
    internal var TranslateY Length = Length{Unit: LengthUnit.Px}
    internal var Rotate float32
    internal var Scale float32 = 1.0F
    internal var ScaleX float32 = 1.0F
    internal var ScaleY float32 = 1.0F
    internal var SkewX float32
    internal var SkewY float32
    internal var OriginX Length = Length.Percent(50.0)
    internal var OriginY Length = Length.Percent(50.0)
    internal var Cos float32 = 1.0F
    internal var Sin float32
    internal var TanX float32
    internal var TanY float32
    internal var Viewport VectorViewport?
}
