package Goo

import System

internal interface ImageScene {
    prop RedrawRequired bool { get; }
    func BeginCompile();
    func IsBindingSettled(source ImageSourceBinding?) bool;
    func BindingStateKey(source ImageSourceBinding?) uint64;
    func IsGpuSurfaceSettled(surface GpuSurfaceBinding?) bool;
    func GpuSurfaceStateKey(surface GpuSurfaceBinding?) uint64;
    func TryRetain(value CachedImageRefRecord) bool;
    func Emit(frame SceneFrame, bounds ConservativeBounds, source ImageSourceBinding?, fit ContentFit,
        opacity float32, transformIndex int32, sourceRect ConservativeBounds? = nil);
    func EmitGpuSurface(frame SceneFrame, bounds ConservativeBounds, surface GpuSurfaceBinding?, fit ContentFit,
        opacity float32, transformIndex int32);
}

internal class SceneImage {
    shared {
        internal func ComputeFit(
            destination ConservativeBounds, width uint32, height uint32,
            fit ContentFit, pixelsPerUnit float64, sourceRect ConservativeBounds? = nil) VulkanContentFitResult {
            if width == 0u || height == 0u || destination.IsEmpty { return VulkanContentFitResult{} }
            var baseX = 0.0F
            var baseY = 0.0F
            var baseW = 1.0F
            var baseH = 1.0F
            var effectiveWidth = float64(width)
            var effectiveHeight = float64(height)
            if let crop = sourceRect {
                let fullW = float32(width)
                let fullH = float32(height)
                let sx = Math.Clamp(crop.X, 0.0F, fullW)
                let sy = Math.Clamp(crop.Y, 0.0F, fullH)
                let ex = Math.Clamp(crop.X + crop.Width, sx, fullW)
                let ey = Math.Clamp(crop.Y + crop.Height, sy, fullH)
                let cw = ex - sx
                let ch = ey - sy
                if cw <= 0.0F || ch <= 0.0F { return VulkanContentFitResult{} }
                baseX = sx / fullW
                baseY = sy / fullH
                baseW = cw / fullW
                baseH = ch / fullH
                effectiveWidth = float64(cw)
                effectiveHeight = float64(ch)
            }
            let imageWidth = float32(effectiveWidth / pixelsPerUnit)
            let imageHeight = float32(effectiveHeight / pixelsPerUnit)
            var result = VulkanContentFitResult{
                Bounds: destination,
                SourceX: 0.0F,
                SourceY: 0.0F,
                SourceWidth: 1.0F,
                SourceHeight: 1.0F,
            }
            switch fit {
                case ContentFit.None {
                    result.Bounds.Width = MathF.Min(imageWidth, destination.Width)
                    result.Bounds.Height = MathF.Min(imageHeight, destination.Height)
                    result.SourceWidth = result.Bounds.Width / imageWidth
                    result.SourceHeight = result.Bounds.Height / imageHeight
                }
                case ContentFit.Contain {
                    let scale = MathF.Min(destination.Width / imageWidth, destination.Height / imageHeight)
                    let fittedWidth = imageWidth * scale
                    let fittedHeight = imageHeight * scale
                    result.Bounds = ConservativeBounds{
                        X: destination.X + (destination.Width - fittedWidth) * 0.5F,
                        Y: destination.Y + (destination.Height - fittedHeight) * 0.5F,
                        Width: fittedWidth,
                        Height: fittedHeight,
                    }
                }
                case ContentFit.Cover {
                    let scale = MathF.Max(destination.Width / imageWidth, destination.Height / imageHeight)
                    result.SourceWidth = MathF.Min(destination.Width / (imageWidth * scale), 1.0F)
                    result.SourceHeight = MathF.Min(destination.Height / (imageHeight * scale), 1.0F)
                    result.SourceX = (1.0F - result.SourceWidth) * 0.5F
                    result.SourceY = (1.0F - result.SourceHeight) * 0.5F
                }
                default { }
            }
            result.SourceX = baseX + result.SourceX * baseW
            result.SourceY = baseY + result.SourceY * baseH
            result.SourceWidth = result.SourceWidth * baseW
            result.SourceHeight = result.SourceHeight * baseH
            return result
        }

        internal func Emit(frame SceneFrame, bounds ConservativeBounds, width uint32, height uint32,
            fit ContentFit, pixelsPerUnit float64, image ResourceId, sampler ResourceId,
            opacity float32, transformIndex int32, sampling uint32 = 1u,
            sourceRect ConservativeBounds? = nil) {
            let fitResult = ComputeFit(bounds, width, height, fit, pixelsPerUnit, sourceRect)
            if fitResult.Bounds.IsEmpty { return }
            frame.AddCachedImage(CachedImageRefRecord{
                Bounds: fitResult.Bounds,
                ImageId: image,
                SamplerId: sampler,
                SourceX: fitResult.SourceX,
                SourceY: fitResult.SourceY,
                SourceWidth: fitResult.SourceWidth,
                SourceHeight: fitResult.SourceHeight,
                Opacity: opacity,
                Sampling: sampling,
                TransformIndex: transformIndex,
            })
        }
    }
}
