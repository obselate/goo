#define GOO_SHADOW_OUTSET_ONLY
#include "primitive_record.slang"

static float2 gooScrollDither;
static uint gooPrimitiveRecordOrdinal;
static float4 gooFragmentPosition;
static float4 outColor;

#define pc gooPrimitiveBuffer[gooPrimitiveRecordOrdinal]

float4 unpackColor(uint packedRgb, uint packedAlpha, uint alphaIndex)
{
    return float4(
        float(packedRgb & 0x7ffu) / 2047.0,
        float((packedRgb >> 11u) & 0x7ffu) / 2047.0,
        float((packedRgb >> 22u) & 0x3ffu) / 1023.0,
        float((packedAlpha >> (alphaIndex * 10u)) & 0x3ffu) / 1023.0);
}

#include "box_shadow.slang"

struct BatchedUiShadowInput
{
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float2 scrollDither;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
    float4 position : SV_Position;
};

struct BatchedUiShadowOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

[shader("fragment")]
BatchedUiShadowOutput main(BatchedUiShadowInput input)
{
    gooScrollDither = input.scrollDither;
    gooPrimitiveRecordOrdinal = input.primitiveRecordOrdinal;
    gooFragmentPosition = input.position;
    outColor = float4(0.0);

    float2 size = pc.rect.zw;
    float2 uvDx = ddx(input.uv);
    float2 uvDy = ddy(input.uv);
    shadeBoxShadow(input.uv * size, uvDx * size, uvDy * size);

    BatchedUiShadowOutput output;
    output.color = outColor;
    return output;
}
