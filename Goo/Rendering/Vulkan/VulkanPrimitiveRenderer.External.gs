package Goo

import System

internal unsafe partial class VulkanPrimitiveRenderer {
    private func ApplyExternalFrame(ref push VulkanPrimitiveGpuRecord, frame GpuSurfaceFrameLease,
        value CachedImageRefRecord, contentTransform PrimitiveTransform, transformSlot uint32) {
        let crop = frame.Description
        let orientation = crop.Orientation
        var x = value.SourceX
        var y = value.SourceY
        var width = value.SourceWidth
        var height = value.SourceHeight
        if orientation >= 5 {
            x = value.SourceY
            y = value.SourceX
            width = value.SourceHeight
            height = value.SourceWidth
        }
        if orientation == 2 || orientation == 3 || orientation == 7 || orientation == 8 { x = 1.0F - x - width }
        if orientation == 3 || orientation == 4 || orientation == 6 || orientation == 7 { y = 1.0F - y - height }
        push.params_x = (float32(crop.X) + x * float32(crop.Width)) / float32(frame.Texture.Width)
        push.params_y = (float32(crop.Y) + y * float32(crop.Height)) / float32(frame.Texture.Height)
        push.params_z = width * float32(crop.Width) / float32(frame.Texture.Width)
        push.params_w = height * float32(crop.Height) / float32(frame.Texture.Height)
        let orientationTransform = switch orientation {
            case 2: PrimitiveTransform{ A: -1.0F, D: 1.0F, TX: 1.0F }
            case 3: PrimitiveTransform{ A: -1.0F, D: -1.0F, TX: 1.0F, TY: 1.0F }
            case 4: PrimitiveTransform{ A: 1.0F, D: -1.0F, TY: 1.0F }
            case 5: PrimitiveTransform{ B: 1.0F, C: 1.0F }
            case 6: PrimitiveTransform{ B: 1.0F, C: -1.0F, TX: 1.0F }
            case 7: PrimitiveTransform{ B: -1.0F, C: -1.0F, TX: 1.0F, TY: 1.0F }
            case 8: PrimitiveTransform{ B: -1.0F, C: 1.0F, TY: 1.0F }
            default: PrimitiveTransform{ A: 1.0F, D: 1.0F }
        }
        let bounds = value.Bounds
        let originX = bounds.X + bounds.Width * orientationTransform.TX
        let originY = bounds.Y + bounds.Height * orientationTransform.TY
        let ax = bounds.Width * orientationTransform.A
        let ay = bounds.Height * orientationTransform.B
        let bx = bounds.Width * orientationTransform.C
        let by = bounds.Height * orientationTransform.D
        push.rect_x = BitConverter.UInt32BitsToSingle(transformSlot)
        push.rect_y = 0.0F
        push.rect_z = 1.0F
        push.rect_w = 1.0F
        push.transform0_x = contentTransform.A * ax + contentTransform.C * ay
        push.transform0_y = contentTransform.A * bx + contentTransform.C * by
        push.transform0_z = contentTransform.A * originX + contentTransform.C * originY + contentTransform.TX
        push.transform1_x = contentTransform.B * ax + contentTransform.D * ay
        push.transform1_y = contentTransform.B * bx + contentTransform.D * by
        push.transform1_z = contentTransform.B * originX + contentTransform.D * originY + contentTransform.TY
    }
}
