#include "primitive_record.slang"

#define pc gooPrimitiveBuffer[gooPrimitiveRecordOrdinal]

static uint gooPrimitiveRecordOrdinal;

float4 unpackColor(uint packedRgb, uint packedAlpha, uint alphaIndex)
{
    return float4(
        float(packedRgb & 0x7ffu) / 2047.0,
        float((packedRgb >> 11u) & 0x7ffu) / 2047.0,
        float((packedRgb >> 22u) & 0x3ffu) / 1023.0,
        float((packedAlpha >> (alphaIndex * 10u)) & 0x3ffu) / 1023.0);
}

struct BatchedUiOpaqueInput
{
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
};

struct BatchedUiOpaqueOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

[shader("fragment")]
BatchedUiOpaqueOutput main(BatchedUiOpaqueInput input)
{
    gooPrimitiveRecordOrdinal = input.primitiveRecordOrdinal;
    BatchedUiOpaqueOutput output;
    output.color = unpackColor(pc.packedColors.x, pc.packedColors.w, 0u);
    return output;
}
