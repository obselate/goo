package Goo

import System
import System.Numerics

internal sealed class SoftwareImage {
    internal let Id ResourceId
    internal let Levels []SoftwareImageLevel
    internal let Identity SoftwareImageIdentity?
    internal let Width int32
    internal let Height int32
    internal let BaseMip int32
    internal prop MipCount int32 { get; private set; }
    internal prop Bytes int64 { get; private set; }
    internal let Opaque bool
    internal var CompileStamp uint64

    internal init(id ResourceId, width int32, height int32) {
        Id = id
        Width = width
        Height = height
        MipCount = 1
        Bytes = int64(width) * height * 4L
        Levels = []SoftwareImageLevel{SoftwareImageLevel{Width: width, Height: height, Pixels: [width * height]uint32}}
    }

    internal init(id ResourceId, identity SoftwareImageIdentity, width int32, height int32, rgba []uint8,
        baseMip int32, mipCount int32, bytes int64) {
        Id = id
        Identity = identity
        Width = width
        Height = height
        BaseMip = baseMip
        MipCount = mipCount
        Bytes = bytes
        let baseWidth = Math.Max(width >> baseMip, 1)
        let baseHeight = Math.Max(height >> baseMip, 1)
        let fullCount = LevelCount(baseWidth, baseHeight)
        Levels = [fullCount]SoftwareImageLevel
        let pixels = [baseWidth * baseHeight]uint32
        var opaque = true
        if baseMip == 0 {
            for index in 0 ... pixels.Length {
                let offset = index * 4
                let alpha = rgba[offset + 3]
                opaque = opaque && alpha == 255u
                pixels[index] = (uint32(alpha) << 24) | (uint32(rgba[offset]) << 16)
                    | (uint32(rgba[offset + 1]) << 8) | uint32(rgba[offset + 2])
            }
        } else {
            opaque = ReduceBase(rgba, width, height, pixels, baseWidth, baseHeight)
        }
        Opaque = opaque
        Levels[0] = SoftwareImageLevel{Width: baseWidth, Height: baseHeight, Pixels: pixels}
        if mipCount > 1 { BuildMipTail(baseWidth, baseHeight, mipCount) }
    }

    internal prop CanRegenerateMipTail bool { get -> MipCount == 1 && Levels.Length > 1 }

    internal prop MipTailBytes int64 {
        get {
            if Levels.Length <= 1 { return 0L }
            let baseWidth = Levels[0].Width
            let baseHeight = Levels[0].Height
            return StorageBytes(baseWidth, baseHeight) - int64(baseWidth) * baseHeight * 4L
        }
    }

    internal func RegenerateMipTail() int64 {
        if !CanRegenerateMipTail { return 0L }
        let baseWidth = Levels[0].Width
        let baseHeight = Levels[0].Height
        let added = BuildMipTail(baseWidth, baseHeight, Levels.Length)
        MipCount = Levels.Length
        Bytes += added
        return added
    }

    private func BuildMipTail(baseWidth int32, baseHeight int32, targetCount int32) int64 {
        var added = 0L
        for index in 1 ... targetCount {
            let previous = Levels[index - 1]
            let w = Math.Max(baseWidth >> index, 1)
            let h = Math.Max(baseHeight >> index, 1)
            let mip = [w * h]uint32
            for y in 0 ... h {
                let v = (float32(y) + 0.5F) / float32(h)
                let row = previous.LinearRow(v)
                for x in 0 ... w {
                    let color = previous.Linear((float32(x) + 0.5F) / float32(w), in row)
                    mip[y * w + x] = (uint32(MathF.Round(color.W)) << 24) | (uint32(MathF.Round(color.X)) << 16)
                        | (uint32(MathF.Round(color.Y)) << 8) | uint32(MathF.Round(color.Z))
                }
            }
            Levels[index] = SoftwareImageLevel{Width: w, Height: h, Pixels: mip}
            added += int64(w) * h * 4L
        }
        return added
    }

    internal func DropMipTail() int64 {
        let released = Bytes - int64(Levels[0].Pixels.Length) * 4L
        if MipCount > 1 { Array.Clear(Levels, 1, MipCount - 1) }
        MipCount = 1
        Bytes -= released
        return released
    }

    shared {
        internal func LevelCount(width int32, height int32) int32 -> BitOperations.Log2(uint32(Math.Max(width, height))) + 1

        internal func StorageBytes(width int32, height int32) int64 {
            var bytes = 0L
            for level in 0 ... LevelCount(width, height) {
                bytes += int64(Math.Max(width >> level, 1)) * Math.Max(height >> level, 1) * 4L
            }
            return bytes
        }

        private func ReduceBase(rgba []uint8, width int32, height int32, pixels []uint32, w int32, h int32) bool {
            var opaque = true
            for y in 0 ... h {
                let top = int32(int64(y) * height / h)
                let bottom = int32(int64(y + 1) * height / h)
                for x in 0 ... w {
                    let left = int32(int64(x) * width / w)
                    let right = int32(int64(x + 1) * width / w)
                    let count = int64(right - left) * (bottom - top)
                    var r = 0L
                    var g = 0L
                    var b = 0L
                    var a = 0L
                    for row in top ... bottom {
                        for col in left ... right {
                            let i = (row * width + col) * 4
                            r += rgba[i]
                            g += rgba[i + 1]
                            b += rgba[i + 2]
                            a += rgba[i + 3]
                        }
                    }
                    let half = count / 2L
                    let alpha = uint32((a + half) / count)
                    opaque = opaque && alpha == 255u
                    pixels[y * w + x] = (alpha << 24) | (uint32((r + half) / count) << 16)
                        | (uint32((g + half) / count) << 8) | uint32((b + half) / count)
                }
            }
            return opaque
        }
    }
}

internal struct SoftwareImageRow {
    internal var Top int32
    internal var Bottom int32
    internal var Weight float32
}

internal struct SoftwareImageLevel {
    internal var Width int32
    internal var Height int32
    internal var Pixels []uint32 = Array.Empty[uint32]()

    internal func NearestRow(v float32) int32 -> Math.Clamp(int32(v * float32(Height)), 0, Height - 1) * Width

    internal func LinearRow(v float32) SoftwareImageRow {
        let y = Math.Clamp(v * float32(Height) - 0.5F, 0.0F, float32(Height - 1))
        let top = int32(y)
        return SoftwareImageRow{Top: top * Width, Bottom: Math.Min(top + 1, Height - 1) * Width, Weight: y - float32(top)}
    }

    internal func Linear(u float32, in row SoftwareImageRow) Vector4 {
        let x = Math.Clamp(u * float32(Width) - 0.5F, 0.0F, float32(Width - 1))
        let left = int32(x)
        let right = Math.Min(left + 1, Width - 1)
        let weight = x - float32(left)
        let top = Vector4.Lerp(Components(Pixels[row.Top + left]), Components(Pixels[row.Top + right]), weight)
        let bottom = Vector4.Lerp(Components(Pixels[row.Bottom + left]), Components(Pixels[row.Bottom + right]), weight)
        return Vector4.Lerp(top, bottom, row.Weight)
    }

    shared {
        private func Components(value uint32) Vector4 -> Vector4(float32((value >> 16) & 255u),
            float32((value >> 8) & 255u), float32(value & 255u), float32(value >> 24))
    }
}
