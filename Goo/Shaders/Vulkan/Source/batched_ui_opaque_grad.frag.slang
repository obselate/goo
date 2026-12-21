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

struct BatchedUiOpaqueGradInput
{
    [[vk::location(0)]] float2 uv;
    [[vk::location(1)]] nointerpolation float2 scrollDither;
    [[vk::location(3)]] nointerpolation uint primitiveRecordOrdinal;
    float4 position : SV_Position;
};

struct BatchedUiOpaqueGradOutput
{
    [[vk::location(0)]] float4 color : SV_Target0;
};

[shader("fragment")]
BatchedUiOpaqueGradOutput main(BatchedUiOpaqueGradInput input)
{
    gooPrimitiveRecordOrdinal = input.primitiveRecordOrdinal;
    float2 direction = pc.params.zw - pc.params.xy;
    float amount = clamp(dot(input.uv - pc.params.xy, direction) / max(dot(direction, direction), 0.0001), 0.0, 1.0);
    float s0 = pc.stopPositions.x;
    float s1 = pc.stopPositions.y;
    float t = s1 > s0 ? clamp((amount - s0) / (s1 - s0), 0.0, 1.0) : (amount < s0 ? 0.0 : 1.0);
    float4 gradColor = lerp(
        unpackColor(pc.packedColors.x, pc.packedColors.w, 0u),
        unpackColor(pc.packedColors.y, pc.packedColors.w, 1u),
        t);
    float noise = frac(52.9829189 * frac(dot(floor(input.position.xy + input.scrollDither),
        float2(0.06711056, 0.00583715))));
    float3 encoded = saturate(gradColor.rgb + (noise - 0.5) / 255.0);
    BatchedUiOpaqueGradOutput output;
    output.color = float4(encoded, 1.0);
    return output;
}
