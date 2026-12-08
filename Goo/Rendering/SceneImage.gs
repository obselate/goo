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
        opacity float32, transformIndex int32);
    func EmitGpuSurface(frame SceneFrame, bounds ConservativeBounds, surface GpuSurfaceBinding?, fit ContentFit,
        opacity float32, transformIndex int32);
}

internal class SceneImage {
    shared {
        internal func Emit(frame SceneFrame, bounds ConservativeBounds, width uint32, height uint32,
            fit ContentFit, pixelsPerUnit float64, image ResourceId, sampler ResourceId,
            opacity float32, transformIndex int32, sampling uint32 = 1u) {
            let imageWidth = float32(float64(width) / pixelsPerUnit)
            let imageHeight = float32(float64(height) / pixelsPerUnit)
            var result = CachedImageRefRecord{Bounds: bounds, SourceWidth: 1.0F, SourceHeight: 1.0F,
                ImageId: image, SamplerId: sampler, Opacity: opacity, Sampling: sampling, TransformIndex: transformIndex}
            switch fit {
                case ContentFit.None {
                    result.Bounds.Width = MathF.Min(imageWidth, bounds.Width)
                    result.Bounds.Height = MathF.Min(imageHeight, bounds.Height)
                    result.SourceWidth = result.Bounds.Width / imageWidth
                    result.SourceHeight = result.Bounds.Height / imageHeight
                }
                case ContentFit.Contain {
                    let scale = MathF.Min(bounds.Width / imageWidth, bounds.Height / imageHeight)
                    let fittedWidth = imageWidth * scale
                    let fittedHeight = imageHeight * scale
                    result.Bounds = ConservativeBounds{X: bounds.X + (bounds.Width - fittedWidth) * 0.5F,
                        Y: bounds.Y + (bounds.Height - fittedHeight) * 0.5F, Width: fittedWidth, Height: fittedHeight}
                }
                case ContentFit.Cover {
                    let scale = MathF.Max(bounds.Width / imageWidth, bounds.Height / imageHeight)
                    result.SourceWidth = MathF.Min(bounds.Width / (imageWidth * scale), 1.0F)
                    result.SourceHeight = MathF.Min(bounds.Height / (imageHeight * scale), 1.0F)
                    result.SourceX = (1.0F - result.SourceWidth) * 0.5F
                    result.SourceY = (1.0F - result.SourceHeight) * 0.5F
                }
                default { }
            }
            if !result.Bounds.IsEmpty { frame.AddCachedImage(result) }
        }
    }
}
