import System
import System.Buffers.Binary
import System.IO

internal shared class EffectProgramBundle {
    private const Magic uint32 = uint32(0x46464547)
    private const VulkanSpirv uint32 = uint32(0x56505356)
    private const VulkanGeneratorSpirv uint32 = uint32(0x47505356)
    private const HeaderBytes int32 = 8
    private const RecordBytes int32 = 8

    func Create(spirv[]uint8, sourceIndependent bool = false)[]uint8 {
        let result = [checked(HeaderBytes + RecordBytes + spirv.Length)]uint8
        BinaryPrimitives.WriteUInt32LittleEndian(result.AsSpan(0, 4), Magic)
        BinaryPrimitives.WriteUInt32LittleEndian(result.AsSpan(4, 4), 1)
        BinaryPrimitives.WriteUInt32LittleEndian(
            result.AsSpan(8, 4),
            if sourceIndependent {
                VulkanGeneratorSpirv
            } else {
                VulkanSpirv
            }
        )
        BinaryPrimitives.WriteUInt32LittleEndian(result.AsSpan(12, 4), checked(uint32(spirv.Length)))
        spirv.CopyTo(result, HeaderBytes + RecordBytes)
        return result
    }
}
