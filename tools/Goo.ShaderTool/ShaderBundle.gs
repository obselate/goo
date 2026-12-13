import System
import System.Buffers.Binary

internal shared class ShaderBundle {
    private const Magic uint32 = 0x52444853u
    private const FlagSourceIndependent uint32 = 1u
    private const FlagReplacesBackdrop uint32 = 2u
    private const HeaderBytes int32 = 16

    func Create(
        spirv[]uint8,
        wgsl[]uint8,
        sourceIndependent bool = false,
        replacesBackdrop bool = false
    )[]uint8 {
        var flags uint32 = 0u
        if sourceIndependent {
            flags |= FlagSourceIndependent
        }
        if replacesBackdrop {
            flags |= FlagReplacesBackdrop
        }
        let total = checked(HeaderBytes + spirv.Length + wgsl.Length)
        let result = [total]uint8
        BinaryPrimitives.WriteUInt32LittleEndian(result.AsSpan(0, 4), Magic)
        BinaryPrimitives.WriteUInt32LittleEndian(result.AsSpan(4, 4), flags)
        BinaryPrimitives.WriteUInt32LittleEndian(result.AsSpan(8, 4), checked(uint32(spirv.Length)))
        BinaryPrimitives.WriteUInt32LittleEndian(result.AsSpan(12, 4), checked(uint32(wgsl.Length)))
        spirv.CopyTo(result, HeaderBytes)
        wgsl.CopyTo(result, HeaderBytes + spirv.Length)
        return result
    }
}
